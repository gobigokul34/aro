import { selectWhisperConfig, WHISPER_MODELS } from "./whisperSelector";

let workerInstance = null;
let jobQueue = Promise.resolve();
let jobCounter = 0;

function getWorker() {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL("../workers/whisperWorker.js", import.meta.url),
      { type: "module" }
    );
  }
  return workerInstance;
}

export async function readAudioAsArrayBuffer(source) {
  if (!source) {
    throw new Error("No audio data available to decode.");
  }
  if (source instanceof ArrayBuffer) {
    return source.slice(0);
  }
  if (ArrayBuffer.isView(source)) {
    return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
  }
  if (typeof source === "string") {
    const res = await fetch(source);
    if (!res.ok) {
      throw new Error(`Could not load audio from URL (${res.status}).`);
    }
    return await res.arrayBuffer();
  }
  if (typeof source.arrayBuffer === "function") {
    return await source.arrayBuffer();
  }
  if (source instanceof Blob) {
    return await new Response(source).arrayBuffer();
  }
  throw new Error("Audio data is not a readable Blob/File in this browser session.");
}

export async function decodeAudioTo16kMono(blobOrFile) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Web Audio API is not available in this browser.");
  }

  const arrayBuffer = await readAudioAsArrayBuffer(blobOrFile);
  const ctx = new AudioCtx();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const duration = Number.isFinite(decoded.duration) ? decoded.duration : 0;
    const targetRate = 16000;
    const targetLength = Math.max(1, Math.ceil(duration * targetRate));

    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const mono = rendered.getChannelData(0);
    return {
      audioFloat32: new Float32Array(mono),
      duration,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

function normalizeWordTimestamps(chunks = [], transcript = "", totalDuration = 0) {
  const result = [];
  if (Array.isArray(chunks) && chunks.length > 0) {
    for (const chunk of chunks) {
      const text = (chunk?.text || "").trim();
      if (!text) continue;
      const start = typeof chunk?.timestamp?.[0] === "number" ? chunk.timestamp[0] : (result.length ? result[result.length - 1].end : 0);
      const rawEnd = typeof chunk?.timestamp?.[1] === "number" ? chunk.timestamp[1] : Math.min(totalDuration || start + 0.5, start + 0.6);
      const end = Math.max(start + 0.05, rawEnd);
      const wordsInChunk = text.split(/\s+/).filter(Boolean);
      const span = (end - start) / Math.max(1, wordsInChunk.length);
      wordsInChunk.forEach((word, idx) => {
        result.push({
          word,
          start: Math.round((start + idx * span) * 100) / 100,
          end: Math.round((start + (idx + 1) * span) * 100) / 100,
        });
      });
    }
  }

  // Fallback linear spread if timestamps weren't emitted
  if (result.length === 0 && transcript) {
    const wordsList = transcript.trim().split(/\s+/).filter(Boolean);
    const dur = Math.max(1, totalDuration || wordsList.length * 0.45);
    const step = dur / Math.max(1, wordsList.length);
    wordsList.forEach((word, idx) => {
      result.push({
        word,
        start: Math.round(idx * step * 100) / 100,
        end: Math.round((idx + 1) * step * 100) / 100,
      });
    });
  }
  return result;
}

function computePauseMetricsFromChunks(chunks = [], totalDuration = 0) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return { pauseCount: 0, totalPauseSec: 0 };
  }

  let pauseCount = 0;
  let totalPauseSec = 0;

  for (let i = 1; i < chunks.length; i++) {
    const prevEnd = chunks[i - 1]?.timestamp?.[1];
    const currStart = chunks[i]?.timestamp?.[0];
    if (typeof prevEnd === "number" && typeof currStart === "number") {
      const gap = currStart - prevEnd;
      if (gap >= 0.45) {
        pauseCount++;
        totalPauseSec += gap;
      }
    }
  }

  if (totalDuration > 0 && chunks[0]?.timestamp?.[0] > 1.0) {
    totalPauseSec += chunks[0].timestamp[0];
  }

  return {
    pauseCount,
    totalPauseSec: Math.round(totalPauseSec * 10) / 10,
  };
}

export function transcribeInBrowser(blobOrFile, { modelPreference = "auto", onProgress } = {}) {
  const run = async () => {
    onProgress?.({ stage: "decoding", progress: 10 });
    const { audioFloat32, duration } = await decodeAudioTo16kMono(blobOrFile);
    const config = await selectWhisperConfig(modelPreference);
    const fallbackConfig = {
      tier: "tiny",
      ...WHISPER_MODELS.tiny,
      device: "wasm",
      dtype: "q8",
      reason: "Fallback to lightweight tiny model",
    };

    const worker = getWorker();
    const id = ++jobCounter;

    const workerResult = await new Promise((resolve, reject) => {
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
          reject(new Error(msg.error || "Whisper Wasm transcription failed"));
        }
      };

      const handleError = (err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error("Whisper worker error"));
      };

      const cleanup = () => {
        worker.removeEventListener("message", handleMessage);
        worker.removeEventListener("error", handleError);
      };

      worker.addEventListener("message", handleMessage);
      worker.addEventListener("error", handleError);

      worker.postMessage(
        {
          id,
          type: "transcribe",
          audioFloat32,
          config,
          fallbackConfig,
        },
        [audioFloat32.buffer]
      );
    });

    const transcript = workerResult.transcript || "";
    const words = transcript ? transcript.trim().split(/\s+/).filter(Boolean).length : 0;
    const pauseStats = computePauseMetricsFromChunks(workerResult.chunks, duration);
    const wordTimestamps = normalizeWordTimestamps(workerResult.chunks, transcript, duration);

    return {
      success: true,
      transcript,
      language: workerResult.language || "en",
      duration: Math.round(duration * 100) / 100,
      words,
      chunks: workerResult.chunks || [],
      wordTimestamps,
      pauseCountFromChunks: pauseStats.pauseCount,
      totalPauseSec: pauseStats.totalPauseSec,
      modelUsed: workerResult.modelUsed,
      deviceUsed: workerResult.deviceUsed,
      reason: workerResult.reason,
      engine: "wasm",
    };
  };

  // Serialize jobs through one worker so folder uploads don't spike RAM
  const queued = jobQueue.then(run, run);
  jobQueue = queued.catch(() => {});
  return queued;
}
