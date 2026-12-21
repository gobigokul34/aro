import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

let loadedKey = "";
let transcriberPromise = null;

async function getTranscriber(modelId, device, dtype, onProgress) {
  const key = `${modelId}::${device}::${dtype}`;
  if (transcriberPromise && loadedKey === key) {
    return transcriberPromise;
  }

  loadedKey = key;
  transcriberPromise = pipeline("automatic-speech-recognition", modelId, {
    device,
    dtype,
    progress_callback: (info) => {
      if (!onProgress) return;
      if (info.status === "progress" && typeof info.progress === "number") {
        onProgress({
          stage: "downloading",
          progress: Math.round(info.progress),
          file: info.file || "",
        });
      } else if (info.status === "initiate") {
        onProgress({
          stage: "downloading",
          progress: 0,
          file: info.file || "",
        });
      } else if (info.status === "ready") {
        onProgress({
          stage: "ready",
          progress: 100,
        });
      }
    },
  }).catch((err) => {
    transcriberPromise = null;
    loadedKey = "";
    throw err;
  });

  return transcriberPromise;
}

self.onmessage = async (event) => {
  const { id, type, audioFloat32, config, fallbackConfig } = event.data || {};
  if (type !== "transcribe") return;

  const postProgress = (payload) => {
    self.postMessage({ id, type: "progress", ...payload });
  };

  const runModel = async (cfg) => {
    postProgress({
      stage: "loading",
      modelName: cfg.shortName,
      reason: cfg.reason,
      progress: 0,
    });

    const transcriber = await getTranscriber(cfg.id, cfg.device, cfg.dtype, postProgress);

    postProgress({
      stage: "transcribing",
      modelName: cfg.shortName,
      progress: 100,
    });

    let output;
    try {
      output = await transcriber(audioFloat32, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: "word",
      });
    } catch {
      output = await transcriber(audioFloat32, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });
    }

    return { output, cfg };
  };

  try {
    let result;
    try {
      result = await runModel(config);
    } catch (primaryErr) {
      if (fallbackConfig && config.id !== fallbackConfig.id) {
        postProgress({
          stage: "fallback",
          modelName: fallbackConfig.shortName,
          reason: `Fallback to ${fallbackConfig.shortName} after ${config.shortName} error`,
          progress: 0,
        });
        result = await runModel(fallbackConfig);
      } else {
        throw primaryErr;
      }
    }

    const transcript = (result.output?.text || "").trim();
    const chunks = Array.isArray(result.output?.chunks) ? result.output.chunks : [];

    self.postMessage({
      id,
      type: "result",
      transcript,
      chunks,
      language: "en",
      modelUsed: result.cfg.shortName,
      deviceUsed: result.cfg.device,
      reason: result.cfg.reason,
    });
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err?.message || String(err),
    });
  }
};
