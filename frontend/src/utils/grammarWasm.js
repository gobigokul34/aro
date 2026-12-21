// Lazy-loaded Rust-to-Wasm English grammar checker powered by harper.js (slimBinary)
// Zero upfront bundle cost; runs in a Web Worker on browsers (LocalLinter in Node).

let linterPromise = null;
let activeDialect = null;

function mapAccentToDialectCode(accentId = "international") {
  switch (accentId) {
    case "indian":
      return 4; // Dialect.Indian
    case "uk":
      return 1; // Dialect.British
    case "australian":
      return 2; // Dialect.Australian
    case "canadian":
      return 3; // Dialect.Canadian
    case "us":
    default:
      return 0; // Dialect.American
  }
}

// Ignore formatting/orthography rules that don't reflect spoken English skill
const IGNORED_SPOKEN_KINDS = new Set([
  "capitalization",
  "punctuation",
  "formatting",
  "spelling",
  "typographical",
  "style",
  "boundaryerror",
]);

function normalizeHarperCategory(kindPretty = "", message = "") {
  const k = (kindPretty || "").toLowerCase();
  const m = (message || "").toLowerCase();

  if (m.includes("article") || m.includes("`a`") || m.includes("`an`") || m.includes("determiner")) {
    return { id: "determiner_article", label: "Article / Determiner Usage" };
  }
  if (k.includes("agreement") || m.includes("agree") || m.includes("plural") || m.includes("singular")) {
    return { id: "subject_verb_agreement", label: "Subject-Verb Agreement" };
  }
  if (k.includes("repetition") || m.includes("repeat")) {
    return { id: "word_repetition", label: "Word Repetition / Restart" };
  }
  if (k.includes("redundan") || m.includes("redundant")) {
    return { id: "redundancy", label: "Redundant Phrasing" };
  }
  if (k.includes("word choice") || k.includes("usage") || k.includes("malaprop") || m.includes("did you mean")) {
    return { id: "word_choice", label: "Word Choice / Confused Terms" };
  }
  if (m.includes("tense") || m.includes("verb") || m.includes("past")) {
    return { id: "verb_tense", label: "Verb Form & Tense" };
  }
  return { id: "grammar_syntax", label: kindPretty || "Grammar & Syntax" };
}

async function getHarperLinter(dialectCode = 0) {
  if (!linterPromise) {
    linterPromise = (async () => {
      const [harperMod, slimMod] = await Promise.all([
        import("harper.js"),
        import("harper.js/slimBinary"),
      ]);
      const binary = slimMod.slimBinary;
      if (typeof binary?.setup === "function") {
        await binary.setup();
      }
      const isBrowser = typeof window !== "undefined" && typeof Worker !== "undefined";
      const LinterCtor = isBrowser && harperMod.WorkerLinter
        ? harperMod.WorkerLinter
        : harperMod.LocalLinter;

      const linter = new LinterCtor({ binary, dialect: dialectCode });
      if (typeof linter.setup === "function") {
        await linter.setup();
      }
      activeDialect = dialectCode;
      return linter;
    })().catch((err) => {
      linterPromise = null;
      throw err;
    });
  }

  const linter = await linterPromise;
  if (activeDialect !== dialectCode && typeof linter.setDialect === "function") {
    await linter.setDialect(dialectCode);
    activeDialect = dialectCode;
  }
  return linter;
}

export async function lintSpokenGrammar(transcript = "", accentId = "international") {
  const clean = (transcript || "").trim();
  if (!clean || clean.split(/\s+/).length < 6) {
    return { engine: "harper-wasm", skipped: true, issues: [], rawLints: [] };
  }

  try {
    const dialectCode = mapAccentToDialectCode(accentId);
    const linter = await getHarperLinter(dialectCode);
    const lints = await linter.lint(clean);

    const grouped = new Map();
    const rawLints = [];

    for (const lint of lints || []) {
      try {
        const kind = (lint.lint_kind?.() || "").toLowerCase();
        const kindPretty = lint.lint_kind_pretty?.() || lint.lint_kind?.() || "Grammar";
        const message = lint.message?.() || "";
        const problemText = lint.get_problem_text?.() || "";

        if (IGNORED_SPOKEN_KINDS.has(kind)) continue;
        // Skip pure punctuation/spelling noise if problem text is a single capitalized proper noun
        if (kind === "spelling" && /^[A-Z]/.test(problemText)) continue;

        let suggestionText = "";
        if (typeof lint.suggestions === "function") {
          const sugs = lint.suggestions() || [];
          if (sugs.length > 0 && typeof sugs[0]?.get_replacement_text === "function") {
            suggestionText = sugs[0].get_replacement_text();
          }
          sugs.forEach((s) => s?.free?.());
        }

        const span = typeof lint.span === "function" ? lint.span() : null;
        const cat = normalizeHarperCategory(kindPretty, message);
        const exampleStr = suggestionText
          ? `"${problemText}" -> "${suggestionText}"`
          : `"${problemText}" (${message.slice(0, 60)})`;

        rawLints.push({
          categoryId: cat.id,
          label: cat.label,
          problemText,
          suggestionText,
          message,
          start: span?.start ?? 0,
          end: span?.end ?? 0,
        });

        if (!grouped.has(cat.id)) {
          grouped.set(cat.id, {
            id: cat.id,
            label: cat.label,
            count: 0,
            examples: [],
            source: "harper-wasm",
          });
        }
        const entry = grouped.get(cat.id);
        entry.count++;
        if (entry.examples.length < 3 && !entry.examples.includes(exampleStr)) {
          entry.examples.push(exampleStr);
        }
      } finally {
        lint?.free?.();
      }
    }

    return {
      engine: "harper-wasm",
      dialectCode,
      issues: Array.from(grouped.values()),
      rawLints: rawLints.slice(0, 15),
    };
  } catch (err) {
    console.warn("Harper Wasm grammar check unavailable, using lightweight JS rules:", err?.message || err);
    return {
      engine: "js-fallback",
      issues: [],
      rawLints: [],
    };
  }
}
