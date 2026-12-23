export const LMS_ORIGIN = "https://go.teachbase.ru";
export const LMS_ORIGINS = new Set(["https://go.teachbase.ru", "https://lms.dvfu.ru"]);

export function isLmsUrl(value) {
  try { return new URL(value).protocol === "https:" && LMS_ORIGINS.has(new URL(value).origin); }
  catch { return false; }
}

export function safeName(value, fallback = "material") {
  const cleaned = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 160);
}

export function fileNameFromUrl(url, fallback = "download") {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).at(-1);
    return safeName(decodeURIComponent(last || fallback), fallback);
  } catch {
    return safeName(fallback, "download");
  }
}

export function normalizeLmsUrl(value, base = LMS_ORIGIN) {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "https:" || !LMS_ORIGINS.has(url.origin)) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export function sessionIdFromUrl(value) {
  try {
    const path = new URL(value, LMS_ORIGIN).pathname;
    return path.match(/\/(?:course_sessions|course_player\/sessions)\/(\d+)(?:\/|$)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function pageHasUsefulContent(page, value = page?.url) {
  if (!page) return false;
  const links = Array.isArray(page.links) ? page.links : [];
  if (links.some(link => link.kind === "material" || link.kind === "file") || page.media?.length || page.pdfViewer?.detected) return true;
  const text = String(page.bodyText ?? "").trim();
  let path = "";
  try { path = new URL(value).pathname; } catch {}
  const courseShell = /\/education\/listener\/(?:course_sessions\/\d+(?:\/(?:info|discussions))?|course_player\/sessions\/\d+)\/?$/i.test(path);
  if (courseShell) {
    return text.length >= 180 && (Boolean(String(page.heading ?? "").trim()) || /содержан|материал|тема|лекц|задан|документ/i.test(text));
  }
  return text.length >= 80 || links.some(link => link.kind === "course");
}

export function materialRoute(value) {
  try {
    const url = new URL(value, LMS_ORIGIN);
    const match = url.pathname.match(/\/course_player\/sessions\/(\d+)\/materials\/(\d+)(?:\/|$)/)
      ?? url.pathname.match(/\/materials\/(\d+)(?:\/|$)/);
    if (!match) return null;
    return { sessionId: match.length === 3 ? match[1] : sessionIdFromUrl(value), materialId: match.length === 3 ? match[2] : match[1] };
  } catch {
    return null;
  }
}

const extensions = new Map([
  ["pdf", "pdf"], ["doc", "doc"], ["docx", "docx"], ["ppt", "ppt"], ["pptx", "pptx"],
  ["xls", "xls"], ["xlsx", "xlsx"], ["html", "html"], ["htm", "html"],
  ["txt", "text"], ["md", "text"], ["rtf", "rtf"], ["csv", "spreadsheet"],
  ["mp4", "video"], ["webm", "video"], ["mov", "video"], ["m3u8", "video-link"]
]);

export function typeFromFileName(name, mime = "") {
  const extension = String(name ?? "").match(/\.([a-z0-9]+)(?:[?#].*)?$/i)?.[1]?.toLowerCase();
  if (extension && extensions.has(extension)) return extensions.get(extension);
  const lowerMime = String(mime).toLowerCase().split(";")[0].trim();
  if (lowerMime === "application/pdf") return "pdf";
  if (lowerMime.startsWith("text/html")) return "html";
  if (lowerMime.startsWith("text/")) return "text";
  if (lowerMime.includes("wordprocessingml")) return "docx";
  if (lowerMime.includes("presentationml")) return "pptx";
  if (lowerMime.includes("spreadsheetml")) return "xlsx";
  return "unknown";
}

export function materialKey(url) {
  return `material:${String(url)}`;
}

export function viewerPageKey(url, page) {
  return `viewer:${String(url)}:${String(page).padStart(6, "0")}`;
}

export function compareOrder(a, b) {
  const left = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
  const right = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
  return left - right || String(a.url ?? a.key ?? "").localeCompare(String(b.url ?? b.key ?? ""));
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error ?? "Неизвестная ошибка");
}
