import { json, serviceClient, type Handler } from "../../lib/cloudflare/functions";

/** GET /api/overrides?place=madrid-es - the changes approved for a place
 *  (supabase/suggestions.sql): its photo and corrected figures, by field.
 *  Cached for a minute; an empty answer when there are none or the tables
 *  aren't set up. */
export const onRequestGet: Handler = async ({ request, env }) => {
  const place = new URL(request.url).searchParams.get("place") ?? "";
  if (!/^[a-z0-9-]{1,80}$/.test(place)) return json({});
  try {
    const { data, error } = await serviceClient(env).from("overrides").select("field, value, credit").eq("place", place);
    if (error || !data) return json({});
    const out = Object.fromEntries(data.map((o) => [o.field, { value: o.value, credit: o.credit }]));
    return json(out, 200, { "cache-control": "public, max-age=60" });
  } catch {
    return json({});
  }
};
