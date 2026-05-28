/**
 * Typed API client for the backend.
 * All requests go through here so auth headers are centrally managed.
 */

const BASE_URL = "/api";

function getToken(): string | null {
  return localStorage.getItem("access_token");
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  };

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    window.location.href = "/login";
    throw new Error("Unauthorized");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Request failed" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ─── Auth ──────────────────────────────────────────────────────────────────

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: { id: string; email: string; full_name: string; role: string };
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  const form = new FormData();
  form.append("username", email);
  form.append("password", password);

  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Login failed" }));
    throw new Error(err.detail || "Login failed");
  }
  return res.json();
}

export function getMe() {
  return request<{ id: string; email: string; full_name: string; role: string }>(
    "GET", "/auth/me"
  );
}

// ─── Chat ──────────────────────────────────────────────────────────────────

export interface ChatSession {
  id: string;
  title: string;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export function getSessions(): Promise<ChatSession[]> {
  return request("GET", "/chat/sessions");
}

export function getSessionMessages(sessionId: string): Promise<ChatMessage[]> {
  return request("GET", `/chat/sessions/${sessionId}/messages`);
}

export function deleteSession(sessionId: string): Promise<void> {
  return request("DELETE", `/chat/sessions/${sessionId}`);
}

export function streamChat(
  message: string,
  sessionId: string | null,
  onToken: (token: string) => void,
  onSessionId: (id: string) => void,
  onDone: () => void,
  onError: (err: string) => void
): AbortController {
  const controller = new AbortController();
  const token = getToken();

  fetch(`${BASE_URL}/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, session_id: sessionId }),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      onError("Failed to connect to AI. Please try again.");
      return;
    }

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        try {
          const data = JSON.parse(line.slice(6));
          if (data.type === "session") onSessionId(data.session_id);
          else if (data.type === "token") onToken(data.content);
          else if (data.type === "done") onDone();
          else if (data.type === "error") onError(data.content);
        } catch {}
      }
    }
    onDone();
  }).catch((err) => {
    if (err.name !== "AbortError") onError(err.message);
  });

  return controller;
}

// ─── Admin ─────────────────────────────────────────────────────────────────

export interface PolicyVersion {
  id: string;
  name: string;
  year: number;
  status: string;
  file_count: number;
  total_chunks: number;
  ingestion_progress: number;
  error_message: string | null;
  created_by: string;
  created_at: string;
  activated_at: string | null;
}

export function getPolicyVersions(): Promise<PolicyVersion[]> {
  return request("GET", "/admin/versions");
}

export function getVersionStatus(id: string) {
  return request<{ status: string; progress: number; total_chunks: number; error: string | null }>(
    "GET", `/admin/versions/${id}/status`
  );
}

export async function uploadPolicyVersion(
  name: string,
  year: number,
  files: File[]
): Promise<{ version_id: string }> {
  const token = getToken();
  const form = new FormData();
  form.append("name", name);
  form.append("year", String(year));
  files.forEach((f) => form.append("files", f));

  const res = await fetch(`${BASE_URL}/admin/versions/upload`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Upload failed" }));
    throw new Error(err.detail || "Upload failed");
  }
  return res.json();
}

export function startIngestion(versionId: string) {
  return request("POST", `/admin/versions/${versionId}/ingest`);
}

export function activateVersion(versionId: string) {
  return request("POST", `/admin/versions/${versionId}/activate`);
}

export function purgeVersion(versionId: string) {
  return request("DELETE", `/admin/versions/${versionId}/purge`);
}

export function createUser(
  email: string,
  full_name: string,
  password: string,
  role: "employee" | "admin"
) {
  return request("POST", "/auth/users", { email, full_name, password, role });
}

export function listUsers() {
  return request<{ id: string; email: string; full_name: string; role: string; is_active: boolean }[]>(
    "GET", "/auth/users"
  );
}
