(() => {
  "use strict";
  const ROOT = "https://lms.dvfu.ru";
  if (location.origin !== ROOT) {
    alert("Откройте LMS ДВФУ и запустите сканер на странице курса или списка дисциплин.");
    return;
  }
  const clean = s => (s || "").replace(/\\s+/g, " ").trim();
  const abs = href => { try { return new URL(href, location.href).href; } catch { return ""; } };
  const idFrom = url => {
    const m = url.match(/\\/(?:course_sessions|materials)\\/(\\d+)(?:[/?#]|$)/);
    return m ? m[1] : "";
  };
  const visible = el => !!(el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  const records = new Map();
  function add(kind, url, title, source) {
    url = abs(url);
    if (!url || !url.startsWith(ROOT + "/")) return;
    const key = kind + "|" + url;
    const old = records.get(key);
    records.set(key, {
      kind, id: idFrom(url) || null,
      title: clean(title) || clean(old && old.title) || "(название не найдено)",
      url, source: source || "link"
    });
  }
  for (const a of document.querySelectorAll("a[href]")) {
    if (!visible(a)) continue;
    const url = abs(a.getAttribute("href"));
    if (/\\/course_sessions\\/\\d+/.test(url)) add("course", url, a.innerText || a.getAttribute("aria-label"), "anchor");
    else if (/\\/materials\\/\\d+/.test(url)) add("material", url, a.innerText || a.getAttribute("aria-label"), "anchor");
    else if (/\\/(?:attachments|files|uploads)\\//i.test(url)) add("file", url, a.innerText || a.getAttribute("download"), "anchor");
  }
  const nodes = [...document.querySelectorAll("button,[role=button],[data-testid],article,li")].filter(visible);
  for (const el of nodes) {
    const title = clean(el.innerText || el.getAttribute("aria-label"));
    if (!title) continue;
    const attrs = [...el.attributes].map(a => a.name + "=" + a.value).join(" ");
    const combined = title + " " + attrs;
    const match = combined.match(/(?:course_sessions|materials)[/\\s:=\"']+(\\d{4,})/i);
    if (!match) continue;
    const id = match[1];
    const isCourse = /course_sessions/i.test(combined);
    const session = location.pathname.match(/course_player\\/sessions\\/(\\d+)/);
    const url = isCourse
      ? ROOT + "/education/listener/course_sessions/" + id
      : ROOT + "/education/listener/course_player/sessions/" + (session ? session[1] : "") + "/materials/" + id;
    add(isCourse ? "course" : "material", url, title, "visible-card-attributes");
  }
  const result = {
    schema: "dvfu-lms-discovery-v1",
    capturedAt: new Date().toISOString(),
    page: { url: location.href, title: document.title },
    items: [...records.values()]
  };
  result.counts = result.items.reduce((o, x) => (o[x.kind] = (o[x.kind] || 0) + 1, o), {});
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = "dvfu-lms-discovery-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
  alert("Сканирование завершено.\\nДисциплин: " + (result.counts.course || 0) +
    "\\nМатериалов: " + (result.counts.material || 0) +
    "\\nФайлов: " + (result.counts.file || 0) +
    "\\n\\nСохранён JSON-отчёт. Это этап обнаружения, не скачивание материалов.");
})();