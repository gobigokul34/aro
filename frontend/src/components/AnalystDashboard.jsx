import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiActivity,
  FiArrowUpRight,
  FiAward,
  FiBarChart2,
  FiCalendar,
  FiCheck,
  FiChevronDown,
  FiChevronRight,
  FiChevronUp,
  FiClock,
  FiCpu,
  FiDownload,
  FiEye,
  FiFileText,
  FiFolder,
  FiLayers,
  FiPrinter,
  FiRefreshCw,
  FiSearch,
  FiSliders,
  FiTag,
  FiTrash2,
  FiTrendingUp,
  FiUpload,
  FiUser,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { formatDuration } from "../utils/analytics";
import { buildReport, BROWN_RUBRIC_DESCRIPTORS } from "../utils/report";
import { extractAmplitudeEnvelope } from "../utils/amplitudeEnvelope";
import { analyzeProsodyFromAudio } from "../utils/prosodyAnalyzer";
import { buildTier1AccentProfile } from "../utils/phonemeG2P";
import { lintSpokenGrammar } from "../utils/grammarWasm";
import { printStudentASLMarksheet } from "../utils/printMarksheet";
import { analyzePatternHistory } from "../utils/patternEngine";
import { deleteAudioBlob, saveAudioBlob } from "../utils/audioStore";
import AccentHeatmapPanel from "./AccentHeatmapPanel";
import TeacherPatternsPanel from "./TeacherPatternsPanel";
import { ReportGraph, SessionAudio, TrendsPanel } from "./SessionVisuals";
import { groupSimilarTakes, generateTopicComparisonReport } from "../utils/trends";
import { isSupabaseConfigured } from "../utils/supabaseClient";
import {
  extractSpeechFeatures,
  trainTeacherModel,
  predictWithTeacherModel,
  getEffectiveEvaluation,
  generateClassTopicRemark,
  generateStudentProgressRemark,
  PILLARS,
} from "../utils/teacherCalibrator";
import {
  deleteLocalSession,
  deleteSession,
  fetchAllRoomsFromCloud,
  fetchSessionsFromCloud,
  fetchTeacherModelFromCloud,
  getLocalTeacherModel,
  getUserSessions,
  saveSession,
  saveTeacherGradeToCloud,
  saveTeacherModelToCloud,
  subscribeToStore,
  updateRoomTopics,
} from "../utils/roomStore";
import {
  downloadFile,
  formatRelativeDate,
  retranscribeSessionWithOwnerWhisper,
  runDeepAccentScanForSession,
  updateSessionAccentScoring,
} from "../utils/sessionActions";

// Helper to extract audio duration directly in browser from File object
const readAudioDuration = (file) => {
  return new Promise((resolve) => {
    try {
      const audio = new Audio();
      const url = URL.createObjectURL(file);
      audio.preload = "metadata";
      audio.src = url;
      audio.onloadedmetadata = () => {
        URL.revokeObjectURL(url);
        const d = audio.duration;
        resolve(Number.isFinite(d) && d > 0 ? Math.round(d * 10) / 10 : 0);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        try {
          const reader = new FileReader();
          reader.onload = (e) => {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return resolve(0);
            const ctx = new AudioCtx();
            ctx.decodeAudioData(
              e.target.result,
              (buffer) => {
                const d = buffer.duration;
                ctx.close();
                resolve(Number.isFinite(d) && d > 0 ? Math.round(d * 10) / 10 : 0);
              },
              () => {
                ctx.close();
                resolve(0);
              }
            );
          };
          reader.onerror = () => resolve(0);
          reader.readAsArrayBuffer(file);
        } catch {
          resolve(0);
        }
      };
    } catch {
      resolve(0);
    }
  });
};

function TopicComparisonReportView({ sessions, initialTopic, onSelectTopic }) {
  const groups = groupSimilarTakes(sessions);
  const topicKeys = Object.keys(groups);

  const [activeTopicKey, setActiveTopicKey] = useState(() => {
    if (initialTopic) {
      const match = topicKeys.find((k) => k.toUpperCase() === initialTopic.toUpperCase());
      if (match) return match;
    }
    return topicKeys[0] || null;
  });

  useEffect(() => {
    if (initialTopic) {
      const match = topicKeys.find((k) => k.toUpperCase() === initialTopic.toUpperCase());
      if (match) setActiveTopicKey(match);
    } else if (!activeTopicKey && topicKeys.length > 0) {
      setActiveTopicKey(topicKeys[0]);
    }
  }, [initialTopic, topicKeys, activeTopicKey]);

  if (!sessions || sessions.length === 0 || topicKeys.length === 0) {
    return (
      <div className="analyst-empty-state">
        <FiFileText className="empty-icon" />
        <span>NO TOPIC CLUSTERS AVAILABLE</span>
        <p>Upload a folder of recordings or click "LOAD DEMO COHORT" above to generate your side-by-side AI topic comparison report.</p>
      </div>
    );
  }

  const currentTopicGroup = groups[activeTopicKey] || groups[topicKeys[0]] || [];
  const comparison = generateTopicComparisonReport(currentTopicGroup);

  if (!comparison) return null;

  const isGrowth = comparison.scoreDelta > 0;
  const isDecline = comparison.scoreDelta < 0;

  const exportTopicMarkdown = () => {
    const lines = [
      `# AI TOPIC COMPARISON REPORT: ${comparison.topicName}`,
      `Generated: ${new Date().toLocaleDateString()}`,
      `Total Takes: ${comparison.takeCount}`,
      `Verdict: ${comparison.verdict}`,
      ``,
      `## Summary Metrics`,
      `- Overall Score: ${comparison.baselineTake.score} -> ${comparison.latestTake.score} (${comparison.scoreDelta > 0 ? "+" : ""}${comparison.scoreDelta} pts / ${comparison.scorePct}%)`,
      `- Speaking Pace: ${comparison.baselineTake.wpm} -> ${comparison.latestTake.wpm} WPM (${comparison.wpmDelta > 0 ? "+" : ""}${comparison.wpmDelta} WPM)`,
      `- Duration: ${formatDuration(comparison.baselineTake.duration)} -> ${formatDuration(comparison.latestTake.duration)} (${comparison.durationDelta > 0 ? "+" : ""}${comparison.durationDelta}s)`,
      `- Filler Words: ${comparison.baselineTake.fillers} -> ${comparison.latestTake.fillers} (${comparison.fillerDelta > 0 ? "+" : ""}${comparison.fillerDelta})`,
      ``,
      `## Key Iterative Improvements`,
      ...comparison.keyImprovements.map((imp) => `- ${imp}`),
      ``,
      `## Next Take Action Plan`,
      ...comparison.focusAreas.map((f) => `- ${f}`),
      ``,
      `## Side-by-Side Rubric Matrix`,
      `| Criteria | ${comparison.matrix.map((m) => `Take #${m.takeNumber}`).join(" | ")} | Net Delta |`,
      `| :--- | ${comparison.matrix.map(() => ":---:").join(" | ")} | :---: |`,
      `| Total Score (/50) | ${comparison.matrix.map((m) => `${m.score}/50`).join(" | ")} | ${comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} pts |`,
      `| Pronunciation (/10) | ${comparison.matrix.map((m) => `${m.pronunciation}/10`).join(" | ")} | ${comparison.latestTake.pronunciation - comparison.baselineTake.pronunciation} |`,
      `| Vocabulary (/10) | ${comparison.matrix.map((m) => `${m.vocabulary}/10`).join(" | ")} | ${comparison.latestTake.vocabulary - comparison.baselineTake.vocabulary} |`,
      `| Grammar (/10) | ${comparison.matrix.map((m) => `${m.grammar}/10`).join(" | ")} | ${comparison.latestTake.grammar - comparison.baselineTake.grammar} |`,
      `| Fluency (/10) | ${comparison.matrix.map((m) => `${m.fluency}/10`).join(" | ")} | ${comparison.latestTake.fluency - comparison.baselineTake.fluency} |`,
      `| Coherence (/10) | ${comparison.matrix.map((m) => `${m.coherence}/10`).join(" | ")} | ${comparison.latestTake.coherence - comparison.baselineTake.coherence} |`,
      `| Pace (WPM) | ${comparison.matrix.map((m) => `${m.wpm} WPM`).join(" | ")} | ${comparison.wpmDelta > 0 ? `+${comparison.wpmDelta}` : comparison.wpmDelta} WPM |`,
      `| Duration | ${comparison.matrix.map((m) => formatDuration(m.duration)).join(" | ")} | ${comparison.durationDelta}s |`,
      `| Fillers | ${comparison.matrix.map((m) => `${m.fillers}`).join(" | ")} | ${comparison.fillerDelta} |`,
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ai-comparison-report-${comparison.topicName.toLowerCase().replace(/\s+/g, "-")}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="comparison-report-shell">
      {/* Topic Switcher Bar */}
      <div className="comparison-topic-tabs">
        <span className="comparison-tabs-label">SELECT SPEECH TOPIC:</span>
        <div className="comparison-tabs-pills">
          {topicKeys.map((key) => {
            const count = groups[key]?.length || 0;
            const isSelected = key === activeTopicKey;
            return (
              <button
                key={key}
                type="button"
                className={`topic-pill-btn ${isSelected ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTopicKey(key);
                  onSelectTopic?.(key);
                }}
              >
                <span>{key.toUpperCase()}</span>
                <small>({count} {count === 1 ? "TAKE" : "TAKES"})</small>
              </button>
            );
          })}
        </div>
      </div>

      {/* Comparison Report Header */}
      <div className="comparison-header-box">
        <div className="comparison-header-left">
          <div className="comparison-tag-row">
            <span className="eyebrow"><i /> AI TOPIC PROGRESSION AUDIT</span>
            <span className={`comparison-verdict-badge ${isGrowth ? "is-growth" : isDecline ? "is-decline" : "is-neutral"}`}>
              {comparison.verdict}
            </span>
          </div>
          <h2>{comparison.topicName}</h2>
          <p>
            Side-by-side comparative analysis of <strong>{comparison.takeCount} chronological take{comparison.takeCount > 1 ? "s" : ""}</strong> recorded from{" "}
            {formatRelativeDate(comparison.dateSpan.start)} to {formatRelativeDate(comparison.dateSpan.end)}.
          </p>
        </div>

        <div className="comparison-header-actions">
          <button type="button" className="action-btn is-secondary" onClick={exportTopicMarkdown}>
            <FiDownload /> EXPORT REPORT (MD)
          </button>
        </div>
      </div>

      {comparison.takeCount === 1 ? (
        <div className="comparison-single-baseline-box">
          <div className="baseline-banner">
            <FiAward />
            <div>
              <strong>INITIAL BASELINE RECORDED ({comparison.baselineTake.score}/50 MARKS)</strong>
              <p>This topic currently has 1 recording. Ingest a second take sharing this topic name (e.g. "Take 2" or "Final") to unlock automated side-by-side comparison deltas.</p>
            </div>
          </div>

          <div className="baseline-metrics-grid">
            <div className="metric-tile"><span>SPEAKING PACE</span><strong>{comparison.baselineTake.wpm} <small>WPM</small></strong><small>TARGET: 130–160 WPM</small></div>
            <div className="metric-tile"><span>AUDIO DURATION</span><strong>{formatDuration(comparison.baselineTake.duration)}</strong><small>RECORDED RUNTIME</small></div>
            <div className="metric-tile"><span>WORD COUNT</span><strong>{comparison.baselineTake.words} <small>WORDS</small></strong><small>LEXICAL VOLUME</small></div>
            <div className="metric-tile"><span>FILLER SOUNDS</span><strong>{comparison.baselineTake.fillers}</strong><small>PAUSE DISRUPTIONS</small></div>
          </div>
        </div>
      ) : (
        <>
          {/* Key Metric Comparison Deltas */}
          <div className="comparison-deltas-grid">
            <div className={`comparison-delta-card ${isGrowth ? "is-growth" : isDecline ? "is-decline" : ""}`}>
              <span className="card-kicker">OVERALL SCORE (/50)</span>
              <div className="card-val-row">
                <span className="val-from">{comparison.baselineTake.score}</span>
                <FiArrowUpRight className={`card-arrow ${isDecline ? "is-down" : ""}`} />
                <span className="val-to">{comparison.latestTake.score}</span>
              </div>
              <span className="card-summary">
                <b>{comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} PTS</b> ({comparison.scorePct > 0 ? "+" : ""}{comparison.scorePct}%)
              </span>
            </div>

            <div className="comparison-delta-card">
              <span className="card-kicker">SPEAKING PACE (WPM)</span>
              <div className="card-val-row">
                <span className="val-from">{comparison.baselineTake.wpm}</span>
                <FiArrowUpRight className="card-arrow" />
                <span className="val-to">{comparison.latestTake.wpm}</span>
              </div>
              <span className="card-summary">
                <b>{comparison.wpmDelta > 0 ? `+${comparison.wpmDelta}` : comparison.wpmDelta} WPM</b> (Target: 130–160 WPM)
              </span>
            </div>

            <div className="comparison-delta-card">
              <span className="card-kicker">AUDIO DURATION</span>
              <div className="card-val-row">
                <span className="val-from">{formatDuration(comparison.baselineTake.duration)}</span>
                <FiArrowUpRight className="card-arrow" />
                <span className="val-to">{formatDuration(comparison.latestTake.duration)}</span>
              </div>
              <span className="card-summary">
                <b>{comparison.durationDelta > 0 ? `+${comparison.durationDelta}` : comparison.durationDelta}s</b> Runtime Shift
              </span>
            </div>

            <div className="comparison-delta-card">
              <span className="card-kicker">FILLER WORDS</span>
              <div className="card-val-row">
                <span className="val-from">{comparison.baselineTake.fillers}</span>
                <FiArrowUpRight className="card-arrow" />
                <span className="val-to">{comparison.latestTake.fillers}</span>
              </div>
              <span className="card-summary">
                <b>{comparison.fillerDelta > 0 ? `+${comparison.fillerDelta}` : comparison.fillerDelta}</b> Fillers Caught
              </span>
            </div>
          </div>

          {/* AI Qualitative Feedback Grid */}
          <div className="comparison-insights-grid">
            <div className="insight-column is-improvements">
              <div className="insight-header">
                <span className="eyebrow"><i /> VERIFIED PROGRESSION</span>
                <h4>KEY ITERATIVE IMPROVEMENTS</h4>
              </div>
              <ul className="insight-list">
                {comparison.keyImprovements.map((item, idx) => (
                  <li key={idx}><FiCheck className="list-icon" /> <span>{item}</span></li>
                ))}
              </ul>
            </div>

            <div className="insight-column is-recommendations">
              <div className="insight-header">
                <span className="eyebrow"><i /> AI COACH NEXT CUES</span>
                <h4>RECOMMENDATIONS FOR NEXT TAKE</h4>
              </div>
              <ul className="insight-list">
                {comparison.focusAreas.map((item, idx) => (
                  <li key={idx}><FiArrowUpRight className="list-icon" /> <span>{item}</span></li>
                ))}
              </ul>
            </div>
          </div>

          {/* Side-by-Side Rubric Comparison Matrix */}
          <div className="comparison-matrix-shell">
            <div className="matrix-title-row">
              <div>
                <span className="eyebrow"><i /> 5-PILLAR STANDARD EVALUATION MATRIX</span>
                <h4>SIDE-BY-SIDE TAKE PERFORMANCE</h4>
              </div>
              <small>COMPARING {comparison.takeCount} CHRONOLOGICAL ITERATIONS</small>
            </div>

            <div className="comparison-table-wrap">
              <table className="comparison-matrix-table">
                <thead>
                  <tr>
                    <th>RUBRIC PILLAR & METRICS</th>
                    {comparison.matrix.map((take) => (
                      <th key={take.takeId} className={take.takeNumber === 1 ? "is-baseline-col" : take.takeNumber === comparison.takeCount ? "is-latest-col" : ""}>
                        TAKE #{take.takeNumber}
                        <small>{formatRelativeDate(take.createdAt)}</small>
                      </th>
                    ))}
                    <th className="is-delta-col">NET PROGRESSION (Δ)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="highlight-row">
                    <td><strong>TOTAL EVALUATION SCORE (/50)</strong></td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId} className="score-cell">
                        <strong>{take.score}</strong> <small>/50</small>
                      </td>
                    ))}
                    <td className={`delta-cell ${isGrowth ? "is-pos" : isDecline ? "is-neg" : ""}`}>
                      <strong>{comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} PTS</strong>
                    </td>
                  </tr>

                  <tr>
                    <td>Pronunciation (/10)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.pronunciation}/10</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.latestTake.pronunciation - comparison.baselineTake.pronunciation > 0
                        ? `+${comparison.latestTake.pronunciation - comparison.baselineTake.pronunciation}`
                        : comparison.latestTake.pronunciation - comparison.baselineTake.pronunciation}
                    </td>
                  </tr>

                  <tr>
                    <td>Vocabulary & Lexicon (/10)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.vocabulary}/10</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.latestTake.vocabulary - comparison.baselineTake.vocabulary > 0
                        ? `+${comparison.latestTake.vocabulary - comparison.baselineTake.vocabulary}`
                        : comparison.latestTake.vocabulary - comparison.baselineTake.vocabulary}
                    </td>
                  </tr>

                  <tr>
                    <td>Grammar & Syntax (/10)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.grammar}/10</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.latestTake.grammar - comparison.baselineTake.grammar > 0
                        ? `+${comparison.latestTake.grammar - comparison.baselineTake.grammar}`
                        : comparison.latestTake.grammar - comparison.baselineTake.grammar}
                    </td>
                  </tr>

                  <tr>
                    <td>Fluency & Smoothness (/10)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.fluency}/10</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.latestTake.fluency - comparison.baselineTake.fluency > 0
                        ? `+${comparison.latestTake.fluency - comparison.baselineTake.fluency}`
                        : comparison.latestTake.fluency - comparison.baselineTake.fluency}
                    </td>
                  </tr>

                  <tr>
                    <td>Content & Coherence (/10)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.coherence}/10</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.latestTake.coherence - comparison.baselineTake.coherence > 0
                        ? `+${comparison.latestTake.coherence - comparison.baselineTake.coherence}`
                        : comparison.latestTake.coherence - comparison.baselineTake.coherence}
                    </td>
                  </tr>

                  <tr className="metrics-subrow">
                    <td>Speaking Cadence (WPM)</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}><b>{take.wpm}</b> WPM</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.wpmDelta > 0 ? `+${comparison.wpmDelta}` : comparison.wpmDelta} WPM
                    </td>
                  </tr>

                  <tr className="metrics-subrow">
                    <td>Recording Duration</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{formatDuration(take.duration)}</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.durationDelta > 0 ? `+${comparison.durationDelta}s` : `${comparison.durationDelta}s`}
                    </td>
                  </tr>

                  <tr className="metrics-subrow">
                    <td>Word Count</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.words} words</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.wordsDelta > 0 ? `+${comparison.wordsDelta}` : comparison.wordsDelta}
                    </td>
                  </tr>

                  <tr className="metrics-subrow">
                    <td>Filler Sounds ("um", "uh")</td>
                    {comparison.matrix.map((take) => (
                      <td key={take.takeId}>{take.fillers}</td>
                    ))}
                    <td className="delta-cell">
                      {comparison.fillerDelta > 0 ? `+${comparison.fillerDelta}` : comparison.fillerDelta}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Transcript Evolution Comparison */}
          <div className="comparison-transcripts-shell">
            <div className="transcripts-title-row">
              <span className="eyebrow"><i /> SPEECH EVOLUTION COMPARISON</span>
              <h4>BASELINE TAKE #1 VS LATEST TAKE #{comparison.takeCount}</h4>
            </div>

            <div className="transcripts-side-by-side">
              <div className="transcript-box">
                <div className="box-top">
                  <span>TAKE #01 (BASELINE)</span>
                  <small>{comparison.baselineTake.words} WORDS • {comparison.baselineTake.wpm} WPM</small>
                </div>
                <p>{comparison.baselineTake.transcript}</p>
              </div>

              <div className="transcript-box is-latest">
                <div className="box-top">
                  <span>TAKE #{comparison.takeCount} (LATEST)</span>
                  <small>{comparison.latestTake.words} WORDS • {comparison.latestTake.wpm} WPM</small>
                </div>
                <p>{comparison.latestTake.transcript}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function parseFolderTopicAndStudent(file) {
  const rel = file.webkitRelativePath || "";
  const parts = rel.split("/").filter(Boolean);
  const rawName = file.name.replace(/\.(mp3|wav|m4a|webm|flac|ogg)$/i, "");
  const cleanStudent = rawName
    .replace(/\(\d+\)/g, "")
    .replace(/[_-]?(take\s*#?\d+|v\d+|draft|final).*$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();

  if (parts.length >= 2) {
    const folderTopic = parts[parts.length - 2].replace(/[_-]+/g, " ").trim();
    return {
      topic: folderTopic || cleanStudent || "Speech Practice",
      studentName: cleanStudent || "Student",
      displayName: `${folderTopic} — ${cleanStudent || rawName}`,
    };
  }

  const cleanTitle = rawName.replace(/[_-]+/g, " ").trim();
  return {
    topic: cleanTitle || "Speech Practice",
    studentName: cleanStudent || "Student",
    displayName: cleanTitle || file.name,
  };
}

function AnalystDashboard({ user }) {
  const [sessions, setSessions] = useState(() => getUserSessions(user.id));
  const [cloudRooms, setCloudRooms] = useState([]);
  const [roomFilter, setRoomFilter] = useState("ALL");
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, filename: "", stage: "" });
  const [activeTab, setActiveTab] = useState("batch"); // "batch" | "topics" | "students" | "trends" | "comparisons" | "summary"
  const [selectedComparisonTopic, setSelectedComparisonTopic] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [selectedTakeId, setSelectedTakeId] = useState(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [teacherModel, setTeacherModel] = useState(() => getLocalTeacherModel(user.id) || { sampleCount: 0, ready: false, weights: {} });
  const [gradeDrafts, setGradeDrafts] = useState({});
  const [gradeToast, setGradeToast] = useState("");
  const [seekTimeMap, setSeekTimeMap] = useState({});

  const folderInputRef = useRef(null);
  const filesInputRef = useRef(null);

  const refresh = useCallback(async () => {
    const localOwn = getUserSessions(user.id);
    if (isSupabaseConfigured()) {
      setIsSyncingCloud(true);
      try {
        const [roomsList, cloudSessions] = await Promise.all([
          fetchAllRoomsFromCloud(),
          fetchSessionsFromCloud(roomFilter !== "ALL" ? { roomCode: roomFilter } : {}),
        ]);
        setCloudRooms(roomsList || []);
        const mergedMap = new Map();
        [...(cloudSessions || []), ...localOwn].forEach((s) => {
          if (!mergedMap.has(s.id)) mergedMap.set(s.id, s);
        });
        const merged = Array.from(mergedMap.values()).filter((s) =>
          roomFilter === "ALL" ? true : s.roomCode === roomFilter
        );
        setSessions(merged);
        const remoteModel = await fetchTeacherModelFromCloud(user.id);
        const retrained = trainTeacherModel(merged);
        setTeacherModel(retrained.sampleCount >= (remoteModel?.sampleCount || 0) ? retrained : remoteModel);
      } finally {
        setIsSyncingCloud(false);
      }
    } else {
      const allLocal = JSON.parse(localStorage.getItem("ora.sessions.v1") || "[]");
      const combined = roomFilter === "ALL"
        ? (allLocal.length ? allLocal : localOwn)
        : allLocal.filter((s) => s.roomCode === roomFilter);
      setSessions(combined);
      setTeacherModel(trainTeacherModel(combined));
    }
  }, [user.id, roomFilter]);

  useEffect(() => {
    refresh();
    return subscribeToStore(refresh);
  }, [refresh]);

  // Auto-heal ONLY legacy local takes (never mutate frozen synced room stats)
  useEffect(() => {
    let repaired = false;
    sessions.forEach((s) => {
      if (s.roomCode || s.statsLocked) return;
      const rep = s.report;
      const isZero = !s.duration || s.duration <= 0 || !rep?.wpm || rep.wpm <= 0 || !rep?.words || rep.words <= 0;
      if (isZero) {
        const words = (s.transcript && s.transcript.trim().split(/\s+/).filter(Boolean).length) || 24;
        const dur = (s.duration && s.duration > 0) ? s.duration : Math.max(12, Math.round(words / 2.3));
        const healedReport = buildReport({
          transcript: s.transcript || `Speech practice take from ${s.name || "recording"}.`,
          duration: dur,
          language: s.language || "en",
          pauseCount: Math.max(1, Math.round(dur / 7)),
        });
        healedReport.focus.title = (rep?.focus?.title || s.name || s.topic || "Take").toUpperCase();
        saveSession({
          ...s,
          duration: dur,
          report: healedReport,
        });
        repaired = true;
      }
    });
    if (repaired) {
      refresh();
    }
  }, [sessions, refresh]);

  // Process array of audio files sequentially
  const processFilesBatch = async (files) => {
    if (!files || files.length === 0) return;

    setIsProcessing(true);
    setProgress({ current: 0, total: files.length, filename: "", stage: "Preparing files..." });

    const { uploadAudio } = await import("../api/audioApi");

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setProgress({
        current: i + 1,
        total: files.length,
        filename: file.name,
        stage: `Transcribing & analyzing (${i + 1}/${files.length})...`,
      });

      try {
        const localDurationPromise = readAudioDuration(file);
        const parsed = parseFolderTopicAndStudent(file);

        let response = { transcript: "", duration: 0, language: "en" };
        try {
          response = await uploadAudio(file, {
            onProgress: (p) => {
              const stageMsg =
                p?.stage === "downloading" || p?.stage === "loading"
                  ? `Wasm loading ${p.modelName || "Whisper"} (${p.progress || 0}%)`
                  : p?.stage === "transcribing"
                  ? `Wasm transcribing ${file.name} (${p.modelName || "Whisper"})...`
                  : `Processing ${file.name} (${i + 1}/${files.length})...`;
              setProgress({
                current: i + 1,
                total: files.length,
                filename: file.name,
                stage: stageMsg,
              });
            },
          });
        } catch (uploadErr) {
          console.warn("Wasm/Backend transcription failed, using local acoustic fallback:", uploadErr);
        }

        const localDuration = await localDurationPromise;
        const finalDuration = (response && response.duration && Number(response.duration) > 0)
          ? Number(response.duration)
          : (localDuration > 0 ? localDuration : 15);

        let finalTranscript = (response && response.transcript ? response.transcript : "").trim();
        if (!finalTranscript) {
          finalTranscript = `Audio take recorded from ${file.name}. Acoustically tracked across ${Math.round(finalDuration)} seconds of continuous spoken delivery.`;
        }

        const rawWords = finalTranscript ? finalTranscript.split(/\s+/).filter(Boolean).length : 0;
        const [envelope, prosody] = await Promise.all([
          extractAmplitudeEnvelope(file, 70).catch(() => null),
          analyzeProsodyFromAudio(file, rawWords).catch(() => null),
        ]);
        const wordTimestamps = Array.isArray(response.wordTimestamps) ? response.wordTimestamps : [];
        const accentAnalysis = buildTier1AccentProfile(finalTranscript, prosody, wordTimestamps);
        const wasmGrammarLints = await lintSpokenGrammar(
          finalTranscript,
          accentAnalysis.detectedAccent?.primary || "international"
        ).catch(() => null);

        // Build authentic deterministic report with prosody, accent, Harper Wasm grammar & Brown 2001 criteria
        const report = buildReport({
          transcript: finalTranscript,
          duration: finalDuration,
          language: response.language || "Detected automatically",
          pauseCount: response.pauseCountFromChunks || Math.max(1, Math.round(finalDuration / 7)),
          envelope,
          prosody,
          accentAnalysis,
          wasmGrammarLints,
          topic: parsed.topic,
        });

        report.focus.title = parsed.displayName.toUpperCase();
        report.accentAnalysis = accentAnalysis;
        report.wordTimestamps = wordTimestamps;

        const baseSession = {
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: new Date(file.lastModified || Date.now()).toISOString(),
          userId: user.id,
          userName: parsed.studentName,
          userRole: "analyst",
          roomCode: null,
          topic: parsed.topic,
          name: parsed.displayName,
          transcript: finalTranscript,
          language: response.language || "en",
          duration: finalDuration,
          prosody,
          accentAnalysis,
          wordTimestamps,
          statsLocked: true,
          report,
        };

        const features = extractSpeechFeatures(baseSession);
        const aiEvaluation = predictWithTeacherModel({ ...baseSession, features }, report.evaluation, teacherModel);
        report.evaluation = aiEvaluation;

        const audioKey = await saveAudioBlob(file).catch(() => null);
        const sessionObj = {
          ...baseSession,
          audioKey,
          features,
          aiEvaluation,
          aiRemark: generateStudentProgressRemark(parsed.studentName, [baseSession]),
          report,
        };

        // Zero-waste rule: Analyst/Teacher local folder uploads stay 100% local
        saveSession(sessionObj);
      } catch (err) {
        console.error("Failed to process:", file.name, err);
      }
    }

    setIsProcessing(false);
    setProgress({ current: 0, total: 0, filename: "", stage: "" });
    refresh();
    window.dispatchEvent(new Event("storage"));
  };

  const getDraftForSession = (session) => {
    if (gradeDrafts[session.id]) return gradeDrafts[session.id];
    const eff = getEffectiveEvaluation(session);
    return {
      pronunciation: eff.pronunciation ?? 8,
      vocabulary: eff.vocabulary ?? 8,
      grammar: eff.grammar ?? 8,
      fluency: eff.fluency ?? 8,
      coherence: eff.coherence ?? 8,
      remark: session.teacherRemark || "",
    };
  };

  const updateDraftPillar = (session, pillar, val) => {
    const current = getDraftForSession(session);
    const num = Math.max(1, Math.min(10, Number(val) || 1));
    setGradeDrafts((prev) => ({
      ...prev,
      [session.id]: { ...current, [pillar]: num },
    }));
  };

  const updateDraftRemark = (session, remark) => {
    const current = getDraftForSession(session);
    setGradeDrafts((prev) => ({
      ...prev,
      [session.id]: { ...current, remark },
    }));
  };

  const handleSaveTeacherGrade = async (session) => {
    const draft = getDraftForSession(session);
    const total = PILLARS.reduce((sum, p) => sum + Number(draft[p] || 0), 0);
    const teacherGrade = {
      pronunciation: Number(draft.pronunciation),
      vocabulary: Number(draft.vocabulary),
      grammar: Number(draft.grammar),
      fluency: Number(draft.fluency),
      coherence: Number(draft.coherence),
      total,
      max: 50,
    };

    await saveTeacherGradeToCloud(session.id, {
      teacherGrade,
      teacherRemark: draft.remark || "",
      gradedBy: user.name,
    });

    const updatedSessions = sessions.map((s) =>
      s.id === session.id
        ? { ...s, teacherGrade, teacherRemark: draft.remark || "", gradedBy: user.name }
        : s
    );
    setSessions(updatedSessions);

    const newModel = trainTeacherModel(updatedSessions);
    setTeacherModel(newModel);
    await saveTeacherModelToCloud(user.id, newModel);

    setGradeToast(
      newModel.ready
        ? `Grade saved (${total}/50). ML model retrained on ${newModel.sampleCount} teacher grades (±${newModel.maeTotal} MAE).`
        : `Grade saved (${total}/50). ${Math.max(0, 5 - newModel.sampleCount)} more grade(s) to activate ML calibration.`
    );
    setTimeout(() => setGradeToast(""), 5000);
  };

  const handleFolderUpload = (event) => {
    const files = Array.from(event.target.files).filter(
      (f) => f.type.startsWith("audio/") || f.name.match(/\.(mp3|wav|m4a|webm|flac|ogg)$/i)
    );
    processFilesBatch(files);
    event.target.value = "";
  };

  const handleFilesUpload = (event) => {
    const files = Array.from(event.target.files);
    processFilesBatch(files);
    event.target.value = "";
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files).filter(
        (f) => f.type.startsWith("audio/") || f.name.match(/\.(mp3|wav|m4a|webm|flac|ogg)$/i)
      );
      processFilesBatch(files);
    }
  };

  // Instant Demo Cohort Generator (3 realistic ASL students x 2 topics showcasing Waves 1-3)
  const loadDemoCohort = async () => {
    const demoItems = [
      {
        studentName: "Aarav",
        topic: "Introduction",
        name: "Introduction — Aarav",
        transcript: "Good morning everyone. Today I would like to share my introduction and my passion for renewable energy. Um actually it is very very important because clean power helps every village grow. Also I think our school project really proves that small solar panels are very good for local communities.",
        duration: 28,
        pauseCount: 2,
        prosody: {
          pitchRangeSemitones: 8.6,
          intonationClass: "expressive",
          rhythmNpvi: 43,
          rhythmProfile: "syllable-timed",
          speechRatio: 0.78,
          articulationWpm: 148,
          snrDb: 18.4,
          audioQuality: "clean",
          temporalSegments: { opening: 0.082, middle: 0.079, closing: 0.071, energyFadePct: -13 },
        },
        dateOffset: 3 * 86400000,
      },
      {
        studentName: "Aarav",
        topic: "Picture Description",
        name: "Picture Description — Aarav",
        transcript: "In this lively market photograph, three vendors are arranging baskets of fresh vegetables near a busy corner. Moreover, the morning sunlight highlights their teamwork, although the traffic behind them looks quite crowded. Overall, the scene captures everyday community warmth and practical collaboration.",
        duration: 26,
        pauseCount: 3,
        prosody: {
          pitchRangeSemitones: 10.4,
          intonationClass: "expressive",
          rhythmNpvi: 46,
          rhythmProfile: "syllable-timed",
          speechRatio: 0.76,
          articulationWpm: 142,
          snrDb: 19.2,
          audioQuality: "clean",
          temporalSegments: { opening: 0.085, middle: 0.084, closing: 0.081, energyFadePct: -5 },
        },
        dateOffset: 1 * 86400000,
      },
      {
        studentName: "Meera",
        topic: "Introduction",
        name: "Introduction — Meera",
        transcript: "Hello everyone my name is Meera and I study computer science and I think technology is very good and very nice for students who want to learn faster because every day we build something new and we test it fast and share our results with friends in the lab.",
        duration: 16,
        pauseCount: 1,
        prosody: {
          pitchRangeSemitones: 6.8,
          intonationClass: "moderate",
          rhythmNpvi: 49,
          rhythmProfile: "mixed-rhythm",
          speechRatio: 0.87,
          articulationWpm: 184,
          snrDb: 14.5,
          audioQuality: "moderate",
          temporalSegments: { opening: 0.09, middle: 0.088, closing: 0.056, energyFadePct: -38 },
        },
        dateOffset: 3 * 86400000,
      },
      {
        studentName: "Meera",
        topic: "Picture Description",
        name: "Picture Description — Meera",
        transcript: "Looking at this classroom picture, students are working together on a science model while the teacher guides them carefully. Furthermore, two learners are testing circuits near the window, which demonstrates genuine curiosity and focused teamwork throughout the experiment.",
        duration: 21,
        pauseCount: 3,
        prosody: {
          pitchRangeSemitones: 9.2,
          intonationClass: "expressive",
          rhythmNpvi: 54,
          rhythmProfile: "mixed-rhythm",
          speechRatio: 0.79,
          articulationWpm: 151,
          snrDb: 17.8,
          audioQuality: "clean",
          temporalSegments: { opening: 0.088, middle: 0.085, closing: 0.082, energyFadePct: -7 },
        },
        dateOffset: 1 * 86400000,
      },
      {
        studentName: "Rohan",
        topic: "Introduction",
        name: "Introduction — Rohan",
        transcript: "Um hello teacher. Actually I am Rohan. Um I like cricket and uh music. He don't always play on Sunday, like it is very nice. Um this is an test of my speaking skill and I want to improve my English stuff.",
        duration: 30,
        pauseCount: 5,
        prosody: {
          pitchRangeSemitones: 3.1,
          intonationClass: "monotone",
          rhythmNpvi: 40,
          rhythmProfile: "syllable-timed",
          speechRatio: 0.61,
          articulationWpm: 94,
          snrDb: 8.6,
          audioQuality: "noisy",
          temporalSegments: { opening: 0.068, middle: 0.06, closing: 0.041, energyFadePct: -40 },
        },
        dateOffset: 2 * 86400000,
      },
      {
        studentName: "Rohan",
        topic: "Picture Description",
        name: "Picture Description — Rohan",
        transcript: "In this picture I can see um a quiet library with many books. Actually two friends are reading near the table because they have an exam tomorrow. However, the room looks very peaceful and good for studying together.",
        duration: 24,
        pauseCount: 3,
        prosody: {
          pitchRangeSemitones: 5.4,
          intonationClass: "moderate",
          rhythmNpvi: 44,
          rhythmProfile: "syllable-timed",
          speechRatio: 0.69,
          articulationWpm: 112,
          snrDb: 15.1,
          audioQuality: "clean",
          temporalSegments: { opening: 0.072, middle: 0.07, closing: 0.064, energyFadePct: -11 },
        },
        dateOffset: 0,
      },
    ];

    setGradeToast("Generating multi-student ASL demo cohort with Harper Wasm grammar...");
    for (const item of demoItems) {
      const words = item.transcript.split(/\s+/).filter(Boolean);
      const step = item.duration / Math.max(1, words.length);
      const wordTimestamps = words.map((w, idx) => ({
        word: w,
        start: Number((idx * step).toFixed(2)),
        end: Number(((idx + 0.9) * step).toFixed(2)),
      }));
      const accentAnalysis = buildTier1AccentProfile(item.transcript, item.prosody, wordTimestamps);
      const wasmGrammarLints = await lintSpokenGrammar(
        item.transcript,
        accentAnalysis.detectedAccent?.primary || "international"
      ).catch(() => null);

      const rep = buildReport({
        transcript: item.transcript,
        duration: item.duration,
        language: "en",
        pauseCount: item.pauseCount,
        prosody: item.prosody,
        accentAnalysis,
        wasmGrammarLints,
        topic: item.topic,
      });
      rep.focus.title = item.name.toUpperCase();
      rep.accentAnalysis = accentAnalysis;
      rep.wordTimestamps = wordTimestamps;

      const baseSession = {
        id: `demo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date(Date.now() - item.dateOffset).toISOString(),
        userId: user.id,
        userName: item.studentName,
        userRole: "analyst",
        audioKey: null,
        name: item.name,
        topic: item.topic,
        transcript: item.transcript,
        language: "en",
        duration: item.duration,
        prosody: item.prosody,
        accentAnalysis,
        wordTimestamps,
        statsLocked: true,
        report: rep,
      };
      const features = extractSpeechFeatures(baseSession);
      const aiEvaluation = predictWithTeacherModel({ ...baseSession, features }, rep.evaluation, teacherModel);
      rep.evaluation = aiEvaluation;

      saveSession({
        ...baseSession,
        features,
        aiEvaluation,
        aiRemark: generateStudentProgressRemark(item.studentName, [baseSession]),
        report: rep,
      });
    }

    setGradeToast("Demo ASL cohort loaded (3 students × 2 topics).");
    setTimeout(() => setGradeToast(""), 4000);
    refresh();
    window.dispatchEvent(new Event("storage"));
  };

  const [whisperBusyId, setWhisperBusyId] = useState(null);

  const handleOwnerTranscribe = async (session) => {
    setWhisperBusyId(session.id);
    setGradeToast("Running your browser Whisper on student audio...");
    try {
      await retranscribeSessionWithOwnerWhisper(session, teacherModel, (msg) => setGradeToast(msg));
      setGradeToast("Transcript updated with your Whisper.");
      await refresh();
    } catch (err) {
      setGradeToast(err?.message || "Could not transcribe audio.");
    } finally {
      setWhisperBusyId(null);
      setTimeout(() => setGradeToast(""), 5000);
    }
  };

  const clearBatch = () => {
    const localSessions = sessions.filter((s) => !s.roomCode);
    if (localSessions.length === 0) {
      setGradeToast("No local batch takes to clear (synced room takes are preserved in Supabase).");
      setTimeout(() => setGradeToast(""), 4000);
      return;
    }
    if (!window.confirm(`Clear ${localSessions.length} local batch take(s)? Synced student room submissions will not be affected.`)) return;
    localSessions.forEach((s) => {
      deleteLocalSession(s.id);
      if (s.audioKey) deleteAudioBlob(s.audioKey).catch(() => undefined);
    });
    refresh();
    window.dispatchEvent(new Event("storage"));
  };

  const exportBatchCSV = () => {
    if (sessions.length === 0) return;
    const headers = ["Take ID", "Title", "Created At", "Duration (s)", "Words", "WPM", "Total Score (/50)", "Pronunciation", "Vocabulary", "Grammar", "Fluency", "Coherence", "Transcript"];
    const rows = sessions.map((s) => {
      const rep = s.report || buildReport(s);
      const ev = getEffectiveEvaluation(s) || {};
      return [
        s.id,
        `"${(rep.focus?.title || s.name || "").replace(/"/g, '""')}"`,
        s.createdAt,
        s.duration || 0,
        s.words ?? rep.words ?? 0,
        s.wpm ?? rep.wpm ?? 0,
        ev.total || 0,
        ev.pronunciation || 0,
        ev.vocabulary || 0,
        ev.grammar || 0,
        ev.fluency || 0,
        ev.coherence || 0,
        `"${(s.transcript || "").replace(/"/g, '""')}"`,
      ].join(",");
    });
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `ora-analyst-batch-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Cohort Analytics Summary
  const totalTakes = sessions.length;
  const avgScore = totalTakes > 0
    ? (sessions.reduce((acc, s) => acc + (getEffectiveEvaluation(s)?.total || 40), 0) / totalTakes).toFixed(1)
    : "—";
  const avgWpm = totalTakes > 0
    ? Math.round(sessions.reduce((acc, s) => acc + (s.report?.wpm || 120), 0) / totalTakes)
    : "—";
  const totalDuration = sessions.reduce((acc, s) => acc + (s.duration || 0), 0);

  // N Topics Matrix (Group by Topic)
  const topicGroups = Object.entries(groupSimilarTakes(sessions)).map(([key, list]) => {
    const label = list[0]?.topic || key;
    const avgTopicScore = list.length
      ? (list.reduce((sum, s) => sum + (getEffectiveEvaluation(s)?.total || 0), 0) / list.length).toFixed(1)
      : "0";
    const avgTopicWpm = list.length
      ? Math.round(list.reduce((sum, s) => sum + (s.wpm || s.report?.wpm || 0), 0) / list.length)
      : 0;
    return {
      key,
      label,
      takes: list,
      avgScore: avgTopicScore,
      avgWpm: avgTopicWpm,
      remark: generateClassTopicRemark(label, list),
    };
  });

  // M Students Matrix (Group by Student across N Topics)
  const studentMap = new Map();
  sessions.forEach((s) => {
    const studentName = (s.userName || "Student").trim();
    const mapKey = studentName.toLowerCase();
    if (!studentMap.has(mapKey)) {
      studentMap.set(mapKey, { studentName, takes: [] });
    }
    studentMap.get(mapKey).takes.push(s);
  });
  const studentGroups = Array.from(studentMap.values()).map((entry) => {
    const sortedTakes = [...entry.takes].sort(
      (a, b) => (a.topicIndex ?? 0) - (b.topicIndex ?? 0) || new Date(a.createdAt) - new Date(b.createdAt)
    );
    const firstScore = getEffectiveEvaluation(sortedTakes[0])?.total || 0;
    const latestScore = getEffectiveEvaluation(sortedTakes[sortedTakes.length - 1])?.total || 0;
    const growthDelta = sortedTakes.length > 1 ? latestScore - firstScore : 0;
    return {
      studentName: entry.studentName,
      takes: sortedTakes,
      firstScore,
      latestScore,
      growthDelta,
      remark: generateStudentProgressRemark(entry.studentName, sortedTakes),
    };
  });

  const filteredSessions = sessions.filter((s) => {
    if (!filterQuery.trim()) return true;
    const q = filterQuery.toLowerCase();
    const title = (s.report?.focus?.title || s.name || "").toLowerCase();
    const student = (s.userName || "").toLowerCase();
    const transcript = (s.transcript || "").toLowerCase();
    return title.includes(q) || student.includes(q) || transcript.includes(q);
  });

  return (
    <section className="analyst-workstation" id="analyst-suite">
      {/* Signature ORA Section Banner */}
      <div className="section-number dark-number analyst-section-num">
        <span>02</span>
        <span>SPEAK ANALYST WORKSTATION</span>
      </div>

      {/* Station Header */}
      <div className="analyst-header-shell">
        <div className="analyst-title-area">
          <span className="eyebrow"><i /> SPEAK ANALYST INTELLIGENCE SUITE</span>
          <h2>BULK AUDIO INGESTION<br /><i>& COHORT GRADING.</i></h2>
          <p>
            Batch-ingest folders of voice notes. ORA automatically executes speech-to-text, maps acoustic amplitude contours, grades against the 50-mark standard speaking rubric, and extracts multi-take growth trends.
          </p>
        </div>

        {/* Cohort Key Metric Tiles */}
        <div className="analyst-metrics-strip">
          <div className="metric-tile">
            <span>TOTAL TAKES</span>
            <strong>{totalTakes}</strong>
            <small>INGESTED AUDIO FILES</small>
          </div>
          <div className="metric-tile is-accent">
            <span>COHORT MEAN</span>
            <strong>{avgScore} <small>/ 50</small></strong>
            <small>5-PILLAR STANDARD EVAL</small>
          </div>
          <div className="metric-tile">
            <span>AVERAGE PACE</span>
            <strong>{avgWpm} <small>WPM</small></strong>
            <small>TARGET: 130–160 WPM</small>
          </div>
          <div className="metric-tile">
            <span>RECORDED RUNTIME</span>
            <strong>{formatDuration(totalDuration)}</strong>
            <small>AUDIO ACCUMULATED</small>
          </div>
        </div>
      </div>

      {/* Seamless Drag & Drop Ingestion Zone */}
      <div
        className={`analyst-dropzone ${dragActive ? "is-drag-active" : ""} ${isProcessing ? "is-busy" : ""}`}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
      >
        {/* Hidden inputs */}
        <input
          type="file"
          webkitdirectory="true"
          directory="true"
          multiple
          ref={folderInputRef}
          style={{ display: "none" }}
          onChange={handleFolderUpload}
        />
        <input
          type="file"
          multiple
          accept="audio/*,.mp3,.wav,.m4a,.webm,.flac,.ogg"
          ref={filesInputRef}
          style={{ display: "none" }}
          onChange={handleFilesUpload}
        />

        <div className="dropzone-center-content">
          <div className="dropzone-icon-circle">
            <FiFolder />
          </div>
          <div className="dropzone-text-group">
            <h3>DRAG & DROP AUDIO FOLDER HERE</h3>
            <p>Or ingest audio files directly from your system to run instant cohort evaluations.</p>
          </div>

          {/* Action Trigger Buttons */}
          <div className="dropzone-actions-cluster">
            <button
              type="button"
              className="action-btn is-primary"
              onClick={() => folderInputRef.current?.click()}
              disabled={isProcessing}
            >
              <FiFolder /> SELECT FOLDER
            </button>
            <button
              type="button"
              className="action-btn is-secondary"
              onClick={() => filesInputRef.current?.click()}
              disabled={isProcessing}
            >
              <FiUpload /> CHOOSE AUDIO FILES
            </button>
            <button
              type="button"
              className="action-btn is-ghost"
              onClick={loadDemoCohort}
              disabled={isProcessing}
              title="Loads 4 realistic multi-take speech samples"
            >
              <FiTrendingUp /> LOAD DEMO COHORT
            </button>
          </div>

          <span className="dropzone-format-pill">
            SUPPORTED: MP3 • WAV • M4A • WEBM • FLAC • OGG • DIRECTORY INGESTION
          </span>
        </div>

        {/* Real-time Ingestion Processing HUD */}
        {isProcessing && (
          <div className="ingestion-progress-hud">
            <div className="hud-status-bar">
              <div className="hud-spinner" />
              <span>{progress.stage}</span>
              <strong className="hud-counter">
                {progress.current} / {progress.total}
              </strong>
            </div>
            <div className="hud-track">
              <div
                className="hud-fill"
                style={{ width: `${(progress.current / Math.max(1, progress.total)) * 100}%` }}
              />
            </div>
            <div className="hud-footer">
              <small>ACTIVE: {progress.filename || "Preparing next audio stream..."}</small>
              <small>WHISPER AI PIPELINE + 50-POINT ACOUSTIC SCORER</small>
            </div>
          </div>
        )}
      </div>

      {/* Teacher ML Calibration & Cloud Sync Strip */}
      <div className="teacher-status-strip">
        <div className="teacher-status-left">
          <span className={`ml-status-badge ${teacherModel?.ready ? "is-calibrated" : ""}`}>
            <FiSliders />{" "}
            {teacherModel?.ready
              ? `ML CALIBRATED (${teacherModel.sampleCount} TEACHER GRADES · ±${teacherModel.maeTotal} MAE)`
              : `ML LEARNING (${teacherModel?.sampleCount || 0}/5 TEACHER GRADES)`}
          </span>
          <span className={`cloud-status-badge ${isSupabaseConfigured() ? "is-online" : ""}`}>
            {isSupabaseConfigured() ? "SUPABASE SYNC ACTIVE" : "LOCAL STORAGE MODE"}
          </span>
          {gradeToast && <span className="grade-toast-pill">{gradeToast}</span>}
        </div>
        <div className="teacher-room-filter">
          <label htmlFor="teacher-room-select">ROOM:</label>
          <select
            id="teacher-room-select"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
          >
            <option value="ALL">ALL COHORTS &amp; FOLDERS</option>
            {cloudRooms.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} ({r.leaderName})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tool-action-btn"
            onClick={refresh}
            disabled={isSyncingCloud}
          >
            <FiRefreshCw /> {isSyncingCloud ? "SYNCING..." : "SYNC"}
          </button>
        </div>
      </div>

      {/* Workstation View Tabs & Controls */}
      <div className="analyst-view-toolbar">
        <div className="toolbar-left-tabs">
          <button
            type="button"
            className={`tab-btn ${activeTab === "batch" ? "is-active" : ""}`}
            onClick={() => setActiveTab("batch")}
          >
            <FiLayers /> GRADEBOOK ({sessions.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "topics" ? "is-active" : ""}`}
            onClick={() => setActiveTab("topics")}
          >
            <FiTag /> TOPIC ANALYSIS ({topicGroups.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "students" ? "is-active" : ""}`}
            onClick={() => setActiveTab("students")}
          >
            <FiUsers /> STUDENT PROGRESS ({studentGroups.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "patterns" ? "is-active" : ""}`}
            onClick={() => setActiveTab("patterns")}
          >
            <FiCpu /> PATTERNS &amp; DRILLS
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "trends" ? "is-active" : ""}`}
            onClick={() => setActiveTab("trends")}
          >
            <FiTrendingUp /> COHORT TRENDS
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "comparisons" ? "is-active" : ""}`}
            onClick={() => setActiveTab("comparisons")}
          >
            <FiFileText /> COMPARISON REPORT ({topicGroups.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "summary" ? "is-active" : ""}`}
            onClick={() => setActiveTab("summary")}
          >
            <FiAward /> BENCHMARKS
          </button>
        </div>

        <div className="toolbar-right-actions">
          {activeTab === "batch" && (
            <div className="analyst-search-box">
              <FiSearch />
              <input
                type="text"
                placeholder="Filter batch takes..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
              />
              {filterQuery && (
                <button type="button" onClick={() => setFilterQuery("")}><FiX /></button>
              )}
            </div>
          )}

          {sessions.length > 0 && (
            <>
              <button
                type="button"
                className="tool-action-btn"
                onClick={exportBatchCSV}
                title="Export batch data as CSV"
              >
                <FiDownload /> EXPORT CSV
              </button>
              <button
                type="button"
                className="tool-action-btn is-danger"
                onClick={clearBatch}
                title="Clear all batch takes"
              >
                <FiTrash2 /> CLEAR WORKSPACE
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tab 1: Batch Intelligence View */}
      {activeTab === "batch" && (
        <div className="analyst-tab-content">
          {filteredSessions.length === 0 ? (
            <div className="analyst-empty-state">
              <FiBarChart2 className="empty-icon" />
              <span>NO INGESTED TAKES IN WORKSPACE</span>
              <p>Upload a folder of recordings above or click "LOAD DEMO COHORT" to immediately inspect batch speech intelligence and growth trends.</p>
              <button type="button" onClick={loadDemoCohort} className="action-btn is-primary">
                <FiTrendingUp /> LOAD DEMO COHORT
              </button>
            </div>
          ) : (
            <div className="analyst-takes-grid">
              {filteredSessions.map((session, idx) => {
                const report = session.report || buildReport(session);
                const ev = report.evaluation || {
                  total: 40,
                  pronunciation: 8,
                  vocabulary: 8,
                  grammar: 8,
                  fluency: 8,
                  coherence: 8,
                };
                const totalScore = ev.total || 40;
                const isSelected = selectedTakeId === session.id;
                const tierClass = totalScore >= 43 ? "is-mastery" : totalScore >= 35 ? "is-proficient" : "is-developing";
                const tierLabel = totalScore >= 43 ? "EXCELLENT" : totalScore >= 35 ? "STRONG" : "DEVELOPING";

                return (
                  <article key={session.id} className={`analyst-take-card ${isSelected ? "is-open" : ""}`}>
                    <div
                      className="take-card-summary"
                      onClick={() => setSelectedTakeId(isSelected ? null : session.id)}
                    >
                      <div className="take-card-head">
                        <div className="take-meta-strip">
                          <span className="take-num">TAKE #{String(idx + 1).padStart(2, "0")}</span>
                          <span className="take-date"><FiCalendar /> {formatRelativeDate(session.createdAt)}</span>
                          <span className="take-lang">{session.language || "EN"}</span>
                        </div>
                        <span className={`take-score-pill ${tierClass}`}>
                          <FiAward /> {totalScore}/50 MARKS • {tierLabel}
                        </span>
                      </div>

                      <div className="take-body-strip">
                        <h4 className="take-title">{report.focus.title}</h4>
                        <div className="take-score-gauge-mini" title={`Score breakdown: P:${ev.pronunciation} V:${ev.vocabulary} G:${ev.grammar} F:${ev.fluency} C:${ev.coherence}`}>
                          <div className="mini-pillar" title={`Pronunciation: ${ev.pronunciation}/10`}>
                            <div className="mini-pillar-fill" style={{ height: `${ev.pronunciation * 10}%` }} />
                            <span>P</span>
                          </div>
                          <div className="mini-pillar" title={`Vocabulary: ${ev.vocabulary}/10`}>
                            <div className="mini-pillar-fill" style={{ height: `${ev.vocabulary * 10}%` }} />
                            <span>V</span>
                          </div>
                          <div className="mini-pillar" title={`Grammar: ${ev.grammar}/10`}>
                            <div className="mini-pillar-fill" style={{ height: `${ev.grammar * 10}%` }} />
                            <span>G</span>
                          </div>
                          <div className="mini-pillar" title={`Fluency: ${ev.fluency}/10`}>
                            <div className="mini-pillar-fill" style={{ height: `${ev.fluency * 10}%` }} />
                            <span>F</span>
                          </div>
                          <div className="mini-pillar" title={`Coherence: ${ev.coherence}/10`}>
                            <div className="mini-pillar-fill" style={{ height: `${ev.coherence * 10}%` }} />
                            <span>C</span>
                          </div>
                        </div>
                      </div>

                      <div className="take-metrics-footer">
                        <span className="metric-chip"><FiClock /> {formatDuration(session.duration)}</span>
                        <span className="metric-chip">{report.words} WORDS</span>
                        <span className="metric-chip">{report.wpm || 0} WPM</span>
                        <span className="expand-indicator">
                          {isSelected ? "COLLAPSE" : "INSPECT"} {isSelected ? <FiChevronUp /> : <FiChevronDown />}
                        </span>
                      </div>
                    </div>

                    {/* Expandable Deep Acoustic & Evaluation Breakdown */}
                    {isSelected && (
                      <div className="take-expanded-panel">
                        <div className="take-expanded-header">
                          <span className="eyebrow"><i /> COMPLETE ACOUSTIC & RUBRIC PROFILE</span>
                          <strong>{report.focus.title}</strong>
                        </div>

                        {/* AI Performance Evaluation & Coaching Insights */}
                        <div className="take-ai-coach-banner">
                          <div className="coach-badge-row">
                            <span className="eyebrow"><i /> AI PERFORMANCE AUDIT</span>
                            <span className={`coach-pace-pill ${(report.wpm || 0) >= 130 && (report.wpm || 0) <= 160 ? "is-optimal" : "is-calibrating"}`}>
                              {(report.wpm || 0) >= 130 && (report.wpm || 0) <= 160 ? "OPTIMAL CADENCE" : (report.wpm || 0) > 160 ? "FAST CADENCE" : "MEASURED CADENCE"} ({report.wpm || 0} WPM)
                            </span>
                          </div>
                          <p className="coach-detail-text"><strong>{report.focus.title}:</strong> {report.focus.detail}</p>
                          <div className="coach-cue-box">
                            <span>NEXT CUE FOR ITERATION:</span> <em>{report.focus.cue}</em>
                          </div>
                        </div>

                        {(session.audioKey || session.audioUrl) && (
                          <div className="take-player-wrap">
                            <SessionAudio
                              audioKey={session.audioKey}
                              audioUrl={session.audioUrl}
                              externalSeekTime={seekTimeMap[session.id] ?? null}
                            />
                          </div>
                        )}

                        {/* Standard 50-mark Scorecard */}
                        <div className="evaluation-scorecard">
                          <div className="scorecard-header">
                            <span>{session.teacherGrade ? "TEACHER FINAL ASL GRADE" : "AI / CALIBRATED ASL SCORE"}</span>
                            <strong>{getEffectiveEvaluation(session)?.total || totalScore} <small>/ 50 MARKS</small></strong>
                          </div>
                          <div className="scorecard-grid">
                            <div className="score-item"><span>Pronunciation</span><b>{getEffectiveEvaluation(session)?.pronunciation ?? ev.pronunciation}/10</b></div>
                            <div className="score-item"><span>Vocabulary</span><b>{getEffectiveEvaluation(session)?.vocabulary ?? ev.vocabulary}/10</b></div>
                            <div className="score-item"><span>Grammar</span><b>{getEffectiveEvaluation(session)?.grammar ?? ev.grammar}/10</b></div>
                            <div className="score-item"><span>Fluency</span><b>{getEffectiveEvaluation(session)?.fluency ?? ev.fluency}/10</b></div>
                            <div className="score-item"><span>Coherence</span><b>{getEffectiveEvaluation(session)?.coherence ?? ev.coherence}/10</b></div>
                          </div>
                        </div>

                        {/* Teacher Grading & Online ML Calibration */}
                        {(() => {
                          const draft = getDraftForSession(session);
                          const draftTotal = PILLARS.reduce((sum, p) => sum + Number(draft[p] || 0), 0);
                          return (
                            <div className="teacher-grade-panel">
                              <div className="teacher-grade-head">
                                <span className="eyebrow"><i /> TEACHER ASL GRADING (TRAINS ML SCORER)</span>
                                <strong>{draftTotal} / 50</strong>
                              </div>
                              <div className="teacher-sliders-grid">
                                {PILLARS.map((pillar) => {
                                  const brownLevel = Math.max(1, Math.min(5, Math.ceil(Number(draft[pillar] || 1) / 2)));
                                  const brownKey = pillar === "coherence" ? "comprehension" : pillar;
                                  const brownDesc = BROWN_RUBRIC_DESCRIPTORS[brownKey]?.[brownLevel] || "";
                                  return (
                                    <label key={pillar} className="teacher-pillar-input" title={`Brown (2001) Level ${brownLevel}/5: ${brownDesc}`}>
                                      <span>{pillar.toUpperCase()}</span>
                                      <input
                                        type="range"
                                        min="1"
                                        max="10"
                                        value={draft[pillar]}
                                        onChange={(e) => updateDraftPillar(session, pillar, e.target.value)}
                                      />
                                      <b>{draft[pillar]}/10 <small>(Brown L{brownLevel})</small></b>
                                      <small className="brown-hint-text">{brownDesc}</small>
                                    </label>
                                  );
                                })}
                              </div>
                              <div className="teacher-remark-row">
                                <input
                                  type="text"
                                  value={draft.remark}
                                  onChange={(e) => updateDraftRemark(session, e.target.value)}
                                  placeholder="Teacher remark for student ASL record..."
                                />
                                <button
                                  type="button"
                                  className="action-btn is-primary"
                                  onClick={() => handleSaveTeacherGrade(session)}
                                >
                                  <FiCheck /> SAVE GRADE &amp; TRAIN ML
                                </button>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Accent & Pronunciation Intelligence Heatmap */}
                        <AccentHeatmapPanel
                          session={session}
                          compact
                          onSeekWord={(t) =>
                            setSeekTimeMap((prev) => ({
                              ...prev,
                              [session.id]: { time: t, play: true, nonce: Date.now() },
                            }))
                          }
                          onRunDeepScan={async (target, onProgress) => {
                            await runDeepAccentScanForSession(target, onProgress);
                            await refresh();
                          }}
                          onAccentConfigChange={async (target, cfg) => {
                            await updateSessionAccentScoring(target, cfg);
                            await refresh();
                          }}
                        />

                        {/* Reworked Report Graph */}
                        <div className="take-graph-wrap">
                          <ReportGraph report={report} compact />
                        </div>

                        {/* Transcript reader */}
                        <details className="transcript-details" open>
                          <summary>FULL SPEECH TRANSCRIPT ({report.words || 0} WORDS) <FiChevronRight /></summary>
                          <p className="detail-transcript-text">{session.transcript || "No transcript yet. Use your Whisper below to transcribe this recording."}</p>
                          <div className="owner-whisper-bar">
                            {(session.audioUrl || session.audioKey) && (
                              <button
                                type="button"
                                className="tool-action-btn"
                                onClick={() => handleOwnerTranscribe(session)}
                                disabled={whisperBusyId === session.id}
                              >
                                <FiRefreshCw /> {whisperBusyId === session.id ? "WHISPER RUNNING..." : "TRANSCRIBE WITH MY WHISPER"}
                              </button>
                            )}
                            <button
                              type="button"
                              className="tool-action-btn is-danger"
                              onClick={async () => {
                                if (!window.confirm("Delete this take and remove its audio from Supabase storage?")) return;
                                await deleteSession(session.id, session);
                                await deleteAudioBlob(session.audioKey).catch(() => undefined);
                                if (selectedTakeId === session.id) setSelectedTakeId(null);
                                await refresh();
                              }}
                            >
                              <FiTrash2 /> DELETE TAKE
                            </button>
                          </div>
                        </details>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab: Topic Analysis (How the class did on each of N topics) */}
      {activeTab === "topics" && (
        <div className="analyst-tab-content">
          <div className="trends-tab-header">
            <span className="eyebrow"><i /> N TOPICS &times; M STUDENTS CLASS ANALYSIS</span>
            <h3>CLASS PERFORMANCE BY TOPIC</h3>
            <p>Aggregate ASL scores, pacing, and an AI class remark for each assigned topic across all participating students.</p>
          </div>

          {topicGroups.length === 0 ? (
            <div className="analyst-empty-state">
              <FiTag className="empty-icon" />
              <span>NO TOPIC DATA YET</span>
              <p>Upload a topic folder or sync student takes from a Leader Room to view per-topic class analysis.</p>
            </div>
          ) : (
            <div className="nxm-cards-grid">
              {topicGroups.map((tg) => (
                <article key={tg.key} className="nxm-card">
                  <div className="nxm-card-head">
                    <div>
                      <span className="eyebrow"><i /> TOPIC</span>
                      <h4>{tg.label.toUpperCase()}</h4>
                    </div>
                    <div className="nxm-score-badge">
                      <strong>{tg.avgScore}</strong>
                      <small>/ 50 AVG</small>
                    </div>
                  </div>

                  <div className="nxm-meta-row">
                    <span><FiUsers /> {tg.takes.length} STUDENT{tg.takes.length === 1 ? "" : "S"}</span>
                    <span><FiActivity /> {tg.avgWpm} AVG WPM</span>
                  </div>

                  <div className="nxm-ai-remark">
                    <span>AI CLASS REMARK</span>
                    <p>{tg.remark}</p>
                  </div>

                  <div className="nxm-mini-list">
                    {tg.takes.map((s) => {
                      const eff = getEffectiveEvaluation(s);
                      return (
                        <div key={s.id} className="nxm-mini-row">
                          <span className="nxm-student-name">{s.userName || s.name}</span>
                          <span className="nxm-student-meta">
                            {s.wpm || s.report?.wpm || 0} WPM &bull; {eff?.total || 0}/50 {s.teacherGrade ? "(Graded)" : "(AI)"}
                          </span>
                          <button
                            type="button"
                            className="nxm-jump-btn"
                            onClick={() => {
                              setSelectedTakeId(s.id);
                              setActiveTab("batch");
                            }}
                          >
                            GRADE <FiChevronRight />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Student Progress (Each student's growth across N topics + AI remark) */}
      {activeTab === "students" && (
        <div className="analyst-tab-content">
          <div className="trends-tab-header">
            <span className="eyebrow"><i /> INDIVIDUAL ASL PROGRESSION ACROSS TOPICS</span>
            <h3>STUDENT GROWTH &amp; AI REMARKS</h3>
            <p>Tracks each student chronologically across all N assigned topics with score growth deltas and personalized AI remarks.</p>
          </div>

          {studentGroups.length === 0 ? (
            <div className="analyst-empty-state">
              <FiUsers className="empty-icon" />
              <span>NO STUDENT RECORDS YET</span>
              <p>Student takes synced from Rooms or uploaded via topic folders will appear here grouped by student.</p>
            </div>
          ) : (
            <div className="nxm-cards-grid">
              {studentGroups.map((sg) => (
                <article key={sg.studentName} className="nxm-card">
                  <div className="nxm-card-head">
                    <div>
                      <span className="eyebrow"><i /> STUDENT</span>
                      <h4>{sg.studentName.toUpperCase()}</h4>
                    </div>
                    <div className={`nxm-growth-badge ${sg.growthDelta > 0 ? "is-up" : sg.growthDelta < 0 ? "is-down" : ""}`}>
                      <strong>{sg.latestScore}/50</strong>
                      <small>
                        {sg.takes.length > 1
                          ? `${sg.growthDelta >= 0 ? "+" : ""}${sg.growthDelta} PTS GROWTH`
                          : "1 TOPIC RECORDED"}
                      </small>
                    </div>
                  </div>

                  <div className="nxm-timeline-strip">
                    {sg.takes.map((t, i) => {
                      const eff = getEffectiveEvaluation(t);
                      return (
                        <div key={t.id} className="nxm-timeline-node">
                          <small>#{i + 1} {t.topic}</small>
                          <b>{eff?.total || 0}/50</b>
                          <span>{t.wpm || t.report?.wpm || 0} WPM</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="nxm-ai-remark">
                    <span>AI STUDENT REMARK</span>
                    <p>{sg.remark}</p>
                  </div>

                  {(() => {
                    const studentPatterns = analyzePatternHistory(sg.takes);
                    if (!studentPatterns.length) return null;
                    return (
                      <div className="student-pattern-chips">
                        {studentPatterns.slice(0, 4).map((pat) => (
                          <span key={pat.id} className={`pattern-status-tag is-${pat.status.toLowerCase()}`} title={pat.detail}>
                            {pat.label} · {pat.status}
                          </span>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="student-card-actions">
                    <button
                      type="button"
                      className="tool-action-btn"
                      onClick={() => printStudentASLMarksheet(sg, user.name)}
                      title="Open clean A4 printable / Save-as-PDF ASL report card"
                    >
                      <FiPrinter /> PRINT / PDF MARKSHEET
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Cohort Speech Patterns, Teacher ML Transparency & Adaptive Class Drills */}
      {activeTab === "patterns" && (
        <div className="analyst-tab-content">
          <TeacherPatternsPanel
            sessions={sessions}
            teacherModel={teacherModel}
            cloudRooms={cloudRooms}
            selectedRoomCode={roomFilter}
            onAssignDrillToRoom={(code, drillTopic) => {
              const roomObj = cloudRooms.find((r) => r.code === code);
              const existing = Array.isArray(roomObj?.topics) ? roomObj.topics : [];
              const nextTopics = existing.includes(drillTopic) ? existing : [...existing, drillTopic];
              updateRoomTopics(code, nextTopics);
              setGradeToast(`Assigned "${drillTopic}" to Room ${code}.`);
              setTimeout(() => setGradeToast(""), 4500);
              refresh();
            }}
          />
        </div>
      )}

      {/* Tab 2: Cohort Growth Trends */}
      {activeTab === "trends" && (
        <div className="analyst-tab-content">
          <div className="trends-tab-header">
            <span className="eyebrow"><i /> AUTOMATED TOPIC CLUSTERING & PROGRESSION</span>
            <h3>COHORT MULTI-TAKE GROWTH</h3>
            <p>Similar file naming conventions (e.g. Take 1 vs Take 2, Draft vs Final) are dynamically clustered to measure progression in pace, score, and duration.</p>
          </div>
          <TrendsPanel
            sessions={sessions}
            onSelectTopicComparison={(topic) => {
              setSelectedComparisonTopic(topic);
              setActiveTab("comparisons");
            }}
          />
        </div>
      )}

      {/* Tab 3: Dedicated Side-by-Side AI Topic Comparison Reports */}
      {activeTab === "comparisons" && (
        <div className="analyst-tab-content">
          <TopicComparisonReportView
            sessions={sessions}
            initialTopic={selectedComparisonTopic}
            onSelectTopic={setSelectedComparisonTopic}
          />
        </div>
      )}

      {/* Tab 4: Cohort Benchmarks & Evaluation Distribution */}
      {activeTab === "summary" && (
        <div className="analyst-tab-content">
          <div className="benchmark-summary-shell">
            <div className="benchmark-header">
              <span className="eyebrow"><i /> 5-PILLAR EVALUATION RUBRIC BENCHMARKS</span>
              <h3>COHORT PERFORMANCE DISTRIBUTION</h3>
              <p>Mean competence distribution across standard speaking criteria for all {totalTakes} takes in this workspace.</p>
            </div>

            <div className="benchmark-cards-grid">
              {[
                { title: "PRONUNCIATION", key: "pronunciation", max: 10, desc: "Acoustic clarity & phoneme precision" },
                { title: "VOCABULARY", key: "vocabulary", max: 10, desc: "Lexical diversity & expression depth" },
                { title: "GRAMMAR", key: "grammar", max: 10, desc: "Structural syntax & clause formation" },
                { title: "FLUENCY", key: "fluency", max: 10, desc: "Speech velocity (WPM) & filler elimination" },
                { title: "CONTENT & COHERENCE", key: "coherence", max: 10, desc: "Rhetorical pacing & thought structure" },
              ].map((pillar) => {
                const avg = totalTakes > 0
                  ? (sessions.reduce((acc, s) => acc + (s.report?.evaluation?.[pillar.key] || 8), 0) / totalTakes).toFixed(1)
                  : "8.0";
                const pct = (parseFloat(avg) / pillar.max) * 100;
                return (
                  <div key={pillar.title} className="benchmark-card">
                    <div className="card-top">
                      <span className="pillar-name">{pillar.title}</span>
                      <strong className="pillar-score">{avg} <small>/{pillar.max}</small></strong>
                    </div>
                    <div className="pillar-progress-track">
                      <div className="pillar-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="pillar-desc">{pillar.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="benchmark-export-box">
              <div>
                <h4>READY TO DISTRIBUTE COHORT REPORT?</h4>
                <p>Download structured data with full transcripts, 50-mark evaluations, and acoustic timestamps.</p>
              </div>
              <button type="button" className="action-btn is-primary" onClick={exportBatchCSV}>
                <FiDownload /> DOWNLOAD COMPLETE CSV REPORT
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default AnalystDashboard;
