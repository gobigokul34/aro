import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

const ACOUSTIC_MODEL_ID = "Xenova/wav2vec2-base-960h";
let acousticPipelinePromise = null;
let loadedClassifierId = "";
let classifierPipelinePromise = null;

async function getAcousticPipeline(onProgress) {
  if (acousticPipelinePromise) return acousticPipelinePromise;

  acousticPipelinePromise = pipeline("automatic-speech-recognition", ACOUSTIC_MODEL_ID, {
    device: "wasm",
    dtype: "q8",
    progress_callback: (info) => {
      if (!onProgress) return;
      if (info.status === "progress" && typeof info.progress === "number") {
        onProgress({
          stage: "downloading",
          progress: Math.round(info.progress),
          modelName: "wav2vec2-base-960h",
        });
      } else if (info.status === "initiate") {
        onProgress({
          stage: "downloading",
          progress: 0,
          modelName: "wav2vec2-base-960h",
        });
      }
    },
  }).catch((err) => {
    acousticPipelinePromise = null;
    throw err;
  });

  return acousticPipelinePromise;
}

async function getAccentClassifierPipeline(modelId, onProgress) {
  if (classifierPipelinePromise && loadedClassifierId === modelId) {
    return classifierPipelinePromise;
  }
  loadedClassifierId = modelId;
  classifierPipelinePromise = pipeline("audio-classification", modelId, {
    device: "wasm",
    dtype: "q8",
    progress_callback: (info) => {
      if (!onProgress) return;
      if (info.status === "progress" && typeof info.progress === "number") {
        onProgress({
          stage: "downloading",
          progress: Math.round(info.progress),
          modelName: modelId.split("/").pop() || "accent-classifier",
        });
      }
    },
  }).catch((err) => {
    classifierPipelinePromise = null;
    loadedClassifierId = "";
    throw err;
  });
  return classifierPipelinePromise;
}

async function runChunkedAccentClassification(audioFloat32, modelId, postProgress) {
  const classifier = await getAccentClassifierPipeline(modelId, postProgress);
  postProgress({ stage: "classifying", progress: 100, modelName: modelId.split("/").pop() });

  const sampleRate = 16000;
  const sliceSamples = sampleRate * 6; // 6-second active speech windows
  const totals = new Map();
  let chunkCount = 0;

  for (let offset = 0; offset < audioFloat32.length && chunkCount < 6; offset += sliceSamples) {
    const slice = audioFloat32.subarray(offset, Math.min(audioFloat32.length, offset + sliceSamples));
    if (slice.length < sampleRate * 1.2) continue;

    // Skip silent windows
    let energy = 0;
    for (let i = 0; i < slice.length; i += 8) energy += slice[i] * slice[i];
    if (Math.sqrt(energy / (slice.length / 8)) < 0.01) continue;

    const preds = await classifier(slice, { top_k: 8 });
    if (Array.isArray(preds)) {
      preds.forEach((p) => {
        totals.set(p.label, (totals.get(p.label) || 0) + Number(p.score || 0));
      });
      chunkCount++;
    }
  }

  if (chunkCount === 0) return [];
  return Array.from(totals.entries())
    .map(([label, sum]) => ({ label, score: sum / chunkCount }))
    .sort((a, b) => b.score - a.score);
}

self.onmessage = async (event) => {
  const { id, type, audioFloat32, accentModelId = "" } = event.data || {};
  if (type !== "accent_scan") return;

  const postProgress = (payload) => {
    self.postMessage({ id, type: "progress", ...payload });
  };

  try {
    postProgress({ stage: "loading", progress: 0, modelName: "wav2vec2-base-960h" });
    const recognizer = await getAcousticPipeline(postProgress);

    postProgress({ stage: "scanning", progress: 100, modelName: "wav2vec2-base-960h" });

    // Chunk long audio safely in 20-second slices to avoid Wasm heap exhaustion
    const sampleRate = 16000;
    const chunkSamples = sampleRate * 20;
    const parts = [];

    for (let offset = 0; offset < audioFloat32.length; offset += chunkSamples) {
      const slice = audioFloat32.subarray(offset, Math.min(audioFloat32.length, offset + chunkSamples));
      if (slice.length < sampleRate * 0.4) continue;
      const out = await recognizer(slice);
      if (out?.text) parts.push(out.text.trim());
    }

    let onnxAccentPredictions = [];
    if (accentModelId && accentModelId.trim()) {
      try {
        onnxAccentPredictions = await runChunkedAccentClassification(
          audioFloat32,
          accentModelId.trim(),
          postProgress
        );
      } catch (clsErr) {
        console.warn("Optional ONNX accent classifier skipped:", clsErr?.message || clsErr);
      }
    }

    self.postMessage({
      id,
      type: "result",
      acousticTranscript: parts.join(" ").trim(),
      onnxAccentPredictions,
      modelUsed: ACOUSTIC_MODEL_ID,
    });
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err?.message || String(err),
    });
  }
};
