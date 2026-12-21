import { buildReport } from "./report";

export const PILLARS = ["pronunciation", "vocabulary", "grammar", "fluency", "coherence"];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function extractSpeechFeatures(session) {
  const transcript = (session.transcript || "").trim();
  const report = session.report || buildReport(session);
  const words = report.words || (transcript ? transcript.split(/\s+/).filter(Boolean).length : 0);
  const duration = Math.max(1, Number(session.duration || report.duration || 15));
  const wpm = report.wpm || Math.round(words / (duration / 60));
  const fillers = Number(report.fillers || 0);
  const pauseCount = Number(session.pauseCount || report.pauseCount || 0);

  const tokens = transcript.toLowerCase().match(/\b\w+\b/g) || [];
  const uniqueTokens = new Set(tokens).size;
  const lexicalDiversity = tokens.length > 0 ? uniqueTokens / tokens.length : 0.5;
  const sentences = transcript.split(/[.!?]+/).filter((s) => s.trim()).length || 1;
  const avgSentenceLen = words / sentences;

  const pitchRange = Number(session.prosody?.pitchRangeSemitones || report.prosody?.pitchRangeSemitones || 4.2);
  const clarity = Number(session.accentAnalysis?.intelligibilityScore || ((report.evaluation?.pronunciation || 7.5) * 10));
  const grammarIssuesCount = (report.diagnostics?.grammarIssues || []).reduce((sum, i) => sum + (i.count || 1), 0);

  return {
    wpmNorm: clamp(wpm / 180, 0, 1.5),
    durationNorm: clamp(duration / 180, 0, 1.5),
    wordsNorm: clamp(words / 250, 0, 1.5),
    fillerRate: words > 0 ? clamp(fillers / words, 0, 0.5) * 4 : 0,
    pauseRate: clamp((pauseCount / duration) * 10, 0, 1.5),
    lexicalDiversity: clamp(lexicalDiversity, 0, 1),
    sentenceLenNorm: clamp(avgSentenceLen / 25, 0, 1.5),
    paceOptimal: 1 - clamp(Math.abs(wpm - 140) / 100, 0, 1),
    pitchRangeNorm: clamp(pitchRange / 8, 0, 1.5),
    clarityNorm: clamp(clarity / 100, 0, 1),
    grammarCleanNorm: clamp(1 - grammarIssuesCount / Math.max(4, sentences * 2), 0, 1),
  };
}

const FEATURE_LABELS = [
  { idx: 1, key: "wpmNorm", label: "Speaking Speed (WPM)" },
  { idx: 2, key: "durationNorm", label: "Response Duration" },
  { idx: 3, key: "wordsNorm", label: "Speech Depth / Word Count" },
  { idx: 4, key: "fillerRate", label: "Filler Control" },
  { idx: 5, key: "pauseRate", label: "Pause Rhythm" },
  { idx: 6, key: "lexicalDiversity", label: "Vocabulary Diversity" },
  { idx: 7, key: "sentenceLenNorm", label: "Clause / Sentence Structure" },
  { idx: 8, key: "paceOptimal", label: "Optimal Pace Band" },
  { idx: 9, key: "pitchRangeNorm", label: "Vocal Pitch Expressiveness" },
  { idx: 10, key: "clarityNorm", label: "Accent / Pronunciation Clarity" },
  { idx: 11, key: "grammarCleanNorm", label: "Grammar Cleanliness" },
];

export function explainTeacherModelWeights(model) {
  if (!model || !model.weights || !model.ready) {
    return {
      ready: false,
      summary: `Grade ${Math.max(0, 5 - (model?.sampleCount || 0))} more take(s) to unlock grading pattern transparency.`,
      topDrivers: [],
    };
  }

  const importance = FEATURE_LABELS.map((feat) => {
    let mag = 0;
    let signed = 0;
    PILLARS.forEach((pillar) => {
      const w = model.weights?.[pillar]?.[feat.idx] || 0;
      mag += Math.abs(w);
      signed += w;
    });
    return {
      label: feat.label,
      magnitude: mag,
      direction: signed >= 0 ? "rewards" : "penalizes",
    };
  });

  const totalMag = importance.reduce((sum, item) => sum + item.magnitude, 0) || 1;
  const normalized = importance
    .map((item) => ({
      ...item,
      sharePct: Math.round((item.magnitude / totalMag) * 100),
    }))
    .sort((a, b) => b.sharePct - a.sharePct);

  const top3 = normalized.slice(0, 3);
  const summary = top3.length
    ? `Your grading model (${model.sampleCount} takes, ±${model.maeTotal ?? 0} MAE) weighs ${top3[0].label} (${top3[0].sharePct}%) and ${top3[1]?.label || "Fluency"} (${top3[1]?.sharePct || 0}%) most strongly.`
    : "Model calibrated.";

  return {
    ready: true,
    summary,
    topDrivers: top3,
  };
}

function featureObjToVector(f) {
  // Include bias term 1 at index 0 (defaults preserve compatibility with older sessions)
  return [
    1,
    f.wpmNorm || 0,
    f.durationNorm || 0,
    f.wordsNorm || 0,
    f.fillerRate || 0,
    f.pauseRate || 0,
    f.lexicalDiversity || 0,
    f.sentenceLenNorm || 0,
    f.paceOptimal || 0,
    f.pitchRangeNorm ?? 0.52,
    f.clarityNorm ?? 0.78,
    f.grammarCleanNorm ?? 0.8,
  ];
}

// Solve (X^T X + lambda * I) w = X^T y via Gaussian elimination
function fitRidgeRegression(X, y, lambda = 1.5) {
  const n = X.length;
  const d = X[0].length;
  const A = Array.from({ length: d }, () => new Array(d).fill(0));
  const b = new Array(d).fill(0);

  for (let i = 0; i < n; i++) {
    const row = X[i];
    for (let j = 0; j < d; j++) {
      b[j] += row[j] * y[i];
      for (let k = 0; k < d; k++) {
        A[j][k] += row[j] * row[k];
      }
    }
  }

  // Regularize weights (skip bias term index 0)
  for (let j = 1; j < d; j++) {
    A[j][j] += lambda;
  }
  A[0][0] += 1e-6;

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let row = col + 1; row < d; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) {
        pivot = row;
      }
    }
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];

    const diag = Math.abs(A[col][col]) < 1e-8 ? 1e-8 : A[col][col];
    for (let row = col + 1; row < d; row++) {
      const factor = A[row][col] / diag;
      b[row] -= factor * b[col];
      for (let k = col; k < d; k++) {
        A[row][k] -= factor * A[col][k];
      }
    }
  }

  const w = new Array(d).fill(0);
  for (let row = d - 1; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < d; k++) {
      sum -= A[row][k] * w[k];
    }
    w[row] = sum / (Math.abs(A[row][row]) < 1e-8 ? 1e-8 : A[row][row]);
  }
  return w;
}

function dot(w, x) {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += (w[i] || 0) * (x[i] || 0);
  return s;
}

export function trainTeacherModel(sessions = []) {
  const graded = sessions.filter(
    (s) => s.teacherGrade && typeof s.teacherGrade.total === "number"
  );

  if (graded.length < 3) {
    return {
      sampleCount: graded.length,
      maeTotal: null,
      weights: {},
      ready: false,
      updatedAt: new Date().toISOString(),
    };
  }

  const X = graded.map((s) => featureObjToVector(s.features || extractSpeechFeatures(s)));
  const weights = {};

  PILLARS.forEach((pillar) => {
    const y = graded.map((s) => Number(s.teacherGrade?.[pillar] ?? 7));
    weights[pillar] = fitRidgeRegression(X, y, 2.0);
  });

  // Compute Leave-One-Out Cross-Validation (LOOCV) MAE for honest generalization accuracy
  let loocvErrSum = 0;
  let trainErrSum = 0;
  const runLoocv = graded.length >= 5 && graded.length <= 60;

  graded.forEach((s, idx) => {
    const trainPred = PILLARS.reduce((sum, p) => {
      const val = clamp(Math.round(dot(weights[p], X[idx])), 1, 10);
      return sum + val;
    }, 0);
    trainErrSum += Math.abs(trainPred - Number(s.teacherGrade.total || 0));

    if (runLoocv) {
      const Xsub = X.filter((_, j) => j !== idx);
      const looPred = PILLARS.reduce((sum, p) => {
        const ySub = graded.filter((_, j) => j !== idx).map((g) => Number(g.teacherGrade?.[p] ?? 7));
        const wSub = fitRidgeRegression(Xsub, ySub, 2.5);
        return sum + clamp(Math.round(dot(wSub, X[idx])), 1, 10);
      }, 0);
      loocvErrSum += Math.abs(looPred - Number(s.teacherGrade.total || 0));
    }
  });

  const maeTotal = runLoocv
    ? Math.round((loocvErrSum / graded.length) * 10) / 10
    : Math.round((trainErrSum / graded.length) * 10) / 10;

  return {
    sampleCount: graded.length,
    maeTotal,
    maeMethod: runLoocv ? "LOOCV" : "train",
    weights,
    ready: graded.length >= 5,
    updatedAt: new Date().toISOString(),
  };
}

export function predictWithTeacherModel(session, baselineEvaluation, model) {
  if (!model || !model.weights || model.sampleCount < 5) {
    return {
      ...baselineEvaluation,
      calibrated: false,
      sampleCount: model?.sampleCount || 0,
    };
  }

  const vec = featureObjToVector(session.features || extractSpeechFeatures(session));
  // Smoothly blend baseline -> teacher ML as graded samples grow (0.3 at 5 -> 0.85 at 20+)
  const alpha = clamp(0.3 + ((model.sampleCount - 5) / 15) * 0.55, 0.3, 0.85);

  const predicted = {};
  let total = 0;

  PILLARS.forEach((pillar) => {
    const mlVal = model.weights[pillar] ? clamp(dot(model.weights[pillar], vec), 1, 10) : baselineEvaluation[pillar];
    const baseVal = Number(baselineEvaluation[pillar] || 7);
    const blended = clamp(Math.round((1 - alpha) * baseVal + alpha * mlVal), 1, 10);
    predicted[pillar] = blended;
    total += blended;
  });

  return {
    ...predicted,
    total,
    max: 50,
    calibrated: true,
    sampleCount: model.sampleCount,
    blendAlpha: Math.round(alpha * 100),
  };
}

export function getEffectiveEvaluation(session) {
  if (session?.teacherGrade && typeof session.teacherGrade.total === "number") {
    return session.teacherGrade;
  }
  return session?.aiEvaluation || session?.report?.evaluation || buildReport(session).evaluation;
}

export function generateClassTopicRemark(topicName, topicSessions = []) {
  if (!topicSessions.length) {
    return `No student submissions recorded for "${topicName}" yet.`;
  }

  const count = topicSessions.length;
  const scores = topicSessions.map((s) => getEffectiveEvaluation(s)?.total || 0);
  const avgScore = Math.round((scores.reduce((a, b) => a + b, 0) / count) * 10) / 10;

  const wpms = topicSessions.map((s) => s.wpm || s.report?.wpm || 0).filter((w) => w > 0);
  const avgWpm = wpms.length ? Math.round(wpms.reduce((a, b) => a + b, 0) / wpms.length) : 0;

  const fillers = topicSessions.map((s) => s.fillers ?? s.report?.fillers ?? 0);
  const avgFillers = Math.round((fillers.reduce((a, b) => a + b, 0) / count) * 10) / 10;

  const pillarAvgs = PILLARS.map((p) => ({
    pillar: p,
    avg: topicSessions.reduce((sum, s) => sum + (getEffectiveEvaluation(s)?.[p] || 0), 0) / count,
  })).sort((a, b) => a.avg - b.avg);

  const weakest = pillarAvgs[0];
  const strongest = pillarAvgs[pillarAvgs.length - 1];

  const paceNote =
    avgWpm === 0
      ? "pacing data pending"
      : avgWpm < 115
      ? `deliberate pacing (${avgWpm} WPM)`
      : avgWpm > 165
      ? `rushed pacing (${avgWpm} WPM)`
      : `steady pacing (${avgWpm} WPM)`;

  return `Across ${count} student${count === 1 ? "" : "s"} on "${topicName}", the class averaged ${avgScore}/50 with ${paceNote} and ${avgFillers} avg fillers. Strongest ASL pillar: ${strongest.pillar} (${strongest.avg.toFixed(1)}/10); priority area to coach: ${weakest.pillar} (${weakest.avg.toFixed(1)}/10).`;
}

export function generateStudentProgressRemark(studentName, studentTakes = []) {
  if (!studentTakes.length) {
    return `${studentName} has no recorded ASL takes yet.`;
  }

  const sorted = [...studentTakes].sort(
    (a, b) => (a.topicIndex ?? 0) - (b.topicIndex ?? 0) || new Date(a.createdAt) - new Date(b.createdAt)
  );

  const latest = sorted[sorted.length - 1];
  const latestEval = getEffectiveEvaluation(latest);
  const latestScore = latestEval?.total || 0;
  const latestWpm = latest.wpm || latest.report?.wpm || 0;
  const latestFillers = latest.fillers ?? latest.report?.fillers ?? 0;

  const weakestLatest = PILLARS.map((p) => ({ p, v: latestEval?.[p] || 0 })).sort((a, b) => a.v - b.v)[0];

  if (sorted.length === 1) {
    return `${studentName} scored ${latestScore}/50 on "${latest.topic}" (${latestWpm} WPM, ${latestFillers} fillers). Early focus for next topic: strengthen ${weakestLatest.p} (${weakestLatest.v}/10).`;
  }

  const first = sorted[0];
  const firstScore = getEffectiveEvaluation(first)?.total || 0;
  const firstFillers = first.fillers ?? first.report?.fillers ?? 0;
  const delta = latestScore - firstScore;
  const fillerDelta = latestFillers - firstFillers;

  const growthPhrase =
    delta > 0
      ? `improved by +${delta} pts (${firstScore} -> ${latestScore}/50)`
      : delta < 0
      ? `dipped by ${delta} pts (${firstScore} -> ${latestScore}/50)`
      : `held steady at ${latestScore}/50`;

  const fillerPhrase =
    fillerDelta < 0
      ? `while cutting fillers by ${Math.abs(fillerDelta)}`
      : fillerDelta > 2
      ? `though fillers increased by +${fillerDelta}`
      : `with consistent filler control (${latestFillers})`;

  return `Across ${sorted.length} topics (${first.topic} -> ${latest.topic}), ${studentName} ${growthPhrase} ${fillerPhrase} at ${latestWpm} WPM. Next ASL target: ${weakestLatest.p} (${weakestLatest.v}/10).`;
}
