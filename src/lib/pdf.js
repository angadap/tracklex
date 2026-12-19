// PDF files made on the phone (nothing is sent to a server). jsPDF is loaded only when a PDF is asked for.
// Built-in fonts hold Latin letters only; names in other scripts would print as blanks, so they are shown as "?".
import { certificateFor, placeWord, dateText, orgName, formatMoney, entryName } from "./core.js";

const GREEN = [15, 92, 71], INK = [23, 38, 31], MUTED = [91, 102, 94], ORANGE = [255, 138, 31];
const latin = (t) => String(t ?? "").replace(/[^\u0020-\u007E\u00A0-\u00FF₹]/g, "?").replace(/₹/g, "Rs. ");
const safeFile = (t) => String(t).replace(/[^A-Za-z0-9 ._-]/g, "").trim().replace(/\s+/g, " ") || "file";

async function jsPDF() {
  const m = await import("jspdf");
  return m.jsPDF || m.default;
}

function certPage(doc, c, first) {
  if (!first) doc.addPage("a4", "landscape");
  const W = 297, H = 210;
  doc.setDrawColor(...GREEN); doc.setLineWidth(2.2); doc.rect(10, 10, W - 20, H - 20);
  doc.setLineWidth(0.4); doc.rect(14, 14, W - 28, H - 28);
  doc.setFillColor(...ORANGE); doc.circle(W / 2, 34, 3.2, "F");
  doc.setTextColor(...GREEN); doc.setFont("helvetica", "bold"); doc.setFontSize(13);
  doc.text(latin(c.org).toUpperCase(), W / 2, 50, { align: "center", charSpace: 2 });
  doc.setTextColor(...INK); doc.setFontSize(38);
  doc.text(c.kind === "winner" ? "CERTIFICATE OF ACHIEVEMENT" : "CERTIFICATE OF PARTICIPATION", W / 2, 76, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(14); doc.setTextColor(...MUTED);
  doc.text("This is proudly presented to", W / 2, 96, { align: "center" });
  doc.setFont("helvetica", "bolditalic"); doc.setFontSize(34); doc.setTextColor(...GREEN);
  doc.text(latin(c.name), W / 2, 118, { align: "center", maxWidth: W - 60 });
  doc.setFont("helvetica", "normal"); doc.setFontSize(15); doc.setTextColor(...INK);
  const line = c.kind === "winner"
    ? `for securing ${placeWord(c.place).toUpperCase()} in ${c.category}`
    : `for taking part in ${c.category}`;
  doc.text(latin(line), W / 2, 136, { align: "center", maxWidth: W - 60 });
  doc.text(latin(`${c.tournament}${c.dates ? "  |  " + c.dates : ""}`), W / 2, 148, { align: "center", maxWidth: W - 60 });
  doc.setDrawColor(...MUTED); doc.setLineWidth(0.3);
  doc.line(50, 178, 110, 178); doc.line(W - 110, 178, W - 50, 178);
  doc.setFontSize(10); doc.setTextColor(...MUTED);
  doc.text("Organiser", 80, 184, { align: "center" }); doc.text("Date", W - 80, 184, { align: "center" });
  doc.text(latin(dateText(new Date().toISOString().slice(0, 10))), W - 80, 173, { align: "center" });
}

// One certificate for one entry.
export async function downloadCertificate(s, regId) {
  const c = certificateFor(s, regId);
  if (!c) return false;
  const J = await jsPDF();
  const doc = new J({ orientation: "landscape", unit: "mm", format: "a4" });
  certPage(doc, c, true);
  doc.save(`${safeFile(`Certificate ${c.name} ${c.category}`)}.pdf`);
  return true;
}

// Every certificate of a category (winners get the achievement version), one page each.
export async function downloadCategoryCertificates(s, categoryId) {
  const regs = s.registrations.filter((r) => r.categoryId === categoryId);
  const list = regs.map((r) => certificateFor(s, r.id)).filter(Boolean).sort((a, b) => (a.place || 9) - (b.place || 9) || a.name.localeCompare(b.name));
  if (!list.length) return false;
  const J = await jsPDF();
  const doc = new J({ orientation: "landscape", unit: "mm", format: "a4" });
  list.forEach((c, i) => certPage(doc, c, i === 0));
  doc.save(`${safeFile(`Certificates ${list[0].category}`)}.pdf`);
  return true;
}

const MODE = { cash: "Cash", upi: "UPI", bank: "Bank transfer", other: "Other", "": "-" };
// Payment receipt for one paid entry.
export async function downloadReceipt(s, regId) {
  const r = s.registrations.find((x) => x.id === regId);
  const cat = r && s.categories.find((c) => c.id === r.categoryId);
  if (!r || !cat || !r.paid) return false;
  const tour = s.tournaments.find((t) => t.id === cat.tournamentId);
  const J = await jsPDF();
  const doc = new J({ unit: "mm", format: "a5" });
  const W = 148;
  doc.setFillColor(...GREEN); doc.rect(0, 0, W, 26, "F");
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(18);
  doc.text(latin(orgName(s)), 12, 16);
  doc.setFontSize(10); doc.text("PAYMENT RECEIPT", W - 12, 16, { align: "right" });
  doc.setTextColor(...INK); doc.setFontSize(11);
  const rows = [
    ["Receipt no.", r.receiptNo || "-"],
    ["Date", dateText(r.paidAt || r.createdAt)],
    ["Player", entryName(s, r.id)],
    ["Tournament", tour?.name || ""],
    ["Category", cat.name],
    ["Paid by", MODE[r.paidMode || ""] + (r.paidRef ? ` (${r.paidRef})` : "")],
  ];
  let y = 42;
  rows.forEach(([k, v]) => {
    doc.setFont("helvetica", "normal"); doc.setTextColor(...MUTED); doc.text(k, 12, y);
    doc.setFont("helvetica", "bold"); doc.setTextColor(...INK); doc.text(latin(v), 52, y, { maxWidth: W - 64 });
    y += 10;
  });
  doc.setDrawColor(...MUTED); doc.line(12, y, W - 12, y); y += 10;
  doc.setFontSize(13); doc.text("Amount paid", 12, y); doc.text(latin(formatMoney(cat.fee)), W - 12, y, { align: "right" });
  if (r.refundedAmount) {
    y += 9; doc.setFontSize(11); doc.setFont("helvetica", "normal");
    doc.text(`Refunded${r.refundNote ? " (" + latin(r.refundNote) + ")" : ""}`, 12, y, { maxWidth: 90 }); doc.text(latin("-" + formatMoney(r.refundedAmount)), W - 12, y, { align: "right" });
  }
  doc.setFontSize(9); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal");
  doc.text("Collected by the organiser. This receipt is generated by Tracklex.", 12, 190);
  doc.save(`${safeFile(`Receipt ${r.receiptNo || ""} ${entryName(s, r.id)}`)}.pdf`);
  return true;
}
