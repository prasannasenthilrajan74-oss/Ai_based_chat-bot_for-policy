import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Sidebar } from "../components/Sidebar";
import { ChatBubble } from "../components/ChatBubble";
import { useChat } from "../hooks/useChat";
import type { AuthUser } from "../hooks/useAuth";

interface Props {
  user: AuthUser;
  onLogout: () => void;
}

const SUGGESTIONS = [
  "What is the leave policy for employees?",
  "How do I apply for medical reimbursement?",
  "What are the working hours and flexi-time rules?",
  "Explain the performance review process",
];

export function ChatPage({ user, onLogout }: Props) {
  const navigate = useNavigate();
  const {
    sessions, activeSessionId, messages, isStreaming,
    loadSessions, loadSession, newChat, removeSession, sendMessage, stopStreaming,
  } = useChat();

  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = textareaRef.current.scrollHeight + "px";
    }
  }, [input]);

  const handleSend = (text?: string) => {
    const msg = (text || input).trim();
    if (!msg || isStreaming) return;
    sendMessage(msg);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <div className="app-layout">
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        user={user}
        onNewChat={newChat}
        onSelectSession={loadSession}
        onDeleteSession={removeSession}
        onLogout={onLogout}
        onAdminPanel={user.role === "admin" ? () => navigate("/admin") : undefined}
      />

      <div className="chat-main">
        {/* Header */}
        <div className="chat-header">
          <div>
            <div className="chat-header-title">
              {activeSession ? activeSession.title : "Policy Assistant"}
            </div>
            <div className="chat-header-meta">
              Ask anything about company policies — your questions are private
            </div>
          </div>
          <div className="status-dot">AI Ready</div>
        </div>

        {/* Messages */}
        <div className="messages-container" id="chat-messages">
          {messages.length === 0 ? (
            <div className="welcome-screen">
              <div className="welcome-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7H3a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 10 4a2 2 0 0 1 2-2z"/>
                  <path d="M7 14v6M17 14v6M3 21h18"/>
                  <circle cx="7.5" cy="11.5" r=".5" fill="currentColor"/>
                  <circle cx="16.5" cy="11.5" r=".5" fill="currentColor"/>
                </svg>
              </div>
              <h1 className="welcome-title">Hello, {user.full_name.split(" ")[0]} 👋</h1>
              <p className="welcome-subtitle">
                I'm your AI policy assistant. Ask me anything about company policies,
                HR procedures, benefits, or workplace guidelines.
              </p>
              <div className="suggestion-chips">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    className="suggestion-chip"
                    onClick={() => handleSend(s)}
                    id={`suggestion-${s.slice(0, 20).replace(/\s/g, "-")}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => <ChatBubble key={msg.id} message={msg} />)
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="chat-input-area">
          <div className="chat-input-wrapper">
            <textarea
              ref={textareaRef}
              className="chat-input"
              placeholder="Ask about leave policies, benefits, procedures..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              id="chat-input"
              disabled={isStreaming}
            />

            {isStreaming ? (
              <button
                className="send-btn"
                onClick={stopStreaming}
                id="btn-stop"
                style={{ background: "var(--danger)" }}
                title="Stop generating"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: 16, height: 16 }}>
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              </button>
            ) : (
              <button
                className="send-btn"
                onClick={() => handleSend()}
                disabled={!input.trim()}
                id="btn-send"
                title="Send message"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                  <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" />
                </svg>
              </button>
            )}
          </div>
          <div className="input-hint">
            Press Enter to send · Shift+Enter for new line · Answers are based on company policies only
          </div>
        </div>
      </div>
    </div>
  );
}
