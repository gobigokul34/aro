import { buildReport } from "./report";
import { getEffectiveEvaluation } from "./teacherCalibrator";
import { cleanTitle, getSessionTopic } from "./trends";

const SOLO_BENCHMARK_KEY = "ora.solo-benchmark.v1";

export function getSoloBenchmarkId(userId) {
  try {
    const map = JSON.parse(localStorage.getItem(SOLO_BENCHMARK_KEY) || "{}");
    return map[userId] || null;
  } catch {
    return null;
  }
}

export function setSoloBenchmarkId(userId, sessionId) {
  try {
    const map = JSON.parse(localStorage.getItem(SOLO_BENCHMARK_KEY) || "{}");
    if (!sessionId) delete map[userId];
    else map[userId] = sessionId;
    localStorage.setItem(SOLO_BENCHMARK_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

const FILLER_SET = new Set(["um", "uh", "like", "actually", "basically", "so"]);

const CRUTCH_UPGRADES = {
  "very good": ["effective", "compelling", "well-structured"],
  "nice": ["thoughtful", "engaging", "distinctive"],
  "good": ["reliable", "valuable", "clear"],
  "thing": ["aspect", "element", "factor"],
  "things": ["elements", "details", "factors"],
  "stuff": ["material", "details", "components"],
  "big": ["significant", "substantial", "central"],
  "really": ["notably", "clearly", "strongly"],
  "very": ["particularly", "markedly", "especially"],
};

// Pattern 1: Within-Take Temporal Fatigue & Drift (Opening / Middle / Closing thirds)
export function computeTemporalDrift(session) {
  if (!session) return null;
  const duration = Math.max(1, Number(session.duration || session.report?.duration || 0));
  const wordTs = Array.isArray(session.wordTimestamps) && session.wordTimestamps.length >= 6
    ? session.wordTimestamps
    : null;
  const prosodySegs = session.prosody?.temporalSegments || session.report?.prosody?.temporalSegments || null;
  const energyFadePct = prosodySegs?.energyFadePct ?? 0;

  let openingWpm = 0;
  let middleWpm = 0;
  let closingWpm = 0;
  let openingFillers = 0;
  let middleFillers = 0;
  let closingFillers = 0;

  if (wordTs) {
    const firstStart = Number(wordTs[0]?.start || 0);
    const lastEnd = Number(wordTs[wordTs.length - 1]?.end || duration);
    const activeSpan = Math.max(1.5, lastEnd > firstStart ? lastEnd - firstStart : duration);
    const activeThird = activeSpan / 3;
    let oCount = 0;
    let mCount = 0;
    let cCount = 0;
    wordTs.forEach((wt) => {
      const t = Math.max(0, Number(wt.start || 0) - firstStart);
      const clean = (wt.word || "").toLowerCase().replace(/[^a-z']/g, "");
      const isFiller = FILLER_SET.has(clean);
      if (t < activeThird) {
        oCount++;
        if (isFiller) openingFillers++;
      } else if (t < activeThird * 2) {
        mCount++;
        if (isFiller) middleFillers++;
      } else {
        cCount++;
        if (isFiller) closingFillers++;
      }
    });
    const mins = Math.max(0.05, activeThird / 60);
    openingWpm = Math.round(oCount / mins);
    middleWpm = Math.round(mCount / mins);
    closingWpm = Math.round(cCount / mins);
  } else {
    const tokens = (session.transcript || "").trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 6) return null;
    const baseWpm = session.wpm || session.report?.wpm || Math.round(tokens.length / (duration / 60));
    const sliceLen = Math.max(1, Math.floor(tokens.length / 3));
    const countFillers = (arr) => arr.filter((w) => FILLER_SET.has(w.toLowerCase().replace(/[^a-z']/g, ""))).length;
    openingFillers = countFillers(tokens.slice(0, sliceLen));
    middleFillers = countFillers(tokens.slice(sliceLen, sliceLen * 2));
    closingFillers = countFillers(tokens.slice(sliceLen * 2));
    openingWpm = baseWpm;
    middleWpm = baseWpm;
    closingWpm = Math.max(60, Math.round(baseWpm * (1 + (energyFadePct < -25 ? -0.08 : 0))));
  }

  let driftFlag = null;
  if (closingWpm - openingWpm >= 25 && closingWpm >= 165) {
    driftFlag = {
      id: "closing_rush",
      label: "Closing Pace Rush",
      detail: `Speed jumped from ${openingWpm} WPM (opening) to ${closingWpm} WPM (closing third).`,
    };
  } else if (openingWpm > 0 && openingWpm < 100 && middleWpm >= openingWpm + 18) {
    driftFlag = {
      id: "opening_hesitation",
      label: "Slow Opening Warm-Up",
      detail: `Started slowly at ${openingWpm} WPM before settling into ${middleWpm} WPM in the middle.`,
    };
  } else if (energyFadePct <= -28) {
    driftFlag = {
      id: "energy_fade",
      label: "Closing Vocal Energy Fade",
      detail: `Vocal energy faded by ${Math.abs(energyFadePct)}% in the final third — hold breath support through the closing line.`,
    };
  }

  return {
    openingWpm,
    middleWpm,
    closingWpm,
    openingFillers,
    middleFillers,
    closingFillers,
    energyFadePct,
    driftFlag,
  };
}

// Pattern 3: Filler-to-Pause Trigger Coupling
export function analyzeFillerTriggers(session) {
  const transcript = (session?.transcript || "").trim();
  const wordTs = Array.isArray(session?.wordTimestamps) ? session.wordTimestamps : [];
  let postPause = 0;
  let clauseOpener = 0;
  let midClause = 0;

  if (wordTs.length >= 2) {
    for (let i = 0; i < wordTs.length; i++) {
      const clean = (wordTs[i].word || "").toLowerCase().replace(/[^a-z']/g, "");
      if (!FILLER_SET.has(clean)) continue;
      const prevEnd = i > 0 ? Number(wordTs[i - 1].end || 0) : 0;
      const currStart = Number(wordTs[i].start || 0);
      const prevWord = i > 0 ? (wordTs[i - 1].word || "") : "";
      if (i > 0 && currStart - prevEnd >= 0.45) {
        postPause++;
      } else if (i === 0 || /[.!?]$/.test(prevWord)) {
        clauseOpener++;
      } else {
        midClause++;
      }
    }
  } else if (transcript) {
    clauseOpener = (transcript.match(/(?:^|[.!?]\s+)(um|uh|so|actually|basically|like)\b/gi) || []).length;
    const total = (transcript.match(/\b(um|uh|so|actually|basically|like)\b/gi) || []).length;
    midClause = Math.max(0, total - clauseOpener);
  }

  const total = postPause + clauseOpener + midClause;
  if (total === 0) return null;

  let dominant = "mid_clause_repair";
  let summary = `${midClause}/${total} fillers occurred mid-clause during self-repairs.`;
  if (postPause >= clauseOpener && postPause >= midClause && postPause > 0) {
    dominant = "post_pause_filler";
    summary = `${Math.round((postPause / total) * 100)}% of fillers happened immediately after pauses (>= 0.45s) as a thinking bridge.`;
  } else if (clauseOpener >= midClause && clauseOpener > 0) {
    dominant = "clause_opener_filler";
    summary = `${Math.round((clauseOpener / total) * 100)}% of fillers opened new sentences ("so / actually / basically").`;
  }

  return { total, postPause, clauseOpener, midClause, dominant, summary };
}

// Pattern 4: Pronunciation-Grammar Coupling (Fairness Breakthrough)
export function detectPronunciationGrammarCoupling(session) {
  const l1 = session?.accentAnalysis?.l1Patterns || [];
  const hasFinalDrop = l1.some((p) => p.id === "final_cluster_drop");
  const grammarIssues = session?.report?.diagnostics?.grammarIssues || [];
  const hasEndingGrammar = grammarIssues.some(
    (g) => g.id === "verb_tense" || g.id === "subject_verb_agreement" || g.id === "grammar_syntax"
  );
  if (hasFinalDrop && hasEndingGrammar) {
    return {
      id: "acoustic_ending_masking",
      category: "Pronunciation–Grammar Coupling",
      label: "Acoustic Ending Drop Masking Grammar",
      severity: "medium",
      intensity: 2,
      detail: "Final -ed / -s consonant drops coincided with tense/agreement flags — coach crisp consonant release before re-teaching grammar rules.",
    };
  }
  return null;
}

// Pattern 5: Lexical Comfort-Zone & Crutch Word Loops
export function analyzeCrutchWords(takes = []) {
  const counts = new Map();
  let totalWords = 0;

  takes.forEach((t) => {
    const text = (t.transcript || "").toLowerCase();
    const words = text.match(/\b[a-z']+\b/g) || [];
    totalWords += words.length;

    const vg = (text.match(/\bvery good\b/g) || []).length;
    if (vg > 0) counts.set("very good", (counts.get("very good") || 0) + vg);

    words.forEach((w) => {
      if (w in CRUTCH_UPGRADES && w !== "very good") {
        counts.set(w, (counts.get(w) || 0) + 1);
      }
    });
  });

  const items = Array.from(counts.entries())
    .filter(([, count]) => count >= Math.max(2, Math.floor(totalWords / 75)))
    .map(([word, count]) => ({
      word,
      count,
      upgrades: CRUTCH_UPGRADES[word] || [],
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  return { totalWords, items };
}

// Pattern 2: Cognitive Load Sensitivity (Familiar/Prepared vs Spontaneous Topics)
function classifyTopicLoad(topicName = "") {
  const t = topicName.toLowerCase();
  if (/\b(intro|introduction|about me|self|bio|hobby|family|routine|pitch|profile)\b/.test(t)) {
    return "familiar";
  }
  if (/\b(picture|image|photo|extempore|impromptu|debate|story|describe|prompt|scene|question)\b/.test(t)) {
    return "spontaneous";
  }
  return "general";
}

export function analyzeCognitiveLoadSensitivity(takes = []) {
  const familiar = [];
  const spontaneous = [];
  takes.forEach((t) => {
    const kind = classifyTopicLoad(getSessionTopic(t));
    if (kind === "familiar") familiar.push(t);
    else if (kind === "spontaneous") spontaneous.push(t);
  });

  if (familiar.length === 0 || spontaneous.length === 0) return null;

  const avg = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0) / arr.length;
  const famWpm = Math.round(avg(familiar, (t) => t.wpm || t.report?.wpm || 0));
  const sponWpm = Math.round(avg(spontaneous, (t) => t.wpm || t.report?.wpm || 0));
  const famFillers = Math.round(avg(familiar, (t) => t.fillers ?? t.report?.fillers ?? 0) * 10) / 10;
  const sponFillers = Math.round(avg(spontaneous, (t) => t.fillers ?? t.report?.fillers ?? 0) * 10) / 10;

  const wpmDrop = famWpm - sponWpm;
  const freezeDetected = (famWpm >= 115 && wpmDrop >= 18) || (sponFillers >= Math.max(3, famFillers * 1.8));

  return {
    familiarCount: familiar.length,
    spontaneousCount: spontaneous.length,
    famWpm,
    sponWpm,
    wpmDrop,
    famFillers,
    sponFillers,
    freezeDetected,
    detail: freezeDetected
      ? `Fluent on familiar topics (${famWpm} WPM, ${famFillers} fillers) but slows under spontaneous prompts (${sponWpm} WPM, ${sponFillers} fillers).`
      : `Stable composure across familiar (${famWpm} WPM) and spontaneous (${sponWpm} WPM) tasks.`,
  };
}

export function extractTakePatterns(session) {
  if (!session) return [];
  const report = session.report?.diagnostics ? session.report : buildReport({
    transcript: session.transcript || "",
    duration: session.duration || 0,
    language: session.language || "en",
    pauseCount: session.pauseCount || session.report?.pauseCount || 0,
    prosody: session.prosody || session.report?.prosody || null,
    accentAnalysis: session.accentAnalysis || null,
    topic: session.topic || session.name || "",
  });

  const patterns = [];
  const words = report.words || 0;
  const fillers = report.fillers || 0;
  const wpm = session.wpm || report.wpm || 0;
  const prosody = session.prosody || report.prosody;
  const fillerRate = words > 0 ? fillers / words : 0;

  // 1. Filler trigger patterns + Filler-Pause Coupling
  if (fillers >= 3 || fillerRate >= 0.055) {
    const coupling = analyzeFillerTriggers(session);
    patterns.push({
      id: "filler_trigger",
      category: "Fluency",
      label: coupling?.dominant === "post_pause_filler"
        ? "Post-Pause Filler Bridge"
        : coupling?.dominant === "clause_opener_filler"
        ? "Sentence-Starter Fillers"
        : "Filler Word Dependency",
      severity: fillers >= 5 ? "high" : "medium",
      intensity: Math.round(fillerRate * 1000) / 10,
      detail: coupling?.summary || `${fillers} fillers (${Math.round(fillerRate * 100)}% of words).`,
    });
  }

  // 2. Pacing habits (accent-aware pace band!)
  const [fairMin, fairMax] = report.accentScoring?.wpmBand || [120, 165];
  if (wpm > fairMax + 8) {
    patterns.push({
      id: "rushed_pace",
      category: "Pacing",
      label: "Rushed Speaking Tempo",
      severity: wpm > fairMax + 22 ? "high" : "medium",
      intensity: wpm - fairMax,
      detail: `Spoke at ${wpm} WPM (above the ${fairMin}–${fairMax} WPM clarity band).`,
    });
  } else if (wpm > 0 && wpm < fairMin - 12) {
    patterns.push({
      id: "hesitant_pace",
      category: "Pacing",
      label: "Hesitant / Slow Momentum",
      severity: wpm < fairMin - 28 ? "high" : "medium",
      intensity: fairMin - wpm,
      detail: `Spoke at ${wpm} WPM with extended hesitation gaps.`,
    });
  }

  // 3. Within-Take Temporal Drift
  const temporal = computeTemporalDrift(session);
  if (temporal?.driftFlag) {
    patterns.push({
      id: temporal.driftFlag.id,
      category: "Temporal Drift",
      label: temporal.driftFlag.label,
      severity: "medium",
      intensity: Math.abs(temporal.closingWpm - temporal.openingWpm) || Math.abs(temporal.energyFadePct) || 1,
      detail: temporal.driftFlag.detail,
    });
  }

  // 4. Prosody / Intonation habits
  if (prosody && prosody.intonationClass === "monotone") {
    patterns.push({
      id: "monotone_delivery",
      category: "Prosody",
      label: "Narrow Pitch / Monotone Delivery",
      severity: "medium",
      intensity: Math.round((4.0 - prosody.pitchRangeSemitones) * 10) / 10,
      detail: `Pitch variation was ${prosody.pitchRangeSemitones} semitones; emphasize anchor words to lift engagement.`,
    });
  }

  // 5. Grammar fossilization patterns (Harper Rust-Wasm + JS checks)
  (report.diagnostics?.grammarIssues || []).forEach((issue) => {
    patterns.push({
      id: `grammar_${issue.id}`,
      category: issue.source === "harper-wasm" ? "Grammar (Wasm)" : "Grammar",
      label: issue.label,
      severity: issue.id === "subject_verb_agreement" || issue.id === "determiner_article" ? "high" : "medium",
      intensity: issue.count || 1,
      detail: issue.examples?.length
        ? `Spotted: ${issue.examples.slice(0, 2).join(", ")}.`
        : `${issue.label} observed in phrasing.`,
    });
  });

  // 6. Accent & Phoneme patterns
  const accent = session.accentAnalysis;
  if (accent && Array.isArray(accent.l1Patterns)) {
    accent.l1Patterns.forEach((p) => {
      patterns.push({
        id: `accent_${p.id}`,
        category: "Accent & Pronunciation",
        label: p.label,
        severity: p.count >= 3 ? "high" : "medium",
        intensity: p.count || 1,
        detail: p.examples?.length
          ? `${p.tip} (words: ${p.examples.slice(0, 3).join(", ")})`
          : p.tip,
      });
    });
  }

  // 7. Pronunciation-Grammar Coupling check
  const couplingPat = detectPronunciationGrammarCoupling(session);
  if (couplingPat) patterns.push(couplingPat);

  return patterns;
}

export function analyzePatternHistory(takes = []) {
  if (!takes || takes.length === 0) return [];

  const sorted = [...takes].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const perTake = sorted.map((take) => ({
    take,
    patterns: extractTakePatterns(take),
  }));

  const wpms = sorted.map((t) => t.wpm || t.report?.wpm || 0).filter((w) => w > 0);
  const hasPacingCollapse =
    wpms.length >= 2 && Math.max(...wpms) - Math.min(...wpms) >= 26;

  const map = new Map();
  perTake.forEach(({ take, patterns }, idx) => {
    patterns.forEach((pat) => {
      if (!map.has(pat.id)) {
        map.set(pat.id, {
          id: pat.id,
          category: pat.category,
          label: pat.label,
          severity: pat.severity,
          detail: pat.detail,
          occurrences: [],
        });
      }
      const entry = map.get(pat.id);
      entry.detail = pat.detail;
      entry.occurrences.push({
        idx,
        takeId: take.id,
        topic: getSessionTopic(take),
        intensity: pat.intensity,
        isDrill: /^drill:/i.test(getSessionTopic(take)),
      });
    });
  });

  const lastIdx = sorted.length - 1;
  const ledger = Array.from(map.values()).map((entry) => {
    const count = entry.occurrences.length;
    const firstIdx = entry.occurrences[0].idx;
    const lastOccIdx = entry.occurrences[entry.occurrences.length - 1].idx;
    const inLatest = lastOccIdx === lastIdx;
    const inPrev = sorted.length >= 2 && entry.occurrences.some((o) => o.idx === lastIdx - 1);
    const firstIntensity = entry.occurrences[0]?.intensity || 1;
    const latestIntensity = entry.occurrences[entry.occurrences.length - 1]?.intensity || 1;

    let status = "NEW";
    if (!inLatest && sorted.length >= 2) {
      status = "RESOLVED";
    } else if (inLatest && count >= 2 && latestIntensity <= firstIntensity * 0.78) {
      status = "IMPROVING";
    } else if (inLatest && (count >= 2 || inPrev)) {
      status = "PERSISTENT";
    } else {
      status = "NEW";
    }

    // Pattern 7: Habit Half-Life & Drill Efficacy
    let halfLifeNote = "";
    if (status === "RESOLVED") {
      const takesToResolve = Math.max(1, lastOccIdx - firstIdx + 1);
      const drillBetween = sorted
        .slice(firstIdx, lastIdx + 1)
        .some((t) => /^drill:/i.test(getSessionTopic(t)));
      halfLifeNote = drillBetween
        ? `Resolved in ${takesToResolve} take${takesToResolve === 1 ? "" : "s"} after targeted drill`
        : `Resolved after ${takesToResolve} take${takesToResolve === 1 ? "" : "s"}`;
    }

    return {
      id: entry.id,
      category: entry.category,
      label: entry.label,
      severity: entry.severity,
      detail: entry.detail,
      status,
      halfLifeNote,
      frequency: count,
      totalTakes: sorted.length,
      topics: [...new Set(entry.occurrences.map((o) => o.topic))],
    };
  });

  // Cognitive load cross-topic check
  const cogLoad = analyzeCognitiveLoadSensitivity(sorted);
  if (cogLoad?.freezeDetected) {
    ledger.push({
      id: "improvisation_freeze",
      category: "Cognitive Load",
      label: "Spontaneous Topic Slowdown",
      severity: "medium",
      detail: cogLoad.detail,
      status: "PERSISTENT",
      halfLifeNote: "",
      frequency: cogLoad.spontaneousCount,
      totalTakes: sorted.length,
      topics: ["Spontaneous vs. Familiar"],
    });
  } else if (hasPacingCollapse) {
    ledger.push({
      id: "pacing_collapse",
      category: "Pacing",
      label: "Topic-Switch Pacing Drift",
      severity: "medium",
      detail: `WPM varied by ${Math.max(...wpms) - Math.min(...wpms)} WPM across topics (${Math.min(...wpms)}–${Math.max(...wpms)} WPM).`,
      status: "PERSISTENT",
      halfLifeNote: "",
      frequency: wpms.length,
      totalTakes: sorted.length,
      topics: [...new Set(sorted.map((t) => getSessionTopic(t)))],
    });
  }

  const order = { PERSISTENT: 0, NEW: 1, IMPROVING: 2, RESOLVED: 3 };
  return ledger.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.frequency - a.frequency);
}

export function buildSoloImprovementAnalysis(userSessions = [], benchmarkId = null) {
  if (!userSessions || userSessions.length === 0) {
    return {
      hasHistory: false,
      latestTake: null,
      previousTake: null,
      benchmarkTake: null,
      rolling5: null,
      abDelta: null,
      benchmarkDelta: null,
      temporalDrift: null,
      crutchWords: { totalWords: 0, items: [] },
      cognitiveLoad: null,
      patternLedger: [],
      nextGoal: "Record your first take to establish your personal voice baseline.",
      personalSummary: "Complete a take to unlock local improvement tracking, A/B re-take comparisons, and personal habit patterns.",
    };
  }

  const sorted = [...userSessions].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const latestTake = sorted[sorted.length - 1];
  const latestTopicKey = cleanTitle(getSessionTopic(latestTake));

  const sameTopicEarlier = sorted
    .slice(0, -1)
    .filter((s) => cleanTitle(getSessionTopic(s)) === latestTopicKey);
  const previousTake = sameTopicEarlier.length > 0
    ? sameTopicEarlier[sameTopicEarlier.length - 1]
    : (sorted.length >= 2 ? sorted[sorted.length - 2] : null);

  const benchmarkTake = benchmarkId
    ? sorted.find((s) => s.id === benchmarkId) || null
    : null;

  const last5 = sorted.slice(-5);
  const avgScore = Math.round(
    (last5.reduce((s, t) => s + (getEffectiveEvaluation(t)?.total || 0), 0) / last5.length) * 10
  ) / 10;
  const wpms = last5.map((t) => t.wpm || t.report?.wpm || 0).filter((w) => w > 0);
  const avgWpm = wpms.length ? Math.round(wpms.reduce((a, b) => a + b, 0) / wpms.length) : 0;
  const avgFillers = Math.round(
    (last5.reduce((s, t) => s + (t.fillers ?? t.report?.fillers ?? 0), 0) / last5.length) * 10
  ) / 10;
  const avgPitch = Math.round(
    (last5.reduce((s, t) => s + (t.prosody?.pitchRangeSemitones || t.report?.prosody?.pitchRangeSemitones || 4.0), 0) / last5.length) * 10
  ) / 10;
  const avgClarity = Math.round(
    last5.reduce((s, t) => s + (t.accentAnalysis?.intelligibilityScore || ((getEffectiveEvaluation(t)?.pronunciation || 7) * 10)), 0) / last5.length
  );

  const computeDelta = (curr, base) => {
    if (!curr || !base || curr.id === base.id) return null;
    const cScore = getEffectiveEvaluation(curr)?.total || 0;
    const bScore = getEffectiveEvaluation(base)?.total || 0;
    const cWpm = curr.wpm || curr.report?.wpm || 0;
    const bWpm = base.wpm || base.report?.wpm || 0;
    const cFillers = curr.fillers ?? curr.report?.fillers ?? 0;
    const bFillers = base.fillers ?? base.report?.fillers ?? 0;
    const cPitch = curr.prosody?.pitchRangeSemitones || curr.report?.prosody?.pitchRangeSemitones || 4.0;
    const bPitch = base.prosody?.pitchRangeSemitones || base.report?.prosody?.pitchRangeSemitones || 4.0;
    return {
      sameTopic: cleanTitle(getSessionTopic(curr)) === cleanTitle(getSessionTopic(base)),
      baseTopic: getSessionTopic(base),
      currScore: cScore,
      baseScore: bScore,
      scoreDelta: cScore - bScore,
      currWpm: cWpm,
      baseWpm: bWpm,
      wpmDelta: cWpm - bWpm,
      currFillers: cFillers,
      baseFillers: bFillers,
      fillerDelta: cFillers - bFillers,
      pitchDelta: Math.round((cPitch - bPitch) * 10) / 10,
    };
  };

  const abDelta = computeDelta(latestTake, previousTake);
  const benchmarkDelta = computeDelta(latestTake, benchmarkTake);
  const patternLedger = analyzePatternHistory(sorted);
  const temporalDrift = computeTemporalDrift(latestTake);
  const crutchWords = analyzeCrutchWords(last5);
  const cognitiveLoad = analyzeCognitiveLoadSensitivity(sorted);

  const topActive = patternLedger.find((p) => p.status === "PERSISTENT" || p.status === "NEW");
  const resolvedCount = patternLedger.filter((p) => p.status === "RESOLVED").length;

  let nextGoal = "Target 135–155 WPM with clean pauses at every sentence end.";
  if (topActive) {
    if (topActive.id === "filler_trigger") nextGoal = "Beat your last take: keep fillers under 2 by pausing silently for 1 beat.";
    else if (topActive.id === "rushed_pace" || topActive.id === "closing_rush") nextGoal = "Keep your closing third calm: breathe once before your final 2 sentences.";
    else if (topActive.id === "hesitant_pace" || topActive.id === "opening_hesitation") nextGoal = "Open with momentum: link your first two clauses smoothly (target 125+ WPM).";
    else if (topActive.id === "monotone_delivery") nextGoal = "Expand vocal pitch: stress one anchor word in every sentence.";
    else nextGoal = `Next take target: clean up ${topActive.label.toLowerCase()}.`;
  }

  let personalSummary = `Rolling ${last5.length}-take baseline: ${avgScore}/50 avg score · ${avgWpm} WPM · ${avgFillers} fillers/take.`;
  if (abDelta) {
    const dir = abDelta.scoreDelta > 0 ? `up +${abDelta.scoreDelta} pts` : abDelta.scoreDelta < 0 ? `down ${abDelta.scoreDelta} pts` : "holding steady";
    personalSummary = `Latest take is ${dir} vs. ${abDelta.sameTopic ? "your prior take on this topic" : `"${abDelta.baseTopic}"`} (${abDelta.baseScore} -> ${abDelta.currScore}/50). ${resolvedCount > 0 ? `${resolvedCount} earlier habit${resolvedCount === 1 ? "" : "s"} resolved.` : ""}`;
  }

  return {
    hasHistory: true,
    totalTakes: sorted.length,
    latestTake,
    previousTake,
    benchmarkTake,
    rolling5: {
      count: last5.length,
      avgScore,
      avgWpm,
      avgFillers,
      avgPitch,
      avgClarity,
    },
    abDelta,
    benchmarkDelta,
    temporalDrift,
    crutchWords,
    cognitiveLoad,
    patternLedger,
    nextGoal,
    personalSummary,
  };
}

// Pattern 6: Teacher Cohort Learner Archetypes (Groups A-D)
export function classifyCohortArchetypes(sessions = []) {
  const byStudent = new Map();
  sessions.forEach((s) => {
    const name = (s.userName || "Student").trim();
    const key = name.toLowerCase();
    if (!byStudent.has(key)) byStudent.set(key, { name, takes: [] });
    byStudent.get(key).takes.push(s);
  });

  const groups = {
    A: { code: "GROUP A", title: "Ready & Expressive", cue: "Challenge with advanced vocabulary & extempore prompts", students: [] },
    B: { code: "GROUP B", title: "Fast & Blurred", cue: "Cadence slowdown + crisp final consonant release drills", students: [] },
    C: { code: "GROUP C", title: "Accurate but Hesitant", cue: "Two-clause momentum & spontaneous warm-up drills", students: [] },
    D: { code: "GROUP D", title: "Foundational Builders", cue: "Guided sentence frames + 30-second structured prompts", students: [] },
  };

  byStudent.forEach(({ name, takes }) => {
    const avgScore = takes.reduce((sum, t) => sum + (getEffectiveEvaluation(t)?.total || 0), 0) / takes.length;
    const wpms = takes.map((t) => t.wpm || t.report?.wpm || 0).filter((w) => w > 0);
    const avgWpm = wpms.length ? Math.round(wpms.reduce((a, b) => a + b, 0) / wpms.length) : 120;
    const avgClarity = takes.reduce((sum, t) => sum + (getEffectiveEvaluation(t)?.pronunciation || 7), 0) / takes.length;

    const entry = { name, avgScore: Math.round(avgScore * 10) / 10, avgWpm, takeCount: takes.length };
    if (avgScore >= 39 && avgWpm >= 115 && avgWpm <= 165) {
      groups.A.students.push(entry);
    } else if (avgWpm > 160 || (avgWpm >= 135 && avgClarity < 7.2)) {
      groups.B.students.push(entry);
    } else if (avgWpm < 115 && avgScore >= 34) {
      groups.C.students.push(entry);
    } else {
      groups.D.students.push(entry);
    }
  });

  return Object.values(groups).filter((g) => g.students.length > 0);
}

export function buildCohortPatternReport(sessions = []) {
  if (!sessions || sessions.length === 0) {
    return {
      totalStudents: 0,
      hotspots: [],
      lessonPlan: [],
      archetypes: [],
      crutchWords: { totalWords: 0, items: [] },
    };
  }

  const studentSet = new Set(sessions.map((s) => (s.userName || "Student").trim().toLowerCase()));
  const totalStudents = Math.max(1, studentSet.size);

  const hotspotMap = new Map();
  sessions.forEach((s) => {
    const student = (s.userName || "Student").trim();
    const topic = getSessionTopic(s);
    const pats = extractTakePatterns(s);
    pats.forEach((p) => {
      if (!hotspotMap.has(p.id)) {
        hotspotMap.set(p.id, {
          id: p.id,
          category: p.category,
          label: p.label,
          detail: p.detail,
          students: new Set(),
          topics: new Set(),
          takeCount: 0,
        });
      }
      const entry = hotspotMap.get(p.id);
      entry.students.add(student);
      entry.topics.add(topic);
      entry.takeCount++;
    });
  });

  const hotspots = Array.from(hotspotMap.values())
    .map((h) => ({
      id: h.id,
      category: h.category,
      label: h.label,
      detail: h.detail,
      studentCount: h.students.size,
      affectedPct: Math.min(100, Math.round((h.students.size / totalStudents) * 100)),
      students: Array.from(h.students),
      topics: Array.from(h.topics),
      takeCount: h.takeCount,
    }))
    .sort((a, b) => b.affectedPct - a.affectedPct || b.takeCount - a.takeCount);

  const lessonPlan = hotspots.slice(0, 3).map((h, idx) => ({
    step: idx + 1,
    minutes: idx === 0 ? "4 min" : "3 min",
    focus: h.label,
    category: h.category,
    affectedPct: h.affectedPct,
    activity:
      h.id === "filler_trigger"
        ? "Silent-Beat Relay: Pairs speak for 30s on an impromptu prompt; pause silently for 1 beat whenever a filler tries to slip in."
        : h.id === "rushed_pace" || h.id === "closing_rush"
        ? "Closing-Cadence Read: Speak 3 sentences with a mandatory 1-second pause before the final sentence so endings stay unhurried."
        : h.id === "hesitant_pace" || h.id === "opening_hesitation"
        ? "2-Clause Momentum Drill: Complete two linked ideas ('First... because...') before taking a pause."
        : h.id === "acoustic_ending_masking"
        ? "Crisp Ending Release: Practice final -ed / -s / -t words aloud ('worked, facts, results') so grammar endings stay audible."
        : h.id === "monotone_delivery" || h.id === "energy_fade"
        ? "Anchor-Word Stress Drill: Underline 1 keyword per sentence and lift pitch + breath support through the closing line."
        : h.id.startsWith("accent_")
        ? `Minimal-Pair Sound Focus (${h.label}): Choral repetition of 5 contrast word pairs before next ASL recording.`
        : `Targeted ${h.label} Correction: Review 2 anonymized class examples and speak the corrected versions aloud.`,
  }));

  return {
    totalStudents,
    hotspots,
    lessonPlan,
    archetypes: classifyCohortArchetypes(sessions),
    crutchWords: analyzeCrutchWords(sessions),
  };
}
