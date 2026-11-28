import manifest from "../../../lib/dataset/meta.generated.json";
import { isAdmin, json, unauthorized, type Handler } from "../../../lib/cloudflare/functions";

/** GET /api/admin/status - which dataset this deployment serves (version,
 *  build date, counts, sources). Also the /admin pages' login check. */
export const onRequestGet: Handler = ({ request, env }) => {
  if (!isAdmin(request, env)) return unauthorized();
  const { tiles: _t, chunks: _c, countryNames: _n, searchFiles: _s, advCityColumns: _a, ...summary } = manifest as Record<string, unknown>;
  return json({ dataset: summary });
};
