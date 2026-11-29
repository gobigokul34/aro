import { buildReport } from "./report";

const COACHING_PHRASES = [
  "keep the spacious pace",
  "trade fillers for a breath",
  "give the idea more air",
  "carry the thought forward",
  "place one intentional pause"
];

// Calculate Levenshtein distance between two strings
export function levenshtein(a, b) {
  const matrix = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

// Clean title of versioning suffixes, dates, numbers, extensions
export function cleanTitle(title) {
  if (!title) return "";
  return title
    .replace(/\.(mp3|wav|m4a|webm|flac|ogg|aac)$/i, "")
    .replace(/[_-]?(take\s*#?\d+|take\b|v\d+|part\s*\d+|draft|final|rev\d+|\d{4}[-_]\d{2}[-_]\d{2}).*$/i, "")
    .replace(/#\d+/g, "")
    .replace(/\s+\d+$/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

// Extract true topic from session, avoiding generic coaching advice
export function getSessionTopic(session) {
  if (session.topic && session.topic.trim()) return session.topic.trim();
  if (session.name && session.name.trim()) return session.name.trim();
  if (session.title && session.title.trim()) return session.title.trim();

  const focusTitle = (session.report?.focus?.title || "").toLowerCase().trim();
  const isCoachingPhrase = COACHING_PHRASES.some((phrase) => focusTitle.includes(phrase));

  if (session.report?.focus?.title && !isCoachingPhrase) {
    return session.report.focus.title.trim();
  }

  // Infer from beginning of transcript if available
  if (session.transcript && session.transcript.trim()) {
    const words = session.transcript.trim().split(/\s+/).slice(0, 4);
    if (words.length > 0) {
      return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
    }
  }

  return "Speech Practice";
}

// Safe similarity checker between two cleaned topic strings
function isSimilarTopic(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;

  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);

  // Substring inclusion with length proportion check
  if (minLen >= 4 && (a.includes(b) || b.includes(a)) && (minLen / maxLen) >= 0.55) {
    return true;
  }

  // Normalized Levenshtein distance
  const dist = levenshtein(a, b);
  if (maxLen <= 4) return dist === 0;
  if (maxLen <= 7) return dist <= 1;
  const similarity = 1 - dist / maxLen;
  return similarity >= 0.72;
}

// Group sessions based on similar speech topics
export function groupSimilarTakes(sessions) {
  const groups = {};

  if (!sessions || sessions.length === 0) return groups;

  sessions.forEach((session) => {
    const rawTopic = getSessionTopic(session);
    const cleaned = cleanTitle(rawTopic) || "speech practice";

    let matchedGroup = null;

    for (const groupKey of Object.keys(groups)) {
      if (isSimilarTopic(cleaned, groupKey)) {
        matchedGroup = groupKey;
        break;
      }
    }

    if (matchedGroup) {
      groups[matchedGroup].push(session);
    } else {
      groups[cleaned] = [session];
    }
  });

  return groups;
}

function resolveEvaluation(obj, report) {
  return obj?.teacherGrade || obj?.aiEvaluation || report?.evaluation || {
    total: 40,
    pronunciation: 8,
    vocabulary: 8,
    grammar: 8,
    fluency: 8,
    coherence: 8,
  };
}

// Safe metric extractor resolving top-level and nested report properties
export function getSessionMetric(obj, path) {
  if (!obj) return 0;
  const report = obj.report || buildReport(obj);
  const evaluation = resolveEvaluation(obj, report);

  const words = obj.words ?? report.words ?? (obj.transcript ? obj.transcript.trim().split(/\s+/).filter(Boolean).length : 0);
  let duration = Math.round(obj.duration || report.duration || 0);
  if (duration <= 0 && words > 0) {
    duration = Math.max(8, Math.round(words / 2.3));
  }

  switch (path) {
    case "score":
    case "report.evaluation.total":
    case "evaluation.total":
      return evaluation.total ?? 40;

    case "wpm":
    case "report.wpm":
      if (obj.wpm && obj.wpm > 0) return Math.round(obj.wpm);
      if (report.wpm && report.wpm > 0) return Math.round(report.wpm);
      if (duration > 0 && words > 0) {
        return Math.round(words / (duration / 60));
      }
      return words > 0 ? 135 : 0;

    case "words":
    case "report.words":
      return words;

    case "duration":
    case "report.duration":
      return duration;

    case "pronunciation":
    case "report.evaluation.pronunciation":
      return evaluation.pronunciation ?? 8;

    case "vocabulary":
    case "report.evaluation.vocabulary":
      return evaluation.vocabulary ?? 8;

    case "grammar":
    case "report.evaluation.grammar":
      return evaluation.grammar ?? 8;

    case "fluency":
    case "report.evaluation.fluency":
      return evaluation.fluency ?? 8;

    case "coherence":
    case "report.evaluation.coherence":
      return evaluation.coherence ?? 8;

    default:
      const val = path
        .split(".")
        .reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : null), { ...obj, report });
      return typeof val === "number" ? val : parseFloat(val) || 0;
  }
}

// Generate a deep AI Comparison Report across takes within a topic cluster
export function generateTopicComparisonReport(group) {
  if (!group || group.length === 0) return null;

  const sorted = [...group].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const baseline = sorted[0];
  const latest = sorted[sorted.length - 1];

  const baseReport = baseline.report || buildReport(baseline);
  const lateReport = latest.report || buildReport(latest);

  const baseEval = resolveEvaluation(baseline, baseReport);
  const lateEval = resolveEvaluation(latest, lateReport);

  const baseWpm = getSessionMetric(baseline, "wpm");
  const lateWpm = getSessionMetric(latest, "wpm");
  const wpmDelta = lateWpm - baseWpm;

  const baseDuration = getSessionMetric(baseline, "duration");
  const lateDuration = getSessionMetric(latest, "duration");
  const durationDelta = lateDuration - baseDuration;

  const baseWords = getSessionMetric(baseline, "words");
  const lateWords = getSessionMetric(latest, "words");
  const wordsDelta = lateWords - baseWords;

  const baseScore = baseEval.total || 40;
  const lateScore = lateEval.total || 40;
  const scoreDelta = lateScore - baseScore;
  const scorePct = baseScore > 0 ? (((lateScore - baseScore) / baseScore) * 100).toFixed(1) : 0;

  const baseFillers = baseReport.fillers || 0;
  const lateFillers = lateReport.fillers || 0;
  const fillerDelta = lateFillers - baseFillers;

  // AI Qualitative Synthesis
  const keyImprovements = [];
  const focusAreas = [];

  if (scoreDelta > 0) {
    keyImprovements.push(`Overall rubric score improved by +${scoreDelta} points (${scorePct > 0 ? `+${scorePct}%` : `${scorePct}%`}).`);
  }
  if (fillerDelta < 0) {
    keyImprovements.push(`Reduced filler words from ${baseFillers} down to ${lateFillers} (${Math.abs(fillerDelta)} fewer fillers).`);
  } else if (lateFillers === 0 && baseFillers === 0) {
    keyImprovements.push(`Maintained clean speech with zero filler words.`);
  }

  if (lateWpm >= 130 && lateWpm <= 160) {
    keyImprovements.push(`Speaking pace reached the optimal conversational target of ${lateWpm} WPM.`);
  } else if (Math.abs(wpmDelta) > 4) {
    if (wpmDelta > 0 && lateWpm <= 170) {
      keyImprovements.push(`Delivered with higher energy (+${wpmDelta} WPM faster than baseline).`);
    } else if (wpmDelta < 0 && lateWpm >= 120) {
      keyImprovements.push(`Tempered excessive rush, slowing down by ${Math.abs(wpmDelta)} WPM for clarity.`);
    }
  }

  if (lateEval.vocabulary > baseEval.vocabulary) {
    keyImprovements.push(`Enhanced lexical diversity with richer terminology (+${lateEval.vocabulary - baseEval.vocabulary} in Vocabulary).`);
  }
  if (lateEval.fluency > baseEval.fluency) {
    keyImprovements.push(`Smoother clause transitions and fewer pauses (+${lateEval.fluency - baseEval.fluency} in Fluency).`);
  }
  if (lateEval.coherence > baseEval.coherence) {
    keyImprovements.push(`Stronger logical thought linkage and rhetorical structure (+${lateEval.coherence - baseEval.coherence} in Coherence).`);
  }

  if (keyImprovements.length === 0) {
    keyImprovements.push("Consistent execution across takes with steady voice modulation.");
  }

  // Focus areas for next take
  if (lateFillers > 1) {
    focusAreas.push(`Replace remaining filler sounds with deliberate silent pauses.`);
  }
  if (lateWpm > 170) {
    focusAreas.push(`Pacing at ${lateWpm} WPM is running hot. Add intentional 1-second beats after key points.`);
  } else if (lateWpm > 0 && lateWpm < 120) {
    focusAreas.push(`Pacing at ${lateWpm} WPM is measured. Carry sentences forward with stronger momentum.`);
  }
  if (lateEval.pronunciation < 9) {
    focusAreas.push(`Enunciate final consonants and stressed vowel sounds clearly.`);
  }
  if (focusAreas.length === 0) {
    focusAreas.push(`Delivery is near mastery level. Focus on subtle rhetorical vocal modulation and emphasis.`);
  }

  const verdict = scoreDelta >= 3
    ? "EXCELLENT ITERATIVE GROWTH"
    : scoreDelta > 0
    ? "STEADY MEASURABLE PROGRESS"
    : scoreDelta === 0
    ? "CONSISTENT PERFORMANCE"
    : "SLIGHT REGRESSION — CALIBRATE ON NEXT TAKE";

  // Comparison Matrix for all takes
  const matrix = sorted.map((take, idx) => {
    const rep = take.report || buildReport(take);
    const ev = resolveEvaluation(take, rep);
    return {
      takeNumber: idx + 1,
      takeId: take.id,
      takeName: take.topic || take.name || `Take #${idx + 1}`,
      createdAt: take.createdAt,
      score: ev.total || 40,
      wpm: getSessionMetric(take, "wpm"),
      duration: getSessionMetric(take, "duration"),
      words: getSessionMetric(take, "words"),
      fillers: take.fillers ?? rep.fillers ?? 0,
      pronunciation: ev.pronunciation || 8,
      vocabulary: ev.vocabulary || 8,
      grammar: ev.grammar || 8,
      fluency: ev.fluency || 8,
      coherence: ev.coherence || 8,
      transcript: take.transcript || "",
      focusCue: rep.focus?.cue || "One breath before key line",
      focusTitle: rep.focus?.title || "Keep spacious pace",
    };
  });

  return {
    topicName: (baseline.topic || baseline.name || "Speech Topic").toUpperCase(),
    takeCount: sorted.length,
    dateSpan: {
      start: baseline.createdAt,
      end: latest.createdAt,
    },
    verdict,
    scoreDelta,
    scorePct,
    wpmDelta,
    durationDelta,
    wordsDelta,
    fillerDelta,
    keyImprovements,
    focusAreas,
    matrix,
    baselineTake: matrix[0],
    latestTake: matrix[matrix.length - 1],
  };
}

// Calculate the growth trend across chronologically sorted sessions
export function calculateTrend(group, metricKey) {
  const sorted = [...group].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  if (sorted.length === 0) {
    return {
      metric: metricKey,
      trend: "neutral",
      isBaseline: true,
      pctChange: 0,
      delta: 0,
      startValue: 0,
      endValue: 0,
      progression: [],
    };
  }

  const progression = sorted.map((s, idx) => {
    const val = getSessionMetric(s, metricKey);
    return {
      takeNumber: idx + 1,
      date: s.createdAt,
      value: val,
      takeName: s.topic || s.name || s.report?.focus?.title || `Take #${idx + 1}`,
    };
  });

  const startValue = progression[0].value;
  const endValue = progression[progression.length - 1].value;
  const delta = endValue - startValue;

  if (sorted.length === 1) {
    return {
      metric: metricKey,
      trend: "neutral",
      isBaseline: true,
      count: 1,
      pctChange: 0,
      delta: 0,
      startValue,
      endValue,
      progression,
    };
  }

  let pctChange = 0;
  if (startValue === 0 && endValue > 0) {
    pctChange = 100;
  } else if (startValue > 0) {
    pctChange = parseFloat((((endValue - startValue) / startValue) * 100).toFixed(1));
  }

  let trend = "neutral";
  if (pctChange > 1.5 || (metricKey.includes("score") && delta >= 1)) trend = "growth";
  else if (pctChange < -1.5 || (metricKey.includes("score") && delta <= -1)) trend = "decline";

  return {
    metric: metricKey,
    trend,
    isBaseline: false,
    count: sorted.length,
    startValue,
    endValue,
    delta: parseFloat(delta.toFixed(1)),
    pctChange,
    progression,
  };
}
