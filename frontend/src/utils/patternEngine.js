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

  // 1. Filler trigger patterns
  if (fillers >= 3 || fillerRate >= 0.055) {
    const topFiller = Object.entries(report.diagnostics?.fillerBreakdown || {})
      .sort((a, b) => b[1] - a[1])[0];
    const startFillers = ((session.transcript || "").match(/(?:^|[.!?]\s+)(um|uh|so|actually|basically|like)\b/gi) || []).length;
    const triggerHint = startFillers >= 2
      ? `often at sentence starts ("${topFiller?.[0] || "um"}")`
      : `centered on "${topFiller?.[0] || "um"}" (${topFiller?.[1] || fillers}x)`;

    patterns.push({
      id: "filler_trigger",
      category: "Fluency",
      label: "Filler Word Dependency",
      severity: fillers >= 5 ? "high" : "medium",
      intensity: Math.round(fillerRate * 1000) / 10,
      detail: `${fillers} fillers (${Math.round(fillerRate * 100)}% of words), ${triggerHint}.`,
    });
  }

  // 2. Pacing habits
  if (wpm > 168) {
    patterns.push({
      id: "rushed_pace",
      category: "Pacing",
      label: "Rushed Speaking Tempo",
      severity: wpm > 185 ? "high" : "medium",
      intensity: wpm - 155,
      detail: `Spoke at ${wpm} WPM (above the 130–160 WPM clarity window).`,
    });
  } else if (wpm > 0 && wpm < 108) {
    patterns.push({
      id: "hesitant_pace",
      category: "Pacing",
      label: "Hesitant / Slow Momentum",
      severity: wpm < 92 ? "high" : "medium",
      intensity: 120 - wpm,
      detail: `Spoke at ${wpm} WPM with extended hesitation gaps.`,
    });
  }

  // 3. Prosody / Intonation / Rhythm habits
  if (prosody) {
    if (prosody.intonationClass === "monotone") {
      patterns.push({
        id: "monotone_delivery",
        category: "Prosody",
        label: "Narrow Pitch / Monotone Delivery",
        severity: "medium",
        intensity: Math.round((4.0 - prosody.pitchRangeSemitones) * 10) / 10,
        detail: `Pitch variation was ${prosody.pitchRangeSemitones} semitones; emphasize anchor words to lift engagement.`,
      });
    }
    if (prosody.measured && prosody.rhythmNpvi < 38) {
      patterns.push({
        id: "syllable_timed_rhythm",
        category: "Accent & Rhythm",
        label: "Syllable-Timed Stress Pattern",
        severity: "low",
        intensity: 40 - prosody.rhythmNpvi,
        detail: `Evenly weighted syllables (nPVI ${prosody.rhythmNpvi}); stressing key content words boosts natural English cadence.`,
      });
    }
  }

  // 4. Grammar fossilization patterns
  (report.diagnostics?.grammarIssues || []).forEach((issue) => {
    patterns.push({
      id: `grammar_${issue.id}`,
      category: "Grammar",
      label: issue.label,
      severity: issue.id === "subject_verb_agreement" ? "high" : "medium",
      intensity: issue.count || 1,
      detail: issue.examples?.length
        ? `Spotted: ${issue.examples.slice(0, 2).join(", ")}.`
        : `${issue.label} observed in phrasing.`,
    });
  });

  // 5. Accent & Phoneme patterns (from Tier-1/Tier-2 Accent Analyzer)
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

  // Detect pacing collapse across topics (WPM drops >= 22 between topics)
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
      });
    });
  });

  const lastIdx = sorted.length - 1;
  const ledger = Array.from(map.values()).map((entry) => {
    const count = entry.occurrences.length;
    const inLatest = entry.occurrences.some((o) => o.idx === lastIdx);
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

    return {
      id: entry.id,
      category: entry.category,
      label: entry.label,
      severity: entry.severity,
      detail: entry.detail,
      status,
      frequency: count,
      totalTakes: sorted.length,
      topics: [...new Set(entry.occurrences.map((o) => o.topic))],
    };
  });

  if (hasPacingCollapse) {
    ledger.push({
      id: "pacing_collapse",
      category: "Pacing",
      label: "Topic-Switch Pacing Drift",
      severity: "medium",
      detail: `WPM varied by ${Math.max(...wpms) - Math.min(...wpms)} WPM across topics (${Math.min(...wpms)}–${Math.max(...wpms)} WPM).`,
      status: "PERSISTENT",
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

  // Prefer immediately previous take on the same topic; otherwise use overall prior take
  const sameTopicEarlier = sorted
    .slice(0, -1)
    .filter((s) => cleanTitle(getSessionTopic(s)) === latestTopicKey);
  const previousTake = sameTopicEarlier.length > 0
    ? sameTopicEarlier[sameTopicEarlier.length - 1]
    : (sorted.length >= 2 ? sorted[sorted.length - 2] : null);

  const benchmarkTake = benchmarkId
    ? sorted.find((s) => s.id === benchmarkId) || null
    : null;

  // Rolling 5-take baseline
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

  const topActive = patternLedger.find((p) => p.status === "PERSISTENT" || p.status === "NEW");
  const resolvedCount = patternLedger.filter((p) => p.status === "RESOLVED").length;

  let nextGoal = "Target 135–155 WPM with clean pauses at every sentence end.";
  if (topActive) {
    if (topActive.id === "filler_trigger") nextGoal = "Beat your last take: keep fillers under 2 by pausing silently for 1 beat.";
    else if (topActive.id === "rushed_pace") nextGoal = "Slow your landing: aim for 135–155 WPM with a breath after key nouns.";
    else if (topActive.id === "hesitant_pace") nextGoal = "Keep momentum up: finish two connected clauses before pausing (target 125+ WPM).";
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
    patternLedger,
    nextGoal,
    personalSummary,
  };
}

export function buildCohortPatternReport(sessions = []) {
  if (!sessions || sessions.length === 0) {
    return {
      totalStudents: 0,
      hotspots: [],
      lessonPlan: [],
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
        ? "Silent-Beat Relay: Pairs speak for 30s on an impromptu prompt; clap gently whenever a filler replaces a breath."
        : h.id === "rushed_pace"
        ? "Metronome Cadence Read: Read 3 sentences with a mandatory 1-second pause at every comma and period."
        : h.id === "hesitant_pace"
        ? "2-Clause Momentum Drill: Complete two linked ideas ('First... because...') before pausing."
        : h.id === "monotone_delivery"
        ? "Anchor-Word Stress Drill: Underline 1 keyword per sentence and lift vocal pitch on that word."
        : h.id.startsWith("accent_")
        ? `Minimal-Pair Sound Focus (${h.label}): Choral repetition of 5 contrast word pairs before next ASL recording.`
        : `Targeted ${h.label} Correction: Review 2 anonymized examples from class and rewrite cleanly aloud.`,
  }));

  return {
    totalStudents,
    hotspots,
    lessonPlan,
  };
}
