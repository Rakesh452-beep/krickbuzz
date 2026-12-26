const TOKEN_KEY = "krikbuzz_token";
const USER_KEY = "krikbuzz_user";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}
export function getUser(): any | null {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch { return null; }
}
export function setSession(token: string, user: any) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function api(path: string, opts: { method?: string; body?: any; token?: string | null } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = opts.token !== undefined ? opts.token : getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth/")) {
    clearSession();
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function wsUrl(matchId: string, since: number): string {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  // WebSocket must hit the persistent Node server (Next.js rewrites do not proxy WS upgrades).
  const configured = process.env.NEXT_PUBLIC_WS_ORIGIN;
  if (configured) return `${configured.replace(/^http/, "ws")}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const base = isLocal ? `${proto}://${window.location.hostname}:4000` : `${proto}://${window.location.host}`;
  return `${base}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}
