import { transcribeInBrowser } from "../utils/wasmWhisper";

const baseURL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export const uploadAudio = async (audio, metadata = {}) => {
  const { onProgress, modelPreference = "auto", ...restMeta } = metadata || {};

  // Primary path: Run Whisper (WebGPU or Wasm) locally inside browser Web Worker
  try {
    const wasmResult = await transcribeInBrowser(audio, {
      modelPreference,
      onProgress,
    });
    return wasmResult;
  } catch (wasmErr) {
    console.warn("Browser Wasm transcription failed:", wasmErr);
    if (!baseURL) {
      throw wasmErr;
    }
  }

  // Optional fallback if VITE_API_URL backend is explicitly configured (zero-dep native fetch)
  const formData = new FormData();
  if (audio instanceof File) {
    formData.append("audio", audio);
  } else {
    formData.append("audio", audio, "recording.webm");
  }

  Object.entries(restMeta).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      formData.append(key, String(value));
    }
  });

  const res = await fetch(`${baseURL}/speech/upload`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    throw new Error(`Upload fallback failed (${res.status})`);
  }

  return res.json();
};
