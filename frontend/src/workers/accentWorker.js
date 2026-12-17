import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

const ACOUSTIC_MODEL_ID = "Xenova/wav2vec2-base-960h";
let acousticPipelinePromise = null;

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

self.onmessage = async (event) => {
  const { id, type, audioFloat32 } = event.data || {};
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

    self.postMessage({
      id,
      type: "result",
      acousticTranscript: parts.join(" ").trim(),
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
