export const WHISPER_MODELS = {
  tiny: {
    id: "onnx-community/whisper-tiny.en",
    shortName: "whisper-tiny.en",
    approxSizeMb: 40,
  },
  base: {
    id: "onnx-community/whisper-base.en",
    shortName: "whisper-base.en",
    approxSizeMb: 75,
  },
};

export async function detectDeviceCapabilities() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const cores = typeof navigator !== "undefined" ? Number(navigator.hardwareConcurrency || 4) : 4;
  const memoryGb = typeof navigator !== "undefined" && navigator.deviceMemory
    ? Number(navigator.deviceMemory)
    : null;

  const conn = typeof navigator !== "undefined" ? navigator.connection || navigator.mozConnection || navigator.webkitConnection : null;
  const saveData = Boolean(conn?.saveData);
  const effectiveType = conn?.effectiveType || "4g";
  const slowNetwork = effectiveType === "slow-2g" || effectiveType === "2g" || effectiveType === "3g";

  let hasWebGPU = false;
  if (typeof navigator !== "undefined" && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      hasWebGPU = Boolean(adapter);
    } catch {
      hasWebGPU = false;
    }
  }

  return {
    isMobile,
    cores,
    memoryGb,
    saveData,
    effectiveType,
    slowNetwork,
    hasWebGPU,
  };
}

export async function selectWhisperConfig(preference = "auto") {
  const caps = await detectDeviceCapabilities();

  if (preference === "tiny") {
    return {
      tier: "tiny",
      ...WHISPER_MODELS.tiny,
      device: caps.hasWebGPU ? "webgpu" : "wasm",
      dtype: caps.hasWebGPU ? "fp32" : "q8",
      reason: caps.hasWebGPU ? "Manual Fast mode (WebGPU)" : "Manual Fast mode (Wasm)",
      caps,
    };
  }

  if (preference === "base") {
    return {
      tier: "base",
      ...WHISPER_MODELS.base,
      device: caps.hasWebGPU ? "webgpu" : "wasm",
      dtype: caps.hasWebGPU ? "fp32" : "q8",
      reason: caps.hasWebGPU ? "Manual Accurate mode (WebGPU)" : "Manual Accurate mode (Wasm)",
      caps,
    };
  }

  // Auto mode: pick tiny on constrained mobile/network/RAM, base on capable desktop or WebGPU
  if (caps.saveData || caps.slowNetwork) {
    return {
      tier: "tiny",
      ...WHISPER_MODELS.tiny,
      device: "wasm",
      dtype: "q8",
      reason: `Auto: ${caps.saveData ? "Data Saver active" : `${caps.effectiveType} network`} -> lightweight model`,
      caps,
    };
  }

  if (caps.isMobile) {
    return {
      tier: "tiny",
      ...WHISPER_MODELS.tiny,
      device: "wasm",
      dtype: "q8",
      reason: "Auto: Mobile device -> fast tiny model",
      caps,
    };
  }

  const lowMemory = caps.memoryGb !== null && caps.memoryGb <= 4;
  const lowCores = caps.cores <= 4;

  if ((lowMemory || lowCores) && !caps.hasWebGPU) {
    return {
      tier: "tiny",
      ...WHISPER_MODELS.tiny,
      device: "wasm",
      dtype: "q8",
      reason: `Auto: ${caps.cores} cores${caps.memoryGb ? `, ${caps.memoryGb}GB RAM` : ""} -> fast tiny model`,
      caps,
    };
  }

  return {
    tier: "base",
    ...WHISPER_MODELS.base,
    device: caps.hasWebGPU ? "webgpu" : "wasm",
    dtype: caps.hasWebGPU ? "fp32" : "q8",
    reason: caps.hasWebGPU
      ? "Auto: WebGPU available -> high-accuracy base model"
      : `Auto: Desktop (${caps.cores} cores) -> base model`,
    caps,
  };
}
