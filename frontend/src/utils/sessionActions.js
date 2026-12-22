import { formatDuration } from "./analytics";
import { buildReport } from "./report";
import { extractAmplitudeEnvelope } from "./amplitudeEnvelope";
import { analyzeProsodyFromAudio } from "./prosodyAnalyzer";
import { buildTier1AccentProfile } from "./phonemeG2P";
import { runDeepWasmAccentScan } from "./accentAnalyzer";
import { lintSpokenGrammar } from "./grammarWasm";
import { getAudioBlob } from "./audioStore";
import {
  extractSpeechFeatures,
  predictWithTeacherModel,
  generateStudentProgressRemark,
} from "./teacherCalibrator";
import { saveSession, updateSessionTranscriptInCloud } from "./roomStore";
import { transcribeInBrowser } from "./wasmWhisper";

export function downloadFile(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function reportText(report, transcript) {
  return `ORA / SPEECH LISTENING MAP\n\nLANGUAGE: ${report.language}\nTIME: ${formatDuration(report.duration || 0)}\nWORDS: ${report.words}\nPACE: ${report.wpm || "—"} WPM\nFILLER WORDS: ${report.fillers}\nPAUSES: ${report.pauseCount}\nAVERAGE PHRASE: ${report.wordsPerPhrase || "—"} WORDS\nPEAK DYNAMICS: ${report.peakDb || "—"}\nRMS ENERGY: ${report.rmsDb || "—"}\nDYNAMIC RANGE: ${report.dynamicRangeDb || "—"}\n\nNEXT FOCUS — ${report.focus.title.toUpperCase()}\n${report.focus.detail}\nCue: ${report.focus.cue}\n\nTRANSCRIPT\n${transcript}`;
}

export function formatRelativeDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);

  if (diffMins < 2) return "JUST NOW";
  if (diffMins < 60) return `${diffMins}M AGO`;
  if (diffHours < 24 && date.toDateString() === now.toDateString()) {
    return `TODAY AT ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `YESTERDAY AT ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }).toUpperCase();
}

export function isUsableAudioBlob(val) {
  return Boolean(
    val &&
    (val instanceof Blob || typeof val.arrayBuffer === "function") &&
    (typeof val.size !== "number" || val.size > 0)
  );
}

export async function retranscribeSessionWithOwnerWhisper(session, teacherModel = null, onStatus = null) {
  if (!session) throw new Error("No session selected.");

  onStatus?.("Fetching speaker audio...");
  let audioBlob = isUsableAudioBlob(session.audio) ? session.audio : null;
  if (!audioBlob && session.audioKey) {
    const stored = await getAudioBlob(session.audioKey).catch(() => null);
    if (isUsableAudioBlob(stored)) audioBlob = stored;
  }
  if (!audioBlob && session.audioUrl) {
    const res = await fetch(session.audioUrl);
    if (!res.ok) throw new Error("Could not download audio from room storage.");
    const fetched = await res.blob();
    if (isUsableAudioBlob(fetched)) audioBlob = fetched;
  }
  if (!audioBlob) {
    throw new Error("No playable audio found for this take.");
  }

  const wasmResult = await transcribeInBrowser(audioBlob, {
    onProgress: (p) => {
      const tag = p?.device === "webgpu" ? "WebGPU" : "Wasm";
      if (p?.stage === "downloading" || p?.stage === "loading") {
        onStatus?.(`Loading ${p.modelName || "Whisper"} (${tag} ${p.progress || 0}%)`);
      } else if (p?.stage === "transcribing") {
        onStatus?.(`Transcribing with ${p.modelName || "Whisper"} (${tag})...`);
      } else if (p?.stage === "decoding") {
        onStatus?.("Decoding audio...");
      }
    },
  });

  const cleanTranscript = (wasmResult.transcript || "").trim();
  const hadTranscript = Boolean(session.transcript && session.transcript.trim());

  // If the take already had frozen student stats, ONLY update the transcript so numbers stay consistent.
  if (hadTranscript && session.report?.words > 0) {
    return updateSessionTranscriptInCloud(session.id, {
      transcript: cleanTranscript || session.transcript,
      language: wasmResult.language || session.language || "en",
    });
  }

  // Missing transcript fallback (weak phone uploaded audio-only): compute initial snapshot once
  const finalDuration = Number(session.duration) > 0 ? Number(session.duration) : (wasmResult.duration || 15);
  const rawWords = cleanTranscript ? cleanTranscript.split(/\s+/).filter(Boolean).length : 0;
  const [envelope, prosody] = await Promise.all([
    extractAmplitudeEnvelope(audioBlob, 70).catch(() => null),
    analyzeProsodyFromAudio(audioBlob, rawWords).catch(() => null),
  ]);
  const wordTimestamps = wasmResult.wordTimestamps || [];
  const accentAnalysis = buildTier1AccentProfile(cleanTranscript, prosody, wordTimestamps);
  const wasmGrammarLints = await lintSpokenGrammar(
    cleanTranscript,
    accentAnalysis.detectedAccent?.primary || "international"
  ).catch(() => null);

  const rep = buildReport({
    transcript: cleanTranscript,
    duration: finalDuration,
    language: wasmResult.language || "en",
    pauseCount: session.pauseCount || wasmResult.pauseCountFromChunks || 0,
    envelope,
    prosody,
    accentAnalysis,
    wasmGrammarLints,
    topic: session.topic || session.name || "",
  });
  rep.focus.title = (session.topic || session.name || "Speech Practice").toUpperCase();
  rep.accentAnalysis = accentAnalysis;
  rep.wordTimestamps = wordTimestamps;

  const tempSession = {
    ...session,
    transcript: cleanTranscript,
    duration: finalDuration,
    prosody,
    accentAnalysis,
    wordTimestamps,
    report: rep,
  };
  const features = extractSpeechFeatures(tempSession);
  const aiEvaluation = predictWithTeacherModel({ ...tempSession, features }, rep.evaluation, teacherModel);
  rep.evaluation = aiEvaluation;
  const aiRemark = generateStudentProgressRemark(session.userName || "Student", [tempSession]);

  return updateSessionTranscriptInCloud(session.id, {
    transcript: cleanTranscript,
    language: wasmResult.language || "en",
    duration: finalDuration,
    words: rep.words,
    wpm: rep.wpm,
    fillers: rep.fillers,
    pauseCount: rep.pauseCount,
    features,
    report: rep,
    aiEvaluation,
    aiRemark,
  });
}

export async function updateSessionAccentScoring(session, { accentOverride = null, scoringMode = "native-fair", targetAccentId = null } = {}) {
  if (!session) return null;
  const prosody = session.prosody || session.report?.prosody || null;
  const wordTimestamps = session.wordTimestamps || session.report?.wordTimestamps || [];
  const baseAccent = session.accentAnalysis || buildTier1AccentProfile(session.transcript || "", prosody, wordTimestamps);
  const nextAccentAnalysis = {
    ...baseAccent,
    scoringMode,
    targetAccentId,
  };
  const activeAccentId = accentOverride || nextAccentAnalysis.detectedAccent?.primary || "international";
  const wasmGrammarLints = await lintSpokenGrammar(session.transcript || "", activeAccentId).catch(() => null);

  const rebuilt = buildReport({
    transcript: session.transcript || "",
    duration: session.duration || session.report?.duration || 0,
    language: session.language || "en",
    pauseCount: session.pauseCount || session.report?.pauseCount || 0,
    envelope: session.report?.envelopePoints || null,
    prosody,
    accentAnalysis: nextAccentAnalysis,
    wasmGrammarLints,
    topic: session.topic || session.name || "",
    accentOverride,
    scoringMode,
    targetAccentId,
  });
  rebuilt.focus.title = (session.report?.focus?.title || session.topic || session.name || "Take").toUpperCase();
  rebuilt.accentAnalysis = nextAccentAnalysis;
  rebuilt.wordTimestamps = wordTimestamps;

  const updatedSession = {
    ...session,
    accentOverride,
    scoringMode,
    targetAccentId,
    wordTimestamps,
    accentAnalysis: nextAccentAnalysis,
    aiEvaluation: rebuilt.evaluation,
    report: rebuilt,
  };

  saveSession(updatedSession);
  if (session.roomCode) {
    await updateSessionTranscriptInCloud(session.id, {
      transcript: session.transcript || "",
      language: session.language || "en",
      aiEvaluation: rebuilt.evaluation,
      report: rebuilt,
    });
  }
  return updatedSession;
}

export async function runDeepAccentScanForSession(session, onProgress = null) {
  if (!session) throw new Error("No take selected.");
  let audioBlob = isUsableAudioBlob(session.audio) ? session.audio : null;
  if (!audioBlob && session.audioKey) {
    const stored = await getAudioBlob(session.audioKey).catch(() => null);
    if (isUsableAudioBlob(stored)) audioBlob = stored;
  }
  if (!audioBlob && session.audioUrl) {
    const res = await fetch(session.audioUrl);
    if (!res.ok) throw new Error("Could not load audio for accent scan.");
    const fetched = await res.blob();
    if (isUsableAudioBlob(fetched)) audioBlob = fetched;
  }
  if (!audioBlob) throw new Error("No playable audio available to run Deep Wasm Accent Scan.");

  const wordTimestamps = session.wordTimestamps || session.report?.wordTimestamps || [];
  const prosody = session.prosody || session.report?.prosody || await analyzeProsodyFromAudio(audioBlob, session.words || session.report?.words || 0);
  const accentAnalysis = await runDeepWasmAccentScan(audioBlob, session.transcript || "", prosody, onProgress, wordTimestamps);
  accentAnalysis.scoringMode = session.scoringMode || "native-fair";
  accentAnalysis.targetAccentId = session.targetAccentId || null;

  const activeAccentId = session.accentOverride || accentAnalysis.detectedAccent?.primary || "international";
  const wasmGrammarLints = await lintSpokenGrammar(session.transcript || "", activeAccentId).catch(() => null);

  const updatedReport = buildReport({
    transcript: session.transcript || "",
    duration: session.duration || session.report?.duration || 0,
    language: session.language || "en",
    pauseCount: session.pauseCount || session.report?.pauseCount || 0,
    envelope: session.report?.envelopePoints || null,
    prosody,
    accentAnalysis,
    wasmGrammarLints,
    topic: session.topic || session.name || "",
    accentOverride: session.accentOverride || null,
    scoringMode: session.scoringMode || "native-fair",
    targetAccentId: session.targetAccentId || null,
  });
  updatedReport.focus.title = (session.report?.focus?.title || session.topic || session.name || "Take").toUpperCase();
  updatedReport.accentAnalysis = accentAnalysis;
  updatedReport.wordTimestamps = wordTimestamps;

  const updatedSession = {
    ...session,
    prosody,
    wordTimestamps,
    accentAnalysis,
    aiEvaluation: updatedReport.evaluation,
    report: updatedReport,
  };

  saveSession(updatedSession);
  if (session.roomCode) {
    await updateSessionTranscriptInCloud(session.id, {
      transcript: session.transcript || "",
      language: session.language || "en",
      aiEvaluation: updatedReport.evaluation,
      report: updatedReport,
    });
  }
  return updatedSession;
}
