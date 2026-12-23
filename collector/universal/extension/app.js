import {
  LMS_ORIGIN, compareOrder, errorMessage, fileNameFromUrl, isLmsUrl, materialKey, normalizeLmsUrl,
  pageHasUsefulContent, safeName, sessionIdFromUrl, typeFromFileName, viewerPageKey
} from "./lib/core.mjs";
import { getAllArtifacts, getArtifact, putArtifact } from "./lib/store.mjs";
import { makeZip } from "./lib/zip.mjs";
import { extractOfficeText } from "./lib/office.mjs";
import { buildImagePdf, renderTextImages } from "./lib/pdf.mjs";

const el = id => document.getElementById(id);
const state = { courses: [], sourceTabId: null, busy: false };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function log(message, isError = false) {
  const line = document.createElement("li");
  line.textContent = message;
  if (isError) line.className = "error";
  el("activity-log").prepend(line);
}

function setStatus(message, kind = "") {
  el("status-text").textContent = message;
  el("status-dot").className = `dot${kind ? ` ${kind}` : ""}`;
}

function setBusy(value) {
  state.busy = value;
  for (const id of ["scan-courses", "resume-collection", "export-course", "save-viewer", "open-lms"]) el(id).disabled = value;
  el("start-collection").disabled = value || el("course-select").value === "";
}

async function saveJob(job) {
  job.updatedAt = Date.now();
  await chrome.storage.local.set({ collectorJob: job });
  renderJob(job);
}

function renderJob(job) {
  el("resume-collection").hidden = !job || job.phase === "done";
  el("resume-collection").disabled = state.busy;
  el("export-course").disabled = !job || !(job.items?.length || job.looseFiles?.length) || state.busy;
  el("collection-summary").hidden = !job;
  if (!job) return;
  const items = job.items?.length ?? 0;
  const completed = job.completed?.length ?? 0;
  el("collection-summary").innerHTML = "";
  const sections = new Set([...(job.items ?? []), ...(job.looseFiles ?? [])].map(item => item.section).filter(Boolean)).size;
  const values = [[sections, "разделов обнаружено"], [items, "материалов обнаружено"], [completed, "материалов обработано"], [job.visited?.length ?? 0, "страниц LMS просмотрено"]];
  for (const [value, label] of values) {
    const card = document.createElement("div"); card.className = "summary-card";
    const number = document.createElement("strong"); number.textContent = String(value);
    const text = document.createElement("span"); text.textContent = label;
    card.append(number, text); el("collection-summary").append(card);
  }
  const count = Math.max(1, items + (job.phase === "discover" ? job.queue?.length ?? 0 : 0));
  const percent = job.phase === "done" ? 100 : Math.min(96, Math.round((completed / count) * 100));
  el("progress-track").hidden = false;
  el("progress-fill").style.width = `${percent}%`;
}

async function loadSourceTab() {
  const saved = await chrome.storage.local.get("sourceTabId");
  let tab = null;
  if (Number.isInteger(saved.sourceTabId)) {
    try { tab = await chrome.tabs.get(saved.sourceTabId); } catch {}
  }
  if (!tab || !isLmsUrl(tab.url ?? "")) {
    const matches = (await Promise.all([...new Set([LMS_ORIGIN, "https://lms.dvfu.ru"])].map(origin => chrome.tabs.query({ url: `${origin}/*` })))).flat();
    tab = matches.find(candidate => candidate.id !== undefined) ?? null;
  }
  state.sourceTabId = tab?.id ?? null;
  if (state.sourceTabId !== null) await chrome.storage.local.set({ sourceTabId: state.sourceTabId });
  el("source-label").textContent = tab ? `Источник: ${tab.title || new URL(tab.url).pathname}` : "Откройте список дисциплин в LMS. Вход выполняется в обычной вкладке LMS.";
}

async function openLms() {
  let tab = null;
  if (state.sourceTabId !== null) {
    try { tab = await chrome.tabs.get(state.sourceTabId); } catch {}
  }
  if (!tab) tab = await chrome.tabs.create({ url: `${LMS_ORIGIN}/education/listener/`, active: true });
  else await chrome.tabs.update(tab.id, { active: true });
  state.sourceTabId = tab.id;
  await chrome.storage.local.set({ sourceTabId: tab.id });
  setStatus("Откройте список дисциплин в LMS, затем вернитесь сюда и нажмите сканирование.");
}

async function ensureScript(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
}

async function scanOpenTab(tabId) {
  await ensureScript(tabId);
  const response = await chrome.tabs.sendMessage(tabId, { type: "scan-page" });
  if (!response?.ok) throw new Error(response?.error || "Не удалось прочитать открытую страницу LMS");
  return response.page;
}

function isAuthenticationPage(url) {
  try { return /(?:login|log-in|sign-in|sso|oauth|auth)/i.test(new URL(url).pathname); }
  catch { return false; }
}

function exportUrl(value) {
  try {
    const url = new URL(value);
    for (const name of [...url.searchParams.keys()]) if (/(?:token|signature|^sig$|auth|session|credential|x-amz-)/i.test(name)) url.searchParams.delete(name);
    if (isLmsUrl(url.href)) url.search = "";
    url.hash = "";
    return url.href;
  } catch { return String(value ?? ""); }
}

async function withLmsTab(url, action) {
  const target = normalizeLmsUrl(url);
  if (!target) throw new Error("Разрешены только найденные страницы LMS ДВФУ");
  const tab = await chrome.tabs.create({ url: target, active: false });
  try {
    let current;
    for (let attempt = 0; attempt < 160; attempt++) {
      try { current = await chrome.tabs.get(tab.id); } catch { throw new Error("Вкладка LMS закрылась во время чтения"); }
      if (current.status === "complete") break;
      await wait(250);
    }
    if (!current || current.status !== "complete") throw new Error("Страница LMS не загрузилась за 40 секунд");
    if (!isLmsUrl(current.url ?? "") || isAuthenticationPage(current.url)) {
      throw new Error("LMS перенаправила на страницу входа. Войдите в LMS в обычной вкладке и повторите сбор.");
    }
    await wait(700);
    await ensureScript(tab.id);
    return await action(tab.id, current.url);
  } finally {
    try { await chrome.tabs.remove(tab.id); } catch {}
  }
}

async function scanPageInTab(tabId) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await chrome.tabs.sendMessage(tabId, { type: "scan-page" });
    if (!response?.ok) throw new Error(response?.error || "Страница не вернула данные");
    if (pageHasUsefulContent(response.page)) return response.page;
    await wait(500);
  }
  throw new Error("Не удалось дождаться содержимого страницы LMS. Возможно, список курса ещё загружается или LMS оставила страницу пустой.");
}

async function scanCourses() {
  setBusy(true); setStatus("Читаю доступные ссылки на дисциплины…", "working");
  try {
    await loadSourceTab();
    if (state.sourceTabId === null) throw new Error("Не найдена открытая вкладка LMS. Нажмите «Открыть LMS» и войдите обычным способом.");
    const page = await scanOpenTab(state.sourceTabId);
    const byUrl = new Map();
    for (const link of page.links) {
      if (link.kind !== "course") continue;
      const url = normalizeLmsUrl(link.url);
      if (!url) continue;
      const id = sessionIdFromUrl(url) || url;
      const existing = byUrl.get(id);
      const preferred = !existing || /\/course_sessions\/\d+/.test(new URL(url).pathname);
      if (preferred) byUrl.set(id, { ...link, url, title: link.title || "Дисциплина" });
    }
    state.courses = [...byUrl.values()];
    const select = el("course-select"); select.innerHTML = "";
    if (!state.courses.length) {
      const option = document.createElement("option"); option.value = ""; option.textContent = "На этой странице дисциплины не найдены"; select.append(option);
      el("start-collection").disabled = true;
      setStatus("Ссылки на дисциплины не найдены. Откройте страницу со списком дисциплин LMS.", "error");
      log(`На странице «${page.title}» не найдено видимых ссылок на дисциплины.`, true);
      return;
    }
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = `Найдено дисциплин: ${state.courses.length}`; select.append(placeholder);
    state.courses.forEach((course, index) => {
      const option = document.createElement("option"); option.value = String(index); option.textContent = course.title; select.append(option);
    });
    el("start-collection").disabled = true;
    setStatus(`Найдено ${state.courses.length} дисциплин. Выберите одну для сбора.`, "done");
    log(`На «${page.title}» найдены дисциплины: ${state.courses.length}.`);
  } catch (error) { setStatus(errorMessage(error), "error"); log(errorMessage(error), true); }
  finally { setBusy(false); el("start-collection").disabled = el("course-select").value === ""; }
}

function selectCourse() { el("start-collection").disabled = el("course-select").value === "" || state.busy; }

function isCoursePageFor(url, courseSessionId) {
  const session = sessionIdFromUrl(url);
  return !!session && !!courseSessionId && session === courseSessionId && /\/education\/listener\//.test(new URL(url).pathname);
}

function newJob(course) {
  const session = sessionIdFromUrl(course.url);
  const playerUrl = session ? `${new URL(course.url).origin}/education/listener/course_player/sessions/${session}` : null;
  return {
    version: 1,
    course: { title: course.title, url: course.url },
    phase: "discover",
    queue: [...new Set([course.url, playerUrl].filter(Boolean))], visited: [], items: [], looseFiles: [], completed: [], warnings: [], unavailablePages: [],
    startedAt: Date.now(), currentUrl: null, currentMaterialUrl: null, nextOrder: 0
  };
}

async function discoverCourse(job) {
  const session = sessionIdFromUrl(job.course.url);
  const visited = new Set(job.visited ?? []);
  const queued = new Set(job.queue ?? []);
  if (job.currentUrl && !visited.has(job.currentUrl) && !queued.has(job.currentUrl)) job.queue.unshift(job.currentUrl);
  job.currentUrl = null;
  while (job.queue.length) {
    const url = job.queue.shift();
    if (visited.has(url)) continue;
    job.currentUrl = url;
    await saveJob(job);
    setStatus(`Ищу разделы и материалы: просмотрено ${visited.size + 1} страниц LMS…`, "working");
    let page;
    try { page = await withLmsTab(url, tabId => scanPageInTab(tabId)); }
    catch (error) {
      if (/не показала содержимое после загрузки|не удалось дождаться содержимого страницы LMS/i.test(errorMessage(error))) {
        visited.add(url);
        job.visited = [...visited];
        job.currentUrl = null;
        job.unavailablePages.push({ url, reason: errorMessage(error) });
        await saveJob(job);
        log(`Страница не показала содержимое и отмечена в манифесте: ${url}`, true);
        continue;
      }
      job.queue.unshift(url); job.currentUrl = null; await saveJob(job); throw error;
    }
    visited.add(url);
    job.visited = [...visited];
    job.currentUrl = null;
    for (const link of page.links) {
      const normalized = normalizeLmsUrl(link.url);
      if (!normalized) continue;
      if (link.kind === "material") {
        const sessionId = sessionIdFromUrl(normalized);
        if (sessionId && session && sessionId !== session) continue;
        if (!job.items.some(item => item.url === normalized)) {
          job.items.push({ title: link.title || "Материал", url: normalized, section: link.section || "Без раздела", order: job.nextOrder++ });
        }
      } else if (link.kind === "file") {
        if (!job.looseFiles.some(file => file.url === normalized)) job.looseFiles.push({ title: link.title, url: normalized, section: link.section || "Материалы курса", order: job.nextOrder++ });
      } else if (link.kind === "course" || isCoursePageFor(normalized, session)) {
        if (isCoursePageFor(normalized, session) && !visited.has(normalized) && !queued.has(normalized)) {
          job.queue.push(normalized); queued.add(normalized);
        }
      }
    }
    await saveJob(job);
    log(`Страница «${page.title}»: обнаружено ${page.links.filter(item => item.kind === "material").length} материалов и ${page.links.filter(item => item.kind === "file").length} файлов.`);
  }
  job.items.sort(compareOrder);
  job.looseFiles.sort(compareOrder);
  job.phase = "collect";
  await saveJob(job);
  log(`Обнаружение завершено: ${job.items.length} материалов, ${job.looseFiles.length} отдельных файлов.`);
}

function dispositionName(header) {
  if (!header) return null;
  const utf = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  if (utf) { try { return safeName(decodeURIComponent(utf.replace(/^"|"$/g, ""))); } catch {} }
  const plain = header.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  return plain ? safeName((plain[1] || plain[2]).trim()) : null;
}

async function downloadAttachment(link, parent, order) {
  const sourceUrl = normalizeLmsUrl(link.url);
  const fallbackName = link.downloadName || fileNameFromUrl(link.url, link.title || "attachment");
  const key = `file:${parent}:${link.url}`;
  const existing = await getArtifact(key);
  if (existing && existing.status !== "unavailable") return existing;
  const record = { key, kind: "original", parent, sourceUrl: link.url, title: link.title || fallbackName, filename: fallbackName, section: link.section || "Без раздела", order, mimeType: "application/octet-stream", status: "link-only", blob: null, savedAt: Date.now() };
  if (!sourceUrl) {
    record.status = "external-link";
    await putArtifact(record);
    return record;
  }
  try {
    const response = await fetch(sourceUrl, { credentials: "include", redirect: "follow" });
    if (response.status === 401 || response.status === 403) throw new Error(`Доступ запрещён сервером (${response.status})`);
    if (!response.ok) throw new Error(`Сервер вернул ${response.status}`);
    if (!isLmsUrl(response.url) || isAuthenticationPage(response.url)) throw new Error("LMS перенаправила загрузку на страницу входа");
    const blob = await response.blob();
    if (!blob.size) throw new Error("Сервер вернул пустой файл");
    record.filename = dispositionName(response.headers.get("content-disposition")) || record.filename;
    record.mimeType = blob.type || response.headers.get("content-type") || "application/octet-stream";
    record.type = typeFromFileName(record.filename, record.mimeType);
    if (String(record.mimeType).toLowerCase().includes("text/html") && ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx"].includes(record.type)) throw new Error("Ссылка вернула HTML вместо исходного файла");
    record.blob = blob;
    record.status = "downloaded";
  } catch (error) {
    record.status = "unavailable";
    record.error = errorMessage(error);
  }
  await putArtifact(record);
  return record;
}

async function collectMaterial(job, item, index) {
  const key = materialKey(item.url);
  const saved = await getArtifact(key);
  if (saved?.status === "complete") return saved;
  const record = {
    key, kind: "material", url: item.url, title: item.title, section: item.section,
    order: item.order, status: "collecting", bodyText: "", html: "", links: [], attachments: [],
    savedAt: Date.now()
  };
  await withLmsTab(item.url, async (tabId, finalUrl) => {
    const page = await scanPageInTab(tabId);
    record.url = finalUrl;
    record.title = page.heading || item.title || page.title;
    record.bodyText = page.bodyText || "";
    record.html = page.html || "";
    record.links = page.links.filter(link => link.kind === "external" || link.kind === "page").map(link => ({ title: link.title, url: link.url, kind: link.kind }));
    record.media = page.media ?? [];
    record.materialType = page.pdfViewer?.detected ? "embedded-pdf"
      : /задан|assignment|контрольн|тест/i.test(record.title + " " + record.bodyText) ? "assignment"
      : page.links.some(link => link.kind === "file") && !record.bodyText ? "attachment-only"
      : record.bodyText || page.links.length || page.media?.length ? "html-text" : "unknown";
    if (page.pdfViewer?.detected) {
      record.viewer = { detected: true, source: page.pdfViewer.source, status: "capturing" };
      await putArtifact(record);
      try {
        const response = await chrome.tabs.sendMessage(tabId, { type: "capture-pdf-viewer" });
        if (!response?.ok) throw new Error(response?.error || "PDF viewer не сохранил страницы");
        record.viewer = { detected: true, source: page.pdfViewer.source, status: "complete", saved: response.saved, total: response.total };
      } catch (error) {
        record.viewer = { detected: true, source: page.pdfViewer.source, status: "incomplete", error: errorMessage(error) };
      }
    }
    const files = [
      ...page.links.filter(link => link.kind === "file"),
      ...(page.media ?? []).filter(link => link.kind === "pdf-viewer-source").map(link => ({ ...link, kind: "file", downloadName: fileNameFromUrl(link.url, link.title || "document.pdf") }))
    ];
    for (const attachment of files) {
      const file = await downloadAttachment(attachment, item.url, item.order * 1000 + record.attachments.length);
      record.attachments.push(file.key);
    }
    record.status = "complete";
    record.collectedAt = Date.now();
    await putArtifact(record);
  });
  return record;
}

async function runCollection(job) {
  if (job.phase === "discover") await discoverCourse(job);
  if (job.phase !== "collect") return;
  if (!job.items.length && !job.looseFiles.length) {
    job.phase = "done";
    await saveJob(job);
    setStatus("Материалы не найдены. Сбор не удался: откройте страницу курса в LMS и повторите попытку.", "error");
    log("Пустой результат не считается успешным сбором. Проверьте, что в LMS открыт раздел «Содержание курса».", true);
    return;
  }
  const completed = new Set(job.completed ?? []);
  for (let index = 0; index < job.items.length; index++) {
    const item = job.items[index];
    if (completed.has(item.url)) continue;
    job.currentMaterialUrl = item.url;
    await saveJob(job);
    setStatus(`Собираю материал ${index + 1} из ${job.items.length}: ${item.title}`, "working");
    try {
      const result = await collectMaterial(job, item, index);
      completed.add(item.url);
      job.completed = [...completed];
      await saveJob(job);
      log(`Готово: ${result.title}${result.viewer?.detected ? `; встроенный PDF: ${result.viewer.status}` : ""}.`);
    } catch (error) {
      job.currentMaterialUrl = item.url;
      job.warnings.push(`${item.title}: ${errorMessage(error)}`);
      await saveJob(job);
      log(`${item.title}: ${errorMessage(error)}`, true);
    }
  }
  for (const file of job.looseFiles ?? []) {
    const key = `file:course:${file.url}`;
    const existing = await getArtifact(key);
    if (existing && existing.status !== "unavailable") continue;
    const result = await downloadAttachment(file, "course", file.order);
    log(result.status === "downloaded" ? `Скачан файл курса: ${result.filename}.` : `Файл курса ${result.filename}: ${result.status}.`, result.status === "unavailable");
  }
  job.currentMaterialUrl = null;
  const pending = job.items.filter(item => !completed.has(item.url));
  const unavailable = (await getAllArtifacts()).filter(item => item.kind === "original" && item.status === "unavailable");
  if (unavailable.length) {
    for (const file of unavailable) {
      await downloadAttachment({ url: file.sourceUrl, title: file.title, downloadName: file.filename, section: file.section }, file.parent, file.order);
    }
  }
  const stillUnavailable = (await getAllArtifacts()).filter(item => item.kind === "original" && item.status === "unavailable");
  if (pending.length || stillUnavailable.length) {
    job.phase = "collect";
    await saveJob(job);
    setStatus(`Сбор приостановлен: материалов не обработано ${pending.length}, недоступных файлов ${stillUnavailable.length}. Можно продолжить позже.`, "error");
    return;
  }
  job.phase = "done";
  await saveJob(job);
  el("progress-fill").style.width = "100%";
  setStatus("Сбор завершён. Проверьте список ошибок и скачайте ZIP и PDF.", "done");
  log(`Сбор завершён: ${job.completed.length} из ${job.items.length} материалов обработано.`);
}

async function startCollection() {
  const index = Number(el("course-select").value);
  const course = state.courses[index];
  if (!course) return;
  setBusy(true); setStatus("Запускаю обнаружение материалов…", "working");
  try {
    const job = newJob(course);
    await saveJob(job);
    await runCollection(job);
  } catch (error) { setStatus(errorMessage(error), "error"); log(errorMessage(error), true); }
  finally { setBusy(false); const { collectorJob } = await chrome.storage.local.get("collectorJob"); renderJob(collectorJob); }
}

async function resumeCollection() {
  setBusy(true); setStatus("Возобновляю сбор с локально сохранённого прогресса…", "working");
  try {
    const { collectorJob } = await chrome.storage.local.get("collectorJob");
    if (!collectorJob) throw new Error("Локальный прогресс не найден");
    await runCollection(collectorJob);
  } catch (error) { setStatus(errorMessage(error), "error"); log(errorMessage(error), true); }
  finally { setBusy(false); const { collectorJob } = await chrome.storage.local.get("collectorJob"); renderJob(collectorJob); }
}

async function saveOpenViewer() {
  setBusy(true); setStatus("Сохраняю страницы встроенного PDF…", "working");
  try {
    await loadSourceTab();
    if (state.sourceTabId === null) throw new Error("Нет открытой вкладки LMS");
    await ensureScript(state.sourceTabId);
    const response = await chrome.tabs.sendMessage(state.sourceTabId, { type: "capture-pdf-viewer" });
    if (!response?.ok) throw new Error(response?.error || "Не удалось сохранить PDF viewer");
    setStatus(`Отдельный механизм сохранил ${response.saved} из ${response.total} страниц PDF.`, "done");
    log(`Встроенный PDF: сохранено ${response.saved} из ${response.total} страниц.`);
  } catch (error) { setStatus(errorMessage(error), "error"); log(errorMessage(error), true); }
  finally { setBusy(false); }
}

function bytesFromDataUrl(dataUrl) {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function viewerImagesFor(material, allArtifacts) {
  return allArtifacts.filter(item => item.kind === "viewer-page" && item.materialUrl === material.url)
    .sort((a, b) => a.page - b.page);
}

async function exportCourse() {
  setBusy(true); setStatus("Готовлю архив и единый PDF…", "working");
  try {
    const { collectorJob: job } = await chrome.storage.local.get("collectorJob");
    if (!job) throw new Error("Нет собранной дисциплины");
    const artifacts = await getAllArtifacts();
    const materialArtifacts = new Map(artifacts.filter(item => item.kind === "material").map(item => [item.key, item]));
    const filesByKey = new Map(artifacts.map(item => [item.key, item]));
    const courseName = safeName(job.course.title, "discipline");
    const zipEntries = [];
    const manifestMaterials = [];
    const pdfImages = [];
    const readme = [
      "DVFU LMS Collector — локальный экспорт",
      `Дисциплина: ${job.course.title}`,
      `Источник: ${exportUrl(job.course.url)}`,
      `Материалы: ${job.items.length}`,
      "Порядок файлов соответствует порядку обнаружения в LMS.",
      "Ссылки и файлы сохранены только тогда, когда они доступны в авторизованной сессии браузера."
    ];
    for (const item of [...job.items].sort(compareOrder)) {
      const record = materialArtifacts.get(materialKey(item.url));
      const index = String(item.order + 1).padStart(3, "0");
      const folder = `materials/${index}-${safeName(item.section, "section")}`;
      const title = safeName(record?.title || item.title, "material");
      const attachments = (record?.attachments ?? []).map(key => filesByKey.get(key)).filter(Boolean);
      const viewerPages = viewerImagesFor(record ?? item, artifacts);
      const materialManifest = {
        order: item.order,
        section: item.section,
        title: record?.title || item.title,
        url: exportUrl(item.url),
        type: record?.materialType || "unknown",
        status: record?.status || "not-collected",
        files: attachments.map(file => ({ name: file.filename, status: file.status, type: file.type || typeFromFileName(file.filename, file.mimeType), url: exportUrl(file.sourceUrl) })),
        viewer: record?.viewer ? { ...record.viewer, source: record.viewer.source ? exportUrl(record.viewer.source) : null } : null,
        links: (record?.links ?? []).map(link => ({ ...link, url: exportUrl(link.url) })),
        media: (record?.media ?? []).map(link => ({ ...link, url: exportUrl(link.url) }))
      };
      manifestMaterials.push(materialManifest);
      let text = record?.bodyText || "";
      if (record?.html) zipEntries.push({ name: `${folder}/${title}.html`, data: record.html });
      if (text) zipEntries.push({ name: `${folder}/${title}.txt`, data: text });
      if (!text) text = "Содержимое не удалось прочитать как текст. Проверьте исходный материал в LMS или сохранённый файл в этом архиве.";
      const pdfText = [`${item.section} · ${record?.title || item.title}`, `Источник: ${exportUrl(item.url)}`, "", text];
      for (const file of attachments) {
        const safeFile = safeName(file.filename, "attachment");
        if (file.blob instanceof Blob) {
          zipEntries.push({ name: `${folder}/files/${String(file.order + 1).padStart(3, "0")}-${safeFile}`, data: file.blob });
          const fileType = file.type || typeFromFileName(safeFile, file.mimeType);
          if (["docx", "pptx", "xlsx"].includes(fileType)) {
            try {
              const extracted = await extractOfficeText(file.blob, fileType);
              if (extracted.trim()) pdfText.push(`\nИзвлечённый текст из ${safeFile}:\n${extracted}`);
            } catch (error) { pdfText.push(`\nФайл ${safeFile} сохранён как оригинал; извлечь текст не удалось: ${errorMessage(error)}`); }
          } else if (["doc", "ppt", "xls", "pdf"].includes(fileType)) pdfText.push(`\nИсходный файл сохранён в ZIP: ${safeFile}.`);
        } else {
          pdfText.push(`\nСсылка на файл: ${safeFile} — ${file.status}${file.error ? ` (${file.error})` : ""}.`);
        }
      }
      if (record?.links?.length || record?.media?.length) {
        const links = [...(record.links ?? []), ...(record.media ?? [])].map(link => `${link.title || "Ссылка"}: ${exportUrl(link.url)}`);
        zipEntries.push({ name: `${folder}/links.txt`, data: links.join("\n") });
      }
      const textPages = await renderTextImages(pdfText.join("\n").split("\n"), `${index} · ${record?.title || item.title}`);
      pdfImages.push(...textPages);
      for (const page of viewerPages) {
        if (page.blob instanceof Blob) pdfImages.push({ bytes: page.blob, width: page.width, height: page.height });
      }
      if (record?.viewer?.status === "incomplete") readme.push(`PDF viewer не собран полностью: ${record.title} — ${record.viewer.error}`);
      if (!record) readme.push(`Не удалось получить страницу материала: ${item.title}`);
    }
    for (const file of artifacts.filter(item => item.kind === "original" && item.parent === "course")) {
      const path = `course-files/${String(file.order + 1).padStart(3, "0")}-${safeName(file.section, "section")}/${safeName(file.filename, "attachment")}`;
      if (file.blob instanceof Blob) zipEntries.push({ name: path, data: file.blob });
      manifestMaterials.push({ order: file.order, title: file.title, type: file.type || typeFromFileName(file.filename, file.mimeType), status: file.status, url: exportUrl(file.sourceUrl) });
    }
    const manifest = {
      schema: "dvfu-lms-collector-export-v1",
      createdAt: new Date().toISOString(),
      course: { title: job.course.title, url: exportUrl(job.course.url) },
      items: manifestMaterials.sort(compareOrder),
      warnings: job.warnings ?? [],
      unavailablePages: job.unavailablePages ?? [],
      limitations: [
        "DOC, PPT и XLS сохранены как оригиналы; преобразование этих старых форматов не выполняется.",
        "Видео не скачивается: архив содержит найденную ссылку.",
        "Для PDF, который LMS показывает без доступного оригинала, применён отдельный снимок страниц viewer.",
        "PDF оригиналы, которые не были отрисованы в доступном viewer, находятся в ZIP и не включаются в единый study PDF."
      ]
    };
    for (const page of job.unavailablePages ?? []) readme.push(`Страница LMS не отдала содержимое: ${exportUrl(page.url)} — ${page.reason}`);
    zipEntries.unshift({ name: "README.txt", data: readme.join("\n") });
    zipEntries.unshift({ name: "manifest.json", data: JSON.stringify(manifest, null, 2) });
    if (!pdfImages.length) pdfImages.push(...await renderTextImages(["Материалы не удалось преобразовать в содержательные страницы. Проверьте ZIP и сохранённые оригиналы."], courseName));
    const studyPdf = buildImagePdf(pdfImages);
    zipEntries.push({ name: `${courseName}-study.pdf`, data: studyPdf });
    const archive = await makeZip(zipEntries);
    const archiveUrl = URL.createObjectURL(archive);
    const pdfUrl = URL.createObjectURL(studyPdf);
    try {
      await chrome.downloads.download({ url: archiveUrl, filename: `${courseName}.zip`, saveAs: false, conflictAction: "uniquify" });
      await chrome.downloads.download({ url: pdfUrl, filename: `${courseName}-study.pdf`, saveAs: false, conflictAction: "uniquify" });
    } finally {
      setTimeout(() => { URL.revokeObjectURL(archiveUrl); URL.revokeObjectURL(pdfUrl); }, 60000);
    }
    setStatus(`Экспорт готов: ${zipEntries.length} элементов в ZIP и ${pdfImages.length} страниц в PDF.`, "done");
    log(`Подготовлены ${courseName}.zip и ${courseName}-study.pdf.`);
  } catch (error) { setStatus(errorMessage(error), "error"); log(errorMessage(error), true); }
  finally { setBusy(false); const { collectorJob } = await chrome.storage.local.get("collectorJob"); renderJob(collectorJob); }
}

async function initialize() {
  el("scan-courses").addEventListener("click", scanCourses);
  el("open-lms").addEventListener("click", openLms);
  el("course-select").addEventListener("change", selectCourse);
  el("start-collection").addEventListener("click", startCollection);
  el("resume-collection").addEventListener("click", resumeCollection);
  el("save-viewer").addEventListener("click", saveOpenViewer);
  el("export-course").addEventListener("click", exportCourse);
  await loadSourceTab();
  const { collectorJob } = await chrome.storage.local.get("collectorJob");
  renderJob(collectorJob);
  if (collectorJob?.phase === "done") setStatus(`Последний сбор завершён: ${collectorJob.course.title}.`, "done");
  else if (collectorJob) setStatus(`Сохранён прогресс: ${collectorJob.course.title}. Можно продолжить.`, "working");
}

initialize().catch(error => setStatus(errorMessage(error), "error"));
