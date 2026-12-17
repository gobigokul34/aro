import { useState } from "react";
import { FiActivity, FiCheckCircle, FiCpu, FiVolume2 } from "react-icons/fi";
import { buildTier1AccentProfile } from "../utils/phonemeG2P";

export default function AccentHeatmapPanel({
  session,
  onRunDeepScan,
  compact = false,
}) {
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState("");

  if (!session) return null;

  const prosody = session.prosody || session.report?.prosody || null;
  const analysis =
    session.accentAnalysis ||
    buildTier1AccentProfile(session.transcript || "", prosody);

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
        }
      });
      setScanMsg("Deep Wasm accent scan complete.");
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
            <i /> ACCENT &amp; PRONUNCIATION INTELLIGENCE ({isDeep ? "TIER-2 WASM WAV2VEC2" : "TIER-1 PROSODY"})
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

      {/* Prosody & Rhythm Mini Strip */}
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
        </div>
      )}

      {/* Word-level Clarity & Accent Heatmap */}
      {analysis.wordHeatmap?.length > 0 && (
        <div className="accent-heatmap-box">
          <div className="heatmap-legend">
            <span>WORD-LEVEL CLARITY HEATMAP (HOVER FOR IPA{isDeep ? " & ACOUSTIC HEARD" : ""})</span>
            <div className="legend-dots">
              <span className="dot-clear">CLEAR</span>
              <span className="dot-accented">ACCENTED (INTELLIGIBLE)</span>
              <span className="dot-check">CHECK ARTICULATION</span>
            </div>
          </div>
          <div className="heatmap-words">
            {analysis.wordHeatmap.map((w, idx) => (
              <span
                key={`${w.word}-${idx}`}
                className={`hm-word is-${w.status}`}
                title={`${w.word} ${w.ipa} · Clarity ${w.clarity}%${isDeep ? ` · Wav2Vec2 heard: "${w.acousticHeard}"` : ""}`}
              >
                {w.word}
              </span>
            ))}
          </div>
        </div>
      )}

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
