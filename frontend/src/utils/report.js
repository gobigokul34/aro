import { generateSyntheticEnvelope } from "./amplitudeEnvelope";
import { estimateProsodyFallback } from "./prosodyAnalyzer";
import { computeAccentAwareAdjustments, estimateTier1AccentDistribution } from "./accentProfiles";

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));

export const BROWN_RUBRIC_DESCRIPTORS = {
  grammar: {
    1: "Grammar errors are frequent, though basic meaning can be understood.",
    2: "Handles elementary constructions accurately, lacking confident control of complex clauses.",
    3: "Good structural control across practical, social, and academic topics.",
    4: "Accurate across professional/academic structures; grammar errors are rare.",
    5: "Complete grammatical precision equivalent to an educated fluent speaker.",
  },
  vocabulary: {
    1: "Speaking vocabulary limited to elementary needs.",
    2: "Sufficient to express ideas simply with some circumlocutions.",
    3: "Broad enough for practical and formal topics; rarely gropes for a word.",
    4: "High degree of precision across topics within experience.",
    5: "Rich breadth including nuanced expressions, idioms, and precise terminology.",
  },
  comprehension: {
    1: "Limited topic response; relies on simple statements or repetition.",
    2: "Addresses core gist of non-technical topics.",
    3: "Clear, complete topic engagement at a normal rate of speech.",
    4: "Handles nuanced aspects of the topic with logical cohesion.",
    5: "Full, effortless command and development of the topic.",
  },
  fluency: {
    1: "Frequent breakdowns or hesitations interfere with flow.",
    2: "Handles introductions and everyday topics with confidence but limited ease.",
    3: "Discusses topics with reasonable ease; rarely gropes for words.",
    4: "High fluency across structured and spontaneous topics.",
    5: "Complete, effortless fluency and natural rhythm.",
  },
  pronunciation: {
    1: "Frequent pronunciation errors; requires careful listener effort.",
    2: "Accent is intelligible though noticeable sound substitutions occur.",
    3: "Errors never interfere with understanding; accent may remain distinct.",
    4: "Pronunciation errors are quite rare; high global intelligibility.",
    5: "Clear, effortless articulation fully intelligible to any listener.",
  },
};

const FILLER_PATTERNS = [
  { key: "um", regex: /\bum+\b/gi },
  { key: "uh", regex: /\buh+\b/gi },
  { key: "like", regex: /\blike\b/gi },
  { key: "actually", regex: /\bactually\b/gi },
  { key: "basically", regex: /\bbasically\b/gi },
  { key: "you know", regex: /\byou know\b/gi },
  { key: "so", regex: /\bso\b/gi },
  { key: "kind of", regex: /\bkind of\b/gi },
  { key: "sort of", regex: /\bsort of\b/gi },
];

const DISCOURSE_MARKERS = [
  "first", "second", "finally", "however", "therefore", "because", "although",
  "moreover", "furthermore", "meanwhile", "for example", "in conclusion",
  "on the other hand", "overall", "additionally", "while", "since", "instead",
];

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "is", "are", "was", "were", "be", "been", "am", "it",
  "this", "that", "these", "those", "i", "you", "he", "she", "we", "they",
  "my", "your", "his", "her", "our", "their", "have", "has", "had", "do", "does",
  "did", "not", "as", "if", "so", "very", "just", "about", "there", "here",
]);

function analyzeLinguistics(transcript = "", topic = "") {
  const clean = (transcript || "").trim();
  const lower = clean.toLowerCase();
  const tokens = lower.match(/\b[a-z']+\b/g) || [];
  const words = tokens.length;

  const fillerBreakdown = {};
  let fillers = 0;
  FILLER_PATTERNS.forEach(({ key, regex }) => {
    const matches = lower.match(regex) || [];
    if (matches.length > 0) {
      fillerBreakdown[key] = matches.length;
      fillers += matches.length;
    }
  });

  const sentences = clean
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const phrases = sentences.length || (words ? 1 : 0);
  const wordsPerPhrase = phrases ? Math.round(words / phrases) : 0;

  // Deterministic grammar issue heuristics
  const grammarIssues = [];

  const svMatches = lower.match(/\b(he|she|it)\s+(don't|have|are|were)\b|\b(they|we|you)\s+(is|was|has)\b|\bi\s+(is|are|has)\b/g) || [];
  if (svMatches.length > 0) {
    grammarIssues.push({
      id: "subject_verb_agreement",
      label: "Subject-Verb Agreement",
      count: svMatches.length,
      examples: svMatches.slice(0, 3),
    });
  }

  const repeatMatches = lower.match(/\b([a-z]{2,})\s+\1\b/g) || [];
  if (repeatMatches.length > 0) {
    grammarIssues.push({
      id: "word_repetition",
      label: "Word Repetition / Restart",
      count: repeatMatches.length,
      examples: repeatMatches.slice(0, 3),
    });
  }

  const longSentences = sentences.filter((s) => s.split(/\s+/).length > 34);
  if (longSentences.length > 0) {
    grammarIssues.push({
      id: "run_on_clauses",
      label: "Run-On Clauses",
      count: longSentences.length,
      examples: longSentences.slice(0, 1).map((s) => `${s.slice(0, 55)}...`),
    });
  }

  const shortFragments = sentences.filter((s) => {
    const len = s.split(/\s+/).filter(Boolean).length;
    return len > 0 && len <= 3;
  });
  if (sentences.length >= 3 && shortFragments.length / sentences.length >= 0.35) {
    grammarIssues.push({
      id: "short_fragments",
      label: "Fragmented Utterances",
      count: shortFragments.length,
      examples: shortFragments.slice(0, 2),
    });
  }

  const connectorHits = DISCOURSE_MARKERS.filter((m) => lower.includes(m));
  if (words >= 35 && connectorHits.length === 0) {
    grammarIssues.push({
      id: "missing_connectors",
      label: "Few Transition Connectors",
      count: 1,
      examples: ["Add linkers like 'because', 'however', or 'for example'"],
    });
  }

  // Vocabulary richness (Guiraud's Root TTR is length-invariant)
  const uniqueWords = new Set(tokens).size;
  const ttr = words > 0 ? uniqueWords / words : 0;
  const guiraudIndex = words > 0 ? uniqueWords / Math.sqrt(words) : 0;
  const contentWords = tokens.filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const advancedWords = contentWords.filter((w) => w.length >= 7);
  const advancedRatio = contentWords.length > 0 ? advancedWords.length / contentWords.length : 0;

  // Topic comprehension relevance
  const topicTokens = (topic || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

  let topicRelevancePct = words >= 18 ? 72 : 52;
  if (topicTokens.length > 0 && words > 0) {
    const matched = topicTokens.filter((tk) => lower.includes(tk) || tokens.some((w) => w.startsWith(tk.slice(0, 4))));
    const overlapRatio = matched.length / topicTokens.length;
    topicRelevancePct = clamp(55 + overlapRatio * 35 + Math.min(10, connectorHits.length * 3), 40, 100);
  }

  // Intelligibility token check (low ratio of 1-letter artifacts / repeated syllables)
  const garbledTokens = tokens.filter((t) => t.length === 1 && t !== "i" && t !== "a").length;
  const tokenClarityRatio = words > 0 ? Math.max(0, 1 - (garbledTokens + repeatMatches.length) / words) : 0.8;

  return {
    words,
    fillers,
    fillerBreakdown,
    phrases,
    wordsPerPhrase,
    grammarIssues,
    connectorHits,
    uniqueWords,
    ttr: Math.round(ttr * 100) / 100,
    guiraudIndex: Math.round(guiraudIndex * 100) / 100,
    advancedRatio: Math.round(advancedRatio * 100) / 100,
    topicRelevancePct,
    tokenClarityRatio: Math.round(tokenClarityRatio * 100) / 100,
  };
}

export function buildReport({
  transcript = "",
  duration = 0,
  language = "Detected automatically",
  pauseCount = 0,
  envelope = null,
  prosody = null,
  accentAnalysis = null,
  topic = "",
  accentOverride = null,
  scoringMode = "native-fair",
  targetAccentId = null,
  wasmGrammarLints = null,
}) {
  const ling = analyzeLinguistics(transcript, topic);

  // Merge Rust-Wasm Harper grammar lints when available (deduped by category id)
  if (wasmGrammarLints && !wasmGrammarLints.skipped && wasmGrammarLints.engine === "harper-wasm") {
    if (Array.isArray(wasmGrammarLints.issues) && wasmGrammarLints.issues.length > 0) {
      const byId = new Map(ling.grammarIssues.map((g) => [g.id, { ...g }]));
      wasmGrammarLints.issues.forEach((hIssue) => {
        if (byId.has(hIssue.id)) {
          const prev = byId.get(hIssue.id);
          prev.count = Math.max(prev.count, hIssue.count);
          prev.examples = [...new Set([...(hIssue.examples || []), ...(prev.examples || [])])].slice(0, 3);
          prev.source = "harper-wasm";
        } else {
          byId.set(hIssue.id, { ...hIssue });
        }
      });
      ling.grammarIssues = Array.from(byId.values());
    }
    ling.grammarEngine = "harper-wasm";
    ling.rawGrammarLints = wasmGrammarLints.rawLints || [];
  } else {
    ling.grammarEngine = "js-rules";
    ling.rawGrammarLints = [];
  }
  const words = ling.words;
  const fillers = ling.fillers;
  const wpm = duration > 0 ? Math.round(words / (duration / 60)) : 0;
  const phrases = ling.phrases;
  const wordsPerPhrase = ling.wordsPerPhrase;

  const envelopePoints = envelope && envelope.length > 0
    ? envelope
    : generateSyntheticEnvelope(duration || 10, pauseCount);

  const prosodyStats = prosody || estimateProsodyFallback(duration, words, pauseCount, envelopePoints);

  const peaks = envelopePoints.map((p) => p.peak);
  const rmsValues = envelopePoints.map((p) => p.rms);
  const maxPeak = Math.max(...peaks, 0.01);
  const avgRms = rmsValues.reduce((acc, v) => acc + v, 0) / (rmsValues.length || 1);

  const peakDb = maxPeak > 0.01 ? Math.round(20 * Math.log10(maxPeak)) : -40;
  const rmsDb = avgRms > 0.01 ? Math.round(20 * Math.log10(avgRms)) : -36;
  const dynamicRangeDb = Math.max(6, Math.abs(peakDb - rmsDb) * 2.2);

  // Actionable coaching focus
  let focus = {
    title: "Keep the spacious pace",
    detail: "Your delivery is balanced. Keep trusting the short pauses around your most important sentences.",
    cue: "One breath before the key line",
  };

  if (fillers >= 3) {
    focus = {
      title: "Trade fillers for a breath",
      detail: `We caught ${fillers} filler word${fillers === 1 ? "" : "s"}. Let one quiet beat carry the thought instead of filling it.`,
      cue: "Pause, then continue",
    };
  } else if (wpm > 170) {
    focus = {
      title: "Give the idea more air",
      detail: `At ${wpm} WPM, your strongest sentence can rush past the room. Slow its landing by one beat.`,
      cue: "One count after the point",
    };
  } else if (wpm > 0 && wpm < 100) {
    focus = {
      title: "Carry the thought forward",
      detail: `At ${wpm} WPM, there is room for more momentum. Link two short ideas before you pause.`,
      cue: "Complete the thought first",
    };
  } else if (prosodyStats.intonationClass === "monotone" && words >= 15) {
    focus = {
      title: "Add vocal emphasis on key nouns",
      detail: `Pitch variation was narrow (${prosodyStats.pitchRangeSemitones} semitones). Lift pitch slightly on the core word in each sentence.`,
      cue: "Stress one anchor word per line",
    };
  } else if (ling.grammarIssues.length > 0) {
    focus = {
      title: `Tighten ${ling.grammarIssues[0].label.toLowerCase()}`,
      detail: `Detected ${ling.grammarIssues[0].label.toLowerCase()} in this take. Slowing slightly at clause boundaries helps lock in clean syntax.`,
      cue: "Finish each clause cleanly",
    };
  } else if (pauseCount === 0 && words > 20) {
    focus = {
      title: "Place one intentional pause",
      detail: "Your flow is clear. Try giving the room one deliberate beat after the central idea.",
      cue: "Pause after the headline",
    };
  }

  // Accent-aware fairness profile (Indian, US, UK, Australian, East/SE Asian, Eastern European, Canadian)
  const detectedAccent =
    accentAnalysis?.detectedAccent ||
    estimateTier1AccentDistribution({
      transcript,
      prosody: prosodyStats,
      l1Patterns: accentAnalysis?.l1Patterns || [],
    });

  const resolvedAccentId = accentOverride || detectedAccent.primary || "international";
  const accentAdj = computeAccentAwareAdjustments({
    detectedAccentId: resolvedAccentId,
    scoringMode: accentAnalysis?.scoringMode || scoringMode,
    targetAccentId: accentAnalysis?.targetAccentId || targetAccentId,
    wpm,
    prosody: prosodyStats,
    l1Patterns: accentAnalysis?.l1Patterns || [],
  });
  const [fairMinWpm, fairMaxWpm] = accentAdj.wpmBand;

  // Deterministic 5-Pillar Scoring (/10 each, /50 total) — zero random hashing, accent-fair
  // 1. Fluency (/10)
  const fillerRate = words > 0 ? fillers / words : 0;
  let fluency = 9.2;
  if (words < 12) fluency -= 2.5;
  if (wpm > 0 && (wpm < fairMinWpm - 20 || wpm > fairMaxWpm + 20)) fluency -= 2.0;
  else if (wpm > 0 && (wpm < fairMinWpm || wpm > fairMaxWpm)) fluency -= 0.9;
  if (fillerRate > 0.08) fluency -= 2.5;
  else if (fillerRate > 0.04) fluency -= 1.3;
  else if (fillers >= 2) fluency -= 0.5;
  if (prosodyStats.speechRatio < 0.55) fluency -= 0.8;
  fluency += accentAdj.fluencyBonus;
  fluency = clamp(fluency, 3, 10);

  // 2. Vocabulary (/10)
  let vocabulary = 6.5;
  if (words >= 25) vocabulary += 1.0;
  if (words >= 60) vocabulary += 0.5;
  if (ling.guiraudIndex >= 5.2) vocabulary += 1.5;
  else if (ling.guiraudIndex >= 4.0) vocabulary += 0.8;
  else if (words >= 25 && ling.guiraudIndex < 3.2) vocabulary -= 1.2;
  if (ling.advancedRatio >= 0.28) vocabulary += 1.0;
  else if (ling.advancedRatio >= 0.16) vocabulary += 0.5;
  if (words < 12) vocabulary -= 2.0;
  vocabulary = clamp(vocabulary, 3, 10);

  // 3. Grammar (/10)
  let grammar = 8.8;
  if (words < 12) grammar -= 2.5;
  const issuePenalty = ling.grammarIssues.reduce((sum, item) => {
    if (item.id === "subject_verb_agreement") return sum + Math.min(2.5, item.count * 1.1);
    if (item.id === "word_repetition") return sum + Math.min(1.5, item.count * 0.6);
    if (item.id === "run_on_clauses") return sum + 1.0;
    if (item.id === "short_fragments") return sum + 1.2;
    if (item.id === "missing_connectors") return sum + 0.7;
    return sum + 0.5;
  }, 0);
  grammar -= issuePenalty;
  if (ling.connectorHits.length >= 2) grammar += 0.8;
  if (wordsPerPhrase >= 8 && wordsPerPhrase <= 22) grammar += 0.5;
  grammar = clamp(grammar, 3, 10);

  // 4. Pronunciation & Clarity (/10) — uses Wasm Accent/Phoneme intelligibility + accent fairness + SNR Noise Gate
  let pronunciation = 7.4;
  if (accentAnalysis && typeof accentAnalysis.intelligibilityScore === "number") {
    pronunciation = 2 + (accentAnalysis.intelligibilityScore / 100) * 7.8;
  } else {
    pronunciation += (ling.tokenClarityRatio - 0.85) * 6;
    if (prosodyStats.intonationClass === "expressive") pronunciation += 1.0;
    else if (prosodyStats.intonationClass === "balanced") pronunciation += 0.5;
    else if (prosodyStats.intonationClass === "monotone") pronunciation -= 0.8;
    if (prosodyStats.energyModulation >= 0.3 && prosodyStats.energyModulation <= 0.85) pronunciation += 0.6;
    if (words < 10) pronunciation -= 1.8;
  }
  pronunciation += accentAdj.pronunciationBonus;
  // SNR Noise Gate fairness: don't let noisy classroom ambient sound harshly drop pronunciation below 6
  const isNoisyRoom = prosodyStats.audioQuality === "noisy";
  if (isNoisyRoom && pronunciation < 6.5) {
    pronunciation = Math.min(7.0, pronunciation + 1.0);
  }
  pronunciation = clamp(pronunciation, 3, 10);

  // 5. Comprehension & Coherence (/10)
  let coherence = 6.0 + (ling.topicRelevancePct / 100) * 3.0;
  if (phrases >= 3) coherence += 0.8;
  else if (phrases <= 1 && words >= 15) coherence -= 1.0;
  if (ling.connectorHits.length >= 2) coherence += 0.7;
  if (words < 12) coherence -= 2.0;
  coherence = clamp(coherence, 3, 10);

  const evaluation = {
    pronunciation,
    vocabulary,
    grammar,
    fluency,
    coherence,
    total: pronunciation + vocabulary + grammar + fluency + coherence,
    max: 50,
  };

  // Brown (2001) 1-5 scale mapping (/25 total) with official descriptors
  const toBrown = (score10) => clamp(Math.ceil(score10 / 2), 1, 5);
  const brownScale = {
    grammar: toBrown(grammar),
    vocabulary: toBrown(vocabulary),
    comprehension: toBrown(coherence),
    fluency: toBrown(fluency),
    pronunciation: toBrown(pronunciation),
  };
  brownScale.total =
    brownScale.grammar +
    brownScale.vocabulary +
    brownScale.comprehension +
    brownScale.fluency +
    brownScale.pronunciation;
  brownScale.max = 25;

  return {
    words,
    fillers,
    wpm,
    pauseCount,
    phrases,
    wordsPerPhrase,
    language,
    duration,
    focus,
    evaluation,
    brownScale,
    prosody: prosodyStats,
    detectedAccent,
    accentScoring: accentAdj,
    diagnostics: ling,
    peakDb: `${peakDb} dB`,
    rmsDb: `${rmsDb} dB`,
    dynamicRangeDb: `${Math.round(dynamicRangeDb)} dB`,
    envelopePoints,
    graph: [
      { label: "PEAK DYNAMICS", value: clamp(100 + peakDb * 2), detail: `${peakDb} dB peak loudness` },
      { label: "RMS ENERGY", value: clamp(100 + rmsDb * 2.2), detail: `${rmsDb} dB average energy` },
      { label: "PITCH RANGE", value: clamp(prosodyStats.pitchRangeSemitones * 13), detail: `${prosodyStats.pitchRangeSemitones} st (${prosodyStats.intonationClass})` },
      { label: "PAUSE SILENCES", value: clamp(pauseCount * 22), detail: `${pauseCount} pause beat${pauseCount === 1 ? "" : "s"}` },
    ],
  };
}
