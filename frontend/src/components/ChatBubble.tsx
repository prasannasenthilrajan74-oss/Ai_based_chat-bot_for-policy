import { useState } from "react";
import ReactMarkdown from "react-markdown";
import type { Message } from "../hooks/useChat";

interface Props {
  message: Message;
}

export function ChatBubble({ message }: Props) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const initials = message.role === "user" ? "ME" : "AI";

  return (
    <div className={`message-row ${message.role}`}>
      <div className={`message-avatar ${message.role === "assistant" ? "ai" : "user-av"}`}>
        {message.role === "assistant" ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
            <path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7H3a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 10 4a2 2 0 0 1 2-2z"/>
            <path d="M7 14v6M17 14v6M3 21h18"/>
            <circle cx="7.5" cy="11.5" r=".5" fill="currentColor"/>
            <circle cx="16.5" cy="11.5" r=".5" fill="currentColor"/>
          </svg>
        ) : initials}
      </div>

      <div className="message-bubble" style={{ position: "relative" }}>
        {message.streaming && !message.content ? (
          <div className="typing-indicator">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
        ) : message.role === "assistant" ? (
          <>
            <ReactMarkdown>{message.content || ""}</ReactMarkdown>
            {message.content && (
              <button className="message-copy" onClick={handleCopy}>
                {copied ? "✓ Copied" : "Copy"}
              </button>
            )}
            {message.streaming && message.content && (
              <span style={{
                display: "inline-block",
                width: "2px",
                height: "1em",
                background: "var(--accent-primary)",
                marginLeft: "2px",
                verticalAlign: "middle",
                animation: "cursor-blink 0.7s infinite",
              }} />
            )}
          </>
        ) : (
          message.content
        )}
      </div>

      <style>{`
        @keyframes cursor-blink {
          0%, 50% { opacity: 1; }
          51%, 100% { opacity: 0; }
        }
      `}</style>
    </div>
  );
}
