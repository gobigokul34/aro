const DRILL_CATALOG = {
  filler_trigger: {
    title: "Silent-Beat Filler Replacement",
    durationLabel: "60 SEC DRILL",
    category: "Fluency",
    goal: "Replace every 'um / actually / basically / so' with a silent 1-second breath.",
    topicSlug: "Drill: Silent-Beat Pause Control",
    practiceLines: [
      "First, describe your morning routine in 4 short sentences. [BREATH] Pause completely between each sentence.",
      "Whenever you search for the next word, close your lips for one full beat instead of saying 'um' or 'so'.",
      "Finish with one summary line: 'Overall, the most important part of my day is...'",
    ],
  },
  rushed_pace: {
    title: "Anchor-Pause Cadence Slowdown",
    durationLabel: "60 SEC DRILL",
    category: "Pacing",
    goal: "Hold a steady 135–155 WPM by pausing 1 full second at every comma and period.",
    topicSlug: "Drill: Cadence & Pacing Control",
    practiceLines: [
      "Read aloud calmly: 'Clear ideas need room to land. [PAUSE] When we rush the ending, listeners lose the core point.'",
      "Now explain a favorite movie or project in 45 seconds, counting 'one' silently after every sentence.",
    ],
  },
  hesitant_pace: {
    title: "Two-Clause Momentum Builder",
    durationLabel: "60 SEC DRILL",
    category: "Pacing",
    goal: "Link two complete clauses together before pausing to lift pace above 125 WPM.",
    topicSlug: "Drill: Spoken Momentum & Flow",
    practiceLines: [
      "Use connector frames: 'I enjoy ___ BECAUSE ___.' -> 'However, when ___ happens, I usually ___.'",
      "Speak continuously for 45 seconds about a place you visited, aiming for full phrases instead of isolated words.",
    ],
  },
  monotone_delivery: {
    title: "Pitch Lift & Anchor-Word Emphasis",
    durationLabel: "60 SEC DRILL",
    category: "Prosody",
    goal: "Lift your pitch noticeably on the CAPITALIZED anchor words to expand vocal range above 4 semitones.",
    topicSlug: "Drill: Vocal Emphasis & Intonation",
    practiceLines: [
      "'The BIGGEST change in our project wasn't the SPEED — it was the CLARITY of our explanation.'",
      "'FIRST, look at the foreground. NEXT, notice how the LIGHTING shifts the mood of the entire scene.'",
      "Repeat both sentences twice, exaggerating pitch contrast on the capitalized words.",
    ],
  },
  syllable_timed_rhythm: {
    title: "Stress-Timed English Cadence",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Rhythm",
    goal: "Shorten small function words (to, the, of, and) and stretch stressed content syllables.",
    topicSlug: "Drill: Stress-Timed Rhythm",
    practiceLines: [
      "'A CUP of COF-fee on the TA-ble.' (Keep 'a, of, on, the' light and quick.)",
      "'We NEED to PRE-pare the PRO-ject be-FORE the DEAD-line.'",
    ],
  },
  pacing_collapse: {
    title: "Spontaneous Topic Transition Stability",
    durationLabel: "60 SEC DRILL",
    category: "Pacing",
    goal: "Maintain consistent 130–150 WPM even when shifting from familiar to unfamiliar topics.",
    topicSlug: "Drill: Spontaneous Transition Pace",
    practiceLines: [
      "Spend 20 seconds introducing yourself, then immediately pivot with 'Turning to what I see around me...' for 40 seconds without slowing down.",
    ],
  },
  grammar_subject_verb_agreement: {
    title: "Subject-Verb Lock-In Drill",
    durationLabel: "60 SEC DRILL",
    category: "Grammar",
    goal: "Keep singular/plural verbs matched cleanly ('He goes / They go', 'She has / They have').",
    topicSlug: "Drill: Subject-Verb Precision",
    practiceLines: [
      "Speak 3 sentences about a friend using HE/SHE + verb-s ('She works...', 'He explains...', 'It makes...').",
      "Then speak 3 sentences about your classmates using THEY + base verb ('They practice...', 'They have...').",
    ],
  },
  grammar_missing_connectors: {
    title: "Structured Discourse Connectors",
    durationLabel: "60 SEC DRILL",
    category: "Grammar",
    goal: "Weave at least 3 linkers ('First', 'Because', 'However', 'For example', 'Finally') into one short talk.",
    topicSlug: "Drill: Structured Discourse Linkers",
    practiceLines: [
      "Explain why learning communication skills matters using: FIRST... FOR EXAMPLE... HOWEVER... FINALLY...",
    ],
  },
  grammar_determiner_article: {
    title: "Article & Determiner Precision (A / An / The)",
    durationLabel: "60 SEC DRILL",
    category: "Grammar",
    goal: "Attach clear articles before singular nouns ('a project', 'an idea', 'the result').",
    topicSlug: "Drill: Article & Determiner Control",
    practiceLines: [
      "Describe 3 objects on your desk using full noun phrases: 'There is A notebook beside AN open laptop on THE wooden desk.'",
      "Watch vowel sounds carefully: 'an hour', 'an idea', 'a university', 'a useful tool'.",
    ],
  },
  closing_rush: {
    title: "Calm Closing Cadence",
    durationLabel: "60 SEC DRILL",
    category: "Temporal Drift",
    goal: "Keep your final 15 seconds slower than your opening so conclusions land with authority.",
    topicSlug: "Drill: Calm Closing Cadence",
    practiceLines: [
      "Speak for 40 seconds on any topic. Before your last sentence, take a 1-second breath and lower your speed by 15%.",
    ],
  },
  opening_hesitation: {
    title: "Strong Opening Launch",
    durationLabel: "60 SEC DRILL",
    category: "Temporal Drift",
    goal: "Deliver your first 10 words smoothly at 130+ WPM using a ready launch frame.",
    topicSlug: "Drill: Strong Opening Launch",
    practiceLines: [
      "Practice 3 instant openers without pausing: 'Today I want to highlight...', 'One clear detail in this scene is...', 'The main takeaway here is...'",
    ],
  },
  energy_fade: {
    title: "Breath Support Through the Final Word",
    durationLabel: "60 SEC DRILL",
    category: "Temporal Drift",
    goal: "Keep vocal volume steady on the very last word of every sentence instead of trailing off.",
    topicSlug: "Drill: Closing Breath Support",
    practiceLines: [
      "Read aloud and project clearly on the FINAL word: 'Good delivery stays clear until the very END.'",
      "Take a quiet inhale before your final 2 sentences so your voice stays resonant.",
    ],
  },
  acoustic_ending_masking: {
    title: "Audible Past-Tense & Plural Endings",
    durationLabel: "60 SEC DRILL",
    category: "Pronunciation–Grammar Coupling",
    goal: "Release final -ed and -s sounds cleanly so listeners hear your grammar accurately.",
    topicSlug: "Drill: Audible Grammar Endings",
    practiceLines: [
      "Speak clearly: 'Yesterday we WORKED on three PROJECTS, CHECKED the FACTS, and SHARED our RESULTS.'",
    ],
  },
  improvisation_freeze: {
    title: "Spontaneous 3-Point Bridge",
    durationLabel: "60 SEC DRILL",
    category: "Cognitive Load",
    goal: "Use 'What I see -> Why it matters -> One takeaway' to stay fluent under impromptu prompts.",
    topicSlug: "Drill: Spontaneous 3-Point Bridge",
    practiceLines: [
      "Look at any object in the room and speak 45 seconds nonstop using: 'First, I notice... Second, this matters because... Finally...'",
    ],
  },
  accent_v_w_swap: {
    title: "/v/ vs. /w/ Labiodental Minimal Pairs",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Upper teeth touch lower lip for /v/; round both lips with no teeth contact for /w/.",
    topicSlug: "Drill: V vs W Contrast",
    practiceLines: [
      "Contrast pairs slowly: 'VEST — WEST', 'VINE — WINE', 'VERY — WEARY', 'VOICE — CHOICE', 'VIEW — WOO'.",
      "Sentence: 'Very warm winds moved swiftly over the valley while we reviewed our video.'",
    ],
  },
  accent_th_stopping: {
    title: "/θ, ð/ 'TH' Airflow Precision",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Place tongue tip gently between teeth with steady breath (avoid hard /t/ or /d/).",
    topicSlug: "Drill: TH Dental Fricative",
    practiceLines: [
      "Minimal pairs: 'THANK — TANK', 'THREE — TREE', 'THEY — DAY', 'THIS — DIS', 'THOUGHT — TAUGHT'.",
      "Sentence: 'Those three thoughtful themes gathered together through this Thursday's discussion.'",
    ],
  },
  accent_final_cluster_drop: {
    title: "Final Consonant & -ED / -S Release",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Crisply release final -t, -d, -ed, and -s endings so past tense and plurals stay crystal clear.",
    topicSlug: "Drill: Final Consonant Endings",
    practiceLines: [
      "Pronounce clearly: 'WORKED', 'ASKED', 'FACTS', 'POINTS', 'RESULTS', 'STUDENTS', 'IMPROVED'.",
      "Sentence: 'The students worked past six, checked the facts, and presented clear results.'",
    ],
  },
  accent_s_sh_merge: {
    title: "/ʃ/ vs. /s/ Sibilant Separation",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Round lips gently for 'sh' (/ʃ/) and pull corners slightly back for sharp 's' (/s/).",
    topicSlug: "Drill: S vs SH Distinction",
    practiceLines: [
      "Minimal pairs: 'SEE — SHE', 'SAME — SHAME', 'SIGN — SHINE', 'SEAT — SHEET'.",
      "Sentence: 'She shared six simple steps to sharpen spoken skills.'",
    ],
  },
  accent_z_voicing: {
    title: "/z/ Voiced Ending Clarity",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Feel gentle vocal-cord vibration on /z/ sounds (is, ways, ideas, results).",
    topicSlug: "Drill: Z Voicing Clarity",
    practiceLines: [
      "Minimal pairs: 'PRIZE — PRICE', 'EYES — ICE', 'RAISE — RACE', 'PLAYS — PLACE'.",
      "Sentence: 'Her ideas always raise the standard and amaze observers.'",
    ],
  },
  accent_vowel_length: {
    title: "Tense vs. Lax Vowel Contrast",
    durationLabel: "60 SEC DRILL",
    category: "Accent & Pronunciation",
    goal: "Stretch long tense vowels cleanly so minimal pairs never blur together.",
    topicSlug: "Drill: Vowel Length Clarity",
    practiceLines: [
      "Minimal pairs: 'LEAVE — LIVE', 'SEAT — SIT', 'REACH — RICH', 'FEEL — FILL', 'SLEEP — SLIP'.",
      "Sentence: 'Please leave the seat clean so each speaker can feel ready.'",
    ],
  },
};

const DEFAULT_DRILL = {
  title: "Balanced ASL 60-Second Warm-Up",
  durationLabel: "60 SEC DRILL",
  category: "General Fluency",
  goal: "Maintain 135–155 WPM, crisp consonant endings, and one deliberate pause between ideas.",
  topicSlug: "Drill: Balanced ASL Warm-Up",
  practiceLines: [
    "Introduce one idea you learned this week in 3 structured steps: Context -> Core Insight -> Takeaway.",
    "Leave one quiet beat after your opening sentence so your key point lands clearly.",
  ],
};

export function generateDrillForPattern(pattern) {
  if (!pattern || !pattern.id) return { ...DEFAULT_DRILL, patternId: "default" };
  const exact = DRILL_CATALOG[pattern.id];
  if (exact) {
    return {
      ...exact,
      patternId: pattern.id,
      patternStatus: pattern.status || "ACTIVE",
      patternLabel: pattern.label,
    };
  }
  return {
    ...DEFAULT_DRILL,
    title: `Targeted Drill: ${pattern.label}`,
    category: pattern.category || "Speaking Skill",
    goal: pattern.detail || DEFAULT_DRILL.goal,
    topicSlug: `Drill: ${pattern.label}`,
    patternId: pattern.id,
    patternStatus: pattern.status || "ACTIVE",
    patternLabel: pattern.label,
  };
}

export function generateDrillsFromLedger(patternLedger = [], limit = 2) {
  const active = patternLedger.filter((p) => p.status !== "RESOLVED");
  if (active.length === 0) {
    return [{ ...DEFAULT_DRILL, patternId: "default", patternStatus: "MAINTAIN", patternLabel: "Peak Fluency Maintenance" }];
  }
  return active.slice(0, limit).map(generateDrillForPattern);
}
