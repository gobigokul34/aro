import { supabase, isSupabaseConfigured } from "./supabaseClient";

const ROOMS_KEY = "ora.rooms.v1";
const SESSIONS_KEY = "ora.sessions.v1";
const USER_KEY = "ora.active-user.v1";
const TEACHER_MODEL_KEY = "ora.teacher-models.v1";
const UPDATE_EVENT = "ora-data-update";

const read = (key, fallback = "[]") => {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : JSON.parse(fallback);
    return parsed ?? JSON.parse(fallback);
  } catch {
    return JSON.parse(fallback);
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

function notify() {
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
}

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeRoomCode(rooms) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (rooms.some((room) => room.code === code));
  return code;
}

export function getActiveUser() {
  try { return JSON.parse(sessionStorage.getItem(USER_KEY) || "null"); } catch { return null; }
}

export function saveActiveUser(user) {
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearActiveUser() {
  sessionStorage.removeItem(USER_KEY);
}

export function createUser({ name, role }) {
  const cleanName = name.trim().replace(/\s+/g, " ");
  const identity = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "voice";
  return { id: `ora-user-${identity}`, name: cleanName, role, activeRoomCode: null };
}

export function createRoom(leader, topics = []) {
  const rooms = read(ROOMS_KEY);
  const cleanTopics = Array.isArray(topics)
    ? topics.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const room = {
    id: makeId("room"),
    code: makeRoomCode(rooms),
    leaderId: leader.id,
    leaderName: leader.name,
    topics: cleanTopics,
    createdAt: new Date().toISOString(),
  };
  rooms.unshift(room);
  write(ROOMS_KEY, rooms);
  notify();

  if (isSupabaseConfigured()) {
    supabase
      .from("rooms")
      .upsert({
        id: room.id,
        code: room.code,
        leader_id: room.leaderId,
        leader_name: room.leaderName,
        topics: room.topics,
        created_at: room.createdAt,
      })
      .then(({ error }) => {
        if (error) console.warn("Supabase room sync failed:", error.message);
      });
  }

  return room;
}

export function updateRoomTopics(roomCode, topics = []) {
  const cleanTopics = topics.map((t) => String(t).trim()).filter(Boolean);
  const rooms = read(ROOMS_KEY);
  const idx = rooms.findIndex((r) => r.code === roomCode);
  if (idx >= 0) {
    rooms[idx] = { ...rooms[idx], topics: cleanTopics };
    write(ROOMS_KEY, rooms);
    notify();
  }
  if (isSupabaseConfigured()) {
    supabase
      .from("rooms")
      .update({ topics: cleanTopics })
      .eq("code", roomCode)
      .then(({ error }) => {
        if (error) console.warn("Supabase room topics update failed:", error.message);
      });
  }
  return cleanTopics;
}

export function getRoom(roomCode) {
  if (!roomCode) return null;
  return read(ROOMS_KEY).find((room) => room.code === roomCode.toUpperCase()) || null;
}

export async function fetchRoomFromCloud(roomCode) {
  if (!roomCode) return null;
  const code = roomCode.toUpperCase();
  if (!isSupabaseConfigured()) return getRoom(code);

  const { data, error } = await supabase
    .from("rooms")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (error || !data) return getRoom(code);

  const room = {
    id: data.id,
    code: data.code,
    leaderId: data.leader_id,
    leaderName: data.leader_name,
    topics: Array.isArray(data.topics) ? data.topics : [],
    createdAt: data.created_at,
  };

  const rooms = read(ROOMS_KEY);
  const idx = rooms.findIndex((r) => r.code === room.code);
  if (idx >= 0) rooms[idx] = room;
  else rooms.unshift(room);
  write(ROOMS_KEY, rooms);
  return room;
}

export async function fetchAllRoomsFromCloud() {
  if (!isSupabaseConfigured()) return read(ROOMS_KEY);
  const { data, error } = await supabase
    .from("rooms")
    .select("*")
    .order("created_at", { ascending: false });

  if (error || !data) return read(ROOMS_KEY);

  return data.map((d) => ({
    id: d.id,
    code: d.code,
    leaderId: d.leader_id,
    leaderName: d.leader_name,
    topics: Array.isArray(d.topics) ? d.topics : [],
    createdAt: d.created_at,
  }));
}

export function getLeaderRoom(leaderId) {
  return read(ROOMS_KEY).find((room) => room.leaderId === leaderId) || null;
}

export function joinRoom(user, roomCode) {
  const room = getRoom(roomCode);
  if (!room) return { room: null, error: "That room code doesn’t exist yet." };
  const updatedUser = { ...user, activeRoomCode: room.code };
  saveActiveUser(updatedUser);
  notify();
  return { room, user: updatedUser, error: "" };
}

export async function joinRoomAsync(user, roomCode) {
  const room = await fetchRoomFromCloud(roomCode);
  if (!room) return { room: null, error: "That room code doesn’t exist yet." };
  const updatedUser = { ...user, activeRoomCode: room.code };
  saveActiveUser(updatedUser);
  notify();
  return { room, user: updatedUser, error: "" };
}

export function leaveRoom(user) {
  const updatedUser = { ...user, activeRoomCode: null };
  saveActiveUser(updatedUser);
  notify();
  return updatedUser;
}

function stripNonSerializableAudio(session) {
  if (!session || typeof session !== "object" || !("audio" in session)) return session;
  const { audio: _discardBlob, ...rest } = session;
  return rest;
}

function readSessions() {
  return read(SESSIONS_KEY).map(stripNonSerializableAudio);
}

export function saveSession(session) {
  const cleanSession = stripNonSerializableAudio(session);
  const sessions = readSessions();
  const existingIdx = sessions.findIndex((s) => s.id === cleanSession.id);
  if (existingIdx >= 0) {
    sessions[existingIdx] = { ...sessions[existingIdx], ...cleanSession };
  } else {
    sessions.unshift(cleanSession);
  }
  write(SESSIONS_KEY, sessions);
  notify();
  return cleanSession;
}

export async function syncSessionToCloud(session, audioBlob = null) {
  // Zero-waste rule: only sync participant takes submitted to an active room
  if (!isSupabaseConfigured() || session?.userRole !== "participant" || !session?.roomCode) {
    return session;
  }

  let audioPath = session.audioPath || null;
  let audioUrl = session.audioUrl || null;

  if (audioBlob) {
    const ext = audioBlob.type?.includes("mp3") || audioBlob.name?.endsWith(".mp3") ? "mp3" : "webm";
    const filePath = `${session.roomCode}/${session.id}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from("ora-audio")
      .upload(filePath, audioBlob, { upsert: true, contentType: audioBlob.type || "audio/webm" });

    if (!uploadErr) {
      audioPath = filePath;
      const { data: urlData } = supabase.storage.from("ora-audio").getPublicUrl(filePath);
      audioUrl = urlData?.publicUrl || null;
    } else {
      console.warn("Supabase audio upload failed:", uploadErr.message);
    }
  }

  const row = {
    id: session.id,
    room_code: session.roomCode || null,
    user_id: session.userId,
    user_name: session.userName || "Speaker",
    user_role: session.userRole || "participant",
    topic: session.topic || session.name || "Speech Practice",
    topic_index: Number(session.topicIndex || 0),
    audio_path: audioPath,
    audio_url: audioUrl,
    duration: Number(session.duration || 0),
    transcript: session.transcript || "",
    language: session.language || "en",
    words: Number(session.report?.words || session.words || 0),
    wpm: Number(session.report?.wpm || session.wpm || 0),
    fillers: Number(session.report?.fillers || session.fillers || 0),
    pause_count: Number(session.pauseCount || session.report?.pauseCount || 0),
    features: session.features || {},
    report: session.report || {},
    ai_evaluation: session.aiEvaluation || session.report?.evaluation || {},
    teacher_grade: session.teacherGrade || null,
    teacher_remark: session.teacherRemark || null,
    ai_remark: session.aiRemark || null,
    graded_by: session.gradedBy || null,
    graded_at: session.gradedAt || null,
    created_at: session.createdAt || new Date().toISOString(),
  };

  const { error } = await supabase.from("sessions").upsert(row);
  if (error) {
    console.warn("Supabase session upsert failed:", error.message);
  }

  return saveSession({ ...session, audioPath, audioUrl });
}

function mapCloudSession(d) {
  return {
    id: d.id,
    roomCode: d.room_code,
    userId: d.user_id,
    userName: d.user_name,
    userRole: d.user_role,
    topic: d.topic,
    name: d.topic,
    topicIndex: d.topic_index,
    audioPath: d.audio_path,
    audioUrl: d.audio_url,
    duration: Number(d.duration || 0),
    transcript: d.transcript || "",
    language: d.language || "en",
    words: d.words,
    wpm: d.wpm,
    fillers: d.fillers,
    pauseCount: d.pause_count,
    features: d.features || {},
    report: d.report || {},
    wordTimestamps: d.report?.wordTimestamps || [],
    prosody: d.report?.prosody || null,
    accentAnalysis: d.report?.accentAnalysis || null,
    aiEvaluation: d.ai_evaluation || d.report?.evaluation || {},
    teacherGrade: d.teacher_grade || null,
    teacherRemark: d.teacher_remark || "",
    aiRemark: d.ai_remark || "",
    gradedBy: d.graded_by || null,
    gradedAt: d.graded_at || null,
    createdAt: d.created_at,
  };
}

export async function fetchSessionsFromCloud({ roomCode = null } = {}) {
  if (!isSupabaseConfigured()) {
    return roomCode ? getRoomSessions(roomCode) : readSessions();
  }

  let query = supabase.from("sessions").select("*").order("created_at", { ascending: false });
  if (roomCode) {
    query = query.eq("room_code", roomCode.toUpperCase());
  }

  const { data, error } = await query;
  if (error || !data) {
    return roomCode ? getRoomSessions(roomCode) : readSessions();
  }

  return data.map(mapCloudSession);
}

export async function saveTeacherGradeToCloud(sessionId, { teacherGrade, teacherRemark, gradedBy }) {
  const gradedAt = new Date().toISOString();
  const sessions = readSessions();
  const idx = sessions.findIndex((s) => s.id === sessionId);
  if (idx >= 0) {
    sessions[idx] = {
      ...sessions[idx],
      teacherGrade,
      teacherRemark,
      gradedBy,
      gradedAt,
    };
    write(SESSIONS_KEY, sessions);
    notify();
  }

  if (isSupabaseConfigured()) {
    const { error } = await supabase
      .from("sessions")
      .update({
        teacher_grade: teacherGrade,
        teacher_remark: teacherRemark,
        graded_by: gradedBy,
        graded_at: gradedAt,
      })
      .eq("id", sessionId);

    if (error) console.warn("Supabase grade update failed:", error.message);
  }
}

export async function updateSessionTranscriptInCloud(sessionId, updates) {
  const sessions = readSessions();
  const idx = sessions.findIndex((s) => s.id === sessionId);
  const cleanUpdates = stripNonSerializableAudio(updates);
  const mergedLocal = idx >= 0 ? { ...sessions[idx], ...cleanUpdates } : { id: sessionId, ...cleanUpdates };

  if (idx >= 0) {
    sessions[idx] = mergedLocal;
  } else {
    sessions.unshift(mergedLocal);
  }
  write(SESSIONS_KEY, sessions);
  notify();

  if (isSupabaseConfigured() && mergedLocal.roomCode) {
    const cloudPatch = {
      transcript: updates.transcript ?? "",
      language: updates.language ?? "en",
    };
    if (updates.words !== undefined) cloudPatch.words = Number(updates.words);
    if (updates.wpm !== undefined) cloudPatch.wpm = Number(updates.wpm);
    if (updates.fillers !== undefined) cloudPatch.fillers = Number(updates.fillers);
    if (updates.duration !== undefined) cloudPatch.duration = Number(updates.duration);
    if (updates.pauseCount !== undefined) cloudPatch.pause_count = Number(updates.pauseCount);
    if (updates.features !== undefined) cloudPatch.features = updates.features;
    if (updates.report !== undefined) cloudPatch.report = updates.report;
    if (updates.aiEvaluation !== undefined) cloudPatch.ai_evaluation = updates.aiEvaluation;
    if (updates.aiRemark !== undefined) cloudPatch.ai_remark = updates.aiRemark;

    const { error } = await supabase
      .from("sessions")
      .update(cloudPatch)
      .eq("id", sessionId);

    if (error) console.warn("Supabase transcript update failed:", error.message);
  }

  return mergedLocal;
}

export function getLocalTeacherModel(teacherId) {
  const models = read(TEACHER_MODEL_KEY, "{}");
  return models[teacherId] || null;
}

export function saveLocalTeacherModel(teacherId, model) {
  const models = read(TEACHER_MODEL_KEY, "{}");
  models[teacherId] = model;
  write(TEACHER_MODEL_KEY, models);
}

export async function saveTeacherModelToCloud(teacherId, model) {
  saveLocalTeacherModel(teacherId, model);
  if (!isSupabaseConfigured()) return model;

  const { error } = await supabase.from("teacher_models").upsert({
    teacher_id: teacherId,
    sample_count: model.sampleCount || 0,
    mae_total: model.maeTotal ?? null,
    weights: model.weights || {},
    updated_at: model.updatedAt || new Date().toISOString(),
  });
  if (error) console.warn("Supabase teacher_model save failed:", error.message);
  return model;
}

export async function fetchTeacherModelFromCloud(teacherId) {
  if (!isSupabaseConfigured()) return getLocalTeacherModel(teacherId);

  const { data, error } = await supabase
    .from("teacher_models")
    .select("*")
    .eq("teacher_id", teacherId)
    .maybeSingle();

  if (error || !data) return getLocalTeacherModel(teacherId);

  const model = {
    sampleCount: data.sample_count || 0,
    maeTotal: data.mae_total,
    weights: data.weights || {},
    ready: (data.sample_count || 0) >= 5,
    updatedAt: data.updated_at,
  };
  saveLocalTeacherModel(teacherId, model);
  return model;
}

export function getUserSessions(userId) {
  return readSessions().filter((session) => session.userId === userId);
}

export async function getStudentSessionsWithFeedback(user) {
  if (!user) return [];
  const allLocal = readSessions();
  const cleanName = (user.name || "").trim().toLowerCase();

  // Include own sessions + any teacher-graded takes in local store matching this student's name
  const localMatches = allLocal.filter(
    (s) =>
      s.userId === user.id ||
      (cleanName && (s.userName || "").trim().toLowerCase() === cleanName && Boolean(s.teacherGrade || s.teacherRemark))
  );

  const byId = new Map();
  localMatches.forEach((s) => byId.set(s.id, s));

  // If connected to Supabase and the speaker has an active room (or room-tagged takes), pull latest teacher grades
  const roomCodes = new Set();
  if (user.activeRoomCode) roomCodes.add(user.activeRoomCode.toUpperCase());
  localMatches.forEach((s) => {
    if (s.roomCode) roomCodes.add(String(s.roomCode).toUpperCase());
  });

  if (isSupabaseConfigured() && roomCodes.size > 0) {
    const cloudBatches = await Promise.all(
      Array.from(roomCodes).map((code) => fetchSessionsFromCloud({ roomCode: code }).catch(() => []))
    );
    cloudBatches.flat().forEach((cs) => {
      if (!cs || !cs.id) return;
      const sameUser =
        cs.userId === user.id ||
        (cleanName && (cs.userName || "").trim().toLowerCase() === cleanName);
      if (!sameUser) return;
      const existing = byId.get(cs.id);
      if (!existing) {
        byId.set(cs.id, cs);
      } else {
        byId.set(cs.id, {
          ...existing,
          teacherGrade: cs.teacherGrade || existing.teacherGrade || null,
          teacherRemark: cs.teacherRemark || existing.teacherRemark || "",
          gradedBy: cs.gradedBy || existing.gradedBy || null,
          gradedAt: cs.gradedAt || existing.gradedAt || null,
          aiEvaluation: cs.aiEvaluation || existing.aiEvaluation,
        });
      }
    });
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

export function getRoomSessions(roomCode) {
  return readSessions().filter((session) => session.roomCode === roomCode);
}

export function deleteLocalSession(sessionId) {
  const sessions = read(SESSIONS_KEY);
  const session = sessions.find((item) => item.id === sessionId) || null;
  write(SESSIONS_KEY, sessions.filter((item) => item.id !== sessionId));
  notify();
  return session;
}

function extractAudioPath(session) {
  if (!session) return null;
  if (session.audioPath) return session.audioPath;
  if (session.audio_path) return session.audio_path;
  const url = session.audioUrl || session.audio_url || "";
  const marker = "/ora-audio/";
  const idx = url.indexOf(marker);
  if (idx >= 0) {
    return decodeURIComponent(url.slice(idx + marker.length).split("?")[0]);
  }
  return null;
}

export async function deleteSession(sessionId, sessionHint = null) {
  const localSession = deleteLocalSession(sessionId);

  if (!isSupabaseConfigured()) return localSession || sessionHint;

  let pathToRemove = extractAudioPath(localSession) || extractAudioPath(sessionHint);

  if (!pathToRemove) {
    const { data } = await supabase
      .from("sessions")
      .select("audio_path, audio_url")
      .eq("id", sessionId)
      .maybeSingle();
    pathToRemove = extractAudioPath(data);
  }

  if (pathToRemove) {
    const { error: storageErr } = await supabase.storage
      .from("ora-audio")
      .remove([pathToRemove]);
    if (storageErr) {
      console.warn("Supabase storage delete failed:", storageErr.message, pathToRemove);
    }
  }

  const { error: dbErr } = await supabase.from("sessions").delete().eq("id", sessionId);
  if (dbErr) {
    console.warn("Supabase session delete failed:", dbErr.message);
  }

  return localSession || sessionHint;
}

export function subscribeToStore(onUpdate) {
  const onStorage = (event) => {
    if ([ROOMS_KEY, SESSIONS_KEY].includes(event.key)) onUpdate();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(UPDATE_EVENT, onUpdate);

  let channel = null;
  if (isSupabaseConfigured()) {
    try {
      const channelName = `ora-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      channel = supabase
        .channel(channelName)
        .on("postgres_changes", { event: "*", schema: "public", table: "sessions" }, () => onUpdate())
        .on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, () => onUpdate())
        .subscribe();
    } catch (err) {
      console.warn("Supabase realtime subscription failed:", err);
      channel = null;
    }
  }

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(UPDATE_EVENT, onUpdate);
    if (channel) {
      supabase.removeChannel(channel);
    }
  };
}
