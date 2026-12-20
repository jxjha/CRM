// Claude for the public site, through Vercel AI Gateway.
// Auth: AI_GATEWAY_API_KEY if set, otherwise the project's Vercel OIDC token.
// Small limits on purpose: this endpoint is public.
const MODEL = process.env.AI_MODEL || "anthropic/claude-haiku-5.5";
// If a model isn't available on this team's plan (403 on the free tier), try the next one.
const FALLBACKS = [MODEL, "anthropic/claude-haiku-4.5", "google/gemini-2.5-flash-lite", "openai/gpt-4.1-nano", "mistral/mistral-5-nano"]
  .filter((m, i, a) => a.indexOf(m) === i);
const hits = new Map(); // per-instance rate limit: 20 calls per IP per 10 minutes

export async function GET(request) {
  const ok = !!(process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN);
  return Response.json({ ok, model: MODEL });
}

export async function POST(request) {
  const token = process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return Response.json({ error: "Claude is not set up on this site" }, { status: 501 });

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "anon";
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 600_000);
  if (list.length >= 20) return Response.json({ error: "Too many requests. Try again in a few minutes." }, { status: 429 });
  list.push(now); hits.set(ip, list);

  let body;
  try { body = await request.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  const prompt = String(body?.prompt || "").slice(0, 16000);
  if (!prompt) return Response.json({ error: "Empty prompt" }, { status: 400 });

  for (const model of FALLBACKS) {
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ model, max_tokens: 900, messages: [{ role: "user", content: prompt }] }),
    });
    if (r.ok) {
          const j = await r.json();
      return Response.json({ text: j.choices?.[0]?.message?.content || "", model });
    }
    const t = await r.text().catch(() => "");
    console.error("gateway", model, r.status, t.slice(0, 300));
    if (r.status !== 403 && r.status !== 404) break; // only plan/availability errors move on
  }
  return Response.json({ error: "Claude could not answer right now" }, { status: 502 });
}
