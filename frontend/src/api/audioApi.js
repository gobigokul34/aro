import axios from "axios";
import { transcribeInBrowser } from "../utils/wasmWhisper";

const baseURL = import.meta.env.VITE_API_URL || "";

const API = baseURL ? axios.create({ baseURL }) : null;

export const uploadAudio = async (audio, metadata = {}) => {
  const { onProgress, modelPreference = "auto", ...restMeta } = metadata || {};

  // Primary path: Run Whisper Wasm locally inside browser Web Worker
  try {
    const wasmResult = await transcribeInBrowser(audio, {
      modelPreference,
      onProgress,
    });
    return wasmResult;
  } catch (wasmErr) {
    console.warn("Browser Wasm transcription failed:", wasmErr);
    if (!API) {
      throw wasmErr;
    }
  }

  // Optional fallback if VITE_API_URL backend is explicitly configured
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

  const response = await API.post("/speech/upload", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });

  return response.data;
};
