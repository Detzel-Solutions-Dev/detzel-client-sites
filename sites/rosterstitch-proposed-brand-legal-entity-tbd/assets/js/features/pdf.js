/**
 * PDF reports with jsPDF + jspdf-autotable (loaded on demand, only in the app).
 * Letter or A4, landscape for wide tables, repeated table headers, page numbers,
 * RosterStitch branding or the shop's own logo from Settings.
 *
 * jsPDF's built-in Helvetica/Courier fonts cover Western European characters. Characters
 * outside that set are simplified (accents removed) or replaced with "?", and the report
 * footer says so, rather than printing garbage silently.
 */
import { safeFileName } from "../core/export-format.js";
import { download } from "../ui/dom.js";

const VENDOR = new URL("../../vendor/", import.meta.url);
let loading = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => reject(new Error("The PDF tool could not be loaded. Check your connection and try again."));
    document.head.append(s);
  });
}
async function jspdf() {
  if (!loading) loading = loadScript(new URL("jspdf.umd.min.js", VENDOR).href).then(() => loadScript(new URL("jspdf.plugin.autotable.min.js", VENDOR).href));
  await loading;
  return window.jspdf.jsPDF;
}

const INK = [20, 23, 25], THREAD = [255, 85, 46], STEEL = [199, 205, 204], MUTED = [85, 92, 95], CANVAS = [247, 244, 235];
const MAP = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "→": "->", "←": "<-", "≠": "!=", "•": "*", "×": "x", "−": "-", " ": " " };

/** Make text safe for the standard PDF fonts. Returns [text, simplified]. */
export function pdfText(v) {
  let s = String(v ?? "");
  let changed = false;
  s = s.replace(/[‘’“”–—…→←≠•×− ]/g, (c) => MAP[c]);
  if (/[^\u0000-ÿ]/.test(s)) {
    changed = true;
    s = s.normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC").replace(/[^\u0000-ÿ]/g, "?");
  }
  return [s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""), changed];
}

function drawSymbol(doc, x, y, size, onDark) {
  const s = size / 100;
  doc.setFillColor(...(onDark ? CANVAS : INK));
  poly(doc, [[4, 52], [18, 38], [38, 58], [51, 32], [73, 32], [43, 92]], x, y, s);
  doc.setFillColor(...THREAD);
  poly(doc, [[55, 24], [63, 8], [85, 8], [77, 24]], x, y, s);
}
function poly(doc, pts, x, y, s) {
  const [x0, y0] = pts[0];
  const segs = pts.slice(1).map(([px, py], i) => [(px - pts[i][0]) * s, (py - pts[i][1]) * s]);
  doc.lines(segs, x + x0 * s, y + y0 * s, [1, 1], "F", true);
}

/**
 * Build a PDF from one or more report models.
 * @param {Object[]} reports
 * @param {{paper:'letter'|'a4', logo?:string, company?:string, fileName?:string, orientation?:'portrait'|'landscape', slips?:boolean}} opts
 * @returns {Promise<Blob>}
 */
export async function buildPdf(reports, opts = {}) {
  const JsPDF = await jspdf();
  const wide = reports.some((r) => r.columns.length > 6);
  const doc = new JsPDF({ unit: "pt", format: opts.paper === "a4" ? "a4" : "letter", orientation: opts.orientation || (wide ? "landscape" : "portrait"), compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 40;
  let simplified = false;
  const T = (v) => { const [t, c] = pdfText(v); if (c) simplified = true; return t; };

  const header = () => {
    if (opts.logo) {
      try { doc.addImage(opts.logo, M, 22, 110, 28, undefined, "FAST"); } catch { drawBrand(); }
    } else drawBrand();
    doc.setDrawColor(...INK); doc.setLineWidth(1.2); doc.line(M, 58, W - M, 58);
  };
  const drawBrand = () => {
    drawSymbol(doc, M, 22, 26, false);
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(...INK);
    doc.text("RosterStitch", M + 32, 42);
    if (opts.company) { doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text(T(opts.company), W - M, 42, { align: "right" }); }
  };

  reports.forEach((rep, idx) => {
    if (idx > 0) doc.addPage();
    header();
    let y = 86;
    doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...INK);
    doc.text(T(rep.title), M, y);
    y += 16;
    if (rep.subtitle) { doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...MUTED); doc.text(T(rep.subtitle), M, y); y += 14; }
    // Meta block (two columns)
    if (rep.meta?.length) {
      y += 6;
      doc.setFontSize(9);
      const colW = (W - 2 * M) / 2;
      rep.meta.forEach(([k, v], i) => {
        const cx = M + (i % 2) * colW, cy = y + Math.floor(i / 2) * 13;
        doc.setFont("helvetica", "bold"); doc.setTextColor(...MUTED); doc.text(T(k), cx, cy);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(T(v), colW - 100)[0] || "", cx + 92, cy);
      });
      y += Math.ceil(rep.meta.length / 2) * 13 + 8;
    }
    // Stat boxes
    if (rep.stats?.length) {
      const per = Math.min(rep.stats.length, wide ? 6 : 4);
      const bw = (W - 2 * M) / per, bh = 40;
      rep.stats.forEach(([k, v], i) => {
        const bx = M + (i % per) * bw, by = y + Math.floor(i / per) * bh;
        doc.setDrawColor(...STEEL); doc.setLineWidth(0.6); doc.rect(bx, by, bw, bh);
        doc.setFont("courier", "bold"); doc.setFontSize(15); doc.setTextColor(...INK); doc.text(String(v), bx + 8, by + 18);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text(T(k), bx + 8, by + 32);
      });
      y += Math.ceil(rep.stats.length / per) * bh + 14;
    }
    if (opts.slips && rep.slips) { y = drawSlips(doc, rep, y, { W, H, M, T, header }); return; }
    const widths = rep.columns.map((c) => c.width || 1);
    const total = widths.reduce((a, b) => a + b, 0);
    const columnStyles = {};
    rep.columns.forEach((c, i) => {
      columnStyles[i] = { cellWidth: ((W - 2 * M) * widths[i]) / total, font: c.mono ? "courier" : "helvetica", fontStyle: c.mono ? "bold" : "normal", halign: c.numeric ? "right" : "left" };
    });
    doc.autoTable({
      startY: y,
      head: [rep.columns.map((c) => T(c.label))],
      body: rep.rows.map((r) => rep.columns.map((c) => T(r[c.key] ?? ""))),
      margin: { left: M, right: M, top: 70, bottom: 48 },
      theme: "plain",
      showHead: "everyPage",
      rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 5, bottom: 5, left: 4, right: 4 }, textColor: INK, overflow: "linebreak", lineColor: STEEL, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: INK, textColor: CANVAS, fontStyle: "bold", fontSize: 8 },
      columnStyles,
      didParseCell: (d) => {
        if (d.section === "body" && rep.rows[d.row.index]?.__total) { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = CANVAS; }
        if (d.section === "body" && /^(Critical issue|Missing|\(blank\))$/.test(String(d.cell.raw))) d.cell.styles.textColor = [179, 38, 30];
      },
      didDrawPage: () => header()
    });
    let ny = doc.lastAutoTable.finalY + 18;
    if (!rep.rows.length) { doc.setFont("helvetica", "italic"); doc.setFontSize(10); doc.setTextColor(...MUTED); doc.text("No rows.", M, ny); ny += 16; }
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    for (const n of rep.notes || []) {
      const lines = doc.splitTextToSize(T(n), W - 2 * M);
      if (ny + lines.length * 11 > H - 50) { doc.addPage(); header(); ny = 86; }
      doc.text(lines, M, ny); ny += lines.length * 11 + 4;
    }
  });

  // Footer on every page: page numbers and the review disclaimer.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...STEEL); doc.setLineWidth(0.5); doc.line(M, H - 34, W - M, H - 34);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    doc.text(`Generated ${new Date().toLocaleString()} with RosterStitch. Lists differences to support review; it does not approve orders.${simplified ? " Some characters were simplified for this PDF." : ""}`, M, H - 20, { maxWidth: W - 2 * M - 70 });
    doc.text(`Page ${i} of ${pages}`, W - M, H - 20, { align: "right" });
  }
  return doc.output("blob");
}

function drawSlips(doc, rep, y, { W, H, M, T, header }) {
  rep.slips.forEach((s, i) => {
    if (i > 0) { doc.addPage(); header(); y = 86; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.setTextColor(...INK);
    doc.text(T(s.title), M, y + 10);
    if (s.number) { doc.setFont("courier", "bold"); doc.setFontSize(28); doc.text(`#${T(s.number)}`, W - M, y + 12, { align: "right" }); }
    doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...MUTED);
    doc.text(T([s.team, s.orderId && `Order ${s.orderId}`, rep.orderNumber && `Customer order ${rep.orderNumber}`].filter(Boolean).join("  ·  ")), M, y + 28);
    doc.autoTable({
      startY: y + 40,
      head: [["Packed", "Garment", "Size", "Shorts", "Color", "Qty", "Name on garment", "Instructions"]],
      body: s.lines.map((l) => ["[  ]", T(l.garment), T(l.jerseySize), T(l.shortsSize), T(l.color), l.quantity === null ? T(l.quantityRaw || "?") : String(l.quantity), T(l.printName), T(l.notes)]),
      margin: { left: M, right: M, top: 70, bottom: 48 }, theme: "plain", showHead: "everyPage", rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: 10, cellPadding: 6, textColor: INK, lineColor: STEEL, lineWidth: { bottom: 0.5 }, overflow: "linebreak" },
      headStyles: { fillColor: INK, textColor: CANVAS, fontStyle: "bold" },
      columnStyles: { 0: { font: "courier", cellWidth: 50 }, 2: { font: "courier", fontStyle: "bold" }, 3: { font: "courier", fontStyle: "bold" }, 5: { halign: "right" } },
      didDrawPage: () => header()
    });
    const fy = doc.lastAutoTable.finalY + 26;
    doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...INK);
    doc.text("Packed by: ______________________      Checked by: ______________________      Date: __________", M, Math.min(fy, H - 60));
  });
  return y;
}

export async function downloadPdf(reports, opts) {
  const blob = await buildPdf(reports, opts);
  download(safeFileName(opts.fileName || reports[0].title, "pdf"), blob);
}
