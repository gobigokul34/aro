import { Component, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { gsap } from "gsap";
import {
  FiArrowDownLeft,
  FiArrowUpRight,
  FiCheck,
  FiCheckCircle,
  FiChevronRight,
  FiChevronDown,
  FiChevronUp,
  FiClock,
  FiDownload,
  FiHardDrive,
  FiMenu,
  FiMic,
  FiMoreHorizontal,
  FiPause,
  FiPlay,
  FiLogOut,
  FiCopy,
  FiTrash2,
  FiUsers,
  FiUser,
  FiBarChart2,
  FiUpload,
  FiX,
  FiActivity,
  FiSearch,
  FiCalendar,
  FiAward,
  FiTag,
} from "react-icons/fi";
import useRecorder from "./hooks/useRecorder";
import { formatDuration } from "./utils/analytics";
import { buildReport } from "./utils/report";
import { extractAmplitudeEnvelope, generateSyntheticEnvelope } from "./utils/amplitudeEnvelope";
import { analyzeProsodyFromAudio } from "./utils/prosodyAnalyzer";
import { buildTier1AccentProfile } from "./utils/phonemeG2P";
import { lintSpokenGrammar } from "./utils/grammarWasm";
import { getSoloBenchmarkId, setSoloBenchmarkId } from "./utils/patternEngine";
import { deleteAudioBlob, saveAudioBlob } from "./utils/audioStore";
import AudioPlayer from "./components/AudioPlayer";
import AccentHeatmapPanel from "./components/AccentHeatmapPanel";
import SoloImprovementCoach from "./components/SoloImprovementCoach";
import OfflineStorageDrawer from "./components/OfflineStorageDrawer";
import { ReportGraph, SessionDetail, TrendsPanel } from "./components/SessionVisuals";
import { isSupabaseConfigured } from "./utils/supabaseClient";
import {
  extractSpeechFeatures,
  predictWithTeacherModel,
  getEffectiveEvaluation,
  generateStudentProgressRemark,
} from "./utils/teacherCalibrator";
import {
  clearActiveUser,
  createRoom,
  createUser,
  getActiveUser,
  getLeaderRoom,
  getRoom,
  getRoomSessions,
  getStudentSessionsWithFeedback,
  getUserSessions,
  joinRoomAsync,
  leaveRoom,
  saveActiveUser,
  saveSession,
  subscribeToStore,
  deleteSession,
  updateRoomTopics,
  syncSessionToCloud,
  fetchSessionsFromCloud,
  fetchTeacherModelFromCloud,
  getLocalTeacherModel,
} from "./utils/roomStore";
import {
  downloadFile,
  formatRelativeDate,
  isUsableAudioBlob,
  reportText,
  runDeepAccentScanForSession,
  updateSessionAccentScoring,
} from "./utils/sessionActions";

const AnalystDashboard = lazy(() => import("./components/AnalystDashboard"));

const jumpTo = (id) => {
  let target = document.getElementById(id);
  if (!target && id === "studio") {
    target = document.getElementById("analyst-suite");
  }
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
};

function TinyMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M6 20.3C10.9 20.3 14.8 16.4 14.8 11.5V7.4H23v4.1c0 4.9 3.9 8.8 8.8 8.8H33v8.3h-1.2c-4.9 0-8.8-3.9-8.8-8.8v-1.2h-8.2v1.2c0 4.9-3.9 8.8-8.8 8.8H4.8v-8.3H6Z" fill="currentColor" />
    </svg>
  );
}

function Header({ open, onToggle, onStudio, user, onLogout, onOpenStorage }) {
  const isAnalyst = user?.role === "analyst";
  const studioTargetId = isAnalyst ? "analyst-suite" : "studio";
  const studioLabel = isAnalyst ? "Analyst suite" : "Practice studio";
  const ctaLabel = isAnalyst ? "Analyst suite" : "Enter studio";

  return (
    <>
      <header className="site-header">
        <button className="brand" onClick={() => jumpTo("top")} aria-label="Return to the top">
          <TinyMark />
          <span>ORA</span>
        </button>

        <nav className="desktop-nav" aria-label="Primary navigation">
          <button onClick={() => jumpTo("method")}>The method</button>
          <button onClick={() => jumpTo(studioTargetId)}>{studioLabel}</button>
          <button onClick={() => jumpTo("archive")}>Voice notes</button>
        </nav>

        <div className="account-actions">
          <button className="account-chip" onClick={() => jumpTo("archive")} title="Open your history">
            <FiUser /><span><b>{user.name}</b><small>{user.role}</small></span>
          </button>
          <button
            className="storage-trigger-btn"
            onClick={onOpenStorage}
            title="Offline Cache, WebGPU Engine & Portable Backup"
            aria-label="Open offline cache and backup manager"
          >
            <FiHardDrive />
          </button>
          <button className="header-cta" onClick={onStudio}>
            {ctaLabel} <FiArrowUpRight />
          </button>
          <button className="logout-button" onClick={onLogout} aria-label="Log out"><FiLogOut /></button>
        </div>
        <button className="menu-button" onClick={onToggle} aria-label="Toggle menu" aria-expanded={open}>
          {open ? <FiX /> : <FiMenu />}
        </button>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div
            className="mobile-menu"
            initial={{ clipPath: "inset(0 0 100% 0)" }}
            animate={{ clipPath: "inset(0 0 0% 0)" }}
            exit={{ clipPath: "inset(0 0 100% 0)" }}
            transition={{ duration: 0.5, ease: [0.76, 0, 0.24, 1] }}
          >
            <button onClick={() => { jumpTo("method"); onToggle(); }}>The method <FiArrowUpRight /></button>
            <button onClick={() => { jumpTo(studioTargetId); onToggle(); }}>{studioLabel} <FiArrowUpRight /></button>
            <button onClick={() => { jumpTo("archive"); onToggle(); }}>Voice notes <FiArrowUpRight /></button>
            <button onClick={() => { onToggle(); onOpenStorage?.(); }}>Offline &amp; Backup <FiHardDrive /></button>
            <button onClick={onLogout}>Log out <FiLogOut /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function HeroSculpture() {
  return (
    <div className="hero-sculpture" data-hero-art aria-hidden="true">
      <div className="orbit orbit-one" />
      <div className="orbit orbit-two" />
      <span className="sticker sticker-one">LISTEN<br />CLOSER</span>
      <span className="sticker sticker-two">01</span>
      <svg viewBox="0 0 570 610" role="presentation">
        <defs>
          <linearGradient id="glassBlue" x1="106" y1="100" x2="420" y2="468" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1736F5" />
            <stop offset="0.48" stopColor="#6D82FF" />
            <stop offset="1" stopColor="#E5E9FF" />
          </linearGradient>
          <linearGradient id="warmReflect" x1="298" y1="178" x2="506" y2="386" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FFF7DF" />
            <stop offset="0.42" stopColor="#F9A88D" />
            <stop offset="1" stopColor="#FF5B43" />
          </linearGradient>
          <filter id="softShadow" x="-30%" y="-30%" width="160%" height="170%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="16" />
            <feOffset dy="17" />
            <feComponentTransfer><feFuncA type="linear" slope=".23" /></feComponentTransfer>
            <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <ellipse cx="287" cy="535" rx="181" ry="28" fill="#242B25" opacity=".23" />
        <path d="M188 234c-47-9-101 18-121 65-22 51 1 109 50 132 51 24 111 1 134-50" stroke="#FF5139" strokeWidth="31" strokeLinecap="round" />
        <path d="M149 209c-43-8-90 17-109 58-21 46-1 101 45 124" stroke="#F9F1D8" strokeWidth="12" strokeLinecap="round" />
        <g filter="url(#softShadow)">
          <path d="M186 190c35-46 89-73 147-73h67v319h-74c-61 0-115-30-144-76l-40-64 44-106Z" fill="url(#glassBlue)" />
          <path d="M388 118h60c35 0 64 28 64 64v190c0 35-29 64-64 64h-60V118Z" fill="url(#warmReflect)" />
          <path d="M193 203c36-42 83-62 143-62h42" stroke="#EEF0FF" strokeWidth="11" strokeLinecap="round" opacity=".72" />
          <path d="M226 378c32 19 65 28 106 28h45" stroke="#1120AB" strokeWidth="10" strokeLinecap="round" opacity=".48" />
          <path d="M432 143c28 11 47 33 47 61v130" stroke="#FFF8E6" strokeWidth="12" strokeLinecap="round" opacity=".63" />
        </g>
        <circle cx="419" cy="275" r="45" fill="#0B1422" />
        <path d="M403 275h31M419 259v31" stroke="#FDE8B5" strokeWidth="6" strokeLinecap="round" />
        <path d="M275 75v47M252 98h47" stroke="#1938F5" strokeWidth="10" strokeLinecap="round" />
        <circle cx="139" cy="119" r="16" fill="#FF5139" />
        <path d="m439 468 22 24 31-49" stroke="#1835F4" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function Hero({ onStudio }) {
  const heroRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    if (reduceMotion) return undefined;
    const context = gsap.context(() => {
      gsap.from("[data-hero-line]", {
        yPercent: 115,
        duration: 1.1,
        ease: "power4.out",
        stagger: 0.1,
        delay: 0.16,
      });
      gsap.from("[data-hero-art]", { scale: 0.86, rotation: -9, opacity: 0, duration: 1.35, ease: "power3.out", delay: 0.2 });
      gsap.to(".orbit", { rotate: 360, duration: 25, repeat: -1, ease: "none" });
    }, heroRef);
    return () => context.revert();
  }, [reduceMotion]);

  return (
    <section className="hero" id="top" ref={heroRef}>
      <div className="hero-grid" />
      <div className="hero-meta hero-reveal">
        <span className="eyebrow"><i /> PERSONAL SPEAKING INTELLIGENCE</span>
        <span>EST. 2024 — EVERYWHERE</span>
      </div>
      <div className="hero-layout">
        <div className="hero-copy">
          <p className="hero-kicker">You already have something to say.</p>
          <h1>
            <span className="title-mask"><span data-hero-line>YOUR</span></span>
            <span className="title-mask title-offset"><span data-hero-line>VOICE <em>HOLDS</em></span></span>
            <span className="title-mask"><span data-hero-line>THE ROOM.</span></span>
          </h1>
          <div className="hero-bottom-copy">
            <p>ORA turns a practice run into a clear next move. Speak naturally. See what lands. Keep your momentum.</p>
            <button className="round-action" onClick={onStudio} aria-label="Start a practice session"><FiArrowDownLeft /></button>
          </div>
        </div>
        <HeroSculpture />
      </div>
      <div className="hero-rail">
        <span>FOR PITCHES</span><b /> <span>FOR ROOMS</span><b /> <span>FOR THE MOMENT BEFORE</span>
        <span className="rail-count">( 01 — 04 )</span>
      </div>
    </section>
  );
}

function Ticker() {
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track">
        {[0, 1].map((item) => <span key={item}>PRACTICE OUT LOUD <i>✳</i> MAKE THE ROOM LEAN IN <i>✳</i> PRACTICE OUT LOUD <i>✳</i> MAKE THE ROOM LEAN IN <i>✳</i></span>)}
      </div>
    </div>
  );
}

function Reveal({ children, className = "", delay = 0 }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, y: 30 }}
      whileInView={reduced ? {} : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Manifesto() {
  return (
    <section className="manifesto" id="method">
      <Reveal className="section-number"><span>01</span><span>THE ORA METHOD</span></Reveal>
      <Reveal className="manifesto-heading">
        <p>Not another script.</p>
        <h2>LESS <span>NOISE.</span><br />MORE <i>YOU.</i></h2>
      </Reveal>
      <div className="manifesto-grid">
        <Reveal delay={0.08}><p className="manifesto-note">Most advice wants you to sound polished. We care that you sound present.</p></Reveal>
        <Reveal delay={0.16}><p className="manifesto-body">ORA listens for the signals hiding in your own delivery: speed, breathing room, filler words, and clarity. Then it gives you a tiny, practical adjustment worth repeating.</p></Reveal>
        <Reveal className="method-list" delay={0.22}>
          <span><b>01</b> Record the rough version <FiArrowUpRight /></span>
          <span><b>02</b> Find one true signal <FiArrowUpRight /></span>
          <span><b>03</b> Try the next take lighter <FiArrowUpRight /></span>
        </Reveal>
      </div>
    </section>
  );
}

function LiveWaveform({ stream, isAnalyzing, audioURL, audioBlob, duration, onSeek }) {
  const canvasRef = useRef(null);
  const [envelopeData, setEnvelopeData] = useState([]);
  const [playbackTime, setPlaybackTime] = useState(0);

  // Extract amplitude envelope when audio Blob/URL is ready
  useEffect(() => {
    if (audioBlob || audioURL) {
      extractAmplitudeEnvelope(audioBlob || audioURL, 80).then((points) => {
        setEnvelopeData(points);
      });
    } else {
      setEnvelopeData(generateSyntheticEnvelope(duration || 10, 0, 80));
    }
  }, [audioBlob, audioURL, duration]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const context = canvas.getContext("2d");
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    let audioContext;
    let analyser;
    let source;
    let animationFrame;
    let resizeObserver;
    let data;
    let width = 0;
    let height = 0;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const drawAmplitudeEnvelope = () => {
      context.clearRect(0, 0, width, height);

      const center = height * 0.5;

      // Draw background dB grid lines & labels
      context.strokeStyle = "rgba(242, 237, 223, .12)";
      context.lineWidth = 1;
      context.setLineDash([3, 5]);

      [0.18, 0.5, 0.82].forEach((ratio) => {
        const y = height * ratio;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(width, y);
        context.stroke();
      });
      context.setLineDash([]);

      const points = envelopeData.length > 0 ? envelopeData : generateSyntheticEnvelope(duration || 10, 0, 80);
      const pointWidth = width / Math.max(1, points.length);

      // Draw peak amplitude envelope outline & RMS shaded region
      context.beginPath();
      context.moveTo(0, center);

      points.forEach((p, idx) => {
        const x = idx * pointWidth;
        const peakHeight = p.peak * (height * 0.42);
        const y = center - peakHeight;
        if (idx === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });

      // Bottom mirror curve for symmetrical amplitude envelope visual
      for (let idx = points.length - 1; idx >= 0; idx--) {
        const p = points[idx];
        const x = idx * pointWidth;
        const peakHeight = p.peak * (height * 0.42);
        const y = center + peakHeight;
        context.lineTo(x, y);
      }

      context.closePath();

      // Shaded amplitude envelope fill
      const envFill = context.createLinearGradient(0, 0, 0, height);
      envFill.addColorStop(0, "rgba(215, 237, 116, 0.45)");
      envFill.addColorStop(0.5, "rgba(242, 237, 223, 0.15)");
      envFill.addColorStop(1, "rgba(255, 90, 69, 0.45)");
      context.fillStyle = envFill;
      context.fill();

      // Peak envelope top border stroke
      context.beginPath();
      points.forEach((p, idx) => {
        const x = idx * pointWidth;
        const peakHeight = p.peak * (height * 0.42);
        const y = center - peakHeight;
        if (idx === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.lineWidth = 2;
      context.strokeStyle = "#D7ED74";
      context.stroke();

      // Draw silence gap indicators
      points.forEach((p, idx) => {
        if (p.isPause) {
          const x = idx * pointWidth;
          context.fillStyle = "rgba(255, 90, 69, 0.25)";
          context.fillRect(x, 10, pointWidth, height - 20);
        }
      });

      // Draw audio playback cursor line if audio is playing/scrubbing
      if (duration > 0 && playbackTime > 0) {
        const playX = (playbackTime / duration) * width;
        context.strokeStyle = "#FF5A45";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(playX, 0);
        context.lineTo(playX, height);
        context.stroke();

        // Cursor head indicator
        context.fillStyle = "#FF5A45";
        context.beginPath();
        context.arc(playX, 10, 4, 0, Math.PI * 2);
        context.fill();
      }
    };

    const drawLiveStream = () => {
      animationFrame = requestAnimationFrame(drawLiveStream);
      if (!analyser || !data) {
        drawAmplitudeEnvelope();
        return;
      }

      analyser.getByteTimeDomainData(data);
      context.clearRect(0, 0, width, height);

      const center = height * 0.5;
      const gradient = context.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, "#D7ED74");
      gradient.addColorStop(0.48, "#F2EDDF");
      gradient.addColorStop(1, "#FF5A45");

      context.beginPath();
      for (let index = 0; index < data.length; index += 1) {
        const x = (index / (data.length - 1)) * width;
        const y = ((data[index] - 128) / 128) * (height * 0.44) + center;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }

      context.lineWidth = 3;
      context.lineJoin = "round";
      context.lineCap = "round";
      context.strokeStyle = gradient;
      context.shadowBlur = 12;
      context.shadowColor = "rgba(215, 237, 116, .36)";
      context.stroke();
      context.shadowBlur = 0;

      context.lineTo(width, center);
      context.lineTo(0, center);
      context.closePath();
      const fill = context.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, "rgba(215, 237, 116, .22)");
      fill.addColorStop(1, "rgba(32, 56, 231, 0)");
      context.fillStyle = fill;
      context.fill();
    };

    resize();
    resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(() => {
        resize();
        if (!stream) drawAmplitudeEnvelope();
      });
    });
    resizeObserver.observe(canvas);

    if (stream && AudioContext) {
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.74;
      data = new Uint8Array(analyser.fftSize);
      source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      audioContext.resume();
      drawLiveStream();
    } else {
      drawAmplitudeEnvelope();
    }

    return () => {
      cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      source?.disconnect();
      audioContext?.close();
    };
  }, [stream, envelopeData, playbackTime, duration]);

  const handleCanvasClick = (e) => {
    if (!canvasRef.current || !duration || !onSeek) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const seekTime = Math.max(0, Math.min(duration, (clickX / rect.width) * duration));
    setPlaybackTime(seekTime);
    onSeek(seekTime);
  };

  return (
    <div className={`live-waveform ${stream ? "is-live" : ""} ${isAnalyzing ? "is-analyzing" : ""}`}>
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        title={audioURL ? "Click anywhere on the Amplitude Envelope to jump audio playback" : ""}
        aria-label={stream ? "Live microphone amplitude envelope" : "Amplitude envelope waveform"}
        role="img"
      />
      {!stream && !audioURL && <span>{isAnalyzing ? "ANALYSING AMPLITUDE ENVELOPE" : "THE AMPLITUDE ENVELOPE WILL APPEAR HERE"}</span>}
    </div>
  );
}

function ListeningSummary({ report, empty = false }) {
  return (
    <div className="listening-summary">
      <span>AMPLITUDE ENVELOPE MAP</span>
      <strong>{empty ? "Waiting for your voice" : "Your speech, in context."}</strong>
      <p>{empty ? "Record a take and we’ll map the shape of your delivery." : `${report.words} words across ${report.phrases} thought${report.phrases === 1 ? "" : "s"}.`}</p>
    </div>
  );
}

function RoomControl({ user, room, roomSessions, onRoomChange, onUserChange }) {
  const [roomCode, setRoomCode] = useState("");
  const [message, setMessage] = useState("");
  const [topicsDraft, setTopicsDraft] = useState(() =>
    (room?.topics && room.topics.length > 0 ? room.topics.join(", ") : "Introduction, Picture Description")
  );

  useEffect(() => {
    if (room?.topics?.length) {
      setTopicsDraft(room.topics.join(", "));
    }
  }, [room?.code]);

  const handleCreate = () => {
    const parsedTopics = topicsDraft.split(",").map((t) => t.trim()).filter(Boolean);
    const newRoom = createRoom(user, parsedTopics);
    onRoomChange(newRoom);
    setMessage("Your room is ready to receive takes.");
  };
  const handleSaveTopics = () => {
    if (!room) return;
    const parsedTopics = topicsDraft.split(",").map((t) => t.trim()).filter(Boolean);
    const updated = updateRoomTopics(room.code, parsedTopics);
    onRoomChange({ ...room, topics: updated });
    setMessage(`Saved ${updated.length} ASL topic${updated.length === 1 ? "" : "s"}.`);
  };
  const handleJoin = async () => {
    const result = await joinRoomAsync(user, roomCode);
    if (result.error) { setMessage(result.error); return; }
    onUserChange(result.user);
    onRoomChange(result.room);
    setMessage(`You’re in ${result.room.leaderName}’s room.`);
  };
  const handleLeave = () => {
    const updatedUser = leaveRoom(user);
    onUserChange(updatedUser);
    onRoomChange(null);
    setMessage("You left the room. New takes will stay private.");
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(room.code); setMessage("Room code copied."); } catch { setMessage(`Share this code: ${room.code}`); }
  };

  if (user.role === "leader") {
    return <div className="room-control leader-room">
      <div className="room-control-title"><span><FiUsers /> LEADER ROOM</span><small>YOU RECEIVE AUDIO, TRANSCRIPTS & WASM STATS</small></div>
      {room ? (
        <div className="room-active">
          <div><span>ROOM CODE</span><b>{room.code}</b><button onClick={copyCode}><FiCopy /> COPY</button></div>
          <p><strong>{roomSessions.length}</strong> take{roomSessions.length === 1 ? "" : "s"} received</p>
          <div className="room-topics-editor">
            <input
              type="text"
              value={topicsDraft}
              onChange={(e) => setTopicsDraft(e.target.value)}
              placeholder="Assigned topics (comma-separated)"
              aria-label="Assigned ASL topics"
            />
            <button type="button" onClick={handleSaveTopics}>Save N Topics</button>
          </div>
        </div>
      ) : (
        <div className="room-empty">
          <p>Create a private room with N ASL topics, then share its 6-character code with your speakers.</p>
          <div className="room-topics-editor">
            <input
              type="text"
              value={topicsDraft}
              onChange={(e) => setTopicsDraft(e.target.value)}
              placeholder="Topics: Introduction, Picture Description"
              aria-label="Assigned ASL topics"
            />
            <button onClick={handleCreate}>Create a room <FiArrowUpRight /></button>
          </div>
        </div>
      )}
      {message && <small className="room-message">{message}</small>}
    </div>;
  }

  return <div className="room-control participant-room">
    <div className="room-control-title"><span><FiUsers /> SPEAKER ROOM</span><small>WASM RUNS LOCALLY &bull; SENDS AUDIO + STATS TO LEADER</small></div>
    {room ? <div className="room-active"><div><span>SENDING TO</span><b>{room.code}</b><small>{room.leaderName.toUpperCase()}’S ROOM</small></div><button className="leave-room" onClick={handleLeave}>Leave room <FiX /></button></div> : <div className="room-join"><input value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="ROOM CODE" aria-label="Room code" /><button onClick={handleJoin}>Join room <FiArrowUpRight /></button></div>}
    {message && <small className="room-message">{message}</small>}
  </div>;
}

function RoomInbox({ room, sessions, onSessionUpdated }) {
  const [selectedId, setSelectedId] = useState(null);
  const selected = sessions.find((s) => s.id === selectedId) || null;
  if (!room) return null;
  return <Reveal className="room-inbox" delay={0.08}>
    <div className="inbox-heading"><span className="eyebrow"><i /> ROOM {room.code} / LEADER INBOX</span><p>Every speaker’s audio, transcript, and focused report arrives here.</p></div>
    {sessions.length === 0 ? <div className="inbox-empty">THE ROOM IS QUIET. A SPEAKER’S COMPLETED TAKE WILL ARRIVE HERE.</div> : <div className="inbox-layout">
      <div className="inbox-list">{sessions.map((session) => <button key={session.id} className={selected?.id === session.id ? "is-selected" : ""} onClick={() => setSelectedId(session.id)}><span>{session.userName}</span><b>{session.report?.focus?.title || "Focused report"}</b><small>{new Date(session.createdAt).toLocaleDateString()} / {formatDuration(session.duration)}</small><FiChevronRight /></button>)}</div>
      <div className="inbox-detail">{selected ? <SessionDetail session={selected} onSessionUpdated={onSessionUpdated} /> : <p>Select a take to hear it and review its report.</p>}</div>
    </div>}
  </Reveal>;
}

function Studio({ user, onUserChange, retryRequest = null }) {
  const inputRef = useRef(null);
  const [seekTime, setSeekTime] = useState(null);
  const [practiceTopic, setPracticeTopic] = useState("Product Pitch");
  const [room, setRoom] = useState(() => user.role === "leader" ? getLeaderRoom(user.id) : getRoom(user.activeRoomCode));
  const [roomSessions, setRoomSessions] = useState([]);
  const [soloSessions, setSoloSessions] = useState(() => getUserSessions(user.id));
  const [benchmarkId, setBenchmarkId] = useState(() => getSoloBenchmarkId(user.id));
  const [pinnedGoal, setPinnedGoal] = useState("");
  const [wasmStatus, setWasmStatus] = useState("");
  const [lastSavedSession, setLastSavedSession] = useState(null);

  useEffect(() => {
    if (!retryRequest) return;
    if (retryRequest.topic) setPracticeTopic(retryRequest.topic);
    if (retryRequest.cue) setPinnedGoal(retryRequest.cue);
    jumpTo("studio");
  }, [retryRequest]);

  const refreshRoom = useCallback(async () => {
    setSoloSessions(getUserSessions(user.id));
    const nextRoom = user.role === "leader" ? getLeaderRoom(user.id) : getRoom(user.activeRoomCode);
    setRoom(nextRoom);
    if (nextRoom) {
      const localList = getRoomSessions(nextRoom.code);
      setRoomSessions(localList);
      if (isSupabaseConfigured()) {
        const cloudList = await fetchSessionsFromCloud({ roomCode: nextRoom.code });
        if (cloudList?.length) setRoomSessions(cloudList);
      }
    } else {
      setRoomSessions([]);
    }
  }, [user]);

  useEffect(() => {
    if (room?.topics?.length && !room.topics.includes(practiceTopic)) {
      setPracticeTopic(room.topics[0]);
    }
  }, [room?.code]);

  useEffect(() => {
    refreshRoom();
    return subscribeToStore(refreshRoom);
  }, [refreshRoom]);

  const persistCompletedSession = useCallback(async (take) => {
    const cleanTopic = (practiceTopic && practiceTopic.trim()) ? practiceTopic.trim() : "Speech Practice";
    const topicIdx = room?.topics?.length ? Math.max(0, room.topics.indexOf(cleanTopic)) : 0;
    const rawWords = (take.transcript || "").trim().split(/\s+/).filter(Boolean).length;

    let envelope = null;
    let prosody = null;
    if (take.audio) {
      const [envRes, prosRes] = await Promise.all([
        extractAmplitudeEnvelope(take.audio, 70).catch(() => null),
        analyzeProsodyFromAudio(take.audio, rawWords).catch(() => null),
      ]);
      envelope = envRes;
      prosody = prosRes;
    }

    const wordTimestamps = Array.isArray(take.wordTimestamps) ? take.wordTimestamps : [];
    const accentAnalysis = buildTier1AccentProfile(take.transcript || "", prosody, wordTimestamps);
    const wasmGrammarLints = await lintSpokenGrammar(
      take.transcript || "",
      accentAnalysis.detectedAccent?.primary || "international"
    ).catch(() => null);
    const report = buildReport({
      ...take,
      envelope,
      prosody,
      accentAnalysis,
      wasmGrammarLints,
      topic: cleanTopic,
    });
    report.focus.title = cleanTopic.toUpperCase();
    report.accentAnalysis = accentAnalysis;
    report.wordTimestamps = wordTimestamps;

    const isRoomSubmission = user.role === "participant" && Boolean(user.activeRoomCode);

    const { audio: takeAudio, ...takeMeta } = take;

    const baseSession = {
      id: `take-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      roomCode: isRoomSubmission ? user.activeRoomCode : null,
      topic: cleanTopic,
      name: cleanTopic,
      topicIndex: topicIdx,
      statsLocked: Boolean(take.transcript && take.transcript.trim()),
      prosody,
      accentAnalysis,
      wordTimestamps,
      ...takeMeta,
      report,
    };

    const features = extractSpeechFeatures(baseSession);
    const teacherModel = isRoomSubmission && room?.leaderId
      ? (await fetchTeacherModelFromCloud(room.leaderId)) || getLocalTeacherModel(room.leaderId)
      : null;
    const aiEvaluation = predictWithTeacherModel(
      { ...baseSession, features },
      report.evaluation,
      teacherModel
    );
    report.evaluation = aiEvaluation;

    const aiRemark = generateStudentProgressRemark(user.name, [baseSession]);

    let audioKey = null;
    try { audioKey = await saveAudioBlob(takeAudio); } catch (storageError) { console.error(storageError); }

    const sessionPayload = {
      ...baseSession,
      audioKey,
      features,
      aiEvaluation,
      aiRemark,
      report,
    };

    setLastSavedSession(isUsableAudioBlob(takeAudio) ? { ...sessionPayload, audio: takeAudio } : sessionPayload);
    saveSession(sessionPayload);

    // Zero-waste rule: only upload audio & stats to Supabase when a Speaker submits to an active Room
    if (isRoomSubmission) {
      await syncSessionToCloud(sessionPayload, takeAudio);
    }

    setWasmStatus("");
    refreshRoom();
  }, [practiceTopic, refreshRoom, room, user]);

  const handleToggleBenchmark = (sessionId) => {
    setSoloBenchmarkId(user.id, sessionId);
    setBenchmarkId(sessionId);
  };

  const handleStartRetry = (topicName, goalCue) => {
    if (topicName) setPracticeTopic(topicName);
    setPinnedGoal(goalCue || "");
    jumpTo("studio");
  };

  const handleLoadDrill = (drill) => {
    if (!drill) return;
    setPracticeTopic(drill.topicSlug || drill.title);
    setPinnedGoal(`${drill.title}: ${drill.goal}`);
    jumpTo("studio");
  };

  const loadSoloSampleTakes = async () => {
    const samples = [
      {
        topic: "Product Pitch",
        transcript: "Um good morning everyone. Actually our app is very good and very nice because he don't waste time when teams practice speaking. Um basically it listens locally and shows clear things to improve.",
        duration: 21,
        pauseCount: 3,
        prosody: {
          pitchRangeSemitones: 5.2,
          intonationClass: "moderate",
          rhythmNpvi: 44,
          rhythmProfile: "syllable-timed",
          speechRatio: 0.72,
          articulationWpm: 118,
          snrDb: 16.5,
          audioQuality: "clean",
          temporalSegments: { opening: 0.085, middle: 0.072, closing: 0.052, energyFadePct: -39 },
        },
        offsetMs: 2 * 86400000,
      },
      {
        topic: "Product Pitch",
        transcript: "Good morning everyone. Today I want to introduce our lightweight speech coach that runs entirely inside your browser. Moreover, it measures pacing, vocal variety, and grammar without uploading private practice audio to any cloud server.",
        duration: 18,
        pauseCount: 2,
        prosody: {
          pitchRangeSemitones: 9.4,
          intonationClass: "expressive",
          rhythmNpvi: 52,
          rhythmProfile: "mixed-rhythm",
          speechRatio: 0.8,
          articulationWpm: 145,
          snrDb: 20.1,
          audioQuality: "clean",
          temporalSegments: { opening: 0.086, middle: 0.085, closing: 0.081, energyFadePct: -6 },
        },
        offsetMs: 3600000,
      },
    ];

    let latest = null;
    for (const s of samples) {
      const words = s.transcript.split(/\s+/).filter(Boolean);
      const step = s.duration / Math.max(1, words.length);
      const wordTimestamps = words.map((w, idx) => ({
        word: w,
        start: Number((idx * step).toFixed(2)),
        end: Number(((idx + 0.9) * step).toFixed(2)),
      }));
      const accentAnalysis = buildTier1AccentProfile(s.transcript, s.prosody, wordTimestamps);
      const wasmGrammarLints = await lintSpokenGrammar(
        s.transcript,
        accentAnalysis.detectedAccent?.primary || "international"
      ).catch(() => null);
      const rep = buildReport({
        transcript: s.transcript,
        duration: s.duration,
        language: "en",
        pauseCount: s.pauseCount,
        prosody: s.prosody,
        accentAnalysis,
        wasmGrammarLints,
        topic: s.topic,
      });
      rep.focus.title = s.topic.toUpperCase();
      rep.accentAnalysis = accentAnalysis;
      rep.wordTimestamps = wordTimestamps;

      const payload = {
        id: `solo-sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date(Date.now() - s.offsetMs).toISOString(),
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        roomCode: null,
        topic: s.topic,
        name: s.topic,
        duration: s.duration,
        transcript: s.transcript,
        language: "en",
        pauseCount: s.pauseCount,
        prosody: s.prosody,
        accentAnalysis,
        wordTimestamps,
        statsLocked: true,
        aiEvaluation: rep.evaluation,
        report: rep,
      };
      saveSession(payload);
      latest = payload;
    }
    if (latest) setLastSavedSession(latest);
    refreshRoom();
    window.dispatchEvent(new Event("storage"));
  };

  const recorder = useRecorder({
    metadata: {
      roomCode: user.role === "participant" ? user.activeRoomCode : "",
      speaker: user.name,
      speakerRole: user.role,
      onProgress: (p) => {
        const accel = p?.device === "webgpu" ? "WEBGPU" : "WASM";
        if (p?.stage === "decoding") setWasmStatus("DECODING AUDIO...");
        else if (p?.stage === "downloading" || p?.stage === "loading") setWasmStatus(`${accel} LOADING ${p.modelName || "WHISPER"} (${p.progress || 0}%)`);
        else if (p?.stage === "transcribing") setWasmStatus(`${accel} TRANSCRIBING (${p.modelName || "WHISPER"})...`);
        else if (p?.stage === "fallback") setWasmStatus(`SWITCHING TO ${p.modelName || "TINY"} (${accel})...`);
      },
    },
    onComplete: persistCompletedSession,
  });
  const { recording, isPaused, pauseCount, audioStream, audioURL, transcript, language, duration, isAnalyzing, error, startRecording, pauseRecording, resumeRecording, stopRecording, analyzeFile } = recorder;
  const report = lastSavedSession?.report && !recording && !isAnalyzing
    ? lastSavedSession.report
    : buildReport({ transcript, duration, language, pauseCount, topic: practiceTopic });
  const hasTake = Boolean(transcript);
  const status = recording ? (isPaused ? "RECORDING PAUSED" : "LISTENING LIVE") : isAnalyzing ? (wasmStatus || "WASM ANALYZING") : hasTake ? "TAKE COMPLETE" : "STUDIO READY";
  const downloadText = () => downloadFile(transcript, "ora-voice-note.txt", "text/plain;charset=utf-8");
  const downloadReport = () => downloadFile(reportText({ ...report, duration }, transcript), "ora-focused-report.txt", "text/plain;charset=utf-8");

  return <section className="studio-section" id="studio">
    <div className="studio-header"><Reveal className="section-number dark-number"><span>02</span><span>THE PRACTICE STUDIO</span></Reveal><Reveal delay={0.08}><p>{user.role === "leader" ? "Record privately, or open a room and receive each speaker’s complete take." : "Practice privately or send a finished take, report, and audio to your leader."}</p></Reveal></div>
    <RoomControl user={user} room={room} roomSessions={roomSessions} onRoomChange={setRoom} onUserChange={onUserChange} />
    <Reveal className="studio-shell" delay={0.05}>
      <div className="studio-topbar">
        <div className="studio-tabs">
          <span className="active">NEW SESSION</span>
          <span>{user.role === "leader" ? "LEADER MODE" : room ? `ROOM ${room.code}` : "PRIVATE MODE"}</span>
        </div>
        
        {/* Practice Topic Input (Directly tracks trends!) */}
        <div className="studio-topic-tag">
          <FiTag className="topic-icon" />
          <span>TOPIC:</span>
          <input
            type="text"
            value={practiceTopic}
            onChange={(e) => setPracticeTopic(e.target.value)}
            placeholder="e.g. Product Pitch, Interview, Keynote"
            title="Speech topic is used to cluster takes and measure AI Growth Trends"
          />
        </div>

        <span className="studio-status"><i className={recording || isAnalyzing ? "is-pulsing" : ""} /> {status}</span>
        <button className="dots" aria-label="More options"><FiMoreHorizontal /></button>
      </div>
      {room?.topics?.length > 0 && (
        <div className="room-topic-pills">
          <span className="pill-label">ASSIGNED ASL TOPICS:</span>
          {room.topics.map((t, idx) => (
            <button
              key={t}
              type="button"
              className={`topic-pill-btn ${practiceTopic === t ? "is-active" : ""}`}
              onClick={() => setPracticeTopic(t)}
            >
              {idx + 1}. {t}
            </button>
          ))}
        </div>
      )}
      {pinnedGoal && (
        <div className="pinned-goal-banner">
          <span><strong>ACTIVE PRACTICE TARGET:</strong> {pinnedGoal}</span>
          <button type="button" onClick={() => setPinnedGoal("")} aria-label="Dismiss target"><FiX /></button>
        </div>
      )}
      <div className="studio-stage">
        <div className="record-column">
          <div className="record-caption"><span>YOUR TURN</span><span>{room && user.role === "participant" ? `ROOM ${room.code}` : "NO SCRIPT NEEDED"}</span></div>
          <button className={`record-button ${recording && !isPaused ? "is-recording" : ""}`} onClick={recording ? stopRecording : startRecording} aria-label={recording ? "Stop recording" : "Start recording"}><span>{recording ? <FiX /> : <FiMic />}</span><b>{recording ? "STOP" : "SPEAK"}</b></button>
          {recording && <button className="pause-control" onClick={isPaused ? resumeRecording : pauseRecording}>{isPaused ? <FiPlay /> : <FiPause />}{isPaused ? "Resume take" : "Pause take"}<span>{pauseCount} pause{pauseCount === 1 ? "" : "s"}</span></button>}
          <p className="record-instruction">{recording ? (isPaused ? "The take is paused. Resume when the next thought is ready." : "Let the thought arrive. Pause when you need a beat; stop when you are done.") : "Tap once, then let the first sentence be a little messy."}</p>
          <div className="upload-row">
            <button onClick={() => inputRef.current?.click()}><FiUpload /> Bring a recording</button>
            <input
              ref={inputRef}
              type="file"
              accept="audio/*,.webm,.m4a,.mp3,.wav"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  const cleaned = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");
                  if (cleaned) setPracticeTopic(cleaned);
                  analyzeFile(file);
                }
                event.target.value = "";
              }}
            />
            <span>MP3, M4A, WAV, WEBM</span>
          </div>
          {error && <p className="studio-error">{error}</p>}
        </div>
        <div className="signal-column">
          <div className="signal-header">
            <span>
              <span className="amplitude-envelope-badge">AMPLITUDE ENVELOPE</span> / {recording && !isPaused ? "MIC INPUT" : isPaused ? "PAUSED" : isAnalyzing ? "TAKE ANALYSIS" : audioURL ? "READY TO PLAY" : "READY"}
            </span>
            <span>{recording && !isPaused ? "LIVE" : formatDuration(duration || 0)}</span>
          </div>
          <LiveWaveform
            stream={recording && !isPaused ? audioStream : null}
            isAnalyzing={isAnalyzing}
            audioURL={audioURL}
            duration={duration}
            onSeek={(time) => setSeekTime(time)}
          />
          <div className="signal-foot">
            <span>0 dB (PEAK)</span>
            <span>AMPLITUDE ENVELOPE</span>
            <span>-40 dB (QUIET)</span>
          </div>
          <AudioPlayer src={audioURL} externalSeekTime={seekTime} />
        </div>
      </div>
      <div className={`insight-drawer ${hasTake ? "has-results" : ""}`}>
        <div className="transcript-panel"><div className="panel-label"><span>WHAT WE HEARD</span>{hasTake && <strong className="language-label">{language}</strong>}</div>{isAnalyzing ? <div className="analyzing-copy"><span>Listening for the useful bits</span><i /><i /><i /></div> : hasTake ? <p className="transcript-copy">{transcript}</p> : <p className="empty-transcript">Your words will collect here. This is a listening map, not a score — no pressure.</p>}</div>
        <div className="metrics-panel"><ListeningSummary report={report} empty={!hasTake} /><div className="metric-grid"><span><b>{duration ? formatDuration(duration) : "—"}</b><small>TIME</small></span><span><b>{hasTake ? report.words : "—"}</b><small>WORDS</small></span><span><b>{hasTake ? report.wpm || "—" : "—"}</b><small>PACE</small></span><span><b>{hasTake ? pauseCount : "—"}</b><small>PAUSES</small></span></div></div>
        {hasTake && <div className="result-actions"><span><FiCheck /> {room && user.role === "participant" ? `SENT TO ROOM ${room.code}` : "YOUR TAKE IS SAVED TO YOUR HISTORY"}</span><div><button onClick={downloadText}>Transcript <FiDownload /></button><button onClick={downloadReport}>Focused report <FiArrowUpRight /></button></div></div>}
      </div>
    </Reveal>
    {hasTake && <Reveal className="report-focus" delay={0.08}><div><span>YOUR NEXT FOCUS</span><h3>{report.focus.title}</h3><p>{report.focus.detail}</p><b>{report.focus.cue}</b></div><ReportGraph report={report} onSeek={(time) => setSeekTime(time)} /></Reveal>}
    {hasTake && lastSavedSession && (
      <Reveal delay={0.09}>
        <AccentHeatmapPanel
          session={lastSavedSession}
          onSeekWord={(t) => setSeekTime({ time: t, play: true, nonce: Date.now() })}
          onRunDeepScan={async (target, onProgress) => {
            const updated = await runDeepAccentScanForSession(target, onProgress);
            setLastSavedSession(updated);
            refreshRoom();
          }}
          onAccentConfigChange={async (target, cfg) => {
            const updated = await updateSessionAccentScoring(target, cfg);
            if (updated) setLastSavedSession(updated);
            refreshRoom();
          }}
        />
      </Reveal>
    )}
    {soloSessions.length === 0 ? (
      <div className="solo-sample-banner">
        <div>
          <span className="eyebrow"><i /> LOCAL SELF-IMPROVEMENT COACH (100% PRIVATE)</span>
          <p>Record your first take above — or load 2 local sample takes to preview Temporal Flow, Crutch-Word Upgrades, and 60s Drills.</p>
        </div>
        <button type="button" className="tool-action-btn" onClick={loadSoloSampleTakes}>
          <FiActivity /> PREVIEW WITH 2 SAMPLE TAKES
        </button>
      </div>
    ) : (
      <SoloImprovementCoach
        sessions={soloSessions}
        benchmarkId={benchmarkId}
        onToggleBenchmark={handleToggleBenchmark}
        onStartRetry={handleStartRetry}
        onLoadDrill={handleLoadDrill}
      />
    )}
    <div className="coach-quote-wrap"><Reveal className="coach-quote"><span className="quote-index">A SMALL NOTE FOR YOUR NEXT TAKE</span><div><p>{hasTake ? report.focus.detail : "You don’t need to become a different kind of speaker. You only need a room where you can hear yourself."}</p><span>— ORA COACH</span></div></Reveal><Reveal className="take-stack" delay={0.1}><div className="take-card take-back"><span>PAUSE COUNT</span><b>{hasTake ? `${pauseCount} BEAT${pauseCount === 1 ? "" : "S"}` : "MAKE SPACE"}</b><small>Pauses are part of the delivery.</small></div><div className="take-card take-front"><span>YOUR LATEST</span><b>{hasTake ? "NEW VOICE NOTE" : "WAITING FOR YOU"}</b><small>{hasTake ? `${report.words} words / ${formatDuration(duration)}` : "One tap away"}</small><FiPlay /></div></Reveal></div>
    {user.role === "leader" && <RoomInbox room={room} sessions={roomSessions} onSessionUpdated={refreshRoom} />}
  </section>;
}

function PracticeCards() {
  const cards = [
    { index: "03 / A", title: "OPEN WITH A\nPULSE.", text: "Make the first ten seconds feel like a hand on the shoulder, not a slide deck.", tone: "card-blue", symbol: "✦" },
    { index: "03 / B", title: "MAKE SPACE\nFOR THE POINT.", text: "A well-placed pause gives the big sentence somewhere to land.", tone: "card-yellow", symbol: "◒" },
    { index: "03 / C", title: "LEAVE THEM\nWITH A LINE.", text: "End on the detail they’ll replay after you’ve left the room.", tone: "card-red", symbol: "↗" },
  ];
  return (
    <section className="practice-cards">
      <Reveal className="section-number"><span>03</span><span>FIND YOUR RHYTHM</span></Reveal>
      <Reveal className="cards-intro"><h2>SMALL <i>SHIFTS,</i><br />A DIFFERENT <span>ROOM.</span></h2><p>Three reasons to press record today, even if it’s only for sixty seconds.</p></Reveal>
      <div className="cards-grid">
        {cards.map((card, index) => (
          <Reveal className="practice-card-wrap" delay={index * 0.08} key={card.index}>
            <motion.article className={`practice-card ${card.tone}`} whileHover={{ y: -12, rotate: index === 1 ? 0 : index === 0 ? -1 : 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
              <div><span>{card.index}</span><b>{card.symbol}</b></div>
              <h3>{card.title.split("\n").map((line) => <span key={line}>{line}</span>)}</h3>
              <p>{card.text}</p>
              <button onClick={() => jumpTo("studio")} aria-label={`Practice: ${card.title.replace("\n", " ")}`}><FiArrowUpRight /></button>
            </motion.article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function HistoryArchive({ user, onRetryWithCue }) {
  const [sessions, setSessions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeGroupFilter, setActiveGroupFilter] = useState("all");
  const [copiedId, setCopiedId] = useState(null);

  const [viewMode, setViewMode] = useState("history"); // 'history' or 'trends'

  const refresh = useCallback(async () => {
    const list = await getStudentSessionsWithFeedback(user);
    setSessions(list);
  }, [user]);

  useEffect(() => {
    refresh();
    return subscribeToStore(refresh);
  }, [refresh]);

  const remove = async (event, session) => {
    event.stopPropagation();
    if (!window.confirm("Delete this take, its transcript, report, graph, and saved audio?")) return;
    await deleteSession(session.id, session);
    await deleteAudioBlob(session.audioKey).catch(() => undefined);
    if (selectedId === session.id) setSelectedId(null);
    refresh();
  };

  const copyTranscript = (event, text, id) => {
    event.stopPropagation();
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const getGroupKey = (isoString) => {
    const date = new Date(isoString);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return "today";
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return "yesterday";
    return "earlier";
  };

  const gradedCount = sessions.filter((s) => Boolean(s.teacherGrade || s.teacherRemark)).length;

  const filteredSessions = sessions.filter((session) => {
    const groupKey = getGroupKey(session.createdAt);
    if (activeGroupFilter === "graded" && !session.teacherGrade && !session.teacherRemark) return false;
    if (activeGroupFilter !== "all" && activeGroupFilter !== "graded" && groupKey !== activeGroupFilter) return false;
    if (!searchQuery.trim()) return true;

    const q = searchQuery.toLowerCase();
    const title = (session.report?.focus?.title || "").toLowerCase();
    const transcript = (session.transcript || "").toLowerCase();
    const cue = (session.report?.focus?.cue || "").toLowerCase();
    const remark = (session.teacherRemark || "").toLowerCase();
    const language = (session.language || "").toLowerCase();

    return title.includes(q) || transcript.includes(q) || cue.includes(q) || remark.includes(q) || language.includes(q);
  });

  const groups = {
    today: filteredSessions.filter((s) => getGroupKey(s.createdAt) === "today"),
    yesterday: filteredSessions.filter((s) => getGroupKey(s.createdAt) === "yesterday"),
    earlier: filteredSessions.filter((s) => getGroupKey(s.createdAt) === "earlier"),
  };

  const groupLabels = {
    today: "TODAY",
    yesterday: "YESTERDAY",
    earlier: "EARLIER TAKES",
  };

  return (
    <div className="history-shell">
      {/* Header */}
      <div className="history-header">
        <div>
          <span className="eyebrow"><i /> {user.name.toUpperCase()}’S VOICE ARCHIVE</span>
          <h3>YOUR TAKES,<br /><i>HELD HERE.</i></h3>
        </div>
        <p>Every completed take stays with its audio, transcript, focus note, and amplitude envelope signal map. Private to this browser context.</p>
      </div>

      {/* Toolbar / Search & Filter */}
      {sessions.length > 0 && (
        <div className="history-toolbar">
          {viewMode === "history" && (
            <div className="history-search-wrap">
              <FiSearch className="search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voice notes, cues, or transcripts..."
                aria-label="Search history notes"
              />
              {searchQuery && (
                <button className="clear-search-btn" onClick={() => setSearchQuery("")} aria-label="Clear search">
                  <FiX />
                </button>
              )}
            </div>
          )}

          <div className="history-filter-pills" style={{ marginLeft: viewMode === "trends" ? "auto" : 0 }}>
            <button
              className={`filter-pill ${viewMode === "history" ? "is-active" : ""}`}
              onClick={() => setViewMode("history")}
            >
              <FiMenu style={{ marginRight: 4 }} /> LIST VIEW
            </button>
            <button
              className={`filter-pill ${viewMode === "trends" ? "is-active" : ""}`}
              onClick={() => setViewMode("trends")}
            >
              <FiBarChart2 style={{ marginRight: 4 }} /> AI TRENDS
            </button>
            
            {viewMode === "history" && (
              <div style={{ width: '1px', height: '20px', background: 'var(--line)', margin: '0 8px' }} />
            )}
            
            {viewMode === "history" && (
              <>
                <button
                  className={`filter-pill ${activeGroupFilter === "all" ? "is-active" : ""}`}
                  onClick={() => setActiveGroupFilter("all")}
                >
                  ALL TAKES <small>({sessions.length})</small>
                </button>
                {gradedCount > 0 && (
                  <button
                    className={`filter-pill is-graded-filter ${activeGroupFilter === "graded" ? "is-active" : ""}`}
                    onClick={() => setActiveGroupFilter("graded")}
                  >
                    <FiCheckCircle /> TEACHER GRADED <small>({gradedCount})</small>
                  </button>
                )}
                <button
                  className={`filter-pill ${activeGroupFilter === "today" ? "is-active" : ""}`}
                  onClick={() => setActiveGroupFilter("today")}
                >
                  TODAY
                </button>
                <button
                  className={`filter-pill ${activeGroupFilter === "yesterday" ? "is-active" : ""}`}
                  onClick={() => setActiveGroupFilter("yesterday")}
                >
                  YESTERDAY
                </button>
                <button
                  className={`filter-pill ${activeGroupFilter === "earlier" ? "is-active" : ""}`}
                  onClick={() => setActiveGroupFilter("earlier")}
                >
                  EARLIER
                </button>
              </>
            )}
          </div>

          <div className="history-count-badge">
            <span>SHOWING {filteredSessions.length} OF {sessions.length} TAKES</span>
          </div>
        </div>
      )}

      {/* Empty State */}
      {sessions.length === 0 ? (
        <div className="history-empty">
          <FiClock className="empty-icon" />
          <span>NO SAVED TAKES YET</span>
          <p>Complete a recording or upload an audio file in the practice studio to store your first voice map.</p>
          <button onClick={() => jumpTo("studio")}>Make your first take <FiArrowUpRight /></button>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="history-empty filter-empty">
          <FiSearch className="empty-icon" />
          <span>NO MATCHING TAKES FOUND</span>
          <p>No voice notes match your current search or filter query.</p>
          <button onClick={() => { setSearchQuery(""); setActiveGroupFilter("all"); }}>
            Clear search filters <FiX />
          </button>
        </div>
      ) : viewMode === "trends" ? (
        <TrendsPanel sessions={sessions} />
      ) : (
        /* History Groups */
        <div className="history-groups-list">
          {Object.keys(groups).map((groupKey) => {
            const items = groups[groupKey];
            if (items.length === 0) return null;

            return (
              <div key={groupKey} className="history-group">
                <div className="history-group-header">
                  <span><i /> {groupLabels[groupKey]}</span>
                  <small>{items.length} take{items.length === 1 ? "" : "s"}</small>
                </div>

                <div className="history-items-grid">
                  {items.map((session, index) => {
                    const report = session.report || buildReport(session);
                    const isSelected = selectedId === session.id;
                    const effectiveEval = getEffectiveEvaluation(session);
                    const evalData = effectiveEval || report.evaluation || {
                      total: 40,
                      pronunciation: 8,
                      vocabulary: 8,
                      grammar: 8,
                      fluency: 8,
                      coherence: 8,
                      max: 50,
                    };
                    const totalScore = evalData.total || 40;
                    const tierClass = totalScore >= 43 ? "is-mastery" : totalScore >= 35 ? "is-proficient" : "is-developing";
                    const tierLabel = totalScore >= 43 ? "EXCELLENT" : totalScore >= 35 ? "STRONG" : "DEVELOPING";
                    const isTeacherGraded = Boolean(session.teacherGrade || session.teacherRemark);

                    return (
                      <article
                        key={session.id}
                        className={`history-card ${isSelected ? "is-open" : ""} ${isTeacherGraded ? "has-teacher-feedback" : ""}`}
                      >
                        {/* Card Header Bar */}
                        <div
                          className="history-card-summary"
                          onClick={() => setSelectedId(isSelected ? null : session.id)}
                          role="button"
                          tabIndex={0}
                          aria-expanded={isSelected}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSelectedId(isSelected ? null : session.id); }}
                        >
                          <div className="card-left-info">
                            <div className="card-top-row">
                              <span className="card-index">TAKE #{String(index + 1).padStart(2, "0")}</span>
                              <span className="card-date"><FiCalendar /> {formatRelativeDate(session.createdAt)}</span>
                              {session.language && <span className="card-lang">{session.language}</span>}
                              {isTeacherGraded && (
                                <span className="card-teacher-graded-pill">
                                  <FiCheckCircle /> TEACHER GRADED
                                </span>
                              )}
                              
                              {/* 50-Mark Standard Score Pill in Header */}
                              <span className={`card-score-pill ${tierClass}`}>
                                <FiAward /> {totalScore}/50 MARKS • {tierLabel}
                              </span>
                            </div>

                            <div className="card-main-content">
                              <div className="card-headline-row">
                                <h4 className="card-title">{report.focus.title}</h4>

                                {/* 5-Pillar Score Visual Gauge */}
                                <div className="card-score-gauge" title={`Speaking Skills: ${totalScore}/50 (Pronunciation ${evalData.pronunciation}, Vocabulary ${evalData.vocabulary}, Grammar ${evalData.grammar}, Fluency ${evalData.fluency}, Coherence ${evalData.coherence})`}>
                                  <div className="gauge-score-number">
                                    <strong>{totalScore}</strong>
                                    <small>/50</small>
                                  </div>
                                  <div className="gauge-bars-cluster">
                                    <div className="gauge-col" title={`Pronunciation: ${evalData.pronunciation}/10`}>
                                      <div className="gauge-bar-track">
                                        <div className="gauge-bar-fill" style={{ height: `${evalData.pronunciation * 10}%` }} />
                                      </div>
                                      <span>P</span>
                                    </div>
                                    <div className="gauge-col" title={`Vocabulary: ${evalData.vocabulary}/10`}>
                                      <div className="gauge-bar-track">
                                        <div className="gauge-bar-fill" style={{ height: `${evalData.vocabulary * 10}%` }} />
                                      </div>
                                      <span>V</span>
                                    </div>
                                    <div className="gauge-col" title={`Grammar: ${evalData.grammar}/10`}>
                                      <div className="gauge-bar-track">
                                        <div className="gauge-bar-fill" style={{ height: `${evalData.grammar * 10}%` }} />
                                      </div>
                                      <span>G</span>
                                    </div>
                                    <div className="gauge-col" title={`Fluency: ${evalData.fluency}/10`}>
                                      <div className="gauge-bar-track">
                                        <div className="gauge-bar-fill" style={{ height: `${evalData.fluency * 10}%` }} />
                                      </div>
                                      <span>F</span>
                                    </div>
                                    <div className="gauge-col" title={`Coherence: ${evalData.coherence}/10`}>
                                      <div className="gauge-bar-track">
                                        <div className="gauge-bar-fill" style={{ height: `${evalData.coherence * 10}%` }} />
                                      </div>
                                      <span>C</span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <p className="card-cue">
                                <span>NEXT CUE:</span> {report.focus.cue}
                              </p>
                              {session.teacherRemark && (
                                <p className="card-teacher-remark-preview">
                                  <span>TEACHER REMARK:</span> {session.teacherRemark}
                                </p>
                              )}
                            </div>

                            <div className="card-metrics-row">
                              <span className="metric-tag score-pill-tag">
                                <FiAward /> {totalScore}/50 SCORE
                              </span>
                              <span className="metric-tag">
                                <FiClock /> {formatDuration(session.duration)}
                              </span>
                              <span className="metric-tag">
                                {report.words} WORDS
                              </span>
                              {report.wpm > 0 && (
                                <span className="metric-tag">
                                  {report.wpm} WPM
                                </span>
                              )}
                              {report.pauseCount > 0 && (
                                <span className="metric-tag">
                                  {report.pauseCount} PAUSES
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="card-right-controls">
                            <button
                              className="card-action-btn copy-btn"
                              onClick={(e) => copyTranscript(e, session.transcript, session.id)}
                              title="Copy transcript"
                            >
                              {copiedId === session.id ? <><FiCheck /> COPIED</> : <><FiCopy /> COPY</>}
                            </button>
                            <button
                              className="card-action-btn delete-btn"
                              onClick={(e) => remove(e, session)}
                              title="Delete take"
                              aria-label="Delete take"
                            >
                              <FiTrash2 />
                            </button>
                            <div className="card-toggle-icon">
                              {isSelected ? <FiChevronUp /> : <FiChevronDown />}
                            </div>
                          </div>
                        </div>

                        {/* Expanded Detail View */}
                        <AnimatePresence>
                          {isSelected && (
                            <motion.div
                              className="history-expanded-content"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                            >
                              <SessionDetail
                                session={session}
                                onSessionUpdated={refresh}
                                onRetryWithCue={onRetryWithCue}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Archive({ user, onRetryWithCue }) {
  return <section className="archive-section" id="archive">
    <div className="archive">
      <div className="archive-visual"><div className="sun-disc" /><div className="archive-wave">ORA<br />ORA<br />ORA</div><span>MAKE YOURSELF<br />HEARD</span></div>
      <div className="archive-copy"><Reveal><span className="eyebrow"><i /> KEEP A TRACE</span></Reveal><Reveal delay={0.07}><h2>A VOICE<br />YOU <i>RECOGNIZE.</i></h2></Reveal><Reveal delay={0.13}><p>The point isn’t to manufacture confidence. It’s to keep returning to the sound of yourself when you mean what you say.</p><button className="text-link" onClick={() => jumpTo("studio")}>Begin a new take <FiArrowUpRight /></button></Reveal></div>
    </div>
    <HistoryArchive user={user} onRetryWithCue={onRetryWithCue} />
  </section>;
}

function LoginScreen({ onLogin }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("participant");
  const [error, setError] = useState("");

  const submit = (event) => {
    event.preventDefault();
    if (name.trim().length < 2) { setError("Add the name you want attached to your voice notes."); return; }
    onLogin(createUser({ name, role }));
  };

  return <main className="login-screen">
    <div className="login-art"><div className="login-art-grid" /><div className="login-disc" /><div className="login-rings" /><div className="login-art-meta"><span><i /> PERSONAL SPEAKING INTELLIGENCE</span><span>EST. 2024 — EVERYWHERE</span></div><div className="login-art-copy"><p>NO PERFORMANCE.<br />JUST <em>YOUR</em><br />VOICE.</p><small>LISTEN CLOSER / SPEAK FREELY</small></div><div className="login-art-orbit"><TinyMark /></div><span className="login-art-index">( 01 — 01 )</span></div>
    <section className="login-panel"><button className="login-brand" onClick={() => window.location.reload()}><TinyMark /> ORA</button><div className="login-copy"><span className="eyebrow"><i /> BEGIN YOUR PRACTICE</span><h1>COME IN<br /><i>AS YOU ARE.</i></h1><p>A private space to hear how your speech moves — with no score attached.</p></div><form onSubmit={submit}><label>What should we call you?<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name for your voice notes" autoComplete="name" /></label><fieldset><legend>How are you practicing today?</legend><button type="button" className={role === "participant" ? "is-selected" : ""} onClick={() => setRole("participant")}><FiMic /><span><b>Speaker</b><small>Practice privately or send a completed take to a room.</small></span><FiCheck /></button><button type="button" className={role === "leader" ? "is-selected" : ""} onClick={() => setRole("leader")}><FiUsers /><span><b>Leader</b><small>Open a room and receive your speakers’ takes.</small></span><FiCheck /></button><button type="button" className={role === "analyst" ? "is-selected" : ""} onClick={() => setRole("analyst")}><FiBarChart2 /><span><b>Speak Analyst</b><small>Upload folders of audio to analyze historical growth trends.</small></span><FiCheck /></button></fieldset>{error && <p className="login-error">{error}</p>}<button className="login-submit" type="submit">Enter ORA <FiArrowUpRight /></button></form><small className="login-note">Your speech map and history stay in this browser, separated by name.</small></section>
  </main>;
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-call"><span>READY WHEN</span><strong>YOUR VOICE IS.</strong><button onClick={() => jumpTo("studio")}><FiArrowDownLeft /></button></div>
      <div className="footer-bottom"><span>© ORA 2024 — SPEAK FREELY</span><div><a href="#top">INSTAGRAM</a><a href="#top">PRIVACY</a><a href="#top">TERMS</a></div><TinyMark /></div>
    </footer>
  );
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: "2rem", fontFamily: "monospace", maxWidth: 680, margin: "4rem auto", border: "2px solid #100f0d", background: "#f4f1ea", color: "#100f0d" }}>
          <h2 style={{ marginTop: 0 }}>ORA encountered a rendering error</h2>
          <p>{this.state.error?.message || String(this.state.error)}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset?.();
            }}
            style={{ padding: "0.6rem 1rem", border: "2px solid #100f0d", background: "#c9ff2f", fontWeight: 700, cursor: "pointer" }}
          >
            Reset Session &amp; Return
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [user, setUser] = useState(() => getActiveUser());
  const goStudio = () => { setMenuOpen(false); jumpTo(user?.role === "analyst" ? "analyst-suite" : "studio"); };
  const login = (nextUser) => { saveActiveUser(nextUser); setUser(nextUser); };
  const updateUser = (nextUser) => { saveActiveUser(nextUser); setUser(nextUser); };
  const logout = () => { clearActiveUser(); setMenuOpen(false); setStorageOpen(false); setUser(null); };
  const handleRetryWithCue = useCallback((topic, cue) => {
    setRetryRequest({ topic, cue, nonce: Date.now() });
  }, []);

  if (!user) return <LoginScreen onLogin={login} />;

  return (
    <AppErrorBoundary onReset={logout}>
      <div className="app-shell">
        <Header
          open={menuOpen}
          onToggle={() => setMenuOpen((value) => !value)}
          onStudio={goStudio}
          user={user}
          onLogout={logout}
          onOpenStorage={() => setStorageOpen(true)}
        />
        <main>
          <Hero onStudio={goStudio} />
          <Ticker />
          <Manifesto />
          
          {user.role === "analyst" ? (
            <Suspense fallback={<div className="analyst-lazy-loader">LOADING TEACHER ANALYST SUITE...</div>}>
              <AnalystDashboard user={user} />
            </Suspense>
          ) : (
            <>
              <Studio user={user} onUserChange={updateUser} retryRequest={retryRequest} />
              <PracticeCards />
            </>
          )}
          
          <Archive user={user} onRetryWithCue={user.role !== "analyst" ? handleRetryWithCue : null} />
        </main>
        <Footer />
        <OfflineStorageDrawer open={storageOpen} onClose={() => setStorageOpen(false)} />
      </div>
    </AppErrorBoundary>
  );
}

export default App;
