import { FiAward, FiRefreshCw, FiStar, FiTarget, FiTrendingUp, FiZap } from "react-icons/fi";
import { buildSoloImprovementAnalysis } from "../utils/patternEngine";
import { generateDrillsFromLedger } from "../utils/drillGenerator";

export default function SoloImprovementCoach({
  sessions = [],
  benchmarkId = null,
  onToggleBenchmark,
  onStartRetry,
  onLoadDrill,
}) {
  const analysis = buildSoloImprovementAnalysis(sessions, benchmarkId);
  if (!analysis.hasHistory) return null;

  const {
    latestTake,
    rolling5,
    abDelta,
    benchmarkDelta,
    temporalDrift,
    crutchWords,
    cognitiveLoad,
    patternLedger,
    nextGoal,
    personalSummary,
    benchmarkTake,
  } = analysis;

  const drills = generateDrillsFromLedger(patternLedger, 1);
  const activeDrill = drills[0];
  const isLatestBenchmark = Boolean(benchmarkTake && latestTake && benchmarkTake.id === latestTake.id);

  const fmtDelta = (val, suffix = "", invertGood = false) => {
    const sign = val > 0 ? "+" : "";
    const cls = val === 0 ? "is-flat" : (invertGood ? val < 0 : val > 0) ? "is-good" : "is-warn";
    return <b className={`delta-val ${cls}`}>{sign}{val}{suffix}</b>;
  };

  return (
    <section className="solo-coach-shell">
      <div className="solo-coach-header">
        <div>
          <span className="eyebrow"><i /> LOCAL SELF-IMPROVEMENT COACH (100% PRIVATE · ZERO CLOUD UPLOAD)</span>
          <h3>YOUR PERSONAL SPEECH GROWTH</h3>
          <p>{personalSummary}</p>
        </div>
        <div className="solo-coach-actions">
          {latestTake && (
            <button
              type="button"
              className="action-btn is-primary"
              onClick={() => onStartRetry?.(latestTake.topic || latestTake.name || "Speech Practice", nextGoal)}
            >
              <FiRefreshCw /> RETRY SAME TOPIC &amp; BEAT THIS
            </button>
          )}
          {latestTake && onToggleBenchmark && (
            <button
              type="button"
              className={`tool-action-btn ${isLatestBenchmark ? "is-starred" : ""}`}
              onClick={() => onToggleBenchmark(isLatestBenchmark ? null : latestTake.id)}
              title="Bookmark your clearest take as your personal voice benchmark"
            >
              <FiStar /> {isLatestBenchmark ? "BENCHMARKED" : "STAR AS MY BENCHMARK"}
            </button>
          )}
        </div>
      </div>

      {/* Rolling 5-Take Personal Baseline */}
      <div className="solo-baseline-grid">
        <div className="solo-stat-card">
          <span>ROLLING {rolling5.count}-TAKE AVG</span>
          <strong>{rolling5.avgScore}<small>/50</small></strong>
        </div>
        <div className="solo-stat-card">
          <span>AVG PACE</span>
          <strong>{rolling5.avgWpm}<small> WPM</small></strong>
        </div>
        <div className="solo-stat-card">
          <span>AVG FILLERS</span>
          <strong>{rolling5.avgFillers}<small>/take</small></strong>
        </div>
        <div className="solo-stat-card">
          <span>PITCH EXPRESSIVENESS</span>
          <strong>{rolling5.avgPitch}<small> st</small></strong>
        </div>
        <div className="solo-stat-card">
          <span>AVG CLARITY</span>
          <strong>{rolling5.avgClarity}<small>%</small></strong>
        </div>
      </div>

      {/* A/B Re-Take Comparison & Benchmark Comparison */}
      {(abDelta || benchmarkDelta) && (
        <div className="solo-ab-row">
          {abDelta && (
            <div className="solo-delta-box">
              <div className="delta-box-title">
                <FiTrendingUp /> A/B RE-TAKE DELTA ({abDelta.sameTopic ? "SAME TOPIC RETRY" : `VS "${abDelta.baseTopic.toUpperCase()}"`})
              </div>
              <div className="delta-chips">
                <span>SCORE: {abDelta.baseScore} &rarr; {abDelta.currScore} {fmtDelta(abDelta.scoreDelta, " pts")}</span>
                <span>PACE: {abDelta.baseWpm} &rarr; {abDelta.currWpm} {fmtDelta(abDelta.wpmDelta, " wpm")}</span>
                <span>FILLERS: {abDelta.baseFillers} &rarr; {abDelta.currFillers} {fmtDelta(abDelta.fillerDelta, "", true)}</span>
                <span>PITCH: {fmtDelta(abDelta.pitchDelta, " st")}</span>
              </div>
            </div>
          )}

          {benchmarkDelta && (
            <div className="solo-delta-box is-benchmark">
              <div className="delta-box-title">
                <FiAward /> VS. YOUR STARRED BENCHMARK ({benchmarkDelta.baseTopic.toUpperCase()})
              </div>
              <div className="delta-chips">
                <span>SCORE: {benchmarkDelta.baseScore} &rarr; {benchmarkDelta.currScore} {fmtDelta(benchmarkDelta.scoreDelta, " pts")}</span>
                <span>FILLERS: {benchmarkDelta.baseFillers} &rarr; {benchmarkDelta.currFillers} {fmtDelta(benchmarkDelta.fillerDelta, "", true)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Temporal 3-Third Drift Strip + Cognitive Load & Crutch Word Upgrades */}
      {(temporalDrift || crutchWords?.items?.length > 0 || cognitiveLoad) && (
        <div className="deep-patterns-strip">
          {temporalDrift && (
            <div className="temporal-strip-card">
              <div className="solo-subhead">WITHIN-TAKE TEMPORAL FLOW (OPEN &rarr; MID &rarr; CLOSE)</div>
              <div className="temporal-thirds-row">
                <span>OPENING <b>{temporalDrift.openingWpm} WPM</b> <small>({temporalDrift.openingFillers}f)</small></span>
                <span>MIDDLE <b>{temporalDrift.middleWpm} WPM</b> <small>({temporalDrift.middleFillers}f)</small></span>
                <span>CLOSING <b>{temporalDrift.closingWpm} WPM</b> <small>({temporalDrift.closingFillers}f)</small></span>
                <span>ENERGY SHIFT <b>{temporalDrift.energyFadePct >= 0 ? "+" : ""}{temporalDrift.energyFadePct}%</b></span>
              </div>
              {temporalDrift.driftFlag && (
                <small className="temporal-drift-alert">{temporalDrift.driftFlag.label}: {temporalDrift.driftFlag.detail}</small>
              )}
            </div>
          )}

          {crutchWords?.items?.length > 0 && (
            <div className="crutch-words-card">
              <div className="solo-subhead">LEXICAL UPGRADES (REPLACE OVERUSED CRUTCH WORDS)</div>
              <div className="crutch-chips-row">
                {crutchWords.items.map((item) => (
                  <span key={item.word} className="crutch-chip">
                    <s>{item.word}</s> ({item.count}x) &rarr; <b>{item.upgrades.join(" · ")}</b>
                  </span>
                ))}
              </div>
            </div>
          )}

          {cognitiveLoad && (
            <div className="cognitive-load-pill">
              <strong>TOPIC LOAD:</strong> {cognitiveLoad.detail}
            </div>
          )}
        </div>
      )}

      {/* Personal Pattern Ledger + 60-Second Targeted Solo Warm-Up Drill */}
      <div className="solo-lower-grid">
        <div className="solo-patterns-card">
          <div className="solo-subhead">
            <FiTarget /> PERSONAL HABIT &amp; PATTERN LEDGER
          </div>
          {patternLedger.length === 0 ? (
            <p className="solo-empty-note">Clean delivery so far — record 1–2 more takes to track recurring habits across topics.</p>
          ) : (
            <div className="pattern-ledger-list">
              {patternLedger.slice(0, 6).map((pat) => (
                <div key={pat.id} className="pattern-ledger-item">
                  <div className="pattern-row-top">
                    <strong>{pat.label}</strong>
                    <span className={`pattern-status-tag is-${pat.status.toLowerCase()}`}>{pat.status}</span>
                  </div>
                  <p>{pat.detail}</p>
                  <small>
                    {pat.category} &bull; Seen in {pat.frequency}/{pat.totalTakes} take{pat.totalTakes === 1 ? "" : "s"}
                    {pat.halfLifeNote ? ` · ${pat.halfLifeNote}` : ""}
                  </small>
                </div>
              ))}
            </div>
          )}
        </div>

        {activeDrill && (
          <div className="solo-drill-card">
            <div className="solo-subhead">
              <FiZap /> NEXT 60-SECOND TARGETED WARM-UP DRILL
              <span className="drill-badge">{activeDrill.durationLabel}</span>
            </div>
            <h4>{activeDrill.title}</h4>
            <p className="drill-goal"><strong>Goal:</strong> {activeDrill.goal}</p>
            <ol className="drill-steps">
              {activeDrill.practiceLines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
            <button
              type="button"
              className="action-btn is-secondary"
              onClick={() => onLoadDrill?.(activeDrill)}
            >
              <FiZap /> LOAD DRILL INTO STUDIO
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
