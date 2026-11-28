import { isAdmin, json, serviceClient, unauthorized, type Handler } from "../../../../lib/cloudflare/functions";
import { isValidCategory, isValidUrl } from "../../../../lib/resourceLinkRules";
import type { ResourceLinkCategory } from "../../../../lib/types";

/**
 * POST /api/admin/resource-links/bulk - body: { links: [{countryCode,
 * category, title, url}, ...] }. Same checks as the single-link route;
 * invalid rows are skipped and reported back rather than failing the batch.
 */
export const onRequestPost: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const body = (await request.json().catch(() => null)) as { links?: unknown } | null;
  const links = Array.isArray(body?.links) ? body.links : null;
  if (!links) return json({ error: "Body must be { links: [...] }" }, 400);
  const rows: { country_code: string; category: ResourceLinkCategory; title: string; url: string }[] = [];
  const rejected: { index: number; reason: string }[] = [];
  links.forEach((raw: unknown, index: number) => {
    const link = raw as Record<string, unknown>;
    const countryCode = typeof link?.countryCode === "string" ? link.countryCode.trim().toUpperCase() : "";
    const title = typeof link?.title === "string" ? link.title.trim() : "";
    const url = typeof link?.url === "string" ? link.url.trim() : "";
    const category = link?.category;
    if (countryCode.length !== 2) return rejected.push({ index, reason: "countryCode must be a 2-letter ISO code" });
    if (!isValidCategory(category)) return rejected.push({ index, reason: "invalid category" });
    if (!title) return rejected.push({ index, reason: "title is required" });
    if (!isValidUrl(url)) return rejected.push({ index, reason: "invalid url" });
    rows.push({ country_code: countryCode, category, title, url });
  });
  if (rows.length === 0) return json({ inserted: 0, rejected }, rejected.length > 0 ? 400 : 200);
  const { data, error } = await serviceClient(env).from("country_resource_links").insert(rows).select("id, category, title, url");
  if (error) return json({ error: error.message, rejected }, 500);
  return json({ inserted: data?.length ?? 0, rejected });
};
