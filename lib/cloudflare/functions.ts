import { createClient } from "@supabase/supabase-js";

/**
 * Shared by the site's server side: the Cloudflare Pages Functions in
 * functions/api (since 2026-11-28, when the site left Vercel for
 * Cloudflare Pages - the pages themselves are static files, built with
 * `output: "export"`). Settings come from the Pages project's secrets
 * (set by the "Deploy site" workflow), not process.env.
 */
export interface Env {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  /** The secret key (sb_secret_...) - bypasses row-level security. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** The /admin back-office password. */
  ADMIN_PASSWORD?: string;
}

/** What Cloudflare hands a Pages Function (the parts used here). */
export interface Context {
  request: Request;
  env: Env;
}

export type Handler = (context: Context) => Promise<Response> | Response;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
}

/** The Supabase client with the secret key - server side only. */
export function serviceClient(env: Env) {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase settings are missing on the server.");
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}

export const ADMIN_COOKIE = "piltri_admin";

/** True if this request may use an /api/admin/* route: the cookie the
 *  /admin login sets, or `Authorization: Bearer <ADMIN_PASSWORD>` (for
 *  scripts). Without ADMIN_PASSWORD set, nobody may. */
export function isAdmin(request: Request, env: Env): boolean {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) return false;
  if (request.headers.get("authorization") === `Bearer ${expected}`) return true;
  const cookies = request.headers.get("cookie") ?? "";
  for (const part of cookies.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === ADMIN_COOKIE && decodeURIComponent(rest.join("=")) === expected) return true;
  }
  return false;
}

export const unauthorized = () => json({ error: "Unauthorized" }, 401);
