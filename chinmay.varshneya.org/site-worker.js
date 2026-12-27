// chinmay.varshneya.org: serves the files in dist/ with security headers.
// cloudflareinsights.com is Cloudflare's visitor count, which it adds to every page on this domain.
const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'none'; img-src 'self' data:; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self'; media-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const text = (body, status) => new Response(body, { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === "http:") { url.protocol = "https:"; return Response.redirect(url.toString(), 301); }
    if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", 405);
    const file = await env.ASSETS.fetch(request);
    if (file.status === 404) return text("Page not found. Go to https://chinmay.varshneya.org", 404);
    const out = new Response(file.body, file);
    for (const [name, value] of Object.entries(HEADERS)) out.headers.set(name, value);
    return out;
  },
};
