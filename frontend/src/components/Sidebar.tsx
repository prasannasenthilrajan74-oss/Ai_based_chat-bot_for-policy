import type { ChatSession } from "../api/client";
import type { AuthUser } from "../hooks/useAuth";

interface Props {
  sessions: ChatSession[];
  activeSessionId: string | null;
  user: AuthUser;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onLogout: () => void;
  onAdminPanel?: () => void;
}

export function Sidebar({
  sessions, activeSessionId, user,
  onNewChat, onSelectSession, onDeleteSession,
  onLogout, onAdminPanel,
}: Props) {
  const initials = user.full_name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="sidebar">
      {/* Header */}
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7H3a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 10 4a2 2 0 0 1 2-2z"/>
            <path d="M7 14v6M17 14v6M3 21h18"/>
            <circle cx="7.5" cy="11.5" r=".5" fill="currentColor"/>
            <circle cx="16.5" cy="11.5" r=".5" fill="currentColor"/>
          </svg>
        </div>
        <div className="sidebar-brand">
          Policy Assistant
          <span>AI-Powered • Internal Use Only</span>
        </div>
      </div>

      {/* New Chat */}
      <button className="sidebar-new-chat" onClick={onNewChat} id="btn-new-chat">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
          <path d="M12 5v14M5 12h14" />
        </svg>
        New Conversation
      </button>

      {/* Sessions List */}
      <div className="sidebar-sessions">
        {sessions.length === 0 ? (
          <div style={{ padding: "24px 12px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.8rem" }}>
            No conversations yet.<br />Ask your first question!
          </div>
        ) : (
          <>
            <div className="session-group-label">Recent</div>
            {sessions.map((session) => (
              <div
                key={session.id}
                className={`session-item ${activeSessionId === session.id ? "active" : ""}`}
                onClick={() => onSelectSession(session.id)}
              >
                <div className="session-title">{session.title}</div>
                <button
                  className="session-delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSession(session.id);
                  }}
                  title="Delete conversation"
                  id={`btn-delete-session-${session.id}`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 14, height: 14 }}>
                    <path d="M18 6L6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="sidebar-footer">
        {user.role === "admin" && onAdminPanel && (
          <button
            onClick={onAdminPanel}
            style={{
              width: "100%",
              marginBottom: "8px",
              padding: "8px 12px",
              background: "var(--warning-soft)",
              border: "1px solid rgba(245,158,11,0.2)",
              borderRadius: "var(--radius-md)",
              color: "var(--warning)",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontFamily: "var(--font-sans)",
            }}
            id="btn-admin-panel"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 14, height: 14 }}>
              <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
            Admin Panel
          </button>
        )}

        <div className="user-card">
          <div className="user-avatar">{initials}</div>
          <div className="user-info">
            <div className="user-name">{user.full_name}</div>
            <div className="user-role">{user.role}</div>
          </div>
          <button className="logout-btn" onClick={onLogout} title="Sign out" id="btn-logout">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
