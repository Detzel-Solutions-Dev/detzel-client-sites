// The "temporarily unavailable" page for a paused client website. Static and self-contained
// (no external requests, no fonts), so it works even if everything else is down.
// Shows nothing about payment, money or the client. Served with HTTP 503 so Google reads it as temporary.

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Temporarily unavailable</title>
<style>
  html,body{margin:0;padding:0;background:#0a0a0a;color:#f4f2ee;}
  body{min-height:100vh;display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif;-webkit-font-smoothing:antialiased;}
  main{flex:1;display:flex;flex-direction:column;justify-content:center;padding:48px 24px;max-width:760px;margin:0 auto;width:100%;box-sizing:border-box;}
  .label{font-family:Menlo,Consolas,'Courier New',monospace;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#a8a59e;margin:0 0 22px;}
  h1{font-family:Georgia,'Times New Roman',serif;font-weight:700;font-size:clamp(34px,7vw,60px);line-height:1.08;margin:0 0 22px;}
  h1 em{font-style:italic;font-weight:400;color:#a8a59e;}
  p{font-size:17px;line-height:1.6;color:#d8d5cf;margin:0 0 34px;max-width:52ch;}
  a.cta{display:inline-block;align-self:flex-start;background:#f4f2ee;color:#0a0a0a;text-decoration:none;font-weight:700;font-size:15px;padding:16px 26px;border-radius:0;}
  a.cta:focus,a.cta:hover{background:#ffffff;}
  footer{border-top:1px solid #2a2a28;padding:22px 24px;font-size:13px;color:#a8a59e;text-align:center;}
  footer strong{color:#f4f2ee;font-family:Georgia,'Times New Roman',serif;}
</style>
</head>
<body>
<main>
  <p class="label">Temporarily unavailable</p>
  <h1>This website is <em>temporarily unavailable.</em></h1>
  <p>It will be back shortly. Nothing has been lost.</p>
  <a class="cta" href="https://detzelsolutions.com">Website owner? Contact Detzel Solutions &rarr;</a>
</main>
<footer><strong>Detzel</strong> Solutions &middot; Website by Detzel Solutions</footer>
</body>
</html>`;

export function pausedResponse(extraHeaders = {}) {
  return new Response(HTML, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": "86400",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "SAMEORIGIN",
      ...extraHeaders
    }
  });
}

export { HTML as PAUSED_HTML };
