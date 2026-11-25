/**
 * Onbet — Telegram Bot API relay for Cloudflare Workers (free plan is enough).
 * Forwards only Bot API calls (/bot<token>/<method>) to api.telegram.org. Nothing is stored or logged.
 *
 * Optional hardening: set a secret named ALLOWED_BOT_ID (the number before ":" in your token)
 * so the relay refuses other bots.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/bot(\d+):[A-Za-z0-9_-]+\/[A-Za-z]+$/);
    if (!m) return new Response("not found", { status: 404 });
    if (env.ALLOWED_BOT_ID && m[1] !== String(env.ALLOWED_BOT_ID)) return new Response("forbidden", { status: 403 });
    if (request.method !== "POST" && request.method !== "GET") return new Response("method not allowed", { status: 405 });

    const upstream = new URL(url.pathname + url.search, "https://api.telegram.org");
    const res = await fetch(upstream, {
      method: request.method,
      headers: { "content-type": request.headers.get("content-type") ?? "application/json" },
      body: request.method === "POST" ? await request.arrayBuffer() : undefined,
    });
    return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
  },
};
