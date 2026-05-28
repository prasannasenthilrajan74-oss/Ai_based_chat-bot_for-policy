import { useState, useCallback, useRef } from "react";
import {
  getSessions,
  getSessionMessages,
  deleteSession,
  streamChat,
  type ChatSession,
  type ChatMessage,
} from "../api/client";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
}

export function useChat() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const s = await getSessions();
      setSessions(s);
    } catch {}
    finally { setIsLoadingSessions(false); }
  }, []);

  const loadSession = useCallback(async (sessionId: string) => {
    setIsLoadingMessages(true);
    setActiveSessionId(sessionId);
    try {
      const msgs: ChatMessage[] = await getSessionMessages(sessionId);
      setMessages(msgs.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
      })));
    } catch {}
    finally { setIsLoadingMessages(false); }
  }, []);

  const newChat = useCallback(() => {
    setActiveSessionId(null);
    setMessages([]);
  }, []);

  const removeSession = useCallback(async (sessionId: string) => {
    await deleteSession(sessionId);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setMessages([]);
    }
  }, [activeSessionId]);

  const sendMessage = useCallback((text: string) => {
    if (!text.trim() || isStreaming) return;

    const userMsgId = `user-${Date.now()}`;
    const aiMsgId = `ai-${Date.now()}`;

    // Optimistically add user message
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text },
      { id: aiMsgId, role: "assistant", content: "", streaming: true },
    ]);

    setIsStreaming(true);

    const controller = streamChat(
      text,
      activeSessionId,
      // onToken
      (token) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId ? { ...m, content: m.content + token } : m
          )
        );
      },
      // onSessionId
      (sessionId) => {
        setActiveSessionId(sessionId);
        // Update sessions list
        setSessions((prev) => {
          const exists = prev.find((s) => s.id === sessionId);
          if (!exists) {
            const newSession: ChatSession = {
              id: sessionId,
              title: text.slice(0, 60),
              created_at: new Date().toISOString(),
            };
            return [newSession, ...prev];
          }
          return prev;
        });
      },
      // onDone
      () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId ? { ...m, streaming: false } : m
          )
        );
        setIsStreaming(false);
      },
      // onError
      (err) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId
              ? { ...m, content: `Error: ${err}`, streaming: false }
              : m
          )
        );
        setIsStreaming(false);
      }
    );

    abortRef.current = controller;
  }, [activeSessionId, isStreaming]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => m.streaming ? { ...m, streaming: false } : m)
    );
  }, []);

  return {
    sessions,
    activeSessionId,
    messages,
    isStreaming,
    isLoadingSessions,
    isLoadingMessages,
    loadSessions,
    loadSession,
    newChat,
    removeSession,
    sendMessage,
    stopStreaming,
  };
}
