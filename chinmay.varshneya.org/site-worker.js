// chinmay.varshneya.org: serves the files in dist/ with security headers.
// cloudflareinsights.com is Cloudflare's visitor count, which it adds to every page on this domain.
const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'none'; img-src 'self' data:; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self'; media-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
// The page asks for its files with their fingerprint (?v=, build.mjs), and fonts have it in their name: browsers may keep those for good. That holds only if
// the file is really the one asked for (tag holds the fingerprint of what is served). Everything else is asked for again at each visit, and gets a short
// "not modified" while it is the same.
const CACHE = (url, tag) => { const v = url.searchParams.get("v"); return url.pathname.startsWith("/fonts/") && url.pathname.endsWith(".woff2") || v && v.length > 9 && (tag || "").replace(/^W\//, "").startsWith('"' + v) ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate"; };
// Files newer than the stored ones, until the next full publish (tools/ship-light.mjs). path: [fingerprint, type, steps]. With steps, the file is built
// from the stored one: [from, length] copies, text is new. Without, it comes from the site's public repository at one fixed commit. Either way the
// fingerprint has to match; if it does not, the stored file is served.
const FRESH = /*FRESH*/{}/*END*/, FROM = "/*FROM*/", made = new Map();
const print = async b => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
const text = (body, status) => new Response(body, { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
const fresh = async (path, request, env, ctx) => {
  const [hash, type, steps] = FRESH[path], tag = `"${hash}"`, headers = { ...HEADERS, "content-type": type, etag: tag, "cache-control": CACHE(new URL(request.url), tag) };
  let body = made.get(hash);
  if (!body && steps) {
    const file = await env.ASSETS.fetch(new URL(path === "/index.html" ? "/" : path, request.url)), old = await file.text();
    body = new TextEncoder().encode(steps.map(s => typeof s === "string" ? s : old.substr(s[0], s[1])).join(""));
    if (await print(body) !== hash) return null;
    made.set(hash, body);
  }
  if (!body) {
    const key = new URL("/fresh/" + hash, request.url).href, kept = await caches.default.match(key);
    if (kept) body = await kept.arrayBuffer();
    else {
      // GitHub refuses now and then when many files are asked for at once: try again, and never let Cloudflare keep a refusal
      let got;
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise(r => setTimeout(r, 250 * i));
        got = await fetch(FROM + path, { headers: { "user-agent": "site-worker" } });
        if (got.ok) break;
      }
      if (!got.ok) return null;
      body = await got.arrayBuffer();
      if (await print(body) !== hash) return null;
      ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { "cache-control": "public, max-age=604800" } })));
    }
  }
  if ((request.headers.get("if-none-match") || "").includes(hash)) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : body, { headers });
};
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (url.protocol === "http:") { url.protocol = "https:"; return Response.redirect(url.toString(), 301); }
    if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", 405);
    if (url.pathname !== "/index.html" && Object.hasOwn(FRESH, path)) { const file = await fresh(path, request, env, ctx).catch(() => null); if (file) return file; }
    const file = await env.ASSETS.fetch(request);
    if (file.status === 404) return text("Page not found. Go to https://chinmay.varshneya.org", 404);
    const out = new Response(file.body, file);
    for (const [name, value] of Object.entries(HEADERS)) out.headers.set(name, value);
    if (file.ok) out.headers.set("cache-control", CACHE(url, file.headers.get("etag")));
    return out;
  },
};
