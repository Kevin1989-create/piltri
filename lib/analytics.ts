/**
 * Anonymous visit counts for the back office (2026-12-09, owner). One small
 * beacon to our own /api/track - no cookies, nothing kept on the device, no
 * third party (functions/api/track.ts, supabase/analytics.sql). Not sent
 * from localhost, or while the admin is browsing (piltri:no-track).
 */
export type EventName = "page_view" | "search" | "swipe" | "save" | "sign_in";

function off(): boolean {
  if (typeof window === "undefined") return true;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return true;
  try {
    return localStorage.getItem("piltri:no-track") === "1";
  } catch {
    return false;
  }
}

export function track(name: EventName, extra: { place?: string | null; detail?: string | null } = {}): void {
  if (off()) return;
  const body = JSON.stringify({
    name,
    path: location.pathname.replace(/\/$/, "") || "/",
    place: extra.place ?? new URLSearchParams(location.search).get("id"),
    detail: extra.detail ?? null,
    referrer: name === "page_view" ? document.referrer || null : null,
  });
  try {
    if (navigator.sendBeacon?.("/api/track", new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through
  }
  void fetch("/api/track", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
}

/** The admin's own visits aren't counted (set from /admin). */
export function setNoTrack(on: boolean): void {
  try {
    if (on) localStorage.setItem("piltri:no-track", "1");
    else localStorage.removeItem("piltri:no-track");
  } catch {
    // private mode
  }
}
