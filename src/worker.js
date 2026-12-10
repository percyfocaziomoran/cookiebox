// Cookie Box Planner (Cloudflare Worker)
// Serves the website from /public, and handles the API below.
//
//   POST /api/signup   {email, password, code}  create an account, or reset its password
//   POST /api/login    {email, password}        log in
//   POST /api/logout                            end this session
//   GET  /api/plan                              load your plan
//   PUT  /api/plan     {cookies, recipients}    save your plan
//
// Needs:
//   - a KV namespace binding named PLANS (set in wrangler.jsonc)
//   - a secret named SIGNUP_CODE (set in the Cloudflare dashboard): the access code
//     anyone must enter to create an account or reset a password.
//
// KV keys:  user:<email> -> {id, email, salt, hash}
//           session:<token> -> {id, email}   (expires after 60 days)
//           plan:<userId> -> {cookies, recipients, updatedAt}
//           fails:<email> -> failed login count (expires after 15 minutes)

const SESSION_TTL = 60 * 24 * 60 * 60;
const MAX_FAILS = 10;
const MAX_PLAN_BYTES = 1_000_000;
const PBKDF2_ITERATIONS = 100_000; // the most Cloudflare Workers allow

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const normEmail = (e) => String(e || "").trim().toLowerCase();

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return hex(bits);
}

// Compare two strings without leaking where they differ.
function safeEqual(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

async function startSession(env, user) {
  const token = randomHex(32);
  await env.PLANS.put(`session:${token}`, JSON.stringify({ id: user.id, email: user.email }), { expirationTtl: SESSION_TTL });
  return json(200, { token, id: user.id, email: user.email });
}

async function currentUser(request, env) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (!m) return null;
  return env.PLANS.get(`session:${m[1]}`, { type: "json" });
}

async function signup(request, env) {
  if (!env.SIGNUP_CODE) return json(503, { error: "Accounts aren't set up yet: add a SIGNUP_CODE in the Cloudflare settings." });
  const b = await readJson(request);
  const email = normEmail(b && b.email);
  const password = String((b && b.password) || "");
  if (!b || !safeEqual(String(b.code || ""), env.SIGNUP_CODE)) return json(403, { error: "That access code isn't right." });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "Please enter a valid email address." });
  if (password.length < 8) return json(400, { error: "Please use a password of at least 8 characters." });

  const existing = await env.PLANS.get(`user:${email}`, { type: "json" });
  const salt = randomHex(16);
  const user = { id: existing ? existing.id : randomHex(12), email, salt, hash: await hashPassword(password, salt) };
  await env.PLANS.put(`user:${email}`, JSON.stringify(user));
  await env.PLANS.delete(`fails:${email}`);
  return startSession(env, user);
}

async function login(request, env) {
  const b = await readJson(request);
  const email = normEmail(b && b.email);
  const password = String((b && b.password) || "");
  const fails = parseInt((await env.PLANS.get(`fails:${email}`)) || "0", 10);
  if (fails >= MAX_FAILS) return json(429, { error: "Too many attempts. Please wait 15 minutes and try again." });

  const user = email && (await env.PLANS.get(`user:${email}`, { type: "json" }));
  const ok = user && safeEqual(await hashPassword(password, user.salt), user.hash);
  if (!ok) {
    if (email) await env.PLANS.put(`fails:${email}`, String(fails + 1), { expirationTtl: 15 * 60 });
    return json(401, { error: "That email and password don't match." });
  }
  return startSession(env, user);
}

async function logout(request, env) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (m) await env.PLANS.delete(`session:${m[1]}`);
  return json(200, { ok: true });
}

async function plan(request, env) {
  const user = await currentUser(request, env);
  if (!user) return json(401, { error: "Please log in again." });

  if (request.method === "GET") {
    return json(200, await env.PLANS.get(`plan:${user.id}`, { type: "json" }));
  }
  if (request.method === "PUT") {
    const raw = await request.text();
    if (raw.length > MAX_PLAN_BYTES) return json(413, { error: "Your plan is too large to save." });
    let p;
    try { p = JSON.parse(raw); } catch { return json(400, { error: "Invalid data." }); }
    if (!p || !Array.isArray(p.cookies) || !Array.isArray(p.recipients)) return json(400, { error: "Not a cookie box plan." });
    await env.PLANS.put(`plan:${user.id}`, JSON.stringify({ cookies: p.cookies, recipients: p.recipients, updatedAt: new Date().toISOString() }));
    return json(200, { ok: true });
  }
  return json(405, { error: "Method not allowed" });
}

async function handleApi({ request, env, params }) {
  if (!env.PLANS) return json(503, { error: "Storage isn't connected yet: add a KV binding named PLANS in the Cloudflare settings." });
  const route = [].concat(params.route || []).join("/");
  try {
    if (route === "plan") return await plan(request, env);
    if (request.method !== "POST") return json(405, { error: "Method not allowed" });
    if (route === "signup") return await signup(request, env);
    if (route === "login") return await login(request, env);
    if (route === "logout") return await logout(request, env);
    return json(404, { error: "Not found" });
  } catch (e) {
    return json(500, { error: "Something went wrong on the server. Please try again." });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApi({ request, env, params: { route: url.pathname.slice(5).split("/") } });
    }
    return env.ASSETS.fetch(request);
  },
};
