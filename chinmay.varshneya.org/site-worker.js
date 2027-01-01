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
// fingerprint has to match; if it does not, the answer is 503 and not an older file (that mixed old and new on 2026-12-28).
const FRESH = /*FRESH*/{}/*END*/, FROM = "/*FROM*/", WAS = "/*WAS*/", made = new Map();
const print = async b => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
const text = (body, status) => new Response(body, { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
// A file from the repository, taken only if its fingerprint begins as asked. GitHub refuses now and then: then the same commit from jsDelivr, a public mirror
// of it. A new address from the third try on, so that nobody between hands out a kept refusal
const mirror = u => u.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([0-9a-f]{40})/, "https://cdn.jsdelivr.net/gh/$1@$2");
const seek = async (path, want, from) => {
  for (let i = 0; i < from.length; i++) {
    if (i > 1) await new Promise(r => setTimeout(r, 150 * i));
    const got = await fetch(from[i] + path + (i > 1 ? "?again=" + Math.random() : ""), { headers: { "user-agent": "site-worker" } }).catch(() => null);
    if (!got?.ok) continue;
    const body = await got.arrayBuffer();
    if ((await print(body)).startsWith(want)) return body;
  }
  return null;
};
// A page that was opened before a publish asks for its own, older files; and for some seconds after one, a new page can reach the old worker. Both ask with a
// fingerprint that is not the one served here: look for that very file (the publish before this one, or the newest on the branch)
const other = async (path, v, request, type, ctx) => {
  const key = new URL("/other/" + v + path, request.url).href, kept = await caches.default.match(key), branch = FROM.replace(/[0-9a-f]{40}/, "refs/heads/chinmay.varshneya.org");
  const body = kept ? await kept.arrayBuffer() : await seek(path, v, [WAS, mirror(WAS), branch].filter(u => u.startsWith("https:")));
  if (!body) return null;
  if (!kept) ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { "cache-control": "public, max-age=604800" } })));
  return new Response(request.method === "HEAD" ? null : body, { headers: { ...HEADERS, "content-type": type, etag: `"${await print(body)}"`, "cache-control": "public, max-age=31536000, immutable" } });
};
const later = () => { const no = text("Not here for a moment, please try again", 503); no.headers.set("cache-control", "no-store"); no.headers.set("retry-after", "1"); return no; };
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
      body = await seek(path, hash, [FROM, mirror(FROM), FROM, mirror(FROM), FROM, mirror(FROM)]);
      if (!body) return null;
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
    const v = url.searchParams.get("v") || "", asked = /^[0-9a-f]{10}$/.test(v) && !path.startsWith("/fonts/"), isNew = url.pathname !== "/index.html" && Object.hasOwn(FRESH, path);
    if (isNew && (!asked || FRESH[path][0].startsWith(v))) {
      const file = await fresh(path, request, env, ctx).catch(() => null);
      if (file) return file;
      if (path !== "/index.html") return later(); // never an older file under a new address: old and new pictures and scripts don't fit together
    }
    const file = await env.ASSETS.fetch(request);
    if (asked && !(file.headers.get("etag") || "").replace(/^W\//, "").startsWith('"' + v)) {
      const type = isNew ? FRESH[path][1] : file.headers.get("content-type");
      return (type && await other(path, v, request, type, ctx).catch(() => null)) || later();
    }
    if (file.status === 404) return text("Page not found. Go to https://chinmay.varshneya.org", 404);
    const out = new Response(file.body, file);
    for (const [name, value] of Object.entries(HEADERS)) out.headers.set(name, value);
    if (file.ok) out.headers.set("cache-control", CACHE(url, file.headers.get("etag")));
    return out;
  },
};
