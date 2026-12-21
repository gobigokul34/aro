import { useEffect, useRef, useState } from "react";
import { uploadAudio } from "../api/audioApi";

function readAudioDuration(url) {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => resolve(0);
  });
}

export default function useRecorder({ metadata = {}, onComplete } = {}) {
  const [recording, setRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [pauseCount, setPauseCount] = useState(0);
  const [audioURL, setAudioURL] = useState(null);
  const [transcript, setTranscript] = useState("");
  const [language, setLanguage] = useState("");
  const [duration, setDuration] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const [audioStream, setAudioStream] = useState(null);

  const mediaRecorder = useRef(null);
  const streamRef = useRef(null);
  const chunks = useRef([]);
  const startedAt = useRef(0);
  const activeUrl = useRef(null);
  const pausedAt = useRef(0);
  const totalPausedMs = useRef(0);
  const pauseCountRef = useRef(0);
  const metadataRef = useRef(metadata);
  const completeRef = useRef(onComplete);

  useEffect(() => {
    metadataRef.current = metadata;
    completeRef.current = onComplete;
  }, [metadata, onComplete]);

  useEffect(() => () => {
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const setPreviewUrl = (url) => {
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    activeUrl.current = url;
    setAudioURL(url);
  };

  const processAudio = async (audio, knownDuration = 0, pauses = 0) => {
    setIsAnalyzing(true);
    setError("");
    setTranscript("");
    setLanguage("");

    try {
      const result = await uploadAudio(audio, { ...metadataRef.current, pauseCount: pauses });
      const effectivePauses = pauses > 0 ? pauses : (Number(result.pauseCountFromChunks) || 0);
      const session = {
        transcript: result.transcript || "",
        language: result.language || "Detected automatically",
        duration: knownDuration || Number(result.duration) || 0,
        pauseCount: effectivePauses,
        wordTimestamps: Array.isArray(result.wordTimestamps) ? result.wordTimestamps : [],
      };

      setTranscript(session.transcript);
      setLanguage(session.language);
      setDuration(session.duration);
      await completeRef.current?.({ ...session, audio });
      return session;
    } catch (requestError) {
      console.error(requestError);
      if (metadataRef.current?.roomCode) {
        // Fallback for weak phones inside a Room: submit audio so Room Owner's Whisper can transcribe it
        const fallbackSession = {
          transcript: "",
          language: "en",
          duration: knownDuration || 0,
          pauseCount: pauses,
          needsOwnerTranscript: true,
        };
        setDuration(fallbackSession.duration);
        await completeRef.current?.({ ...fallbackSession, audio });
        setError("Local Wasm failed on this device, so your audio was sent to your Room Owner to transcribe.");
        return fallbackSession;
      }
      const msg = requestError?.message ? ` (${requestError.message})` : "";
      setError(`Speech analysis failed${msg}. Your audio is safe in the player below—try again or upload a shorter clip.`);
      return null;
    } finally {
      setIsAnalyzing(false);
    }
  };

  const getSupportedMimeType = () => {
    if (typeof window === "undefined" || !window.MediaRecorder?.isTypeSupported) return "";
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || "";
  };

  const startRecording = async () => {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("Microphone access requires HTTPS or http://localhost. Open this app over HTTPS/localhost, or use 'Bring a recording' to upload an audio file.");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone capture is unavailable in this browser/webview. Open the site directly in Chrome, Edge, or Safari, or use 'Bring a recording' to upload an audio file.");
      return;
    }

    try {
      setError("");
      setTranscript("");
      setLanguage("");
      setDuration(0);
      setPauseCount(0);
      pauseCountRef.current = 0;
      totalPausedMs.current = 0;
      pausedAt.current = 0;

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
      } catch (constraintErr) {
        if (constraintErr?.name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }

      streamRef.current = stream;
      setAudioStream(stream);
      const mimeType = getSupportedMimeType();
      let recorder;
      try {
        const opts = mimeType
          ? { mimeType, audioBitsPerSecond: 32000 }
          : { audioBitsPerSecond: 32000 };
        recorder = new MediaRecorder(stream, opts);
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      mediaRecorder.current = recorder;
      chunks.current = [];
      startedAt.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };

      recorder.onerror = () => {
        setError("The recording was interrupted. Please try another take.");
        setRecording(false);
        setIsPaused(false);
      };

      recorder.onstop = async () => {
        if (pausedAt.current) {
          totalPausedMs.current += Date.now() - pausedAt.current;
          pausedAt.current = 0;
        }
        const blob = new Blob(chunks.current, { type: recorder.mimeType || mimeType || "audio/webm" });
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        const recordedDuration = Math.max(1, (Date.now() - startedAt.current - totalPausedMs.current) / 1000);
        setDuration(recordedDuration);
        stream.getTracks().forEach((track) => track.stop());
        setAudioStream(null);
        await processAudio(blob, recordedDuration, pauseCountRef.current);
      };

      recorder.start(250);
      setRecording(true);
    } catch (recordingError) {
      console.error("Microphone start error:", recordingError);
      setAudioStream(null);
      const errName = recordingError?.name || "";
      if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setError("No microphone device was detected. Connect a microphone (check OS Sound input) or use 'Bring a recording' to upload audio.");
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        setError("Your microphone is busy or blocked by Windows/another app. Close other voice apps or enable OS Microphone privacy access.");
      } else if (errName === "NotAllowedError" || errName === "PermissionDeniedError" || errName === "SecurityError") {
        setError("Microphone permission is blocked. Click the site icon in your browser address bar to allow Microphone access (and avoid embedded preview panes), then try again.");
      } else {
        setError(`Could not access microphone (${recordingError?.message || errName || "unknown error"}). You can still upload an audio file.`);
      }
    }
  };

  const pauseRecording = () => {
    if (mediaRecorder.current?.state !== "recording") return;
    pausedAt.current = Date.now();
    pauseCountRef.current += 1;
    setPauseCount(pauseCountRef.current);
    mediaRecorder.current.pause();
    setIsPaused(true);
  };

  const resumeRecording = () => {
    if (mediaRecorder.current?.state !== "paused") return;
    totalPausedMs.current += Date.now() - pausedAt.current;
    pausedAt.current = 0;
    mediaRecorder.current.resume();
    setIsPaused(false);
  };

  const stopRecording = () => {
    if (!["recording", "paused"].includes(mediaRecorder.current?.state)) return;
    mediaRecorder.current.stop();
    setRecording(false);
    setIsPaused(false);
  };

  const analyzeFile = async (file) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    const fileDuration = await readAudioDuration(url);
    setDuration(fileDuration);
    setPauseCount(0);
    await processAudio(file, fileDuration, 0);
  };

  return {
    recording,
    isPaused,
    pauseCount,
    audioStream,
    audioURL,
    transcript,
    language,
    duration,
    isAnalyzing,
    error,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    analyzeFile,
  };
}
