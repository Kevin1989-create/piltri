import { json, serviceClient, type Handler } from "../../lib/cloudflare/functions";

/**
 * POST /api/suggest - a visitor's suggestion for a place (supabase/
 * suggestions.sql): a better photo (a Wikimedia Commons file, checked here:
 * a real photo, 1,000 px+, with its author and free licence) or a
 * correction to a figure. No account; at most DAILY a day per visitor (the
 * anonymous daily code of functions/api/track.ts); a filled-in `website`
 * (a field people never see) is a bot's and is dropped quietly.
 */
const DAILY = 10;
const UA = "Piltri/1.0 (https://www.piltri.me)";
const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);

async function dailyVisitor(ip: string, ua: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}|${ua}|piltri`));
  return [...new Uint8Array(bytes)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** "https://commons.wikimedia.org/wiki/File:X.jpg", an upload.wikimedia.org
 *  address or "File:X.jpg" - the file's name, or null. */
function commonsFile(input: string): string | null {
  let s = input.trim();
  try {
    const u = new URL(s);
    if (u.hostname === "upload.wikimedia.org") {
      const parts = u.pathname.split("/").filter(Boolean);
      // /wikipedia/commons/a/ab/Name.jpg or /wikipedia/commons/thumb/a/ab/Name.jpg/960px-Name.jpg
      const k = parts.indexOf("thumb");
      s = decodeURIComponent(k >= 0 ? parts[k + 3] : parts[parts.length - 1]);
    } else if (/(^|\.)wikimedia\.org$|(^|\.)wikipedia\.org$/.test(u.hostname)) {
      const m = decodeURIComponent(u.pathname + u.hash).match(/File:([^#?]+)/i) ?? decodeURIComponent(u.search).match(/File:([^&#]+)/i);
      if (!m) return null;
      s = m[1];
    } else return null;
  } catch {
    s = s.replace(/^File:/i, "");
  }
  s = s.replace(/^File:/i, "").replace(/ /g, "_");
  return /\.(jpe?g|png|webp)$/i.test(s) ? s : null;
}

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** The file's PhotoTuple (lib/placePhoto.ts), or why it can't be used. */
async function commonsPhoto(name: string): Promise<{ tuple: unknown[] } | { error: string }> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist&titles=${encodeURIComponent(`File:${name}`)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return { error: "Wikimedia Commons didn't answer - try again in a moment." };
  const page = Object.values(((await res.json()) as { query?: { pages?: Record<string, { missing?: string; imageinfo?: Record<string, unknown>[] }> } }).query?.pages ?? {})[0];
  const ii = page?.imageinfo?.[0] as { url?: string; width?: number; height?: number; mime?: string; extmetadata?: Record<string, { value?: string }> } | undefined;
  if (!ii?.url) return { error: "That file isn't on Wikimedia Commons." };
  if (!/^image\/(jpeg|png|webp)$/.test(ii.mime ?? "")) return { error: "Only photos (JPEG, PNG or WebP) can be used." };
  if ((ii.width ?? 0) < 1000) return { error: "That photo is too small - it needs to be at least 1,000 pixels wide." };
  const m = ii.url.match(/\/commons\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+)$/);
  if (!m) return { error: "That file can't be used." };
  const author = stripHtml(ii.extmetadata?.Artist?.value ?? "") || "Unknown author";
  const licence = stripHtml(ii.extmetadata?.LicenseShortName?.value ?? "") || "see Wikimedia Commons";
  return { tuple: [m[1], decodeURIComponent(m[2]), ii.width, ii.height, author.slice(0, 120), licence.slice(0, 60)] };
}

export const onRequestPost: Handler = async ({ request, env }) => {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "Nothing was sent." }, 400);
  if (clip(body.website, 200)) return json({ ok: true });
  const kind = body.kind === "photo" || body.kind === "data" ? body.kind : null;
  const place = clip(body.place, 80);
  if (!kind || !place || !/^[a-z0-9-]+$/.test(place)) return json({ error: "Which place is it for?" }, 400);

  const db = serviceClient(env);
  const visitor = await dailyVisitor(request.headers.get("cf-connecting-ip") ?? "", request.headers.get("user-agent") ?? "");
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from("suggestions").select("id", { count: "exact", head: true }).eq("visitor", visitor).gte("at", since);
  if ((count ?? 0) >= DAILY) return json({ error: "Thank you - that's the most suggestions we take from one person in a day. Try again tomorrow." }, 429);

  const row: Record<string, unknown> = {
    kind,
    place,
    place_name: clip(body.placeName, 120),
    note: clip(body.note, 1000),
    source: clip(body.source, 500),
    name: clip(body.name, 60),
    email: (() => { const e = clip(body.email, 120); return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; })(),
    visitor,
  };
  if (kind === "photo") {
    const file = commonsFile(String(body.photo ?? ""));
    if (!file) return json({ error: "Paste a link to a photo on Wikimedia Commons (a page that starts with commons.wikimedia.org/wiki/File:)." }, 400);
    const found = await commonsPhoto(file);
    if ("error" in found) return json({ error: found.error }, 400);
    row.photo = found.tuple;
  } else {
    row.field = clip(body.field, 80);
    row.current_value = clip(body.current, 200);
    row.proposed = clip(body.proposed, 300);
    if (!row.field || (!row.proposed && !row.note)) return json({ error: "Say what's wrong, or what it should be." }, 400);
  }
  const { error } = await db.from("suggestions").insert(row);
  if (error) return json({ error: /does not exist|schema cache/i.test(error.message) ? "Suggestions aren't switched on yet." : "It couldn't be sent - try again in a moment." }, 500);
  return json({ ok: true });
};
