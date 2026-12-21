import { getEffectiveEvaluation } from "./teacherCalibrator";
import { analyzePatternHistory } from "./patternEngine";
import { formatDuration } from "./analytics";

function escHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function printStudentASLMarksheet(studentGroup, teacherName = "ASL Instructor") {
  if (!studentGroup || !studentGroup.takes?.length) return;
  const patterns = analyzePatternHistory(studentGroup.takes);
  const resolved = patterns.filter((p) => p.status === "RESOLVED");
  const active = patterns.filter((p) => p.status === "PERSISTENT" || p.status === "NEW");

  const rowsHtml = studentGroup.takes
    .map((t, idx) => {
      const ev = getEffectiveEvaluation(t) || {};
      const brownTotal = t.report?.brownScale?.total ?? Math.round((ev.total || 0) / 2);
      const accent = t.accentOverride || t.accentAnalysis?.detectedAccent?.primaryLabel || t.report?.detectedAccent?.primaryLabel || "Global";
      return `
        <tr>
          <td>#${idx + 1}</td>
          <td><strong>${escHtml(t.topic || t.name || "Topic")}</strong></td>
          <td>${new Date(t.createdAt).toLocaleDateString()}</td>
          <td>${formatDuration(t.duration || 0)}</td>
          <td>${t.wpm || t.report?.wpm || 0} WPM</td>
          <td>${ev.pronunciation ?? "-"}/10</td>
          <td>${ev.vocabulary ?? "-"}/10</td>
          <td>${ev.grammar ?? "-"}/10</td>
          <td>${ev.fluency ?? "-"}/10</td>
          <td>${ev.coherence ?? "-"}/10</td>
          <td><strong>${ev.total ?? 0}/50</strong> <small>(B:${brownTotal}/25)</small></td>
          <td>${escHtml(accent)}</td>
        </tr>
      `;
    })
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>ORA ASL Report Card — ${escHtml(studentGroup.studentName)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #100f0d; background: #fff; margin: 0; padding: 20px; }
    .sheet { max-width: 900px; margin: 0 auto; border: 2px solid #100f0d; padding: 24px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #100f0d; padding-bottom: 14px; margin-bottom: 18px; }
    .eyebrow { font-family: monospace; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 24px; }
    .meta { text-align: right; font-family: monospace; font-size: 12px; }
    .summary-strip { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 18px; }
    .box { border: 1.5px solid #100f0d; padding: 10px 12px; }
    .box span { display: block; font-family: monospace; font-size: 10px; opacity: 0.75; }
    .box strong { font-size: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 18px; }
    th, td { border: 1px solid #100f0d; padding: 6px 7px; text-align: left; }
    th { background: #f4f1ea; font-family: monospace; font-size: 10px; text-transform: uppercase; }
    .remark { border-left: 4px solid #100f0d; background: #f4f1ea; padding: 12px 14px; margin-bottom: 16px; }
    .remark h3 { margin: 0 0 6px; font-family: monospace; font-size: 11px; }
    .remark p { margin: 0; font-size: 13px; line-height: 1.45; }
    .habits { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 12px; }
    .habits ul { margin: 6px 0 0; padding-left: 18px; }
    .footer { margin-top: 22px; display: flex; justify-content: space-between; font-family: monospace; font-size: 11px; border-top: 1px dashed #100f0d; padding-top: 10px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <div class="eyebrow">ORA · ASSESSMENT OF SPEAKING &amp; LISTENING (ASL)</div>
        <h1>${escHtml(studentGroup.studentName)}</h1>
      </div>
      <div class="meta">
        <div>EVALUATOR: ${escHtml(teacherName)}</div>
        <div>DATE: ${new Date().toLocaleDateString()}</div>
        <div>RUBRIC: 50-MARK + BROWN (2001) 1–5</div>
      </div>
    </div>

    <div class="summary-strip">
      <div class="box"><span>LATEST ASL SCORE</span><strong>${studentGroup.latestScore} / 50</strong></div>
      <div class="box"><span>CROSS-TOPIC GROWTH</span><strong>${studentGroup.growthDelta >= 0 ? "+" : ""}${studentGroup.growthDelta} pts</strong></div>
      <div class="box"><span>TOPICS COMPLETED</span><strong>${studentGroup.takes.length}</strong></div>
    </div>

    <table>
      <thead>
        <tr>
          <th>#</th><th>Topic</th><th>Date</th><th>Dur</th><th>Pace</th>
          <th>Pron</th><th>Vocab</th><th>Gram</th><th>Flu</th><th>Coh</th>
          <th>Total</th><th>Accent Profile</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="remark">
      <h3>AI &amp; INSTRUCTOR ASL REMARK</h3>
      <p>${escHtml(studentGroup.remark)}</p>
    </div>

    <div class="habits">
      <div class="box">
        <span>ACTIVE FOCUS HABITS</span>
        <ul>${active.length ? active.slice(0, 4).map((p) => `<li><strong>${escHtml(p.label)}</strong> (${p.status}) — ${escHtml(p.detail)}</li>`).join("") : "<li>No major persistent bottlenecks flagged.</li>"}</ul>
      </div>
      <div class="box">
        <span>RESOLVED HABITS (VERIFIED IMPROVEMENT)</span>
        <ul>${resolved.length ? resolved.slice(0, 4).map((p) => `<li><strong>${escHtml(p.label)}</strong> — ${escHtml(p.halfLifeNote || "Resolved in latest take")}</li>`).join("") : "<li>Keep practicing across topics to log resolved habits.</li>"}</ul>
      </div>
    </div>

    <div class="footer">
      <span>Generated locally in browser via ORA Wasm Engine</span>
      <span>Instructor Signature: ______________________</span>
    </div>
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

  const win = window.open("", "_blank", "width=960,height=780");
  if (!win) {
    window.print();
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
