import { FiBookOpen, FiCpu, FiGlobe, FiPlusCircle, FiSliders, FiUsers, FiZap } from "react-icons/fi";
import { buildCohortPatternReport } from "../utils/patternEngine";
import { explainTeacherModelWeights } from "../utils/teacherCalibrator";
import { generateDrillForPattern } from "../utils/drillGenerator";
import { ACCENT_PROFILES, estimateTier1AccentDistribution } from "../utils/accentProfiles";

export default function TeacherPatternsPanel({
  sessions = [],
  teacherModel = null,
  cloudRooms = [],
  selectedRoomCode = "ALL",
  onAssignDrillToRoom,
}) {
  const cohortReport = buildCohortPatternReport(sessions);
  const modelExplanation = explainTeacherModelWeights(teacherModel);

  // Compute class accent distribution
  const accentCounts = {};
  sessions.forEach((s) => {
    const primary =
      s.accentOverride ||
      s.accentAnalysis?.detectedAccent?.primary ||
      s.report?.detectedAccent?.primary ||
      estimateTier1AccentDistribution({ transcript: s.transcript || "", prosody: s.prosody || s.report?.prosody }).primary;
    accentCounts[primary] = (accentCounts[primary] || 0) + 1;
  });
  const accentMix = Object.entries(accentCounts)
    .map(([id, count]) => ({
      id,
      label: ACCENT_PROFILES[id]?.shortLabel || id,
      count,
      pct: Math.round((count / Math.max(1, sessions.length)) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  const targetRoom =
    selectedRoomCode && selectedRoomCode !== "ALL"
      ? cloudRooms.find((r) => r.code === selectedRoomCode)
      : cloudRooms[0] || null;

  return (
    <div className="teacher-patterns-shell">
      <div className="trends-tab-header">
        <span className="eyebrow"><i /> CLASSROOM PATTERN DISCOVERY &amp; ADAPTIVE DRILLS</span>
        <h3>COHORT SPEECH PATTERNS &amp; 10-MINUTE LESSON PLAN</h3>
        <p>
          Aggregates recurring accent, grammar, filler, and pacing habits across all {cohortReport.totalStudents} student{cohortReport.totalStudents === 1 ? "" : "s"} to pinpoint shared bottlenecks and auto-generate targeted classroom drills.
        </p>
      </div>

      {/* Class Accent Distribution Strip */}
      {accentMix.length > 0 && (
        <div className="class-accent-mix">
          <div className="transparency-head">
            <span className="eyebrow"><i /> CLASS ACCENT PROFILE MIX (NATIVE-FAIR SCORING ACTIVE)</span>
            <small><FiGlobe /> Valid regional accent traits are never penalized</small>
          </div>
          <div className="accent-mix-chips">
            {accentMix.map((a) => (
              <span key={a.id} className="accent-mix-pill">
                <strong>{a.label}</strong> {a.pct}% <small>({a.count} take{a.count === 1 ? "" : "s"})</small>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Teacher Grading Pattern Transparency Card */}
      <div className="teacher-transparency-card">
        <div className="transparency-head">
          <span className="eyebrow"><i /> TEACHER GRADING PATTERN TRANSPARENCY (RIDGE ML{teacherModel?.maeMethod === "LOOCV" ? " · LOOCV VERIFIED" : ""})</span>
          <span className={`ml-status-badge ${modelExplanation.ready ? "is-calibrated" : ""}`}>
            <FiSliders /> {modelExplanation.ready ? `CALIBRATED (±${teacherModel?.maeTotal ?? 0} ${teacherModel?.maeMethod || "MAE"})` : "COLLECTING GRADES"}
          </span>
        </div>
        <p className="transparency-summary">{modelExplanation.summary}</p>
        {modelExplanation.topDrivers.length > 0 && (
          <div className="driver-bars-row">
            {modelExplanation.topDrivers.map((d) => (
              <div key={d.label} className="driver-bar-item">
                <div className="driver-bar-label">
                  <span>{d.label}</span>
                  <b>{d.sharePct}%</b>
                </div>
                <div className="driver-track">
                  <div className="driver-fill" style={{ width: `${Math.min(100, d.sharePct * 2)}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pattern 6: Cohort Learner Archetypes (Differentiated Small-Group Coaching) */}
      {cohortReport.archetypes?.length > 0 && (
        <div className="archetypes-section">
          <div className="solo-subhead">
            <FiUsers /> DIFFERENTIATED COACHING ARCHETYPES (GROUPS A–D)
          </div>
          <div className="archetypes-grid">
            {cohortReport.archetypes.map((group) => (
              <article key={group.code} className="archetype-card">
                <div className="archetype-head">
                  <span className="step-num">{group.code}</span>
                  <strong>{group.title}</strong>
                  <small>{group.students.length} student{group.students.length === 1 ? "" : "s"}</small>
                </div>
                <p className="archetype-cue">{group.cue}</p>
                <div className="archetype-students">
                  {group.students.map((st) => (
                    <span key={st.name} className="archetype-student-pill">
                      {st.name} <small>({st.avgScore}/50 · {st.avgWpm}wpm)</small>
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Pattern 5: Class Crutch-Word Upgrades */}
      {cohortReport.crutchWords?.items?.length > 0 && (
        <div className="crutch-words-card">
          <div className="solo-subhead">CLASS VOCABULARY UPGRADES (MOST OVERUSED CRUTCH WORDS)</div>
          <div className="crutch-chips-row">
            {cohortReport.crutchWords.items.map((item) => (
              <span key={item.word} className="crutch-chip">
                <s>{item.word}</s> ({item.count}x) &rarr; <b>{item.upgrades.join(" · ")}</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {cohortReport.hotspots.length === 0 ? (
        <div className="analyst-empty-state">
          <FiCpu className="empty-icon" />
          <span>NO RECURRING CLASS PATTERNS FLAGGED YET</span>
          <p>Ingest a folder or sync room takes to detect shared accent, grammar, and pacing bottlenecks across the class.</p>
        </div>
      ) : (
        <div className="cohort-patterns-grid">
          {/* Left: Shared Class Hotspots */}
          <div className="cohort-hotspots-col">
            <div className="solo-subhead">
              <FiUsers /> SHARED CLASS HOTSPOTS ({cohortReport.hotspots.length})
            </div>
            <div className="hotspot-cards-list">
              {cohortReport.hotspots.map((h) => {
                const drill = generateDrillForPattern(h);
                return (
                  <article key={h.id} className="hotspot-card">
                    <div className="hotspot-top">
                      <div>
                        <small>{h.category.toUpperCase()}</small>
                        <h4>{h.label}</h4>
                      </div>
                      <div className="hotspot-pct-badge">
                        <strong>{h.affectedPct}%</strong>
                        <small>{h.studentCount}/{cohortReport.totalStudents} STUDENTS</small>
                      </div>
                    </div>
                    <p className="hotspot-detail">{h.detail}</p>
                    <div className="hotspot-foot">
                      <span>Topics: {h.topics.slice(0, 3).join(", ")}</span>
                      {targetRoom && onAssignDrillToRoom && (
                        <button
                          type="button"
                          className="nxm-jump-btn"
                          onClick={() => onAssignDrillToRoom(targetRoom.code, drill.topicSlug)}
                          title={`Add "${drill.topicSlug}" to Room ${targetRoom.code}'s N topics`}
                        >
                          <FiPlusCircle /> ASSIGN TO ROOM {targetRoom.code}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Right: Auto-Generated 10-Minute Classroom Lesson Plan */}
          <div className="cohort-lesson-col">
            <div className="solo-subhead">
              <FiBookOpen /> AUTO-GENERATED 10-MINUTE REMEDIATION PLAN
            </div>
            <div className="lesson-steps-list">
              {cohortReport.lessonPlan.map((step) => (
                <div key={step.step} className="lesson-step-card">
                  <div className="lesson-step-head">
                    <span className="step-num">STEP 0{step.step} · {step.minutes}</span>
                    <strong>{step.focus}</strong>
                    <small>{step.affectedPct}% of class</small>
                  </div>
                  <p>{step.activity}</p>
                </div>
              ))}
            </div>
            {cohortReport.hotspots[0] && (() => {
              const topDrill = generateDrillForPattern(cohortReport.hotspots[0]);
              return (
                <div className="class-drill-preview">
                  <div className="solo-subhead">
                    <FiZap /> RECOMMENDED CLASS WARM-UP SCRIPT
                  </div>
                  <strong>{topDrill.title}</strong>
                  <p>{topDrill.goal}</p>
                  <ol className="drill-steps">
                    {topDrill.practiceLines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ol>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
