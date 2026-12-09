import { serviceClient, type Handler } from "../../lib/cloudflare/functions";

/**
 * POST /api/track { name, path, place?, detail?, referrer? } - one anonymous
 * event for the back office's analytics (supabase/analytics.sql). Nothing
 * identifying is kept: the visitor is a hash of the day, the IP and the
 * browser, so it changes every day; the IP itself is never stored.
 * Always answers 204, so a failure never shows on the site.
 */
const NAMES = new Set(["page_view", "search", "swipe", "save", "sign_in"]);
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|node-fetch/i;
const clip = (v: unknown, n: number) => (typeof v === "string" && v ? v.slice(0, n) : null);
const done = () => new Response(null, { status: 204 });

async function dailyVisitor(ip: string, ua: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}|${ua}|piltri`));
  return [...new Uint8Array(bytes)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function deviceOf(ua: string): string {
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "phone";
  return "desktop";
}

export const onRequestPost: Handler = async ({ request, env }) => {
  try {
    const ua = request.headers.get("user-agent") ?? "";
    if (!ua || BOT.test(ua)) return done();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const name = clip(body?.name, 20);
    if (!name || !NAMES.has(name)) return done();
    let referrer = clip(body?.referrer, 300);
    try {
      referrer = referrer ? new URL(referrer).hostname.replace(/^www\./, "") : null;
    } catch {
      referrer = null;
    }
    if (referrer?.endsWith("piltri.me")) referrer = null;
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    const cf = (request as Request & { cf?: { country?: string } }).cf;
    await serviceClient(env).from("events").insert({
      name,
      path: clip(body?.path, 80),
      place: clip(body?.place, 80),
      detail: clip(body?.detail, 40),
      referrer,
      country: clip(cf?.country, 2),
      device: deviceOf(ua),
      visitor: await dailyVisitor(ip, ua),
    });
  } catch {
    // Analytics must never break anything.
  }
  return done();
};
