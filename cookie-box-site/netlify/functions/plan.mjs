// Saves and loads each user's cookie box plan.
// GET  /.netlify/functions/plan  -> the logged-in user's plan (or null if none yet)
// PUT  /.netlify/functions/plan  -> replaces the logged-in user's plan
// The user is identified by the Netlify Identity token the page sends;
// plans are stored in Netlify Blobs under the user's id.
import { getStore, connectLambda } from "@netlify/blobs";

const MAX_BYTES = 1_000_000;
const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

export const handler = async (event, context) => {
  const user = context.clientContext && context.clientContext.user;
  if (!user || !user.sub) return json(401, { error: "Not logged in" });

  connectLambda(event);
  const store = getStore("cookie-box-plans");

  if (event.httpMethod === "GET") {
    const plan = await store.get(user.sub, { type: "json" });
    return json(200, plan ?? null);
  }

  if (event.httpMethod === "PUT") {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    if (raw.length > MAX_BYTES) return json(413, { error: "Plan is too large" });
    let plan;
    try { plan = JSON.parse(raw); } catch { return json(400, { error: "Invalid JSON" }); }
    if (!plan || !Array.isArray(plan.cookies) || !Array.isArray(plan.recipients)) {
      return json(400, { error: "Not a cookie box plan" });
    }
    await store.setJSON(user.sub, { cookies: plan.cookies, recipients: plan.recipients, updatedAt: new Date().toISOString() });
    return json(200, { ok: true });
  }

  return json(405, { error: "Method not allowed" });
};
