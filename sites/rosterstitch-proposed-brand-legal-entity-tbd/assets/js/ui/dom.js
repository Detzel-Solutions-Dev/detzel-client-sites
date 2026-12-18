/**
 * Tiny, safe DOM helpers. All text goes through text nodes / textContent, never innerHTML,
 * so spreadsheet content such as "<img onerror=…>" is displayed, not executed.
 */
const SPRITE = new URL("../../icons/sprite.svg", import.meta.url).href;
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * el("button", { className: "btn", type: "button", on: { click: fn }, "aria-label": "x" }, "Text", child)
 * Keys containing "-" (aria-*, data-*) are set as attributes; others as properties.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "on") { for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn); continue; }
    if (k === "dataset") { Object.assign(node.dataset, v); continue; }
    if (k.includes("-") || k === "role") node.setAttribute(k, v === true ? "" : String(v));
    else node[k] = v;
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === "") continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function icon(name, className = "icon") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `${SPRITE}#i-${name}`);
  svg.append(use);
  return svg;
}

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

export function fmtInt(n) { return Number(n || 0).toLocaleString(); }

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function plural(n, one, many) { return `${fmtInt(n)} ${n === 1 ? one : (many || one + "s")}`; }

/** Show a value from a spreadsheet; blank values become an explicit "Blank" label. */
export function cellText(v, blank = "Blank") {
  const s = v === null || v === undefined ? "" : String(v);
  return s.trim() === "" ? el("span", { className: "blank" }, blank) : s;
}

export function download(filename, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename, hidden: true });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
