// Claude for the public site, through Vercel AI Gateway.
// Auth: AI_GATEWAY_API_KEY if set, otherwise the project's Vercel OIDC token.
//
// Limits, stated plainly: this endpoint is public, so it is capped hard.
// - Request body at most 64 KB, prompt at most 16,000 characters.
// - At most 900 output tokens per call.
// - Rate limit: 20 calls per IP per 10 minutes, counted in memory.
//   That counter lives in one serverless instance. It resets on a cold
//   start and other instances have their own counters, so it slows down
//   casual abuse. It is not a global quota and not a billing guard.
//   A real quota needs shared storage (for example Upstash or Vercel KV).
// - Each gateway attempt times out (20s by default, AI_TIMEOUT_MS to tune,
//   clamped to 1s..30s) and the whole request gives up after 45s.
const MODEL = process.env.AI_MODEL || "anthropic/claude-haiku-5.5";
// If a model is not available on this team's plan (403 on the free tier), try the next one.
const FALLBACKS = [MODEL, "anthropic/claude-haiku-4.5", "google/gemini-2.5-flash-lite", "openai/gpt-4.1-nano", "mistral/mistral-5-nano"]
  .filter((m, i, a) => a.indexOf(m) === i);
const WINDOW_MS = 600_000, MAX_CALLS = 20, MAX_BODY = 65_536, MAX_PROMPT = 16_000;
const ATTEMPT_MS = Math.min(30_000, Math.max(1_000, Number(process.env.AI_TIMEOUT_MS) || 20_000));
const hits = new Map(); // ip -> [timestamps], per instance only (see note above)

const json = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...extra } });

// Drop expired entries so the map cannot grow without bound on a warm instance.
function prune(now) {
  for (const [ip, list] of hits) {
    const kept = list.filter(t => now - t < WINDOW_MS);
    if (kept.length) hits.set(ip, kept); else hits.delete(ip);
  }
  while (hits.size > 5_000) hits.delete(hits.keys().next().value);
}

export async function GET(request) {
  const ok = !!(process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN);
  return json({ ok, model: MODEL });
}

export async function POST(request) {
  const token = process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return json({ error: "Claude is not set up on this site" }, 501);

  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return json({ error: "Send JSON" }, 415);
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return json({ error: "Request too large" }, 413);

  let raw;
  try { raw = await request.text(); } catch { return json({ error: "Bad request" }, 400); }
  if (new TextEncoder().encode(raw).length > MAX_BODY) return json({ error: "Request too large" }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "Bad request" }, 400); }
  if (!body || typeof body.prompt !== "string") return json({ error: "Empty prompt" }, 400);
  const prompt = body.prompt.trim();
  if (!prompt) return json({ error: "Empty prompt" }, 400);
  if (prompt.length > MAX_PROMPT) return json({ error: "Prompt too long" }, 413);

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "anon";
  const now = Date.now();
  prune(now);
  const list = hits.get(ip) || [];
  if (list.length >= MAX_CALLS) {
    const retry = Math.max(1, Math.ceil((list[0] + WINDOW_MS - now) / 1000));
    return json({ error: "Too many requests. Try again in a few minutes." }, 429, { "retry-after": String(retry) });
  }
  list.push(now); hits.set(ip, list);

  const deadline = now + 45_000;
  let lastStatus = 502;
  for (const model of FALLBACKS) {
    const budget = Math.min(ATTEMPT_MS, deadline - Date.now());
    if (budget < 500) { lastStatus = 504; break; }
    let r;
    try {
      r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ model, max_tokens: 900, messages: [{ role: "user", content: prompt }] }),
        signal: AbortSignal.timeout(budget),
      });
    } catch (e) {
      const timedOut = e && (e.name === "TimeoutError" || e.name === "AbortError");
      console.error("gateway", model, timedOut ? "timeout" : "fetch failed");
      lastStatus = timedOut ? 504 : 502;
      if (timedOut) break;
      continue;
    }
    if (r.ok) {
      const j = await r.json().catch(() => null);
      const text = j?.choices?.[0]?.message?.content;
      if (typeof text === "string" && text.trim()) return json({ text, model });
      console.error("gateway", model, "empty reply");
      lastStatus = 502;
      continue;
    }
    const t = await r.text().catch(() => "");
    console.error("gateway", model, r.status, t.slice(0, 300));
    if (r.status === 429) {
      const retry = r.headers.get("retry-after") || "60";
      return json({ error: "Claude is busy. Try again in a minute." }, 429, { "retry-after": retry });
    }
    lastStatus = 502;
    if (r.status !== 403 && r.status !== 404) break;
  }
  return json(
    { error: lastStatus === 504 ? "Claude took too long to answer. Try again." : "Claude could not answer right now" },
    lastStatus,
  );
}
