import { useState, useEffect, useCallback, useRef } from "react";
import type { DragEvent, ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  getPolicyVersions, uploadPolicyVersion, startIngestion,
  activateVersion, purgeVersion, getVersionStatus,
  listUsers, createUser,
  type PolicyVersion,
} from "../api/client";
import type { AuthUser } from "../hooks/useAuth";

interface Props { user: AuthUser; onLogout: () => void; }

type Toast = { id: number; type: "success" | "error" | "info"; message: string };
type Tab = "versions" | "users";

export function AdminPage({ user, onLogout }: Props) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("versions");
  const [versions, setVersions] = useState<PolicyVersion[]>([]);
  const [users, setUsers] = useState<{ id: string; email: string; full_name: string; role: string }[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  // Upload form
  const [versionName, setVersionName] = useState("");
  const [versionYear, setVersionYear] = useState(new Date().getFullYear());
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Confirm purge modal
  const [purgeTarget, setPurgeTarget] = useState<PolicyVersion | null>(null);

  // New user form
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState<"employee" | "admin">("employee");
  const [creatingUser, setCreatingUser] = useState(false);

  // Poll ingesting versions
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const toast = useCallback((type: Toast["type"], message: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  const loadVersions = useCallback(async () => {
    try {
      const v = await getPolicyVersions();
      setVersions(v);
    } catch (err: unknown) {
      toast("error", err instanceof Error ? err.message : "Failed to load versions");
    }
  }, [toast]);

  const loadUsers = useCallback(async () => {
    try { setUsers(await listUsers()); } catch {}
  }, []);

  useEffect(() => { loadVersions(); loadUsers(); }, [loadVersions, loadUsers]);

  // Poll ingesting versions
  useEffect(() => {
    const ingesting = versions.filter((v) => v.status === "ingesting");
    if (ingesting.length === 0) {
      if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; }
      return;
    }
    if (pollingRef.current) return;
    pollingRef.current = setInterval(async () => {
      for (const v of ingesting) {
        try {
          const status = await getVersionStatus(v.id);
          setVersions((prev) =>
            prev.map((pv) =>
              pv.id === v.id
                ? { ...pv, status: status.status, ingestion_progress: status.progress, total_chunks: status.total_chunks }
                : pv
            )
          );
          if (status.status !== "ingesting") {
            loadVersions();
          }
        } catch {}
      }
    }, 3000);
    return () => { if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; } };
  }, [versions, loadVersions]);

  // File drag & drop
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith(".pdf"));
    setFiles((prev) => [...prev, ...dropped]);
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) setFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
  };

  const removeFile = (idx: number) => setFiles((prev) => prev.filter((_, i) => i !== idx));

  const handleUpload = async () => {
    if (!versionName || !versionYear || files.length === 0) return;
    setUploading(true);
    try {
      const { version_id } = await uploadPolicyVersion(versionName, versionYear, files);
      toast("success", "PDFs uploaded. Starting ingestion...");
      setVersionName(""); setVersionYear(new Date().getFullYear()); setFiles([]);
      await startIngestion(version_id);
      toast("info", "Ingestion started. This may take a few minutes.");
      loadVersions();
    } catch (err: unknown) {
      toast("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleActivate = async (v: PolicyVersion) => {
    try {
      await activateVersion(v.id);
      toast("success", `"${v.name}" is now the active policy set`);
      loadVersions();
    } catch (err: unknown) {
      toast("error", err instanceof Error ? err.message : "Activation failed");
    }
  };

  const handlePurge = async () => {
    if (!purgeTarget) return;
    try {
      await purgeVersion(purgeTarget.id);
      toast("success", `"${purgeTarget.name}" permanently deleted`);
      setPurgeTarget(null);
      loadVersions();
    } catch (err: unknown) {
      toast("error", err instanceof Error ? err.message : "Purge failed");
    }
  };

  const handleCreateUser = async () => {
    if (!newUserEmail || !newUserName || !newUserPass) return;
    setCreatingUser(true);
    try {
      await createUser(newUserEmail, newUserName, newUserPass, newUserRole);
      toast("success", `User "${newUserName}" created`);
      setNewUserEmail(""); setNewUserName(""); setNewUserPass(""); setNewUserRole("employee");
      loadUsers();
    } catch (err: unknown) {
      toast("error", err instanceof Error ? err.message : "Failed to create user");
    } finally {
      setCreatingUser(false);
    }
  };

  const activeVersion = versions.find((v) => v.status === "active");
  const initials = user.full_name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

  const statusClass: Record<string, string> = {
    active: "status-active", ready: "status-ready", ingesting: "status-ingesting",
    archived: "status-archived", failed: "status-failed",
  };

  return (
    <div className="admin-layout">
      {/* Sidebar */}
      <div className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </div>
          <div className="sidebar-brand">
            Admin Panel
            <span>Policy Management</span>
          </div>
        </div>

        <div className="sidebar-sessions" style={{ padding: "12px" }}>
          {(["versions", "users"] as Tab[]).map((t) => (
            <div
              key={t}
              className={`session-item ${tab === t ? "active" : ""}`}
              onClick={() => setTab(t)}
            >
              <div className="session-title" style={{ fontSize: "0.875rem" }}>
                {t === "versions" ? "📋 Policy Versions" : "👥 Users"}
              </div>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <button
            onClick={() => navigate("/")}
            style={{
              width: "100%", marginBottom: "8px", padding: "8px 12px",
              background: "var(--accent-soft)", border: "1px solid rgba(79,142,247,0.2)",
              borderRadius: "var(--radius-md)", color: "var(--accent-primary)",
              fontSize: "0.8rem", fontWeight: 600, cursor: "pointer",
              display: "flex", alignItems: "center", gap: "6px", fontFamily: "var(--font-sans)",
            }}
          >
            ← Back to Chat
          </button>
          <div className="user-card">
            <div className="user-avatar">{initials}</div>
            <div className="user-info">
              <div className="user-name">{user.full_name}</div>
              <div className="user-role">Administrator</div>
            </div>
            <button className="logout-btn" onClick={onLogout}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="admin-main">
        <div className="admin-topbar">
          <div>
            <div className="admin-topbar-title">
              {tab === "versions" ? "Policy Version Management" : "User Management"}
            </div>
            <div className="admin-topbar-sub">
              {tab === "versions"
                ? "Upload, ingest, activate, and purge policy document versions"
                : "Create and manage employee accounts"}
            </div>
          </div>
          {activeVersion && (
            <div className="status-badge status-active">
              ✓ Active: {activeVersion.name} ({activeVersion.year})
            </div>
          )}
        </div>

        <div className="admin-content">
          {tab === "versions" && (
            <>
              {/* Stats */}
              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 20, height: 20 }}>
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                    </svg>
                  </div>
                  <div className="stat-label">Total Versions</div>
                  <div className="stat-value">{versions.length}</div>
                  <div className="stat-desc">All time policy packs</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon" style={{ color: "var(--success)" }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 20, height: 20 }}>
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  </div>
                  <div className="stat-label">Active Version</div>
                  <div className="stat-value" style={{ fontSize: "1rem", marginTop: "4px" }}>
                    {activeVersion ? activeVersion.name : "None"}
                  </div>
                  <div className="stat-desc">
                    {activeVersion ? `${activeVersion.total_chunks} indexed chunks` : "Upload & activate a version"}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon" style={{ color: "var(--info)" }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 20, height: 20 }}>
                      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
                    </svg>
                  </div>
                  <div className="stat-label">Total Documents</div>
                  <div className="stat-value">
                    {versions.reduce((sum, v) => sum + v.file_count, 0)}
                  </div>
                  <div className="stat-desc">PDFs across all versions</div>
                </div>
              </div>

              {/* Upload Form */}
              <h2 className="section-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18 }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                Upload New Policy Version
              </h2>

              <div className="upload-form">
                <div className="form-row">
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Version Name</label>
                    <input
                      className="form-input"
                      placeholder="e.g. 2025 Policy Pack"
                      value={versionName}
                      onChange={(e) => setVersionName(e.target.value)}
                      id="input-version-name"
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Policy Year</label>
                    <input
                      type="number"
                      className="form-input"
                      value={versionYear}
                      onChange={(e) => setVersionYear(Number(e.target.value))}
                      min={2020} max={2100}
                      id="input-version-year"
                    />
                  </div>
                </div>

                <div
                  className={`upload-zone ${dragOver ? "drag-over" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  onClick={() => fileInputRef.current?.click()}
                  id="upload-dropzone"
                >
                  <input type="file" accept=".pdf" multiple ref={fileInputRef} onChange={onFileChange} />
                  <div className="upload-zone-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: 40, height: 40 }}>
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="11" x2="12" y2="17"/><polyline points="9 14 12 11 15 14"/>
                    </svg>
                  </div>
                  <div className="upload-zone-title">Drop PDF files here</div>
                  <div className="upload-zone-sub">or click to browse · Max 50MB per file</div>
                </div>

                {files.length > 0 && (
                  <div className="file-list">
                    {files.map((f, i) => (
                      <div className="file-item" key={i}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 14, height: 14, color: "var(--accent-primary)", flexShrink: 0 }}>
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                        </svg>
                        <span className="file-item-name">{f.name}</span>
                        <span className="file-item-size">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                        <button className="file-remove" onClick={() => removeFile(i)}>✕</button>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ marginTop: "16px" }}>
                  <button
                    className="btn-primary"
                    style={{ width: "auto", padding: "10px 24px" }}
                    onClick={handleUpload}
                    disabled={uploading || !versionName || files.length === 0}
                    id="btn-upload"
                  >
                    {uploading ? "Uploading & Starting Ingestion..." : `Upload ${files.length} PDF${files.length !== 1 ? "s" : ""} & Ingest`}
                  </button>
                </div>
              </div>

              {/* Versions Table */}
              <h2 className="section-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18 }}>
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
                </svg>
                All Policy Versions
              </h2>

              <div className="versions-table">
                <div className="table-header">
                  <span>Name</span>
                  <span>Year</span>
                  <span>Chunks</span>
                  <span>Status</span>
                  <span>Actions</span>
                </div>
                {versions.length === 0 && (
                  <div style={{ padding: "32px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                    No versions uploaded yet. Upload your first policy pack above.
                  </div>
                )}
                {versions.map((v) => (
                  <div className="table-row" key={v.id}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>{v.name}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{v.file_count} file{v.file_count !== 1 ? "s" : ""}</div>
                    </div>
                    <div>{v.year}</div>
                    <div>
                      {v.status === "ingesting" ? (
                        <div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "4px" }}>{v.ingestion_progress}%</div>
                          <div className="progress-bar-track" style={{ width: 80 }}>
                            <div className="progress-bar-fill" style={{ width: `${v.ingestion_progress}%` }} />
                          </div>
                        </div>
                      ) : (
                        v.total_chunks.toLocaleString()
                      )}
                    </div>
                    <div>
                      <span className={`status-badge ${statusClass[v.status] || ""}`}>
                        {v.status}
                      </span>
                    </div>
                    <div className="table-actions">
                      {v.status === "ready" && (
                        <button
                          className="btn-sm btn-success"
                          onClick={() => handleActivate(v)}
                          id={`btn-activate-${v.id}`}
                        >Activate</button>
                      )}
                      {v.status === "archived" && (
                        <button
                          className="btn-sm btn-danger"
                          onClick={() => setPurgeTarget(v)}
                          id={`btn-purge-${v.id}`}
                        >Purge</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "users" && (
            <>
              <h2 className="section-title">Create New User</h2>
              <div className="upload-form">
                <div className="form-row">
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Full Name</label>
                    <input className="form-input" placeholder="Jane Smith" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} id="input-user-name" />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Work Email</label>
                    <input type="email" className="form-input" placeholder="jane@company.com" value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} id="input-user-email" />
                  </div>
                </div>
                <div className="form-row" style={{ marginTop: "12px" }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Password</label>
                    <input type="password" className="form-input" placeholder="Temporary password" value={newUserPass} onChange={(e) => setNewUserPass(e.target.value)} id="input-user-pass" />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Role</label>
                    <select className="form-input" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value as "employee" | "admin")} id="select-user-role">
                      <option value="employee">Employee</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>
                <div style={{ marginTop: "16px" }}>
                  <button
                    className="btn-primary"
                    style={{ width: "auto", padding: "10px 24px" }}
                    onClick={handleCreateUser}
                    disabled={creatingUser || !newUserEmail || !newUserName || !newUserPass}
                    id="btn-create-user"
                  >
                    {creatingUser ? "Creating..." : "Create User Account"}
                  </button>
                </div>
              </div>

              <h2 className="section-title">All Users ({users.length})</h2>
              <div className="versions-table">
                <div className="table-header" style={{ gridTemplateColumns: "2fr 2fr 1fr 1fr" }}>
                  <span>Name</span><span>Email</span><span>Role</span><span>Status</span>
                </div>
                {users.map((u) => (
                  <div className="table-row" key={u.id} style={{ gridTemplateColumns: "2fr 2fr 1fr 1fr" }}>
                    <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>{u.full_name}</div>
                    <div style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>{u.email}</div>
                    <div><span className={`status-badge ${u.role === "admin" ? "status-ingesting" : "status-ready"}`}>{u.role}</span></div>
                    <div><span className="status-badge status-active">Active</span></div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Purge Confirm Modal */}
      {purgeTarget && (
        <div className="modal-overlay" onClick={() => setPurgeTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 24, height: 24 }}>
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                <line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>
              </svg>
            </div>
            <div className="modal-title">Permanently Delete Version</div>
            <div className="modal-desc">
              You are about to permanently delete <strong>"{purgeTarget.name}"</strong>.<br/><br/>
              This will remove all {purgeTarget.total_chunks.toLocaleString()} indexed chunks from the AI's memory
              and delete the PDF files from disk. <strong>This cannot be undone.</strong>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setPurgeTarget(null)}>Cancel</button>
              <button className="btn-danger-lg" onClick={handlePurge} id="btn-confirm-purge">
                Yes, Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          <span>{t.type === "success" ? "✓" : t.type === "error" ? "✕" : "ℹ"}</span>
          {t.message}
        </div>
      ))}
    </div>
  );
}
