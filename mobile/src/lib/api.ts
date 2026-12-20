import { API_BASE } from "./config";
import { authHeader } from "./session";

/** Called when the server says the session is gone (signed out elsewhere or expired). */
let onAuthLost: (() => void) | null = null;
export function setOnAuthLost(fn: () => void) {
  onAuthLost = fn;
}

/** An abort signal that fires after ms (AbortSignal.timeout isn't in every React Native runtime). */
export function timeoutSignal(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public data: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** JSON request to our API with the session token; throws ApiError on failure. */
export async function api<T>(path: string, body?: unknown, opts: { method?: string; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  const signal = opts.signal ?? timeoutSignal(opts.timeoutMs ?? 30_000);
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? (body === undefined ? "GET" : "POST"),
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...authHeader() },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof data.error === "string" ? data.error : `http_${res.status}`;
    if (res.status === 401 && (code === "auth_required" || code === "sign_in")) onAuthLost?.();
    throw new ApiError(res.status, code, data);
  }
  return data as T;
}
