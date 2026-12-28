export const ACCENT_PROFILES = {
  indian: {
    id: "indian",
    label: "Indian English",
    shortLabel: "Indian",
    wpmBand: [120, 170],
    npviBand: [28, 48],
    rhotic: "variable",
    nonPenalizedMarkers: ["syllable_timed_rhythm", "vowel_length", "unaspirated_stops"],
    fairnessNote: "Indian English Fairness: syllable-timed cadence and crisp unaspirated stops are treated as valid regional style, not errors.",
    clarityFocus: "Word-stress contrast, /v/-/w/ & /θ/ minimal pairs, and pacing under 175 WPM.",
  },
  us: {
    id: "us",
    label: "US English (General American)",
    shortLabel: "US",
    wpmBand: [125, 160],
    npviBand: [42, 62],
    rhotic: "rhotic",
    nonPenalizedMarkers: ["vowel_length"],
    fairnessNote: "US English Fairness: rhotic /r/ and flapped /t/ are standard; scored on clarity, crisp endings, and filler control.",
    clarityFocus: "Filler control, crisp final consonants, and avoiding fast mumbling.",
  },
  uk: {
    id: "uk",
    label: "UK English (British)",
    shortLabel: "UK",
    wpmBand: [120, 155],
    npviBand: [40, 60],
    rhotic: "non-rhotic",
    nonPenalizedMarkers: ["non_rhotic_r", "vowel_length"],
    fairnessNote: "UK English Fairness: non-rhotic post-vocalic /r/ and broad vowels are never penalized.",
    clarityFocus: "Consonant release clarity, pacing stability, and expressive emphasis.",
  },
  australian: {
    id: "australian",
    label: "Australian / NZ English",
    shortLabel: "Australian",
    wpmBand: [125, 165],
    npviBand: [40, 60],
    rhotic: "non-rhotic",
    nonPenalizedMarkers: ["non_rhotic_r", "rising_terminal", "vowel_length"],
    fairnessNote: "Australian/NZ Fairness: non-rhotic /r/ and upward sentence intonation are respected as natural regional prosody.",
    clarityFocus: "Clear vowel separation at brisk tempos and deliberate sentence pauses.",
  },
  east_asian: {
    id: "east_asian",
    label: "East / SE Asian English",
    shortLabel: "East/SE Asian",
    wpmBand: [110, 155],
    npviBand: [30, 52],
    rhotic: "variable",
    nonPenalizedMarkers: ["syllable_timed_rhythm"],
    fairnessNote: "East/SE Asian Fairness: syllable-timed flow and regional vowel tone are respected; focus stays on intelligibility.",
    clarityFocus: "Final consonant clusters (-ed/-s/-t), /l/-/r/ & /θ/ clarity, and steady phrasing.",
  },
  eastern_european: {
    id: "eastern_european",
    label: "Eastern European English",
    shortLabel: "E. European",
    wpmBand: [110, 155],
    npviBand: [34, 54],
    rhotic: "rhotic",
    nonPenalizedMarkers: ["syllable_timed_rhythm"],
    fairnessNote: "Eastern European Fairness: strong consonant clarity and regional cadence are respected; scored on global intelligibility.",
    clarityFocus: "Vowel length contrasts, /θ, ð/ dental airflow, and /v/-/w/ distinction.",
  },
  canadian: {
    id: "canadian",
    label: "Canadian English",
    shortLabel: "Canadian",
    wpmBand: [125, 160],
    npviBand: [42, 60],
    rhotic: "rhotic",
    nonPenalizedMarkers: ["vowel_length"],
    fairnessNote: "Canadian English Fairness: rhotic /r/ and Canadian vowel raising are fully accepted.",
    clarityFocus: "Filler control, pacing, and expressive pitch contrast.",
  },
  international: {
    id: "international",
    label: "Global / Neutral English",
    shortLabel: "Global",
    wpmBand: [120, 160],
    npviBand: [34, 58],
    rhotic: "variable",
    nonPenalizedMarkers: ["syllable_timed_rhythm", "non_rhotic_r"],
    fairnessNote: "Global Intelligibility Mode: accent-neutral evaluation prioritizing clarity, structure, and communicative ease.",
    clarityFocus: "Clear articulation, structured discourse markers, and balanced pace.",
  },
};

export const ACCENT_ORDER = [
  "indian",
  "us",
  "uk",
  "australian",
  "east_asian",
  "eastern_european",
  "canadian",
  "international",
];

// Normalize labels from Hugging Face CommonVoice / SpeechBrain / Wav2Vec2 accent models
export function normalizeModelAccentLabel(raw = "") {
  const s = String(raw || "").toLowerCase().trim();
  if (s.includes("india") || s.includes("southasia") || s.includes("hindi") || s.includes("tamil")) return "indian";
  if (s === "us" || s.includes("american") || s.includes("united states")) return "us";
  if (s.includes("england") || s.includes("british") || s === "uk" || s.includes("scot") || s.includes("wales") || s.includes("ireland") || s.includes("irish")) return "uk";
  if (s.includes("austral") || s.includes("newzealand") || s.includes("zealand") || s === "au" || s === "nz") return "australian";
  if (s.includes("hongkong") || s.includes("singapore") || s.includes("philipp") || s.includes("malays") || s.includes("china") || s.includes("japan") || s.includes("korea") || s.includes("vietnam") || s.includes("east_asia")) return "east_asian";
  if (s.includes("russia") || s.includes("pol") || s.includes("ukrain") || s.includes("slav") || s.includes("east_euro") || s.includes("eastern")) return "eastern_european";
  if (s.includes("canad")) return "canadian";
  return "international";
}

export function getAccentProfile(accentId = "international") {
  return ACCENT_PROFILES[accentId] || ACCENT_PROFILES.international;
}

// Convert raw class weights into a sorted 100%-normalized distribution
export function normalizeAccentDistribution(scoreMap, source = "tier1-acoustic-prior") {
  const keys = ["indian", "us", "uk", "australian", "east_asian", "eastern_european", "canadian"];
  const rawEntries = keys.map((id) => ({
    id,
    raw: Math.max(0.01, Number(scoreMap[id] || 0.01)),
  }));

  const sum = rawEntries.reduce((acc, e) => acc + e.raw, 0) || 1;
  const exact = rawEntries.map((e) => {
    const exactPct = (e.raw / sum) * 100;
    const floored = Math.floor(exactPct);
    return {
      id: e.id,
      label: ACCENT_PROFILES[e.id].label,
      shortLabel: ACCENT_PROFILES[e.id].shortLabel,
      pct: Math.max(1, floored),
      rem: exactPct - floored,
    };
  });

  // Distribute remaining percentage points by largest remainder (Hamilton method) so order never inverts
  let diff = 100 - exact.reduce((acc, e) => acc + e.pct, 0);
  const byRem = [...exact].sort((a, b) => b.rem - a.rem);
  let idx = 0;
  while (diff > 0 && byRem.length > 0) {
    byRem[idx % byRem.length].pct += 1;
    diff -= 1;
    idx += 1;
  }
  while (diff < 0 && byRem.length > 0) {
    const candidate = byRem[byRem.length - 1 - (idx % byRem.length)];
    if (candidate.pct > 1) {
      candidate.pct -= 1;
      diff += 1;
    }
    idx += 1;
    if (idx > 20) break;
  }

  const sorted = exact
    .map(({ rem, ...rest }) => rest)
    .sort((a, b) => b.pct - a.pct);

  const top = sorted[0];
  const confidence =
    top.pct >= 60 ? "high" : top.pct >= 40 ? "likely" : "mixed";

  return {
    primary: top.id,
    primaryLabel: top.label,
    primaryPct: top.pct,
    confidence,
    likelyBadge: `${top.shortLabel} (${top.pct}% ${confidence === "high" ? "strong" : "likely"})`,
    distribution: sorted.slice(0, 6),
    source,
    profile: ACCENT_PROFILES[top.id],
  };
}

// Zero-download Tier-1 acoustic + phonetic + lexical accent prior (and Tier-2 CTC fusion)
export function estimateTier1AccentDistribution({
  transcript = "",
  prosody = null,
  l1Patterns = [],
  acousticTranscript = "",
  ctcAgreement = null,
} = {}) {
  const lower = (transcript || "").toLowerCase();
  const acousticLower = (acousticTranscript || "").toLowerCase();

  // Balanced neutral priors across major global English varieties
  const scores = {
    indian: 1.0,
    us: 1.0,
    uk: 1.0,
    australian: 0.72,
    east_asian: 0.72,
    eastern_european: 0.62,
    canadian: 0.62,
  };

  // 1. Prosody, rhythm & aspiration cues (phrase-internal nPVI, ZCR aspiration, contour, WPM)
  if (prosody) {
    const npvi = Number(prosody.rhythmNpvi || 44);
    if (npvi < 39) {
      scores.indian += 1.65;
      scores.east_asian += 1.15;
      scores.eastern_european += 0.55;
    } else if (npvi >= 39 && npvi <= 46) {
      scores.indian += 0.55;
      scores.us += 0.45;
      scores.uk += 0.45;
    } else if (npvi > 46 && npvi <= 60) {
      scores.us += 0.85;
      scores.uk += 0.85;
      scores.australian += 0.65;
      scores.canadian += 0.6;
    } else if (npvi > 60) {
      scores.uk += 0.75;
      scores.us += 0.7;
    }

    if (typeof prosody.aspirationRatio === "number") {
      if (prosody.aspirationRatio < 0.14) {
        // Low post-stop aspiration burst energy aligns with unaspirated /p,t,k/ (Indian / East Asian)
        scores.indian += 1.1;
        scores.east_asian += 0.65;
      } else if (prosody.aspirationRatio >= 0.22) {
        scores.us += 0.75;
        scores.uk += 0.75;
        scores.canadian += 0.45;
      }
    }

    if (prosody.endingContour === "rising") {
      scores.australian += 1.05;
      scores.indian += 0.35;
    } else if (prosody.endingContour === "falling") {
      scores.uk += 0.35;
      scores.us += 0.35;
    }

    if (prosody.articulationWpm >= 155) {
      scores.indian += 0.45;
      scores.australian += 0.35;
    }
  }

  // 2. Acoustic phonetic divergence markers (from Wav2Vec2-base-960h CTC vs Whisper)
  const markerCounts = new Map();
  (l1Patterns || []).forEach((p) => {
    markerCounts.set(p.id, (markerCounts.get(p.id) || 0) + Math.max(1, p.count || 1));
  });

  if (markerCounts.has("unaspirated_stops")) {
    const boost = Math.min(2.6, 1.1 + markerCounts.get("unaspirated_stops") * 0.45);
    scores.indian += boost;
  }
  if (markerCounts.has("v_w_swap")) {
    const boost = Math.min(2.3, 1.15 + markerCounts.get("v_w_swap") * 0.4);
    scores.indian += boost;
    scores.eastern_european += 0.75;
  }
  if (markerCounts.has("th_stopping")) {
    const boost = Math.min(2.1, 1.0 + markerCounts.get("th_stopping") * 0.35);
    scores.indian += boost;
    scores.east_asian += 0.85;
    scores.eastern_european += 0.75;
  }
  if (markerCounts.has("final_cluster_drop")) {
    scores.east_asian += 1.35;
    scores.indian += 0.55;
  }
  if (markerCounts.has("s_sh_merge") || markerCounts.has("z_voicing")) {
    scores.east_asian += 0.8;
    scores.eastern_european += 0.7;
    scores.indian += 0.45;
  }

  // Wav2Vec2-base-960h was trained on US English: high agreement favors US/Can; low agreement + L1 markers favors non-US
  if (typeof ctcAgreement === "number") {
    if (ctcAgreement >= 0.82) {
      scores.us += 1.45;
      scores.canadian += 0.85;
    } else if (ctcAgreement <= 0.62 && markerCounts.size > 0) {
      scores.indian += 0.9;
      scores.east_asian += 0.45;
    }
  }

  // Non-rhotic /r/ acoustic check (when Wav2Vec2-CTC drops post-vocalic r in car/hard/more/water)
  if (acousticLower && lower) {
    const rhoticWords = lower.match(/\b(car|hard|start|part|water|better|paper|teacher|never|more|work|world)\b/g) || [];
    if (rhoticWords.length >= 2) {
      const rDropped = rhoticWords.filter((w) => {
        const stem = w.replace(/r/g, "");
        return !acousticLower.includes(w) && stem.length >= 2 && acousticLower.includes(stem);
      }).length;
      if (rDropped >= 1) {
        scores.uk += 1.45;
        scores.australian += 1.15;
      } else if (typeof ctcAgreement === "number" && ctcAgreement >= 0.75) {
        scores.us += 0.65;
        scores.canadian += 0.45;
      }
    }
  }

  // 3. Spoken lexical & syntactic discourse conventions
  const indianCues = (
    lower.match(
      /\b(myself i am|my father name|my mother name|good morning ma'am|good afternoon ma'am|ma'am|sir|madam|standard|homemaker|completed my|passed out|staying in|cousin brother|cousin sister|actually|basically|itself|only|kindly|prepone|out of station|revert back|do the needful|lakhs?|crores?|rupees?|namaste)\b/g
    ) || []
  ).length;
  if (indianCues > 0) {
    scores.indian += Math.min(3.2, 1.35 + indianCues * 0.75);
  }

  if (/\b(colour|favour|programme|whilst|brilliant|cheers|mate|quid|university|flat|lorry|queue|biscuit)\b/.test(lower)) {
    scores.uk += 1.25;
    scores.australian += 0.55;
  }
  if (/\b(mate|arvo|heaps|reckon|no worries|melbourne|sydney|aussie|brekkie)\b/.test(lower)) {
    scores.australian += 1.5;
  }
  if (/\b(awesome|gonna|wanna|bucks|apartment|truck|sidewalk|vacation|color|favorite|high school|freshman)\b/.test(lower)) {
    scores.us += 1.15;
    scores.canadian += 0.45;
  }

  return normalizeAccentDistribution(scores, acousticLower ? "tier2-acoustic-fusion" : "tier1-acoustic-prior");
}

// Merge ONNX multi-accent classifier probabilities with Tier-1 prior cleanly
export function fuseOnnxAccentOutput(onnxResults = [], tier1Distribution = null) {
  if (!Array.isArray(onnxResults) || onnxResults.length === 0) {
    return tier1Distribution || normalizeAccentDistribution({}, "tier1-acoustic-prior");
  }

  const fused = {
    indian: 0.01,
    us: 0.01,
    uk: 0.01,
    australian: 0.01,
    east_asian: 0.01,
    eastern_european: 0.01,
    canadian: 0.01,
  };

  onnxResults.forEach((item) => {
    const mapped = normalizeModelAccentLabel(item.label);
    if (mapped in fused) {
      fused[mapped] += Math.max(0, Number(item.score || 0));
    }
  });

  return normalizeAccentDistribution(fused, "tier2-onnx-classifier");
}

// Compute accent-aware Fairness adjustments for Fluency & Pronunciation
export function computeAccentAwareAdjustments({
  detectedAccentId = "international",
  scoringMode = "native-fair", // "native-fair" | "target-accent"
  targetAccentId = null,
  wpm = 0,
  prosody = null,
  l1Patterns = [],
}) {
  const activeAccentId =
    scoringMode === "target-accent" && targetAccentId
      ? targetAccentId
      : detectedAccentId || "international";

  const profile = getAccentProfile(activeAccentId);
  const [minWpm, maxWpm] = profile.wpmBand;
  const [minNpvi, maxNpvi] = profile.npviBand;

  let fluencyBonus = 0;
  let pronunciationBonus = 0;

  // Pace fairness: don't penalize WPM if it sits comfortably inside the accent's natural pace band
  if (wpm >= minWpm && wpm <= maxWpm) {
    fluencyBonus += 0.6;
  }

  // Rhythm fairness: e.g., Indian / East Asian syllable-timed cadence isn't penalized in Native-Fair mode
  const npvi = Number(prosody?.rhythmNpvi || 44);
  if (scoringMode === "native-fair") {
    if (npvi >= minNpvi && npvi <= maxNpvi) {
      pronunciationBonus += 0.5;
    }
    // Refund any penalty from regional traits explicitly marked non-penalized for this accent
    const nonPenalizedHits = (l1Patterns || []).filter((p) =>
      profile.nonPenalizedMarkers.includes(p.id)
    ).length;
    if (nonPenalizedHits > 0) {
      pronunciationBonus += Math.min(0.8, nonPenalizedHits * 0.4);
    }
  } else if (scoringMode === "target-accent" && targetAccentId && targetAccentId !== detectedAccentId) {
    // Target-accent practice: gently nudge score when rhythm/traits diverge from chosen target
    if (npvi < minNpvi || npvi > maxNpvi) {
      pronunciationBonus -= 0.7;
    }
  }

  const modeNote =
    scoringMode === "target-accent" && targetAccentId
      ? `Target Accent Practice (${profile.label}): scoring alignment toward ${profile.shortLabel} rhythm (${minNpvi}–${maxNpvi} nPVI) and pace (${minWpm}–${maxWpm} WPM).`
      : profile.fairnessNote;

  return {
    activeAccentId,
    activeAccentLabel: profile.label,
    scoringMode,
    fluencyBonus,
    pronunciationBonus,
    wpmBand: profile.wpmBand,
    npviBand: profile.npviBand,
    modeNote,
    clarityFocus: profile.clarityFocus,
  };
}
