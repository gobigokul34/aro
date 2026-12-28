import { levenshtein } from "./trends";
import { estimateTier1AccentDistribution } from "./accentProfiles";

// Lightweight English Grapheme-to-IPA approximation for word-level feedback
export function approximateIPA(rawWord = "") {
  const w = rawWord.toLowerCase().replace(/[^a-z']/g, "");
  if (!w) return "";
  let ipa = w
    .replace(/^th(?=[aeiou])/, "ð")
    .replace(/th/g, "θ")
    .replace(/sh/g, "ʃ")
    .replace(/ch/g, "tʃ")
    .replace(/ph/g, "f")
    .replace(/ng/g, "ŋ")
    .replace(/ck/g, "k")
    .replace(/qu/g, "kw")
    .replace(/ee|ea/g, "iː")
    .replace(/oo/g, "uː")
    .replace(/ai|ay/g, "eɪ")
    .replace(/oa/g, "oʊ")
    .replace(/tion$/g, "ʃən")
    .replace(/sion$/g, "ʒən")
    .replace(/ed$/g, "d")
    .replace(/e$/, "");
  return `/${ipa || w}/`;
}

export const L1_MARKER_INFO = {
  v_w_swap: {
    id: "v_w_swap",
    label: "/v/ vs. /w/ Labiodental Contrast",
    tip: "Touch upper teeth lightly to lower lip for /v/ (very, voice) vs. rounded lips for /w/ (warm, water).",
  },
  th_stopping: {
    id: "th_stopping",
    label: "/θ, ð/ Dental Fricative ('th')",
    tip: "Place tongue tip gently between teeth with steady airflow instead of hard /t/ or /d/.",
  },
  s_sh_merge: {
    id: "s_sh_merge",
    label: "/ʃ/ vs. /s/ Sibilant Distinction",
    tip: "Round lips slightly for 'sh' (/ʃ/) so words like 'she/see' and 'share/care' stay distinct.",
  },
  z_voicing: {
    id: "z_voicing",
    label: "/z/ Voiced Fricative Clarity",
    tip: "Keep vocal cords buzzing on /z/ endings (is, ways, results) rather than substituting /s/ or /dʒ/.",
  },
  final_cluster_drop: {
    id: "final_cluster_drop",
    label: "Final Consonant & Ending Clarity (-ed / -s / -t)",
    tip: "Release final consonants cleanly (worked, facts, points) to sharpen both pronunciation and grammar.",
  },
  vowel_length: {
    id: "vowel_length",
    label: "Vowel Length & Syllable Stress",
    tip: "Hold tense vowels slightly longer (leave vs. live, seat vs. sit) on stressed syllables.",
  },
  unaspirated_stops: {
    id: "unaspirated_stops",
    label: "Unaspirated Stop Articulation (/p, t, k/)",
    tip: "Crisp unaspirated /p, t, k/ stops (common in Indian English) are clear in context; add a light puff of air only if targeting US/UK style.",
  },
};

export function classifyPhonemeDivergence(expectedRaw, heardRaw) {
  const exp = (expectedRaw || "").toLowerCase().replace(/[^a-z]/g, "");
  const hrd = (heardRaw || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!exp) return null;
  if (exp === hrd) return null;

  // 1. Unaspirated stops (p<->b, t<->d, k<->g) detected by US-trained Wav2Vec2
  if (
    hrd &&
    (
      (exp.includes("p") && hrd.includes("b")) ||
      (exp.includes("t") && hrd.includes("d") && !exp.includes("th")) ||
      (exp.includes("k") && hrd.includes("g")) ||
      (exp.includes("c") && hrd.includes("g"))
    )
  ) {
    return L1_MARKER_INFO.unaspirated_stops;
  }

  // 2. v / w / b confusion
  if (
    (exp.includes("v") && (hrd.includes("w") || hrd.includes("b") || hrd.includes("f"))) ||
    (exp.includes("w") && hrd.includes("v"))
  ) {
    return L1_MARKER_INFO.v_w_swap;
  }

  // 2. th -> t / d / f / s stopping
  if (exp.includes("th") && !hrd.includes("th") && /[tdfs]/.test(hrd)) {
    return L1_MARKER_INFO.th_stopping;
  }

  // 3. sh / s merge
  if ((exp.includes("sh") && !hrd.includes("sh") && hrd.includes("s")) || (exp.includes("s") && hrd.includes("sh"))) {
    return L1_MARKER_INFO.s_sh_merge;
  }

  // 4. Final consonant cluster drop (-ed, -s, -t, -d, -k)
  if (
    exp.length >= 4 &&
    hrd.length >= 2 &&
    hrd.length < exp.length &&
    exp.startsWith(hrd.slice(0, Math.min(3, hrd.length))) &&
    /(ed|es|s|t|d|k|pt|ct|nt|st)$/.test(exp)
  ) {
    return L1_MARKER_INFO.final_cluster_drop;
  }

  // 5. z voicing
  if (exp.includes("z") && !hrd.includes("z")) {
    return L1_MARKER_INFO.z_voicing;
  }

  // 6. Vowel shift on similar consonant skeleton
  const expCons = exp.replace(/[aeiou]/g, "");
  const hrdCons = hrd.replace(/[aeiou]/g, "");
  if (expCons.length >= 2 && levenshtein(expCons, hrdCons) <= 1 && exp !== hrd) {
    return L1_MARKER_INFO.vowel_length;
  }

  return null;
}

// Tier-1 Instant Accent & Clarity Profile (0 extra model download; runs immediately on every take)
export function buildTier1AccentProfile(transcript = "", prosody = null, wordTimestamps = null) {
  const cleanWords = (transcript || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const markerHits = new Map();
  const addHit = (marker, word) => {
    if (!markerHits.has(marker.id)) {
      markerHits.set(marker.id, { ...marker, count: 0, examples: [] });
    }
    const entry = markerHits.get(marker.id);
    entry.count++;
    if (entry.examples.length < 4 && !entry.examples.includes(word)) {
      entry.examples.push(word);
    }
  };

  const wordHeatmap = cleanWords.slice(0, 140).map((raw, idx) => {
    const clean = raw.toLowerCase().replace(/[^a-z']/g, "");
    const ipa = approximateIPA(clean);
    const ts = Array.isArray(wordTimestamps) ? wordTimestamps[idx] : null;
    let clarity = 92;
    let status = "clear";
    let marker = null;

    if (clean.length === 1 && clean !== "i" && clean !== "a") {
      clarity = 55;
      status = "check";
    } else if (/th/.test(clean) && clean.length >= 4) {
      clarity = 84;
      status = "clear";
      marker = L1_MARKER_INFO.th_stopping;
    } else if (/v/.test(clean) && clean.length >= 4) {
      clarity = 85;
      status = "clear";
      marker = L1_MARKER_INFO.v_w_swap;
    } else if (/(ed|cts|sts|pts|nds)$/.test(clean) && clean.length >= 5) {
      clarity = 84;
      status = "clear";
      marker = L1_MARKER_INFO.final_cluster_drop;
    }

    return {
      word: raw,
      ipa,
      acousticHeard: clean,
      clarity,
      status,
      markerId: marker?.id || null,
      start: typeof ts?.start === "number" ? ts.start : null,
      end: typeof ts?.end === "number" ? ts.end : null,
    };
  });

  // In Tier-1 (without acoustic CTC divergence), only surface prosody/rhythm accent signals
  const rhythmProfile = prosody?.rhythmProfile || "stress-timed";
  const intonationClass = prosody?.intonationClass || "balanced";
  const pitchRange = prosody?.pitchRangeSemitones ?? 4.2;

  let baseIntelligibility = 82;
  if (intonationClass === "expressive") baseIntelligibility += 6;
  else if (intonationClass === "monotone") baseIntelligibility -= 6;
  if (rhythmProfile === "syllable-timed") baseIntelligibility -= 4;
  if (cleanWords.length < 8) baseIntelligibility -= 12;

  const intelligibilityScore = Math.max(45, Math.min(96, Math.round(baseIntelligibility)));

  // Tier-1 cannot observe true phoneme swaps without acoustic CTC alignment, so avoid fabricating L1 errors from spelling
  const l1Patterns = Array.from(markerHits.values());
  const detectedAccent = estimateTier1AccentDistribution({
    transcript,
    prosody,
    l1Patterns,
  });

  const accentProfile =
    intelligibilityScore >= 85
      ? `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · High Global Intelligibility (${rhythmProfile})`
      : intelligibilityScore >= 72
      ? `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · Clear & Intelligible · Run Deep Wasm Scan`
      : `${detectedAccent.primaryLabel} (${detectedAccent.primaryPct}% likely) · Developing Clarity · Focus on pacing & articulation`;

  return {
    tier: "tier1-prosody",
    intelligibilityScore,
    accentProfile,
    detectedAccent,
    scoringMode: "native-fair",
    targetAccentId: null,
    rhythmProfile,
    intonationClass,
    wordHeatmap,
    l1Patterns,
    scannedAt: new Date().toISOString(),
  };
}
