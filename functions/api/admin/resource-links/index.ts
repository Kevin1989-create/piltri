import { isAdmin, json, serviceClient, unauthorized, type Handler } from "../../../../lib/cloudflare/functions";
import { isValidCategory, isValidUrl } from "../../../../lib/resourceLinkRules";
import { RESOURCE_LINK_CATEGORIES } from "../../../../lib/types";

/**
 * Admin CRUD for country_resource_links (see lib/supabase/schema.sql) -
 * backs the "Manage Resources" section of /admin. A small list by design
 * (a handful of links per country), so a plain list-and-form is enough.
 */

/** GET /api/admin/resource-links?countryCode=GB - every link for a country. */
export const onRequestGet: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const countryCode = new URL(request.url).searchParams.get("countryCode")?.trim();
  if (!countryCode) return json({ error: "Missing required param: countryCode" }, 400);
  const { data, error } = await serviceClient(env)
    .from("country_resource_links")
    .select("id, category, title, url, created_at")
    .eq("country_code", countryCode.toUpperCase())
    .order("category")
    .order("created_at", { ascending: true });
  if (error) return json({ error: error.message }, 500);
  return json({ links: data ?? [] });
};

/** POST /api/admin/resource-links - body: { countryCode, category, title, url }. */
export const onRequestPost: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const countryCode = typeof body?.countryCode === "string" ? body.countryCode.trim().toUpperCase() : "";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const category = body?.category;
  if (countryCode.length !== 2) return json({ error: "countryCode must be a 2-letter ISO code" }, 400);
  if (!isValidCategory(category)) return json({ error: `category must be one of: ${RESOURCE_LINK_CATEGORIES.join(", ")}` }, 400);
  if (!title) return json({ error: "title is required" }, 400);
  if (!isValidUrl(url)) return json({ error: "url must be a valid http(s) URL" }, 400);
  const { data, error } = await serviceClient(env)
    .from("country_resource_links")
    .insert({ country_code: countryCode, category, title, url })
    .select("id, category, title, url")
    .single();
  if (error) return json({ error: error.message }, 500);
  return json({ link: data });
};

/** DELETE /api/admin/resource-links?id=<uuid> */
export const onRequestDelete: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return json({ error: "Missing required param: id" }, 400);
  const { error } = await serviceClient(env).from("country_resource_links").delete().eq("id", id);
  if (error) return json({ error: error.message }, 500);
  return json({ deleted: true });
};
