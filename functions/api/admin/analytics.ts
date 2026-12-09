import { isAdmin, json, serviceClient, unauthorized, type Handler } from "../../../lib/cloudflare/functions";

/** GET /api/admin/analytics?days=30 - the back office's visit figures, in
 *  one call to supabase/analytics.sql's analytics_summary(). */
export const onRequestGet: Handler = async ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const days = Math.min(365, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 30));
  try {
    const { data, error } = await serviceClient(env).rpc("analytics_summary", { days });
    if (error) {
      const missing = /analytics_summary|events/.test(error.message) && /not exist|not find|schema cache/i.test(error.message);
      return json({ error: missing ? "setup" : error.message }, 200);
    }
    return json(data);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 200);
  }
};
