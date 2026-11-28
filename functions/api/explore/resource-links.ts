import { json, serviceClient, type Handler } from "../../../lib/cloudflare/functions";
import { RESOURCE_LINK_CATEGORIES, type ResourceLink, type ResourceLinksByCategory } from "../../../lib/types";

/**
 * GET /api/explore/resource-links?countryCode=<ISO alpha-2> - the
 * country's hand-curated Resources links, grouped by category. Read live
 * from Supabase so an edit in /admin shows up immediately.
 */
export const onRequestGet: Handler = async ({ request, env }) => {
  const countryCode = new URL(request.url).searchParams.get("countryCode")?.trim();
  if (!countryCode) return json({ error: "Missing required param: countryCode" }, 400);
  const links: ResourceLinksByCategory = { home: [], immigration: [], health: [], jobs: [] };
  try {
    const { data, error } = await serviceClient(env)
      .from("country_resource_links")
      .select("id, category, title, url")
      .eq("country_code", countryCode.toUpperCase())
      .order("created_at", { ascending: true });
    if (!error && data) {
      for (const row of data as ResourceLink[]) {
        if (RESOURCE_LINK_CATEGORIES.includes(row.category)) links[row.category].push({ id: row.id, category: row.category, title: row.title, url: row.url });
      }
    }
  } catch {
    // No settings: no links.
  }
  return json({ links });
};
