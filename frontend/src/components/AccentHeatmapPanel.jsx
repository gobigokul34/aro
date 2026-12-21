import { useState } from "react";
import { FiActivity, FiCheckCircle, FiCpu, FiGlobe, FiSliders, FiVolume2 } from "react-icons/fi";
import { buildTier1AccentProfile } from "../utils/phonemeG2P";
import { ACCENT_ORDER, ACCENT_PROFILES, computeAccentAwareAdjustments } from "../utils/accentProfiles";

export default function AccentHeatmapPanel({
  session,
  onRunDeepScan,
  onAccentConfigChange,
  onSeekWord,
  compact = false,
}) {
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState("");

  if (!session) return null;

  const prosody = session.prosody || session.report?.prosody || null;
  const analysis =
    session.accentAnalysis ||
    buildTier1AccentProfile(session.transcript || "", prosody, session.wordTimestamps);

  const detected = analysis.detectedAccent || session.report?.detectedAccent || null;
  const accentOverride = session.accentOverride || null;
  const activeAccentId = accentOverride || detected?.primary || "international";
  const scoringMode = session.scoringMode || analysis.scoringMode || "native-fair";
  const targetAccentId = session.targetAccentId || analysis.targetAccentId || "us";

  const accentScoring =
    session.report?.accentScoring ||
    computeAccentAwareAdjustments({
      detectedAccentId: activeAccentId,
      scoringMode,
      targetAccentId: scoringMode === "target-accent" ? targetAccentId : null,
      wpm: session.wpm || session.report?.wpm || 0,
      prosody,
      l1Patterns: analysis.l1Patterns || [],
    });

  const isDeep = analysis.tier === "tier2-wasm-wav2vec2";
  const hasAudio = Boolean(session.audioKey || session.audioUrl || session.audio);

  const handleScan = async () => {
    if (!onRunDeepScan || scanning) return;
    setScanning(true);
    setScanMsg("Initializing Wasm Wav2Vec2 acoustic model...");
    try {
      await onRunDeepScan(session, (p) => {
        if (p?.stage === "decoding") setScanMsg("Decoding audio to 16 kHz mono...");
        else if (p?.stage === "downloading" || p?.stage === "loading") {
          setScanMsg(`Loading ${p.modelName || "wav2vec2"} (${p.progress || 0}%)...`);
        } else if (p?.stage === "scanning") {
          setScanMsg("Running Wasm CTC acoustic phoneme alignment...");
        } else if (p?.stage === "classifying") {
          setScanMsg(`Classifying regional accent (${p.modelName || "ONNX"})...`);
        }
      });
      setScanMsg("Deep Wasm accent & phoneme scan complete.");
    } catch (err) {
      setScanMsg(err?.message || "Deep scan unavailable; showing Tier-1 prosody clarity.");
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className={`accent-panel ${compact ? "is-compact" : ""}`}>
      <div className="accent-panel-head">
        <div>
          <span className="eyebrow">
            <i /> ACCENT DETECTION &amp; ACCENT-FAIR SCORING ({isDeep ? "TIER-2 WASM" : "TIER-1 INSTANT"})
          </span>
          <p className="accent-profile-line">{analysis.accentProfile}</p>
        </div>
        <div className="accent-score-cluster">
          <div className={`accent-intelligibility-pill ${analysis.intelligibilityScore >= 82 ? "is-high" : analysis.intelligibilityScore >= 68 ? "is-mid" : "is-low"}`}>
            <strong>{analysis.intelligibilityScore}%</strong>
            <small>INTELLIGIBILITY</small>
          </div>
          {hasAudio && onRunDeepScan && (
            <button
              type="button"
              className="tool-action-btn"
              onClick={handleScan}
              disabled={scanning}
            >
              <FiCpu /> {scanning ? "SCANNING..." : isDeep ? "RE-RUN DEEP SCAN" : "DEEP WASM ACCENT SCAN"}
            </button>
          )}
        </div>
      </div>

      {scanMsg && <div className="accent-scan-status">{scanMsg}</div>}

      {/* Regional Accent Detection Probability Bars */}
      {detected?.distribution?.length > 0 && (
        <div className="accent-distribution-box">
          <div className="accent-dist-head">
            <span>
              <FiGlobe /> DETECTED ACCENT MIX:{" "}
              <strong>{ACCENT_PROFILES[activeAccentId]?.label || detected.primaryLabel}</strong>
              {accentOverride ? " (Manual)" : ` (${detected.primaryPct}% ${detected.confidence})`}
            </span>
            <small>
              {detected.source === "tier2-onnx-classifier"
                ? "ONNX AUDIO CLASSIFIER"
                : detected.source === "tier2-acoustic-fusion"
                ? "WAV2VEC2 + PROSODY FUSION"
                : "ACOUSTIC + RHYTHM PRIOR"}
            </small>
          </div>
          <div className="accent-bars-grid">
            {detected.distribution.slice(0, 5).map((item, idx) => (
              <div key={item.id} className={`accent-bar-item ${item.id === activeAccentId ? "is-primary" : ""}`}>
                <div className="accent-bar-top">
                  <span>{item.shortLabel}</span>
                  <b>{item.pct}%</b>
                </div>
                <div className="accent-bar-track">
                  <div
                    className={`accent-bar-fill ${idx === 0 ? "is-top" : ""}`}
                    style={{ width: `${Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Accent Fairness / Target Mode Controls */}
          {onAccentConfigChange && (
            <div className="accent-controls-row">
              <label>
                <span><FiSliders /> DETECTED ACCENT:</span>
                <select
                  value={accentOverride || "auto"}
                  onChange={(e) => {
                    const val = e.target.value;
                    onAccentConfigChange(session, {
                      accentOverride: val === "auto" ? null : val,
                      scoringMode,
                      targetAccentId,
                    });
                  }}
                >
                  <option value="auto">Auto ({detected.primaryLabel})</option>
                  {ACCENT_ORDER.map((id) => (
                    <option key={id} value={id}>{ACCENT_PROFILES[id].label}</option>
                  ))}
                </select>
              </label>

              <label>
                <span>SCORING MODE:</span>
                <select
                  value={scoringMode === "target-accent" ? `target:${targetAccentId}` : "native-fair"}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "native-fair") {
                      onAccentConfigChange(session, {
                        accentOverride,
                        scoringMode: "native-fair",
                        targetAccentId: null,
                      });
                    } else {
                      const target = val.replace("target:", "");
                      onAccentConfigChange(session, {
                        accentOverride,
                        scoringMode: "target-accent",
                        targetAccentId: target,
                      });
                    }
                  }}
                >
                  <option value="native-fair">Native-Fair (Score for {ACCENT_PROFILES[activeAccentId]?.shortLabel || "Accent"})</option>
                  <option value="target:us">Practice Target: US English</option>
                  <option value="target:uk">Practice Target: UK (British)</option>
                  <option value="target:australian">Practice Target: Australian</option>
                  <option value="target:indian">Practice Target: Indian English</option>
                  <option value="target:international">Practice Target: Global Neutral</option>
                </select>
              </label>
            </div>
          )}

          <div className="accent-fairness-banner">
            <strong>SCORING RULE:</strong> {accentScoring.modeNote}
          </div>
        </div>
      )}

      {/* Prosody, Rhythm & SNR Audio Quality Strip */}
      {prosody && (
        <div className="prosody-metrics-row">
          <span className="prosody-chip">
            <FiActivity /> PITCH SPAN: <b>{prosody.pitchRangeSemitones} st</b> ({prosody.intonationClass})
          </span>
          <span className="prosody-chip">
            <FiVolume2 /> RHYTHM: <b>{prosody.rhythmProfile}</b> (nPVI {prosody.rhythmNpvi})
          </span>
          <span className="prosody-chip">
            ARTICULATION: <b>{prosody.articulationWpm || session.report?.wpm || 0} WPM</b> · {Math.round((prosody.speechRatio || 0.72) * 100)}% voiced
          </span>
          {typeof prosody.snrDb === "number" && (
            <span className={`prosody-chip snr-chip is-${prosody.audioQuality || "clean"}`}>
              MIC SNR: <b>{prosody.snrDb} dB</b> ({prosody.audioQuality === "noisy" ? "NOISY — FAIRNESS PROTECTED" : (prosody.audioQuality || "clean").toUpperCase()})
            </span>
          )}
          {session.report?.diagnostics?.grammarEngine === "harper-wasm" && (
            <span className="prosody-chip is-wasm-tag">
              GRAMMAR: <b>HARPER RUST-WASM</b>
            </span>
          )}
        </div>
      )}

      {/* Word-level Clarity & Accent Heatmap (Click any word to jump audio!) */}
      {analysis.wordHeatmap?.length > 0 && (() => {
        const canSeek = Boolean(onSeekWord && hasAudio);
        return (
          <div className="accent-heatmap-box">
            <div className="heatmap-legend">
              <span>
                WORD CLARITY HEATMAP {canSeek ? "(CLICK ANY WORD TO REPLAY)" : "(HOVER FOR IPA)"}
              </span>
              <div className="legend-dots">
                <span className="dot-clear">CLEAR</span>
                <span className="dot-accented">ACCENTED (INTELLIGIBLE)</span>
                <span className="dot-check">CHECK ARTICULATION</span>
              </div>
            </div>
            <div className="heatmap-words">
              {analysis.wordHeatmap.map((w, idx) => {
                const fallbackTs = Array.isArray(session.wordTimestamps) ? session.wordTimestamps[idx] : null;
                const startSec = typeof w.start === "number" ? w.start : (typeof fallbackTs?.start === "number" ? fallbackTs.start : null);
                const tip = `${w.word} ${w.ipa} · Clarity ${w.clarity}%${isDeep ? ` · Wav2Vec2 heard: "${w.acousticHeard}"` : ""}${canSeek && startSec !== null ? ` · Click to replay @ ${startSec}s` : ""}`;
                if (canSeek && startSec !== null) {
                  return (
                    <button
                      key={`${w.word}-${idx}`}
                      type="button"
                      className={`hm-word is-${w.status} is-clickable`}
                      title={tip}
                      onClick={() => onSeekWord(Math.max(0, startSec - 0.15))}
                    >
                      {w.word}
                    </button>
                  );
                }
                return (
                  <span
                    key={`${w.word}-${idx}`}
                    className={`hm-word is-${w.status}`}
                    title={tip}
                  >
                    {w.word}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Detected L1 Sound Markers */}
      {analysis.l1Patterns?.length > 0 ? (
        <div className="accent-markers-list">
          {analysis.l1Patterns.map((m) => (
            <div key={m.id} className="accent-marker-item">
              <div className="marker-title-row">
                <strong>{m.label}</strong>
                <span>{m.count}x {m.examples?.length ? `(${m.examples.join(", ")})` : ""}</span>
              </div>
              <p>{m.tip}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="accent-clean-note">
          <FiCheckCircle /> No major recurring phoneme clarity bottlenecks flagged in this take.
        </div>
      )}
    </div>
  );
}
