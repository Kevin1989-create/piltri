import { isAdmin, json, serviceClient, unauthorized, type Handler } from "../../../lib/cloudflare/functions";

/** GET /api/admin/suggestions?status=pending - the visitors' suggestions,
 *  newest first. POST { id, action: "approve" | "reject", value? } decides
 *  one: approving makes it the place's override (supabase/suggestions.sql),
 *  with `value` as the text shown for a figure if given (the admin's
 *  wording), else the visitor's. */
export const onRequestGet: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const status = new URL(request.url).searchParams.get("status") ?? "pending";
  try {
    const db = serviceClient(env);
    let q = db.from("suggestions").select("*").order("at", { ascending: false }).limit(200);
    if (status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) return json({ error: /does not exist|schema cache/i.test(error.message) ? "setup" : error.message });
    const { count } = await db.from("suggestions").select("id", { count: "exact", head: true }).eq("status", "pending");
    return json({ items: data, pending: count ?? 0 });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) });
  }
};

export const onRequestPost: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const body = (await request.json().catch(() => null)) as { id?: number; action?: string; value?: string } | null;
  if (!body?.id || (body.action !== "approve" && body.action !== "reject")) return json({ error: "Which one, and approve or reject?" }, 400);
  const db = serviceClient(env);
  const { data: s, error } = await db.from("suggestions").select("*").eq("id", body.id).single();
  if (error || !s) return json({ error: "Not found." }, 404);
  if (body.action === "approve") {
    const value = s.kind === "photo" ? s.photo : (typeof body.value === "string" && body.value.trim() ? body.value.trim().slice(0, 300) : s.proposed);
    if (!value) return json({ error: "There's no value to show - type one." }, 400);
    const { error: e2 } = await db
      .from("overrides")
      .upsert({ place: s.place, field: s.kind === "photo" ? "photo" : s.field, value, credit: s.name, suggestion_id: s.id, at: new Date().toISOString() });
    if (e2) return json({ error: e2.message }, 500);
  }
  await db.from("suggestions").update({ status: body.action === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString() }).eq("id", body.id);
  return json({ ok: true });
};
