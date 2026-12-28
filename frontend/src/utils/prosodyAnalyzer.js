import { readAudioAsArrayBuffer } from "./wasmWhisper";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = clamp(Math.floor((sortedArr.length - 1) * p), 0, sortedArr.length - 1);
  return sortedArr[idx];
}

// Autocorrelation F0 detector for a single speech frame (85 Hz - 320 Hz)
function detectFramePitch(frame, sampleRate) {
  const n = frame.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += frame[i] * frame[i];
  const rms = Math.sqrt(energy / n);
  if (rms < 0.015) return { voiced: false, f0: 0, rms };

  const minLag = Math.floor(sampleRate / 320);
  const maxLag = Math.min(Math.floor(sampleRate / 85), n - 1);

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    const len = n - lag;
    for (let i = 0; i < len; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB) || 1;
    const normCorr = corr / denom;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  if (bestCorr >= 0.55 && bestLag > 0) {
    return { voiced: true, f0: sampleRate / bestLag, rms };
  }
  return { voiced: false, f0: 0, rms };
}

export function analyzeProsodyFromBuffer(samples, sampleRate = 16000, durationSec = 0, wordCount = 0) {
  if (!samples || samples.length < 400) {
    return estimateProsodyFallback(durationSec, wordCount, 0, null);
  }

  const actualDuration = durationSec > 0 ? durationSec : samples.length / sampleRate;
  const frameSize = Math.floor(sampleRate * 0.04); // 40 ms
  const hopSize = Math.floor(sampleRate * 0.02);   // 20 ms
  const f0Values = [];
  const rmsValues = [];
  let voicedFrames = 0;
  let totalFrames = 0;

  // Limit processing budget on very long recordings by stepping cleanly
  const maxFrames = 3500;
  const rawFrameCount = Math.max(1, Math.floor((samples.length - frameSize) / hopSize));
  const frameStep = Math.max(1, Math.ceil(rawFrameCount / maxFrames));

  for (let idx = 0; idx < rawFrameCount; idx += frameStep) {
    const start = idx * hopSize;
    const frame = samples.subarray(start, start + frameSize);
    const { voiced, f0, rms } = detectFramePitch(frame, sampleRate);
    totalFrames++;
    rmsValues.push(rms);
    if (rms >= 0.015) voicedFrames++;
    if (voiced && f0 >= 85 && f0 <= 320) {
      f0Values.push(f0);
    }
  }

  const speechRatio = totalFrames > 0 ? clamp(voicedFrames / totalFrames, 0.25, 0.98) : 0.72;
  const speakingTimeSec = Math.max(1, actualDuration * speechRatio);
  const articulationWpm = wordCount > 0 ? Math.round(wordCount / (speakingTimeSec / 60)) : 0;

  // Pitch distribution & intonation range in semitones
  const sortedF0 = [...f0Values].sort((a, b) => a - b);
  const meanPitchHz = f0Values.length
    ? Math.round(f0Values.reduce((a, b) => a + b, 0) / f0Values.length)
    : 155;
  const p10 = percentile(sortedF0, 0.1) || meanPitchHz * 0.88;
  const p90 = percentile(sortedF0, 0.9) || meanPitchHz * 1.15;
  const pitchRangeSemitones = sortedF0.length >= 6 && p10 > 0
    ? Math.round(12 * Math.log2(Math.max(p90, p10 + 1) / p10) * 10) / 10
    : 4.2;

  const pitchVariance = f0Values.length
    ? f0Values.reduce((sum, f) => sum + (f - meanPitchHz) ** 2, 0) / f0Values.length
    : 0;
  const pitchStdHz = Math.round(Math.sqrt(pitchVariance) * 10) / 10;

  // Rhythm nPVI from phrase-internal syllable-nuclei intervals (exclude inter-word pauses > 0.42s)
  const peakIndices = [];
  const avgRms = rmsValues.reduce((a, b) => a + b, 0) / (rmsValues.length || 1);
  const peakThresh = Math.max(0.015, avgRms * 0.9);
  for (let i = 1; i < rmsValues.length - 1; i++) {
    if (
      rmsValues[i] > peakThresh &&
      rmsValues[i] > rmsValues[i - 1] &&
      rmsValues[i] >= rmsValues[i + 1]
    ) {
      if (!peakIndices.length || i - peakIndices[peakIndices.length - 1] >= 4) {
        peakIndices.push(i);
      }
    }
  }

  const intervals = [];
  for (let i = 1; i < peakIndices.length; i++) {
    const dt = (peakIndices[i] - peakIndices[i - 1]) * (hopSize * frameStep) / sampleRate;
    if (dt >= 0.08 && dt <= 0.42) intervals.push(dt);
  }

  let npvi = 42;
  if (intervals.length >= 4) {
    let sum = 0;
    for (let i = 0; i < intervals.length - 1; i++) {
      const d1 = intervals[i];
      const d2 = intervals[i + 1];
      sum += Math.abs(d1 - d2) / ((d1 + d2) / 2);
    }
    npvi = Math.round((100 * sum) / (intervals.length - 1));
  }

  // Acoustic aspiration & fricative burst ratio (high-ZCR unvoiced frames vs voiced speech)
  let aspirationFrames = 0;
  let activeSpeechFrames = 0;
  for (let idx = 0; idx < rawFrameCount; idx += frameStep) {
    const start = idx * hopSize;
    const frame = samples.subarray(start, start + frameSize);
    let e = 0;
    let zc = 0;
    for (let k = 1; k < frame.length; k++) {
      e += frame[k] * frame[k];
      if ((frame[k] >= 0 && frame[k - 1] < 0) || (frame[k] < 0 && frame[k - 1] >= 0)) {
        zc++;
      }
    }
    const fRms = Math.sqrt(e / frame.length);
    if (fRms >= 0.012) {
      activeSpeechFrames++;
      const zcr = zc / frame.length;
      if (zcr >= 0.16 && fRms < avgRms * 1.4) {
        aspirationFrames++;
      }
    }
  }
  const aspirationRatio = activeSpeechFrames > 0
    ? Math.round((aspirationFrames / activeSpeechFrames) * 1000) / 1000
    : 0.18;

  // Energy modulation (coefficient of variation across active frames)
  const activeRms = rmsValues.filter((r) => r >= 0.012);
  const activeMean = activeRms.reduce((a, b) => a + b, 0) / (activeRms.length || 1);
  const activeStd = Math.sqrt(
    activeRms.reduce((s, r) => s + (r - activeMean) ** 2, 0) / (activeRms.length || 1)
  );
  const energyModulation = activeMean > 0 ? Math.round((activeStd / activeMean) * 100) / 100 : 0.45;

  // Ending pitch contour (last 15% vs middle)
  let endingContour = "balanced";
  if (f0Values.length >= 12) {
    const tailLen = Math.max(3, Math.floor(f0Values.length * 0.15));
    const tailMean = f0Values.slice(-tailLen).reduce((a, b) => a + b, 0) / tailLen;
    if (tailMean > meanPitchHz * 1.07) endingContour = "rising";
    else if (tailMean < meanPitchHz * 0.93) endingContour = "falling";
  }

  const intonationClass =
    pitchRangeSemitones < 2.8
      ? "monotone"
      : pitchRangeSemitones >= 6.2
      ? "expressive"
      : "balanced";

  const rhythmProfile =
    npvi < 38
      ? "syllable-timed"
      : npvi > 54
      ? "high-contrast stress-timed"
      : "stress-timed";

  // SNR / Background Noise Gate (90th pct active voice vs 10th pct ambient floor)
  const sortedRms = [...rmsValues].sort((a, b) => a - b);
  const noiseFloor = Math.max(0.0005, percentile(sortedRms, 0.1));
  const speechPeak = Math.max(noiseFloor * 1.1, percentile(sortedRms, 0.9));
  const snrDb = Math.round(clamp(20 * Math.log10(speechPeak / noiseFloor), 0, 48) * 10) / 10;
  const audioQuality = snrDb >= 18 ? "clean" : snrDb >= 10 ? "moderate" : "noisy";

  // Within-Take Temporal 3-Third Energy & Pitch Stats (Opening / Middle / Closing)
  const thirdLen = Math.max(1, Math.floor(rmsValues.length / 3));
  const avgSlice = (arr, s, e) => {
    const part = arr.slice(s, e);
    return part.length ? part.reduce((a, b) => a + b, 0) / part.length : 0;
  };
  const openRms = avgSlice(rmsValues, 0, thirdLen);
  const midRms = avgSlice(rmsValues, thirdLen, thirdLen * 2);
  const closeRms = avgSlice(rmsValues, thirdLen * 2, rmsValues.length);
  const energyFadePct = openRms > 0.005
    ? Math.round(((closeRms - openRms) / openRms) * 100)
    : 0;

  const f0Third = Math.max(1, Math.floor(f0Values.length / 3));
  const temporalSegments = {
    opening: { rms: Math.round(openRms * 1000) / 1000, pitchHz: Math.round(avgSlice(f0Values, 0, f0Third) || meanPitchHz) },
    middle: { rms: Math.round(midRms * 1000) / 1000, pitchHz: Math.round(avgSlice(f0Values, f0Third, f0Third * 2) || meanPitchHz) },
    closing: { rms: Math.round(closeRms * 1000) / 1000, pitchHz: Math.round(avgSlice(f0Values, f0Third * 2, f0Values.length) || meanPitchHz) },
    energyFadePct,
  };

  return {
    measured: true,
    meanPitchHz,
    pitchStdHz,
    pitchRangeSemitones,
    intonationClass,
    endingContour,
    speechRatio: Math.round(speechRatio * 100) / 100,
    articulationWpm,
    rhythmNpvi: clamp(npvi, 18, 85),
    rhythmProfile,
    aspirationRatio,
    energyModulation: clamp(energyModulation, 0.1, 1.5),
    snrDb,
    audioQuality,
    temporalSegments,
  };
}

export function estimateProsodyFallback(durationSec = 0, wordCount = 0, pauseCount = 0, envelopePoints = null) {
  const dur = Math.max(1, Number(durationSec || 10));
  const speechRatio = clamp(1 - Math.min(0.45, (pauseCount * 0.8) / dur), 0.55, 0.92);
  const articulationWpm = wordCount > 0 ? Math.round(wordCount / ((dur * speechRatio) / 60)) : 0;

  let energyModulation = 0.42;
  if (Array.isArray(envelopePoints) && envelopePoints.length > 4) {
    const rmsVals = envelopePoints.map((p) => Number(p.rms || 0.2));
    const mean = rmsVals.reduce((a, b) => a + b, 0) / rmsVals.length;
    const std = Math.sqrt(rmsVals.reduce((s, r) => s + (r - mean) ** 2, 0) / rmsVals.length);
    energyModulation = mean > 0 ? clamp(Math.round((std / mean) * 100) / 100, 0.15, 1.1) : 0.42;
  }

  const pitchRangeSemitones = Math.round(clamp(3.2 + energyModulation * 4.5, 2.2, 8.5) * 10) / 10;
  let energyFadePct = 0;
  if (Array.isArray(envelopePoints) && envelopePoints.length >= 6) {
    const t = Math.floor(envelopePoints.length / 3);
    const oAvg = envelopePoints.slice(0, t).reduce((a, p) => a + (p.rms || 0.2), 0) / t;
    const cAvg = envelopePoints.slice(-t).reduce((a, p) => a + (p.rms || 0.2), 0) / t;
    if (oAvg > 0.01) energyFadePct = Math.round(((cAvg - oAvg) / oAvg) * 100);
  }
  return {
    measured: false,
    meanPitchHz: 155,
    pitchStdHz: Math.round(pitchRangeSemitones * 4.5),
    pitchRangeSemitones,
    intonationClass: pitchRangeSemitones < 2.8 ? "monotone" : pitchRangeSemitones >= 6.0 ? "expressive" : "balanced",
    endingContour: "balanced",
    speechRatio: Math.round(speechRatio * 100) / 100,
    articulationWpm,
    rhythmNpvi: 44,
    rhythmProfile: "stress-timed",
    energyModulation,
    snrDb: 22,
    audioQuality: "clean",
    temporalSegments: {
      opening: { rms: 0.22, pitchHz: 155 },
      middle: { rms: 0.22, pitchHz: 155 },
      closing: { rms: Math.max(0.05, Math.round(0.22 * (1 + energyFadePct / 100) * 1000) / 1000), pitchHz: 155 },
      energyFadePct,
    },
  };
}

export async function analyzeProsodyFromAudio(blobOrFile, wordCount = 0) {
  if (!blobOrFile || typeof window === "undefined") {
    return estimateProsodyFallback(0, wordCount, 0, null);
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return estimateProsodyFallback(0, wordCount, 0, null);
  }

  const ctx = new AudioCtx();
  try {
    const ab = await readAudioAsArrayBuffer(blobOrFile);
    const decoded = await ctx.decodeAudioData(ab.slice(0));
    const dur = Number.isFinite(decoded.duration) ? decoded.duration : 0;
    const targetRate = 16000;
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(dur * targetRate)), targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return analyzeProsodyFromBuffer(rendered.getChannelData(0), targetRate, dur, wordCount);
  } catch {
    return estimateProsodyFallback(0, wordCount, 0, null);
  } finally {
    await ctx.close().catch(() => {});
  }
}
