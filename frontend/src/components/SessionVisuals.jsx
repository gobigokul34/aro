import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiActivity,
  FiArrowUpRight,
  FiAward,
  FiBarChart2,
  FiCheckCircle,
  FiChevronRight,
  FiClock,
  FiFileText,
  FiLayers,
  FiRefreshCw,
  FiTrash2,
  FiTrendingUp,
} from "react-icons/fi";
import { formatDuration } from "../utils/analytics";
import { buildReport } from "../utils/report";
import { generateSyntheticEnvelope } from "../utils/amplitudeEnvelope";
import { deleteAudioBlob, getAudioBlob } from "../utils/audioStore";
import AudioPlayer from "./AudioPlayer";
import AccentHeatmapPanel from "./AccentHeatmapPanel";
import { groupSimilarTakes, calculateTrend } from "../utils/trends";
import { getEffectiveEvaluation, PILLARS } from "../utils/teacherCalibrator";
import { deleteSession } from "../utils/roomStore";
import {
  formatRelativeDate,
  retranscribeSessionWithOwnerWhisper,
  runDeepAccentScanForSession,
  updateSessionAccentScoring,
} from "../utils/sessionActions";

export function ReportGraph({ report, compact = false, onSeek }) {
  const [viewMode, setViewMode] = useState("contour"); // "contour" | "bars"
  const [hoverData, setHoverData] = useState(null);
  const [activeSeekTime, setActiveSeekTime] = useState(null);

  const duration = Math.max(1, report?.duration || 10);
  const envelopePoints = report?.envelopePoints || generateSyntheticEnvelope(duration, report?.pauseCount || 0, 70);

  const width = 560;
  const height = compact ? 150 : 200;
  const padLeft = 46;
  const padRight = 20;
  const padTop = 26;
  const padBottom = 28;
  const graphWidth = width - padLeft - padRight;
  const graphHeight = height - padTop - padBottom;

  const pointsCount = envelopePoints.length;
  const pointGap = pointsCount > 1 ? graphWidth / (pointsCount - 1) : graphWidth;

  const coords = envelopePoints.map((item, index) => {
    const x = padLeft + index * pointGap;
    const y = height - padBottom - Math.max(0.04, Math.min(1, item.peak)) * graphHeight;
    const rmsY = height - padBottom - Math.max(0.02, Math.min(1, item.rms || item.peak * 0.55)) * graphHeight;
    const time = (index / Math.max(1, pointsCount - 1)) * duration;
    const db = item.peak > 0.01 ? Math.round(20 * Math.log10(item.peak)) : -40;
    return { x, y, rmsY, time, db, peak: item.peak, isPause: item.isPause };
  });

  let maxPeakIndex = 0;
  coords.forEach((c, i) => {
    if (c.peak > coords[maxPeakIndex].peak) maxPeakIndex = i;
  });
  const maxPeakCoord = coords[maxPeakIndex];

  const getSmoothPath = (pointList, yProp = "y") => {
    if (pointList.length < 2) return "";
    let d = `M ${pointList[0].x.toFixed(1)},${pointList[0][yProp].toFixed(1)}`;
    for (let i = 0; i < pointList.length - 1; i++) {
      const p0 = pointList[Math.max(0, i - 1)];
      const p1 = pointList[i];
      const p2 = pointList[i + 1];
      const p3 = pointList[Math.min(pointList.length - 1, i + 2)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1[yProp] + (p2[yProp] - p0[yProp]) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2[yProp] - (p3[yProp] - p1[yProp]) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2[yProp].toFixed(1)}`;
    }
    return d;
  };

  const peakCurve = getSmoothPath(coords, "y");
  const rmsCurve = getSmoothPath(coords, "rmsY");
  const baselineY = height - padBottom;
  const areaPath = `${peakCurve} L ${padLeft + graphWidth},${baselineY} L ${padLeft},${baselineY} Z`;
  const rmsAreaPath = `${rmsCurve} L ${padLeft + graphWidth},${baselineY} L ${padLeft},${baselineY} Z`;

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = ((e.clientX - rect.left) / rect.width) * width;
    if (mouseX < padLeft || mouseX > padLeft + graphWidth) {
      setHoverData(null);
      return;
    }
    const ratio = (mouseX - padLeft) / graphWidth;
    const closestIdx = Math.max(0, Math.min(pointsCount - 1, Math.round(ratio * (pointsCount - 1))));
    const pt = coords[closestIdx];
    if (pt) {
      setHoverData({ ...pt, cursorX: mouseX });
    }
  };

  const handleMouseLeave = () => setHoverData(null);

  const handleClick = (e) => {
    if (!report?.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const seekTime = ratio * duration;
    setActiveSeekTime(seekTime);
    onSeek?.(seekTime);
  };

  const timeSteps = 4;
  const timeMarkers = Array.from({ length: timeSteps + 1 }, (_, i) => {
    const t = (i / timeSteps) * duration;
    const x = padLeft + (i / timeSteps) * graphWidth;
    return { time: formatDuration(t), x };
  });

  const dbLines = [
    { label: "0 dB", ratio: 0.95 },
    { label: "-12 dB", ratio: 0.65 },
    { label: "-24 dB", ratio: 0.35 },
    { label: "-36 dB", ratio: 0.1 },
  ];

  return (
    <div className={`report-graph ${compact ? "is-compact" : ""}`}>
      <div className="graph-label">
        <div className="graph-title-group">
          <span><FiActivity /> AMPLITUDE ENVELOPE</span>
          <span className="graph-subtitle">ACOUSTIC DYNAMICS & RMS CONTOUR</span>
        </div>
        <div className="graph-mode-controls">
          <button
            type="button"
            className={`graph-mode-btn ${viewMode === "contour" ? "is-active" : ""}`}
            onClick={() => setViewMode("contour")}
          >
            CONTOUR
          </button>
          <button
            type="button"
            className={`graph-mode-btn ${viewMode === "bars" ? "is-active" : ""}`}
            onClick={() => setViewMode("bars")}
          >
            BARS
          </button>
          {onSeek && <span className="graph-scrub-hint">CLICK TO SEEK</span>}
        </div>
      </div>

      <div
        className="graph-canvas-wrap"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        style={{ cursor: onSeek ? "pointer" : "default" }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Amplitude envelope graph with decibel scale and interactive time scrubbing"
        >
          <defs>
            <linearGradient id="peakEnvelopeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D7ED74" stopOpacity="0.55" />
              <stop offset="50%" stopColor="#2038E7" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2038E7" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="rmsEnvelopeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C95FF" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#10151B" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="activeNeedleGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D7ED74" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#FF5A45" stopOpacity="0.7" />
            </linearGradient>
          </defs>

          {dbLines.map(({ label, ratio }) => {
            const y = height - padBottom - ratio * graphHeight;
            return (
              <g key={label} className="grid-group">
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + graphWidth}
                  y2={y}
                  stroke="rgba(242, 237, 223, 0.16)"
                  strokeDasharray="3 4"
                />
                <text
                  x={padLeft - 7}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(242, 237, 223, 0.65)"
                  fontFamily="'DM Mono', monospace"
                  fontSize="8.5px"
                  letterSpacing="0.02em"
                >
                  {label}
                </text>
              </g>
            );
          })}

          <line
            x1={padLeft}
            y1={baselineY}
            x2={padLeft + graphWidth}
            y2={baselineY}
            stroke="rgba(242, 237, 223, 0.35)"
            strokeWidth="1.2"
          />

          {viewMode === "contour" ? (
            <>
              <path d={rmsAreaPath} fill="url(#rmsEnvelopeGrad)" />
              <path d={areaPath} fill="url(#peakEnvelopeGrad)" />
              <path
                d={rmsCurve}
                fill="none"
                stroke="rgba(124, 149, 255, 0.65)"
                strokeWidth="1.5"
                strokeDasharray="2 3"
              />
              <path
                d={peakCurve}
                fill="none"
                stroke="#D7ED74"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {coords.map((item, idx) =>
                item.isPause ? (
                  <circle
                    key={idx}
                    cx={item.x}
                    cy={item.y}
                    r="3.5"
                    fill="#FF5A45"
                    stroke="#10151B"
                    strokeWidth="1.5"
                  />
                ) : null
              )}
              {maxPeakCoord && (
                <g className="peak-callout-badge" transform={`translate(${maxPeakCoord.x}, ${maxPeakCoord.y - 12})`}>
                  <rect
                    x="-28"
                    y="-13"
                    width="56"
                    height="14"
                    rx="2"
                    fill="#10151B"
                    stroke="#D7ED74"
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="-3"
                    textAnchor="middle"
                    fill="#D7ED74"
                    fontFamily="'DM Mono', monospace"
                    fontSize="7.5px"
                    fontWeight="700"
                  >
                    PEAK {report?.peakDb || "-1.2dB"}
                  </text>
                  <circle cx="0" cy="12" r="3.5" fill="#D7ED74" stroke="#10151B" strokeWidth="1.5" />
                </g>
              )}
            </>
          ) : (
            <g className="acoustic-bars-group">
              {coords.map((item, idx) => {
                const barH = Math.max(3, (height - padBottom) - item.y);
                const barW = Math.max(2, (graphWidth / pointsCount) * 0.7);
                const isHigh = item.peak > 0.65;
                const fill = item.isPause ? "#FF5A45" : isHigh ? "#D7ED74" : "#6E87FF";
                return (
                  <rect
                    key={idx}
                    x={item.x - barW / 2}
                    y={baselineY - barH}
                    width={barW}
                    height={barH}
                    rx="1"
                    fill={fill}
                    opacity={item.isPause ? 0.9 : 0.85}
                  />
                );
              })}
            </g>
          )}

          {timeMarkers.map(({ time, x }) => (
            <g key={time} className="time-marker">
              <line x1={x} y1={baselineY} x2={x} y2={baselineY + 4} stroke="rgba(242, 237, 223, 0.4)" />
              <text
                x={x}
                y={baselineY + 14}
                textAnchor="middle"
                fill="rgba(242, 237, 223, 0.6)"
                fontFamily="'DM Mono', monospace"
                fontSize="8px"
                letterSpacing="0.03em"
              >
                {time}
              </text>
            </g>
          ))}

          {activeSeekTime !== null && (
            <g className="seek-marker">
              <line
                x1={padLeft + (activeSeekTime / duration) * graphWidth}
                y1={padTop}
                x2={padLeft + (activeSeekTime / duration) * graphWidth}
                y2={baselineY}
                stroke="#D7ED74"
                strokeWidth="1.8"
              />
              <circle
                cx={padLeft + (activeSeekTime / duration) * graphWidth}
                cy={padTop}
                r="3.5"
                fill="#D7ED74"
              />
            </g>
          )}

          {hoverData && (
            <g className="hover-needle-group">
              <line
                x1={hoverData.cursorX}
                y1={padTop}
                x2={hoverData.cursorX}
                y2={baselineY}
                stroke="url(#activeNeedleGrad)"
                strokeWidth="1.5"
                strokeDasharray="2 2"
              />
              <circle
                cx={hoverData.cursorX}
                cy={hoverData.y}
                r="4.5"
                fill="#D7ED74"
                stroke="#10151B"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>

        {hoverData && (
          <div
            className="graph-hover-hud"
            style={{
              left: `${(hoverData.cursorX / width) * 100}%`,
              top: `${(hoverData.y / height) * 100}%`,
            }}
          >
            <span className="hud-time">{formatDuration(hoverData.time)}</span>
            <span className="hud-db">{hoverData.db} dB</span>
            {hoverData.isPause && <span className="hud-pause">PAUSE</span>}
          </div>
        )}
      </div>

      <div className="speech-map-legend">
        <span className="legend-item">
          <b><i className="legend-dot is-acid" /> PEAK DYNAMICS</b>
          <small>{report?.peakDb || "-1.2 dB"}</small>
        </span>
        <span className="legend-item">
          <b><i className="legend-dot is-blue" /> RMS ENERGY</b>
          <small>{report?.rmsDb || "-14.8 dB"}</small>
        </span>
        <span className="legend-item">
          <b><i className="legend-dot is-white" /> DYNAMIC RANGE</b>
          <small>{report?.dynamicRangeDb || "24 dB"}</small>
        </span>
        <span className="legend-item">
          <b><i className="legend-dot is-coral" /> PAUSE SILENCES</b>
          <small>{report?.pauseCount || 0} MARKED</small>
        </span>
      </div>
    </div>
  );
}

export function SessionAudio({ audioKey, audioUrl, externalSeekTime = null }) {
  const [source, setSource] = useState(audioUrl || "");

  useEffect(() => {
    if (audioUrl) {
      setSource(audioUrl);
      return;
    }
    let url = "";
    if (audioKey) {
      getAudioBlob(audioKey).then((blob) => {
        if (!blob) return;
        url = URL.createObjectURL(blob);
        setSource(url);
      }).catch(() => setSource(""));
    }
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [audioKey, audioUrl]);

  return <AudioPlayer src={source} externalSeekTime={externalSeekTime} className="session-audio-player" />;
}

export function SessionDetail({ session, onSessionUpdated, onRetryWithCue = null }) {
  const [whisperBusy, setWhisperBusy] = useState(false);
  const [whisperNote, setWhisperNote] = useState("");
  const [seekTime, setSeekTime] = useState(null);
  const autoTriedRef = useRef(new Set());
  const report = session.report || buildReport(session);
  const ev = getEffectiveEvaluation(session);
  const aiEv = session.aiEvaluation || report.evaluation || null;
  const teacherGrade = session.teacherGrade || null;

  const runOwnerWhisper = useCallback(async () => {
    setWhisperBusy(true);
    setWhisperNote("Starting Whisper...");
    try {
      await retranscribeSessionWithOwnerWhisper(session, null, setWhisperNote);
      setWhisperNote("Transcript updated with your Whisper.");
      onSessionUpdated?.();
    } catch (err) {
      setWhisperNote(err?.message || "Could not transcribe audio.");
    } finally {
      setWhisperBusy(false);
    }
  }, [onSessionUpdated, session]);

  useEffect(() => {
    const missingTranscript = !session.transcript || !session.transcript.trim();
    const hasAudio = Boolean(session.audioUrl || session.audioKey);
    if (missingTranscript && hasAudio && !autoTriedRef.current.has(session.id) && !whisperBusy) {
      autoTriedRef.current.add(session.id);
      runOwnerWhisper();
    }
  }, [session.id, session.transcript, session.audioUrl, session.audioKey, whisperBusy, runOwnerWhisper]);

  const totalDelta = teacherGrade && aiEv ? Number(teacherGrade.total || 0) - Number(aiEv.total || 0) : null;

  return (
    <div className="session-detail">
      <div className="detail-head">
        <span>{session.userName || "SPEAKER TAKE"}</span>
        <strong>{report.focus.title}</strong>
      </div>
      <SessionAudio audioKey={session.audioKey} audioUrl={session.audioUrl} externalSeekTime={seekTime} />

      {/* Two-Way Teacher -> Student Feedback Loop Card */}
      {(teacherGrade || session.teacherRemark) && (
        <div className="teacher-feedback-received-card">
          <div className="tfb-head">
            <span className="tfb-badge"><FiCheckCircle /> TEACHER FEEDBACK RECEIVED</span>
            <small>
              {session.gradedBy ? `GRADED BY ${session.gradedBy.toUpperCase()}` : "OFFICIAL TEACHER GRADE"}
              {session.gradedAt ? ` · ${formatRelativeDate(session.gradedAt)}` : ""}
            </small>
          </div>

          {teacherGrade && (
            <div className="tfb-compare-row">
              <div className="tfb-score-box is-teacher">
                <span>TEACHER FINAL</span>
                <strong>{teacherGrade.total}<small>/50</small></strong>
              </div>
              {aiEv && (
                <div className="tfb-score-box">
                  <span>INITIAL AI ESTIMATE</span>
                  <strong>{aiEv.total}<small>/50</small></strong>
                </div>
              )}
              {totalDelta !== null && (
                <div className={`tfb-delta-pill ${totalDelta > 0 ? "is-up" : totalDelta < 0 ? "is-down" : ""}`}>
                  {totalDelta === 0 ? "EXACT MATCH" : `${totalDelta > 0 ? "+" : ""}${totalDelta} PTS VS AI`}
                </div>
              )}
            </div>
          )}

          {teacherGrade && aiEv && (
            <div className="tfb-pillar-deltas">
              {PILLARS.map((p) => {
                const tVal = Number(teacherGrade[p] ?? 0);
                const aVal = Number(aiEv[p] ?? 0);
                const diff = tVal - aVal;
                return (
                  <span key={p} className="tfb-pillar-chip">
                    {p.slice(0, 4).toUpperCase()}: <b>{tVal}/10</b>
                    {diff !== 0 && <small className={diff > 0 ? "is-up" : "is-down"}> ({diff > 0 ? "+" : ""}{diff})</small>}
                  </span>
                );
              })}
            </div>
          )}

          {session.teacherRemark && (
            <div className="tfb-remark-box">
              <span>TEACHER REMARK</span>
              <p>{session.teacherRemark}</p>
            </div>
          )}

          {onRetryWithCue && (
            <div className="tfb-actions">
              <button
                type="button"
                className="action-btn is-primary"
                onClick={() =>
                  onRetryWithCue(
                    session.topic || session.name || "Speech Practice",
                    session.teacherRemark || report.focus.cue
                  )
                }
              >
                <FiRefreshCw /> RETRY TOPIC WITH TEACHER CUE
              </button>
            </div>
          )}
        </div>
      )}

      {ev && (
        <div className="evaluation-scorecard">
          <div className="scorecard-header">
            <span>{session.teacherGrade ? "TEACHER GRADED CRITERIA" : "STANDARD CRITERIA"}</span>
            <strong>{ev.total} <small>/ 50</small></strong>
          </div>
          <div className="scorecard-grid">
            <div className="score-item"><span>Pronunciation</span><b>{ev.pronunciation}/10</b></div>
            <div className="score-item"><span>Vocabulary</span><b>{ev.vocabulary}/10</b></div>
            <div className="score-item"><span>Grammar</span><b>{ev.grammar}/10</b></div>
            <div className="score-item"><span>Fluency</span><b>{ev.fluency}/10</b></div>
            <div className="score-item"><span>Coherence</span><b>{ev.coherence}/10</b></div>
          </div>
        </div>
      )}

      <div className="focus-note">
        <span>NEXT FOCUS & CUE</span>
        <p>{report.focus.detail}</p>
        <b>Cue: {report.focus.cue}</b>
      </div>
      <ReportGraph report={report} compact onSeek={(t) => setSeekTime({ time: t, play: true, nonce: Date.now() })} />
      <AccentHeatmapPanel
        session={session}
        compact
        onSeekWord={(t) => setSeekTime({ time: t, play: true, nonce: Date.now() })}
        onRunDeepScan={async (target, onProgress) => {
          await runDeepAccentScanForSession(target, onProgress);
          onSessionUpdated?.();
        }}
        onAccentConfigChange={async (target, cfg) => {
          await updateSessionAccentScoring(target, cfg);
          onSessionUpdated?.();
        }}
      />
      <details className="transcript-details" open>
        <summary>Read transcript ({report.words || 0} words) <FiChevronRight /></summary>
        <p className="detail-transcript-text">{session.transcript || "No transcript recorded yet. Use your Whisper below to transcribe this audio."}</p>
        <div className="owner-whisper-bar">
          {(session.audioUrl || session.audioKey) && (
            <button type="button" className="tool-action-btn" onClick={runOwnerWhisper} disabled={whisperBusy}>
              <FiRefreshCw /> {whisperBusy ? "WHISPER RUNNING..." : "TRANSCRIBE WITH MY WHISPER"}
            </button>
          )}
          <button
            type="button"
            className="tool-action-btn is-danger"
            onClick={async () => {
              if (!window.confirm("Delete this speaker take and its stored audio from the room?")) return;
              await deleteSession(session.id, session);
              await deleteAudioBlob(session.audioKey).catch(() => undefined);
              onSessionUpdated?.();
            }}
          >
            <FiTrash2 /> DELETE TAKE
          </button>
          {whisperNote && <small className="owner-whisper-note">{whisperNote}</small>}
        </div>
      </details>
    </div>
  );
}

function TrendMetric({ title, trendData, unit, isDuration }) {
  const { trend, pctChange, delta, startValue, endValue, isBaseline } = trendData;
  const isGrowth = trend === "growth";
  const isDecline = trend === "decline";

  const formatVal = (v) => (isDuration ? formatDuration(v) : Math.round(v));

  if (isBaseline) {
    return (
      <div className="trend-metric-box is-baseline">
        <span className="metric-title">{title}</span>
        <div className="metric-values">
          <span className="val-new">{formatVal(endValue)}</span>
          <span className="baseline-indicator">INITIAL BASELINE</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`trend-metric-box ${isGrowth ? "is-growth" : isDecline ? "is-decline" : ""}`}>
      <span className="metric-title">{title}</span>
      <div className="metric-values">
        <span className="val-old">{formatVal(startValue)}</span>
        <FiArrowUpRight
          className={`trend-arrow ${isDecline ? "is-down" : ""}`}
          style={{ transform: isDecline ? "rotate(90deg)" : "none" }}
        />
        <span className="val-new">{formatVal(endValue)}</span>
      </div>

      <span className="metric-pct">
        {delta !== undefined && (
          <b className="metric-delta">
            {delta > 0 ? `+${delta}` : delta} {unit}{" "}
          </b>
        )}
        ({pctChange > 0 ? "+" : ""}{pctChange}%)
      </span>
    </div>
  );
}

export function TrendsPanel({ sessions, onSelectTopicComparison }) {
  const [trendMode, setTrendMode] = useState("topics"); // "topics" | "timeline"
  const [analyzedGroups, setAnalyzedGroups] = useState([]);

  useEffect(() => {
    if (!sessions || sessions.length === 0) {
      setAnalyzedGroups([]);
      return;
    }

    const groupsDict =
      trendMode === "topics"
        ? groupSimilarTakes(sessions)
        : { "Complete Practice Journey": sessions };

    const results = Object.entries(groupsDict)
      .filter(([, group]) => group && group.length >= 1)
      .map(([groupName, group]) => {
        const sorted = [...group].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        return {
          groupName: groupName.toUpperCase(),
          count: sorted.length,
          isBaseline: sorted.length === 1,
          scoreTrend: calculateTrend(sorted, "score"),
          wpmTrend: calculateTrend(sorted, "wpm"),
          durationTrend: calculateTrend(sorted, "duration"),
          wordsTrend: calculateTrend(sorted, "words"),
          takes: sorted,
          latestTake: sorted[sorted.length - 1],
        };
      });

    results.sort((a, b) => b.count - a.count);
    setAnalyzedGroups(results);
  }, [sessions, trendMode]);

  if (!sessions || sessions.length === 0) {
    return (
      <div className="history-empty">
        <FiBarChart2 className="empty-icon" />
        <span>NO RECORDED TAKES FOUND</span>
        <p>Record takes in the Practice Studio or upload past recordings to generate your AI Growth Trends.</p>
      </div>
    );
  }

  return (
    <div className="trends-container">
      <div className="trends-toolbar">
        <div className="trends-toolbar-title">
          <span><FiTrendingUp /> AI SPEECH PROGRESSION ENGINE</span>
          <small>Tracks pace, score dynamics, and structural growth across takes</small>
        </div>

        <div className="trends-mode-switcher">
          <button
            type="button"
            className={`mode-pill-btn ${trendMode === "topics" ? "is-active" : ""}`}
            onClick={() => setTrendMode("topics")}
          >
            <FiLayers /> BY TOPIC CLUSTERS
          </button>
          <button
            type="button"
            className={`mode-pill-btn ${trendMode === "timeline" ? "is-active" : ""}`}
            onClick={() => setTrendMode("timeline")}
          >
            <FiClock /> OVERALL PRACTICE RUN ({sessions.length} TAKES)
          </button>
        </div>
      </div>

      {analyzedGroups.length === 0 ? (
        <div className="history-empty">
          <FiBarChart2 className="empty-icon" />
          <span>NO MATCHING TOPIC CLUSTERS</span>
          <p>Switch to "OVERALL PRACTICE RUN" to see progression across all takes.</p>
        </div>
      ) : (
        <div className="trends-panel-grid">
          {analyzedGroups.map((ag, idx) => {
            const scoreDelta = ag.scoreTrend.delta;
            const hasGrowth = scoreDelta > 0;
            const hasDecline = scoreDelta < 0;

            return (
              <div key={idx} className={`trend-card ${ag.isBaseline ? "is-baseline-card" : ""}`}>
                <div className="trend-card-header">
                  <div className="trend-header-left">
                    <span className="trend-topic-tag">SPEECH TOPIC CLUSTER</span>
                    <h4>{ag.groupName}</h4>
                  </div>
                  <div className="trend-header-right">
                    <span className="trend-count-badge">
                      {ag.count} TAKE{ag.count > 1 ? "S" : ""}
                    </span>
                    {!ag.isBaseline ? (
                      <span className={`trend-summary-pill ${hasGrowth ? "is-growth" : hasDecline ? "is-decline" : ""}`}>
                        <FiAward /> {hasGrowth ? `+${scoreDelta}` : scoreDelta} PTS SCORE ({ag.scoreTrend.pctChange > 0 ? "+" : ""}{ag.scoreTrend.pctChange}%)
                      </span>
                    ) : (
                      <span className="trend-summary-pill is-neutral">
                        BASELINE RECORDED
                      </span>
                    )}
                  </div>
                </div>

                {ag.count >= 2 && (
                  <div className="trend-sparkline-box">
                    <div className="sparkline-header">
                      <span>TRAJECTORY CURVE (SCORE & WPM PROGRESSION)</span>
                      <small>START TAKE #1 → LATEST TAKE #{ag.count}</small>
                    </div>
                    <svg
                      viewBox="0 0 360 68"
                      className="trend-sparkline-svg"
                      role="img"
                      aria-label="Score progression sparkline across takes"
                    >
                      <defs>
                        <linearGradient id={`sparkGrad-${idx}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#D7ED74" stopOpacity="0.38" />
                          <stop offset="100%" stopColor="#2038E7" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>
                      <line x1="20" y1="52" x2="340" y2="52" stroke="rgba(16, 21, 27, 0.12)" strokeDasharray="2 3" />
                      {(() => {
                        const pts = ag.scoreTrend.progression;
                        const minScore = Math.min(...pts.map((p) => p.value), 25);
                        const maxScore = Math.max(...pts.map((p) => p.value), 50);
                        const scoreSpan = Math.max(5, maxScore - minScore);

                        const coords = pts.map((p, i) => {
                          const x = 24 + (i / Math.max(1, pts.length - 1)) * 312;
                          const ratio = (p.value - minScore) / scoreSpan;
                          const y = 52 - ratio * 38;
                          return { x, y, val: p.value, num: p.takeNumber };
                        });

                        const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
                        const polygonStr = `24,52 ${polylineStr} 336,52`;

                        return (
                          <>
                            <polygon points={polygonStr} fill={`url(#sparkGrad-${idx})`} />
                            <polyline
                              points={polylineStr}
                              fill="none"
                              stroke="#D7ED74"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            {coords.map((c, i) => (
                              <g key={i}>
                                <circle cx={c.x} cy={c.y} r="3.8" fill="#10151B" stroke="#D7ED74" strokeWidth="2" />
                                <text
                                  x={c.x}
                                  y={Math.max(10, c.y - 7)}
                                  textAnchor="middle"
                                  fill="#F2EDDF"
                                  fontFamily="'DM Mono', monospace"
                                  fontSize="8px"
                                  fontWeight="700"
                                >
                                  {c.val}
                                </text>
                              </g>
                            ))}
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                )}

                <div className="trend-metrics">
                  <TrendMetric title="OVERALL SCORE (/50)" trendData={ag.scoreTrend} unit="pts" />
                  <TrendMetric title="SPEAKING PACE (WPM)" trendData={ag.wpmTrend} unit="wpm" />
                  <TrendMetric title="RECORDING DURATION" trendData={ag.durationTrend} unit="sec" isDuration />
                  <TrendMetric title="TOTAL WORD COUNT" trendData={ag.wordsTrend} unit="words" />
                </div>

                <div className="trend-takes-timeline">
                  <span className="timeline-title">CHRONOLOGICAL TAKE RUN:</span>
                  <div className="timeline-chips">
                    {ag.takes.map((take, tIdx) => {
                      const rep = take.report || buildReport(take);
                      const eff = getEffectiveEvaluation(take);
                      const sc = eff?.total || rep.evaluation?.total || 40;
                      return (
                        <div key={take.id} className="timeline-chip" title={take.transcript || ""}>
                          <span className="chip-index">TAKE #{tIdx + 1}</span>
                          <strong className="chip-score">{sc}/50</strong>
                          <span className="chip-wpm">{rep.wpm || 0} WPM</span>
                          <span className="chip-time">{formatDuration(take.duration || 0)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {onSelectTopicComparison && (
                  <div className="trend-card-footer-actions">
                    <button
                      type="button"
                      className="action-btn is-secondary"
                      onClick={() => onSelectTopicComparison(ag.groupName)}
                      title={`Open dedicated side-by-side AI comparison report for ${ag.groupName}`}
                    >
                      <FiFileText /> VIEW AI COMPARISON REPORT {ag.count > 1 ? `(${ag.count} TAKES)` : "(BASELINE)"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
