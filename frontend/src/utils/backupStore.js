import { clearAllAudioBlobs, getAudioStoreStats } from "./audioStore";
import { detectDeviceCapabilities } from "./whisperSelector";

const SESSIONS_KEY = "ora.sessions.v1";
const ROOMS_KEY = "ora.rooms.v1";
const TEACHER_MODEL_KEY = "ora.teacher-models.v1";
const SOLO_BENCHMARK_KEY = "ora.solo-benchmark.v1";
const UPDATE_EVENT = "ora-data-update";

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function formatBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (n <= 0) return "0 KB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildOraBackupPayload() {
  const sessions = readJson(SESSIONS_KEY, []);
  const rooms = readJson(ROOMS_KEY, []);
  const teacherModels = readJson(TEACHER_MODEL_KEY, {});
  const soloBenchmarks = readJson(SOLO_BENCHMARK_KEY, {});

  return {
    schema: "ora-backup-v1",
    exportedAt: new Date().toISOString(),
    counts: {
      sessions: Array.isArray(sessions) ? sessions.length : 0,
      rooms: Array.isArray(rooms) ? rooms.length : 0,
      teacherModels: Object.keys(teacherModels || {}).length,
    },
    data: {
      sessions: Array.isArray(sessions) ? sessions : [],
      rooms: Array.isArray(rooms) ? rooms : [],
      teacherModels: teacherModels && typeof teacherModels === "object" ? teacherModels : {},
      soloBenchmarks: soloBenchmarks && typeof soloBenchmarks === "object" ? soloBenchmarks : {},
    },
  };
}

export function downloadOraBackup() {
  const payload = buildOraBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ora-backup-${new Date().toISOString().slice(0, 10)}.ora-backup.json`;
  a.click();
  URL.revokeObjectURL(url);
  return payload.counts;
}

export function importOraBackup(rawText) {
  let parsed;
  try {
    parsed = typeof rawText === "string" ? JSON.parse(rawText) : rawText;
  } catch {
    throw new Error("Invalid JSON file. Please choose a valid .ora-backup.json file.");
  }

  if (!parsed || parsed.schema !== "ora-backup-v1" || !parsed.data) {
    throw new Error("Unrecognized backup format (expected ora-backup-v1).");
  }

  const incomingSessions = Array.isArray(parsed.data.sessions) ? parsed.data.sessions : [];
  const incomingRooms = Array.isArray(parsed.data.rooms) ? parsed.data.rooms : [];
  const incomingModels = parsed.data.teacherModels && typeof parsed.data.teacherModels === "object" ? parsed.data.teacherModels : {};
  const incomingBenchmarks = parsed.data.soloBenchmarks && typeof parsed.data.soloBenchmarks === "object" ? parsed.data.soloBenchmarks : {};

  // Merge sessions safely by ID (preserve newer/graded records)
  const existingSessions = readJson(SESSIONS_KEY, []);
  const sessionMap = new Map(existingSessions.map((s) => [s.id, s]));
  let addedSessions = 0;
  let updatedSessions = 0;

  incomingSessions.forEach((s) => {
    if (!s || !s.id) return;
    if (!sessionMap.has(s.id)) {
      sessionMap.set(s.id, s);
      addedSessions++;
    } else {
      const prev = sessionMap.get(s.id);
      if (!prev.teacherGrade && s.teacherGrade) {
        sessionMap.set(s.id, { ...prev, ...s });
        updatedSessions++;
      }
    }
  });

  const mergedSessions = Array.from(sessionMap.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(mergedSessions));

  // Merge rooms by code
  const existingRooms = readJson(ROOMS_KEY, []);
  const roomMap = new Map(existingRooms.map((r) => [r.code, r]));
  let addedRooms = 0;
  incomingRooms.forEach((r) => {
    if (!r || !r.code) return;
    if (!roomMap.has(r.code)) {
      roomMap.set(r.code, r);
      addedRooms++;
    }
  });
  localStorage.setItem(ROOMS_KEY, JSON.stringify(Array.from(roomMap.values())));

  // Merge teacher models (keep higher sampleCount)
  const existingModels = readJson(TEACHER_MODEL_KEY, {});
  const mergedModels = { ...existingModels };
  Object.entries(incomingModels).forEach(([tid, model]) => {
    const prev = mergedModels[tid];
    if (!prev || (model?.sampleCount || 0) >= (prev?.sampleCount || 0)) {
      mergedModels[tid] = model;
    }
  });
  localStorage.setItem(TEACHER_MODEL_KEY, JSON.stringify(mergedModels));

  // Merge solo benchmarks
  const existingBenchmarks = readJson(SOLO_BENCHMARK_KEY, {});
  localStorage.setItem(SOLO_BENCHMARK_KEY, JSON.stringify({ ...incomingBenchmarks, ...existingBenchmarks }));

  window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  window.dispatchEvent(new Event("storage"));

  return { addedSessions, updatedSessions, addedRooms, totalSessions: mergedSessions.length };
}

export async function freeLocalAudioSpace() {
  const clearedClips = await clearAllAudioBlobs();
  const sessions = readJson(SESSIONS_KEY, []);
  const updated = sessions.map((s) => (s.audioKey ? { ...s, audioKey: null } : s));
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  window.dispatchEvent(new Event("storage"));
  return clearedClips;
}

export async function clearCachedWasmModels() {
  if (typeof window === "undefined" || !("caches" in window)) return 0;
  const keys = await caches.keys();
  const targets = keys.filter(
    (k) =>
      k.includes("transformers") ||
      k.includes("huggingface") ||
      k.startsWith("ora-static-") ||
      k.includes("onnx")
  );
  await Promise.all(targets.map((k) => caches.delete(k)));
  return targets.length;
}

export async function getOfflineSystemStats() {
  const sessions = readJson(SESSIONS_KEY, []);
  const rooms = readJson(ROOMS_KEY, []);
  const teacherModels = readJson(TEACHER_MODEL_KEY, {});
  const [audioStats, caps] = await Promise.all([
    getAudioStoreStats(),
    detectDeviceCapabilities().catch(() => ({ hasWebGPU: false, cores: 4, isMobile: false })),
  ]);

  let storageUsage = 0;
  let storageQuota = 0;
  if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      storageUsage = est.usage || 0;
      storageQuota = est.quota || 0;
    } catch {
      // ignore
    }
  }

  let cacheBuckets = [];
  if (typeof window !== "undefined" && "caches" in window) {
    try {
      cacheBuckets = await caches.keys();
    } catch {
      cacheBuckets = [];
    }
  }

  let swReady = false;
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      swReady = regs.length > 0;
    } catch {
      swReady = false;
    }
  }

  const online = typeof navigator !== "undefined" ? navigator.onLine : true;

  return {
    online,
    swReady,
    hasWebGPU: Boolean(caps.hasWebGPU),
    cores: caps.cores || 4,
    sessionCount: Array.isArray(sessions) ? sessions.length : 0,
    gradedCount: Array.isArray(sessions) ? sessions.filter((s) => Boolean(s.teacherGrade)).length : 0,
    roomCount: Array.isArray(rooms) ? rooms.length : 0,
    teacherModelCount: Object.keys(teacherModels || {}).length,
    audioClipCount: audioStats.clipCount,
    audioBytes: audioStats.totalBytes,
    storageUsage,
    storageQuota,
    cacheBuckets,
  };
}
