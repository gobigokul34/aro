import { decodeAudioTo16kMono } from "./wasmWhisper";
import { approximateIPA, buildTier1AccentProfile, classifyPhonemeDivergence } from "./phonemeG2P";
import {
  estimateTier1AccentDistribution,
  fuseOnnxAccentOutput,
  getAccentProfile,
} from "./accentProfiles";
import { levenshtein } from "./trends";

const ACCENT_MODEL_ID = (import.meta.env.VITE_ACCENT_MODEL_ID || "").trim();

let accentWorkerInstance = null;
let accentJobCounter = 0;
let accentQueue = Promise.resolve();

function getAccentWorker() {
  if (!accentWorkerInstance) {
    accentWorkerInstance = new Worker(
      new URL("../workers/accentWorker.js", import.meta.url),
      { type: "module" }
    );
  }
  return accentWorkerInstance;
}

function normWord(w = "") {
  return w.toLowerCase().replace(/[^a-z']/g, "");
}

// Align semantic expected words (Whisper) against raw acoustic words (Wav2Vec2 CTC)
function alignExpectedAndAcoustic(expectedRawWords, acousticRawWords) {
  const n = expectedRawWords.length;
  const m = acousticRawWords.length;
  const expNorm = expectedRawWords.map(normWord);
  const acNorm = acousticRawWords.map(normWord);

  // Bounded greedy/window alignment so long transcripts run in < 5ms
  const aligned = [];
  let j = 0;

  for (let i = 0; i < n; i++) {
    const target = expNorm[i];
    if (!target) continue;

    let bestIdx = -1;
    let bestSim = -1;
    const windowEnd = Math.min(m, j + 5);

    for (let k = j; k < windowEnd; k++) {
      const cand = acNorm[k];
      if (!cand) continue;
      const maxLen = Math.max(target.length, cand.length, 1);
      const sim = 1 - levenshtein(target, cand) / maxLen;
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = k;
      }
    }

    if (bestIdx >= 0 && bestSim >= 0.35) {
      aligned.push({
        expectedRaw: expectedRawWords[i],
        expected: target,
        heard: acNorm[bestIdx],
        similarity: bestSim,
      });
      j = bestIdx + 1;
    } else {
      aligned.push({
        expectedRaw: expectedRawWords[i],
        expected: target,
        heard: "",
        similarity: 0.25,
      });
    }
  }

  return aligned;
}

export function runDeepWasmAccentScan(blobOrFile, whisperTranscript = "", prosody = null, onProgress = null, wordTimestamps = null) {
  const run = async () => {
    const expectedWords = (whisperTranscript || "").trim().split(/\s+/).filter(Boolean);
    if (!blobOrFile || expectedWords.length === 0) {
      return buildTier1AccentProfile(whisperTranscript, prosody, wordTimestamps);
    }

    onProgress?.({ stage: "decoding", progress: 10 });
    const { audioFloat32 } = await decodeAudioTo16kMono(blobOrFile);

    const worker = getAccentWorker();
    const id = ++accentJobCounter;

    const workerRes = await new Promise((resolve, reject) => {
      const handleMessage = (event) => {
        const msg = event.data;
        if (!msg || msg.id !== id) return;
        if (msg.type === "progress") {
          onProgress?.(msg);
        } else if (msg.type === "result") {
          cleanup();
          resolve(msg);
        } else if (msg.type === "error") {
          cleanup();
          reject(new Error(msg.error || "Accent scan failed"));
        }
      };

      const handleError = (err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error("Accent worker error"));
      };

      const cleanup = () => {
        worker.removeEventListener("message", handleMessage);
        worker.removeEventListener("error", handleError);
      };

      worker.addEventListener("message", handleMessage);
      worker.addEventListener("error", handleError);

      worker.postMessage(
        { id, type: "accent_scan", audioFloat32, accentModelId: ACCENT_MODEL_ID },
        [audioFloat32.buffer]
      );
    });

    const acousticWords = (workerRes.acousticTranscript || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    const aligned = alignExpectedAndAcoustic(expectedWords, acousticWords);
    const markerMap = new Map();
    let claritySum = 0;
    let clearCount = 0;
    let accentedCount = 0;
    let checkCount = 0;

    // First pass: collect raw acoustic L1 markers & CTC agreement to infer accent distribution
    const rawMarkers = [];
    let strongMatches = 0;
    aligned.forEach((item) => {
      if (item.similarity >= 0.78) strongMatches++;
      const m = classifyPhonemeDivergence(item.expected, item.heard);
      if (m) rawMarkers.push(m);
    });
    const ctcAgreement = aligned.length > 0 ? strongMatches / aligned.length : null;

    const tier1Dist = estimateTier1AccentDistribution({
      transcript: whisperTranscript,
      prosody,
      l1Patterns: rawMarkers,
      acousticTranscript: workerRes.acousticTranscript || "",
      ctcAgreement,
    });

    const detectedAccent =
      Array.isArray(workerRes.onnxAccentPredictions) && workerRes.onnxAccentPredictions.length > 0
        ? fuseOnnxAccentOutput(workerRes.onnxAccentPredictions, tier1Dist)
        : tier1Dist;

    const accentProfileObj = getAccentProfile(detectedAccent.primary);

    const wordHeatmap = aligned.map((item, idx) => {
      const marker = classifyPhonemeDivergence(item.expected, item.heard);
      const ts = Array.isArray(wordTimestamps) ? wordTimestamps[idx] : null;
      let clarity = Math.round(item.similarity * 100);
      let status = "clear";

      // Native-fair credit: non-rhotic UK/Aus /r/ drop or non-penalized regional markers stay Clear/Intelligible
      const isNonPenalized = marker && accentProfileObj.nonPenalizedMarkers.includes(marker.id);

      if (item.similarity >= 0.85) {
        status = "clear";
        clearCount++;
      } else if (isNonPenalized && item.similarity >= 0.52) {
        status = "clear";
        clarity = Math.max(clarity, 84);
        clearCount++;
      } else if (marker && item.similarity >= 0.45) {
        status = "accented";
        accentedCount++;
        clarity = Math.max(clarity, 70);
        if (!markerMap.has(marker.id)) {
          markerMap.set(marker.id, { ...marker, count: 0, examples: [] });
        }
        const mEntry = markerMap.get(marker.id);
        mEntry.count++;
        if (mEntry.examples.length < 4 && !mEntry.examples.includes(item.expectedRaw)) {
          mEntry.examples.push(item.expectedRaw);
        }
      } else if (item.similarity >= 0.58) {
        status = "accented";
        accentedCount++;
      } else {
        status = "check";
        checkCount++;
      }

      claritySum += clarity;
      return {
        word: item.expectedRaw,
        ipa: approximateIPA(item.expected),
        acousticHeard: item.heard || "(dropped)",
        clarity,
        status,
        markerId: marker?.id || null,
        start: typeof ts?.start === "number" ? ts.start : null,
        end: typeof ts?.end === "number" ? ts.end : null,
      };
    });

    const total = Math.max(1, wordHeatmap.length);
    const intelligibilityScore = Math.max(35, Math.min(99, Math.round(claritySum / total)));
    const l1Patterns = Array.from(markerMap.values()).sort((a, b) => b.count - a.count);
    const rhythmProfile = prosody?.rhythmProfile || "stress-timed";

    const accentProfile =
      intelligibilityScore >= 86
        ? `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · High Intelligibility (${intelligibilityScore}%)`
        : intelligibilityScore >= 70
        ? `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · Intelligible (${intelligibilityScore}%) · ${l1Patterns[0]?.label || rhythmProfile}`
        : `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · Developing Clarity (${intelligibilityScore}%)`;

    return {
      tier: "tier2-wasm-wav2vec2",
      modelUsed: workerRes.modelUsed,
      acousticTranscript: workerRes.acousticTranscript,
      intelligibilityScore,
      accentProfile,
      detectedAccent,
      scoringMode: "native-fair",
      targetAccentId: null,
      rhythmProfile,
      intonationClass: prosody?.intonationClass || "balanced",
      counts: { clear: clearCount, accented: accentedCount, check: checkCount },
      wordHeatmap,
      l1Patterns,
      scannedAt: new Date().toISOString(),
    };
  };

  const queued = accentQueue.then(run, run);
  accentQueue = queued.catch(() => {});
  return queued;
}
