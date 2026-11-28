import { ADMIN_COOKIE, json, type Handler } from "../../../lib/cloudflare/functions";

/**
 * POST /api/admin/login { password } - checks it against ADMIN_PASSWORD
 * and, if it matches, sets the httpOnly cookie the other /api/admin/*
 * routes check (lib/cloudflare/functions.ts isAdmin).
 */
export const onRequestPost: Handler = async ({ request, env }) => {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) return json({ error: "ADMIN_PASSWORD is not configured on the server." }, 500);
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  if (typeof body?.password !== "string" || body.password !== expected) return json({ error: "Incorrect password." }, 401);
  const cookie = `${ADMIN_COOKIE}=${encodeURIComponent(expected)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
  return json({ ok: true }, 200, { "set-cookie": cookie });
};
