// Shared client for the ALKAHTANI OS API.
//
// The browser always calls the API on its own origin under /api/v1. In a server
// build, next.config.mjs rewrites those paths to the real API (API_URL), so the
// API needs no CORS setup. In the GitHub Pages static export there is no API,
// and every call fails with a clear "unreachable" error instead of hanging.

// Operator token is supplied by the operator, never hardcoded. Set
// NEXT_PUBLIC_OPERATOR_TOKEN to the same value as the API's OPERATOR_TOKEN
// before building/starting the web app. NOTE: a NEXT_PUBLIC_ value is
// visible to anyone who can load the web app, so only use this on a
// trusted, operator-only deployment; a public deployment needs real
// per-user session auth instead (follow-up).
const TOKEN = process.env.NEXT_PUBLIC_OPERATOR_TOKEN ?? "";

export type ApiErrorKind = "unreachable" | "unauthorized" | "http" | "unconfigured";

export class ApiError extends Error {
  constructor(public kind: ApiErrorKind, public status: number, message: string) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!TOKEN) {
    throw new ApiError(
      "unconfigured",
      0,
      "NEXT_PUBLIC_OPERATOR_TOKEN is not set; the web client has no operator token to send.",
    );
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers ?? {}) },
    });
  } catch (e) {
    throw new ApiError("unreachable", 0, e instanceof Error ? e.message : "network error");
  }

  const type = res.headers.get("content-type") ?? "";
  if (res.status === 401) throw new ApiError("unauthorized", 401, "The API rejected the operator token.");
  // No proxy target, a static host, or a dead upstream: there is no API here.
  if ([404, 500, 502, 503, 504].includes(res.status) && !type.includes("json")) {
    throw new ApiError("unreachable", res.status, `No API answered (HTTP ${res.status}).`);
  }
  if (!type.includes("json")) throw new ApiError("unreachable", res.status, "The API did not return JSON.");

  const body = await res.json();
  if (!res.ok) {
    const msg = (body && (body.message || body.error)) || `HTTP ${res.status}`;
    throw new ApiError("http", res.status, String(msg));
  }
  return body as T;
}

export function describeError(e: unknown): { title: string; hint: string } {
  if (e instanceof ApiError && e.kind === "unreachable") {
    return {
      title: "The API is not reachable.",
      hint: "Start apps/api on port 8080, or set API_URL for the web app so /api/v1 is forwarded to it. " + e.message,
    };
  }
  if (e instanceof ApiError && e.kind === "unconfigured") {
    return {
      title: "Operator token not configured.",
      hint: "Set NEXT_PUBLIC_OPERATOR_TOKEN (same value as the API OPERATOR_TOKEN) and rebuild/restart the web app. " + e.message,
    };
  }
  if (e instanceof ApiError && e.kind === "unauthorized") {
    return { title: "The API rejected the request.", hint: "Check NEXT_PUBLIC_OPERATOR_TOKEN matches the API OPERATOR_TOKEN (and rotate both if the old default was ever deployed)." };
  }
  return { title: "The request failed.", hint: e instanceof Error ? e.message : String(e) };
}
