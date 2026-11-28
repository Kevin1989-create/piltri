import { json, serviceClient, type Handler } from "../../../lib/cloudflare/functions";

/**
 * POST /api/account/delete - "Delete my account" (GDPR's right to
 * erasure). The person proves who they are with their own session token
 * (Authorization: Bearer ...); their saved items and their sign-in are
 * then removed for good. Only ever acts on the token's own account.
 */
export const onRequestPost: Handler = async ({ request, env }) => {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in" }, 401);
  const admin = serviceClient(env);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return json({ error: "Not signed in" }, 401);
  const id = data.user.id;
  const { error: rowsError } = await admin.from("saved_items").delete().eq("user_id", id);
  if (rowsError) return json({ error: "Couldn't remove the saved places" }, 500);
  const { error: userError } = await admin.auth.admin.deleteUser(id);
  if (userError) return json({ error: "Couldn't remove the account" }, 500);
  return json({ deleted: true });
};
