import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiCheckCircle,
  FiCpu,
  FiDownload,
  FiHardDrive,
  FiRefreshCw,
  FiTrash2,
  FiUpload,
  FiWifi,
  FiWifiOff,
  FiX,
} from "react-icons/fi";
import {
  clearCachedWasmModels,
  downloadOraBackup,
  formatBytes,
  freeLocalAudioSpace,
  getOfflineSystemStats,
  importOraBackup,
} from "../utils/backupStore";

export default function OfflineStorageDrawer({ open, onClose }) {
  const [stats, setStats] = useState(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef(null);

  const loadStats = useCallback(async () => {
    const next = await getOfflineSystemStats();
    setStats(next);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    loadStats();
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, loadStats, onClose]);

  if (!open) return null;

  const handleExport = () => {
    const counts = downloadOraBackup();
    setStatusMsg(`Exported ${counts.sessions} takes, ${counts.rooms} rooms & ${counts.teacherModels} ML model(s) to .ora-backup.json.`);
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = importOraBackup(text);
      setStatusMsg(
        `Imported backup: +${res.addedSessions} new takes, ${res.updatedSessions} graded updates, +${res.addedRooms} rooms.`
      );
      await loadStats();
    } catch (err) {
      setStatusMsg(err?.message || "Could not import backup file.");
    } finally {
      setBusy(false);
    }
  };

  const handleFreeAudio = async () => {
    if (!window.confirm("Remove cached raw audio blobs from IndexedDB? Every transcript, score, heatmap, and pattern ledger will stay intact.")) {
      return;
    }
    setBusy(true);
    try {
      const cleared = await freeLocalAudioSpace();
      setStatusMsg(`Freed local audio space (${cleared} clip${cleared === 1 ? "" : "s"} removed; transcripts & scores preserved).`);
      await loadStats();
    } finally {
      setBusy(false);
    }
  };

  const handleClearWasmCache = async () => {
    if (!window.confirm("Clear cached browser Wasm models & offline app cache? Models will re-download automatically next time you transcribe.")) {
      return;
    }
    setBusy(true);
    try {
      const n = await clearCachedWasmModels();
      setStatusMsg(n > 0 ? `Cleared ${n} browser cache bucket${n === 1 ? "" : "s"}.` : "No cached Wasm model buckets found.");
      await loadStats();
    } finally {
      setBusy(false);
    }
  };

  const usagePct =
    stats && stats.storageQuota > 0
      ? Math.min(100, Math.max(2, Math.round((stats.storageUsage / stats.storageQuota) * 100)))
      : 0;

  return (
    <div
      className="storage-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Offline Engine, Cache & Portable Backup"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="storage-modal-card">
        <div className="storage-modal-head">
          <div>
            <span className="eyebrow"><i /> ZERO-SERVER LOCAL ENGINE &amp; PORTABLE BACKUP</span>
            <h3>OFFLINE CACHE &amp; DATA MANAGER</h3>
          </div>
          <button type="button" className="storage-close-btn" onClick={onClose} aria-label="Close storage manager">
            <FiX />
          </button>
        </div>

        {/* Hardware & PWA Runtime Pills */}
        <div className="storage-status-strip">
          <span className={`storage-pill ${stats?.online ? "is-ok" : "is-warn"}`}>
            {stats?.online ? <FiWifi /> : <FiWifiOff />}
            {stats?.online ? "ONLINE" : "OFFLINE MODE"}
          </span>
          <span className={`storage-pill ${stats?.swReady ? "is-ok" : ""}`}>
            <FiCheckCircle /> {stats?.swReady ? "PWA OFFLINE READY" : "PWA INSTALLABLE"}
          </span>
          <span className={`storage-pill ${stats?.hasWebGPU ? "is-gpu" : ""}`}>
            <FiCpu /> {stats?.hasWebGPU ? "WEBGPU ACCELERATION READY" : "WASM SIMD ENGINE"}
          </span>
        </div>

        {/* Local Storage Breakdown */}
        <div className="storage-stats-grid">
          <div className="storage-stat-box">
            <span>SAVED TAKES</span>
            <strong>{stats?.sessionCount ?? 0}</strong>
            <small>{stats?.gradedCount ?? 0} teacher graded</small>
          </div>
          <div className="storage-stat-box">
            <span>LOCAL AUDIO CLIPS</span>
            <strong>{stats?.audioClipCount ?? 0}</strong>
            <small>{formatBytes(stats?.audioBytes || 0)} in IndexedDB</small>
          </div>
          <div className="storage-stat-box">
            <span>ROOMS &amp; ML MODELS</span>
            <strong>{stats?.roomCount ?? 0} / {stats?.teacherModelCount ?? 0}</strong>
            <small>rooms / calibrated models</small>
          </div>
          <div className="storage-stat-box">
            <span>BROWSER CACHE</span>
            <strong>{formatBytes(stats?.storageUsage || 0)}</strong>
            <small>{stats?.cacheBuckets?.length || 0} cache bucket(s)</small>
          </div>
        </div>

        {stats?.storageQuota > 0 && (
          <div className="storage-meter-wrap">
            <div className="storage-meter-label">
              <span><FiHardDrive /> BROWSER QUOTA USAGE</span>
              <b>{formatBytes(stats.storageUsage)} / {formatBytes(stats.storageQuota)} ({usagePct}%)</b>
            </div>
            <div className="storage-meter-track">
              <div className="storage-meter-fill" style={{ width: `${usagePct}%` }} />
            </div>
          </div>
        )}

        {/* Portable Backup & Restore */}
        <div className="storage-section-box">
          <h4>PORTABLE BACKUP (.ORA-BACKUP.JSON)</h4>
          <p>
            Move your Solo history, Teacher grades, and calibrated Ridge ML weights across laptops or browsers — 100% private with zero cloud storage required.
          </p>
          <div className="storage-action-row">
            <button type="button" className="action-btn is-primary" onClick={handleExport} disabled={busy}>
              <FiDownload /> EXPORT BACKUP JSON
            </button>
            <button
              type="button"
              className="action-btn is-secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <FiUpload /> IMPORT / MERGE BACKUP
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.ora-backup.json,application/json"
              style={{ display: "none" }}
              onChange={handleImportFile}
            />
          </div>
        </div>

        {/* Low-End Phone Storage Reclamation */}
        <div className="storage-section-box">
          <h4>SPACE CLEANUP FOR LOW-END DEVICES</h4>
          <p>
            Free up IndexedDB audio blobs while preserving every transcript, 50-mark score, accent heatmap, and longitudinal habit ledger.
          </p>
          <div className="storage-action-row">
            <button type="button" className="tool-action-btn" onClick={handleFreeAudio} disabled={busy}>
              <FiTrash2 /> FREE AUDIO SPACE (KEEP STATS &amp; TRANSCRIPTS)
            </button>
            <button type="button" className="tool-action-btn is-danger" onClick={handleClearWasmCache} disabled={busy}>
              <FiRefreshCw /> CLEAR CACHED WASM MODELS
            </button>
          </div>
        </div>

        {statusMsg && <div className="storage-toast">{statusMsg}</div>}
      </div>
    </div>
  );
}
