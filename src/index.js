/**
 * DETZEL CLIENT SITES — one Worker that hosts every client website.
 *
 * Preview:  https://sites.detzelsolutions.com/<folder>/   (not shown on Google)
 * Live:     https://<client-domain>/  → served from sites/<folder>/
 *
 * How a live domain finds its folder (no setup needed in most cases):
 *   blueridgeroofingky.com  or  www.blueridgeroofingky.com  →  sites/blueridgeroofingky-com/
 * If the folder has a different name, add one line to src/domains.json:
 *   "bestroofs.com": "blue-ridge-roofing"
 */
import DOMAINS from "./domains.json";
import { checkPause, isPausable } from "./pause.js";
import { pausedResponse } from "./pause-page.js";
import { RS_FOLDER, isApiPath, handleApi } from "./rosterstitch-api.js";

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const bareHost = host.replace(/^www\./, "");
    const previewHost = (env.PREVIEW_HOST || "sites.detzelsolutions.com").toLowerCase();

    // ── Preview host: sites.detzelsolutions.com/<folder>/ ──
    if (host === previewHost || host === "localhost" || host === "127.0.0.1") {
      // RosterStitch accounts API: /<rosterstitch folder>/api/...
      if (isApiPath(url.pathname, `/${RS_FOLDER}`)) return handleApi(request, env, { base: `/${RS_FOLDER}` });
      if (url.pathname === "/" || url.pathname === "") {
        return page(200, "Detzel Solutions", "Client website previews live here.", { "X-Robots-Tag": "noindex, nofollow" });
      }
      const res = await env.ASSETS.fetch(request);
      return finish(res, null, { "X-Robots-Tag": "noindex, nofollow" });
    }

    // ── Client's own domain ──
    const folder = folderFor(bareHost);
    if (!folder) return page(404, "Site not found", "This domain is not connected to a website yet.");

    // Billing pause: only an exact "paused" record from the dashboard takes a site offline.
    // Any error, timeout or unknown value serves the real site (fail open).
    if (isPausable(host, previewHost) && await checkPause(env, host)) return pausedResponse();

    if (folder === RS_FOLDER && isApiPath(url.pathname, "")) return handleApi(request, env, { base: "" });

    const target = new URL(request.url);
    target.pathname = `/${folder}${url.pathname}`;
    const res = await env.ASSETS.fetch(new Request(target.toString(), request));
    return finish(res, folder, {});
  }
};

function folderFor(bareHost) {
  const mapped = DOMAINS[bareHost] || DOMAINS["www." + bareHost];
  const folder = mapped || bareHost.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-z0-9][a-z0-9-]{0,80}$/.test(folder) ? folder : "";
}

function finish(res, folder, extra) {
  if (res.status === 404) {
    return page(404, "Page not found", "Sorry, that page does not exist.", extra);
  }
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) headers.set(k, v);

  // The asset server adds trailing slashes with a redirect like /<folder>/services/.
  // On a live domain, remove the folder name so the visitor sees /services/.
  const loc = headers.get("Location");
  if (folder && loc) {
    const prefix = `/${folder}`;
    try {
      const u = new URL(loc, "https://placeholder.invalid");
      if (u.pathname === prefix || u.pathname.startsWith(prefix + "/")) {
        const path = u.pathname.slice(prefix.length) || "/";
        headers.set("Location", path + u.search + u.hash);
      }
    } catch {}
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function page(status, title, text, extra = {}) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>` +
    `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f2ee;color:#151515;font-family:Georgia,serif;text-align:center;padding:24px">` +
    `<div><h1 style="font-size:40px;margin:0 0 10px">${esc(title)}</h1><p style="font-family:Arial,sans-serif;color:#6b6a66;margin:0">${esc(text)}</p></div></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS, ...extra } });
}
