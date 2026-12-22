import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

let loadedKey = "";
let transcriberPromise = null;
let webgpuSupportCache = null;

async function canUseWebGPU() {
  if (webgpuSupportCache !== null) return webgpuSupportCache;
  try {
    if (typeof navigator !== "undefined" && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      webgpuSupportCache = Boolean(adapter);
      return webgpuSupportCache;
    }
  } catch {
    // WebGPU unavailable in worker context
  }
  webgpuSupportCache = false;
  return false;
}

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
          device,
          progress: Math.round(info.progress),
          file: info.file || "",
        });
      } else if (info.status === "initiate") {
        onProgress({
          stage: "downloading",
          device,
          progress: 0,
          file: info.file || "",
        });
      } else if (info.status === "ready") {
        onProgress({
          stage: "ready",
          device,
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
    const requestedDevice = cfg.device || "wasm";
    const resolvedDevice = requestedDevice === "webgpu" && (await canUseWebGPU()) ? "webgpu" : "wasm";
    const resolvedDtype = resolvedDevice === "webgpu" ? (cfg.dtype || "fp32") : "q8";

    postProgress({
      stage: "loading",
      modelName: cfg.shortName,
      device: resolvedDevice,
      reason: cfg.reason,
      progress: 0,
    });

    const transcriber = await getTranscriber(cfg.id, resolvedDevice, resolvedDtype, postProgress);

    postProgress({
      stage: "transcribing",
      modelName: cfg.shortName,
      device: resolvedDevice,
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

    return { output, cfg: { ...cfg, device: resolvedDevice, dtype: resolvedDtype } };
  };

  try {
    let result;
    try {
      result = await runModel(config);
    } catch (primaryErr) {
      // Step 1 fallback: If WebGPU failed on this GPU/driver, retry the SAME model on CPU Wasm SIMD
      if (config?.device === "webgpu") {
        webgpuSupportCache = false;
        postProgress({
          stage: "fallback",
          modelName: config.shortName,
          device: "wasm",
          reason: `WebGPU unavailable — switching ${config.shortName} to Wasm`,
          progress: 0,
        });
        try {
          result = await runModel({ ...config, device: "wasm", dtype: "q8" });
        } catch (sameModelWasmErr) {
          if (fallbackConfig && config.id !== fallbackConfig.id) {
            postProgress({
              stage: "fallback",
              modelName: fallbackConfig.shortName,
              device: "wasm",
              reason: `Fallback to ${fallbackConfig.shortName} after ${config.shortName} error`,
              progress: 0,
            });
            result = await runModel({ ...fallbackConfig, device: "wasm", dtype: "q8" });
          } else {
            throw sameModelWasmErr;
          }
        }
      } else if (fallbackConfig && config.id !== fallbackConfig.id) {
        // Step 2 fallback: drop to lightweight tiny model on Wasm
        postProgress({
          stage: "fallback",
          modelName: fallbackConfig.shortName,
          device: "wasm",
          reason: `Fallback to ${fallbackConfig.shortName} after ${config.shortName} error`,
          progress: 0,
        });
        result = await runModel({ ...fallbackConfig, device: "wasm", dtype: "q8" });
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
