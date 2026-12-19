// Saves text as a file on the phone (CSV for Excel, JSON for backups).
export function downloadText(name, text, mime = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "file";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
