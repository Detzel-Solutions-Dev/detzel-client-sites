# Detzel client sites

Every client website lives in its own folder inside `sites/`.

| What | Where |
|---|---|
| A client's site | `sites/<folder>/index.html` (plus its own `assets/`) |
| Preview link | `https://sites.detzelsolutions.com/<folder>/` |
| Live link | The client's own domain, after it is added in Cloudflare |

Folder names are the client's domain with dots turned into dashes, for example
`blueridgeroofingky.com` → `sites/blueridgeroofingky-com/`. A live domain finds its
folder automatically. Only if the names do not match, add a line to `src/domains.json`.

Pushing to `main` deploys automatically through Cloudflare. A push to any other branch
that only changes files inside `sites/` is merged into `main` automatically by the
GitHub Action in `.github/workflows/auto-publish.yml`.
