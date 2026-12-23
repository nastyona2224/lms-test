(() => {
  if (window.__dvfuCollectorContentReady) return;
  window.__dvfuCollectorContentReady = true;

  const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
  const filePattern = /\.(?:pdf|docx?|pptx?|xlsx?|html?|txt|md|rtf|csv|mp4|webm|mov|m3u8)(?:[?#]|$)/i;
  const videoHost = /(?:youtube\.com|youtu\.be|vimeo\.com|rutube\.ru|vkvideo\.ru|vk\.com|player\.vimeo\.com)$/i;
  const allowedOrigins = new Set(["https://go.teachbase.ru", "https://lms.dvfu.ru"]);
  const visible = element => !!(element.getClientRects().length && getComputedStyle(element).visibility !== "hidden");
  const abs = value => { try { return new URL(value, location.href).href; } catch { return ""; } };

  function routeFor(url) {
    try {
      const parsed = new URL(url);
      if (videoHost.test(parsed.hostname) && /\.(?:mp4|webm|mov|m3u8)$/i.test(parsed.pathname)) return "external";
      if (filePattern.test(parsed.pathname) || /\/(?:attachments|files|uploads|download)(?:\/|$)/i.test(parsed.pathname)) return "file";
      if (/\.[a-z0-9]{1,8}$/i.test(parsed.pathname)) return "file";
      if (!allowedOrigins.has(parsed.origin)) return "external";
      if (/\/course_player\/sessions\/\d+\/(?:materials|assignments|tasks|tests)\/\d+/.test(parsed.pathname) || /\/(?:materials|assignments|tasks|tests)\/\d+/.test(parsed.pathname)) return "material";
      if (/\/course_sessions\/\d+/.test(parsed.pathname) || /\/course_player\/sessions\/\d+/.test(parsed.pathname)) return "course";
      return "page";
    } catch { return "unknown"; }
  }

  function sectionFor(anchor, headingList) {
    const container = anchor.closest("section, article, li, [role='region'], [data-section]");
    const anchorTitle = clean(anchor.innerText || anchor.getAttribute("aria-label") || anchor.getAttribute("title"));
    const localHeading = container ? [...container.querySelectorAll("h1,h2,h3,h4,h5,h6,[role='heading']")].map(node => clean(node.innerText)).find(text => text && text !== anchorTitle) : "";
    if (localHeading) return localHeading;
    const appearsBefore = item => !!(item.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING);
    let previous = headingList.filter(appearsBefore).at(-1);
    if (previous && clean(previous.innerText) === anchorTitle) {
      const level = /^H\d$/.test(previous.tagName) ? Number(previous.tagName.slice(1)) : 6;
      previous = headingList.filter(item => appearsBefore(item) && (/^H\d$/.test(item.tagName) ? Number(item.tagName.slice(1)) : 6) < level).at(-1);
    }
    return clean(previous?.innerText || "Без раздела");
  }

  function scanPage() {
    if (!allowedOrigins.has(location.origin)) throw new Error("Откройте страницу LMS ДВФУ");
    const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role='heading']")].filter(visible);
    const links = [];
    const seen = new Set();
    const candidates = [...document.querySelectorAll("a[href], [data-href], [data-url], [data-link], [data-target], [data-material-id], [data-content-id], button, [role='button']")].filter(visible);
    for (const element of candidates) {
      let raw = element.getAttribute("href") || element.getAttribute("data-href") || element.getAttribute("data-url") || element.getAttribute("data-link") || element.getAttribute("data-target");
      if (!raw) {
        const session = location.pathname.match(/\/(?:course_sessions|course_player\/sessions)\/(\d+)/)?.[1];
        const materialId = element.getAttribute("data-material-id") || element.getAttribute("data-content-id");
        const encodedRoute = [...element.attributes].map(attribute => `${attribute.name}=${attribute.value}`).join(" ").match(/(?:materials|assignments|tasks|tests)[^0-9]{0,24}(\d{4,})/i)?.[1];
        const id = materialId || encodedRoute;
        if (id && session) raw = `/education/listener/course_player/sessions/${session}/materials/${id}`;
      }
      if (!raw || raw.startsWith("#") || raw.startsWith("javascript:")) continue;
      const url = abs(raw);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      let host = "";
      try { host = new URL(url).hostname; } catch {}
      const text = clean(element.innerText || element.getAttribute("aria-label") || element.getAttribute("title") || element.getAttribute("download"));
      const inferredDownload = element.hasAttribute("download") || /(?:скачать|загрузить файл|download file)/i.test(text);
      const type = inferredDownload ? "file" : routeFor(url);
      if (type === "external" && !videoHost.test(host)) continue;
      if (type === "page" && !text) continue;
      links.push({
        kind: type,
        title: text || clean(element.getAttribute("download")) || decodeURIComponent(url.split("/").at(-1) || ""),
        url,
        section: sectionFor(element, headings),
        order: links.length,
        downloadName: clean(element.getAttribute("download")) || null
      });
    }
    const media = [...document.querySelectorAll("video[src], video source[src], iframe[src], object[data], embed[src]")].filter(visible).map(element => {
      const raw = element.getAttribute("src") || element.getAttribute("data");
      const url = raw ? abs(raw) : "";
      if (!url) return null;
      const kind = element.matches("video, video source") ? "video" : /\.pdf(?:[?#]|$)/i.test(url) ? "pdf-viewer-source" : "embedded-media";
      return { kind, title: clean(element.getAttribute("title") || element.getAttribute("aria-label")) || kind, url };
    }).filter(Boolean);
    const canvases = [...document.querySelectorAll("canvas")].filter(canvas => visible(canvas) && canvas.width > 200 && canvas.height > 200);
    const pdfViewer = {
      detected: !!(canvases.some(canvas => /pdf/i.test(canvas.className?.baseVal ?? canvas.className ?? "") || canvas.closest("[class*='pdf'],[data-testid*='pdf']")) || document.querySelector("input.pdf-controls__value") || media.some(item => item.kind === "pdf-viewer-source")),
      canvasCount: canvases.length,
      source: media.find(item => item.kind === "pdf-viewer-source")?.url ?? null
    };
    const contentRoot = document.querySelector("main,[role='main']") || document.body;
    const clone = contentRoot.cloneNode(true);
    clone.querySelectorAll("header,nav,[role='navigation'],[id*='header' i],[class*='header' i],[id*='profile' i],[class*='profile' i],[class*='account' i]").forEach(node => node.remove());
    const profileLink = clone.querySelector("a[href*='/profile']");
    const logoutLink = clone.querySelector("a[href$='/logout']");
    if (profileLink && logoutLink) {
      let parent = profileLink;
      for (let depth = 0; depth < 5 && parent && !parent.contains(logoutLink); depth++) parent = parent.parentElement;
      if (parent && parent !== clone && parent.contains(logoutLink)) parent.remove();
    }
    clone.querySelectorAll("script,form,button,input,textarea,select,iframe,object,embed").forEach(node => node.remove());
    for (const anchor of clone.querySelectorAll("a[href]")) {
      try {
        const parsed = new URL(anchor.getAttribute("href"), location.href);
        for (const name of [...parsed.searchParams.keys()]) if (/(?:token|signature|^sig$|auth|session|credential|x-amz-)/i.test(name)) parsed.searchParams.delete(name);
        anchor.setAttribute("href", `${parsed.origin === location.origin ? "" : parsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`);
      } catch {}
    }
    const bodyText = clean(clone?.innerText || clone?.textContent)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
      .replace(/\bID\s*:\s*\d+\b/gi, "")
      .slice(0, 750000);
    const heading = clean(document.querySelector("main h1,[role='main'] h1,h1,[role='heading'][aria-level='1']")?.innerText);
    return {
      url: location.href,
      title: clean(document.title || document.querySelector("h1")?.innerText || "Материал LMS"),
      heading,
      links,
      media,
      pdfViewer,
      bodyText,
      html: `<!doctype html><html lang="ru"><meta charset="utf-8"><base href="${(location.origin + location.pathname).replace(/"/g, "&quot;")}"><body>${clone.innerHTML.slice(0, 1000000)}</body></html>`
    };
  }

  function findPageInput() {
    return document.querySelector("input.pdf-controls__value")
      || document.querySelector("input[type='number'][aria-label*='page' i], input[type='number'][aria-label*='страниц' i]");
  }

  function pageCount(input) {
    const root = input?.closest("[class*='pdf'],[class*='viewer'],[role='application']") || input?.parentElement?.parentElement || document.body;
    const attributes = [input?.max, input?.getAttribute("max"), input?.getAttribute("aria-valuemax"), root?.getAttribute("data-page-count"), root?.getAttribute("data-total-pages")];
    for (const value of attributes) if (/^\d+$/.test(String(value ?? "")) && Number(value) > 0) return Number(value);
    const text = clean(root?.innerText || "");
    for (const pattern of [/\b\d+\s*\/\s*(\d{1,4})\b/, /\bиз\s*(\d{1,4})\b/i, /\bof\s*(\d{1,4})\b/i]) {
      const match = text.match(pattern);
      if (match && Number(match[1]) > 0) return Number(match[1]);
    }
    return null;
  }

  function currentCanvas(page, input) {
    const canvases = [...document.querySelectorAll("canvas")];
    return canvases.find(canvas => Number(canvas.closest("[data-page-number]")?.getAttribute("data-page-number")) === page)
      || (input && Number(input.value) === page ? canvases.find(canvas => canvas.width > 200 && canvas.height > 200) : null);
  }

  const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  async function waitForCanvas(page, input, beforeImage, requireChange) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const canvas = currentCanvas(page, input);
      const markedPage = canvas?.closest("[data-page-number]")?.getAttribute("data-page-number");
      if (canvas && canvas.width > 200 && canvas.height > 200 && (markedPage === null || markedPage === undefined || Number(markedPage) === page)) {
        if (!requireChange) return canvas;
        let currentImage;
        try { currentImage = canvas.toDataURL("image/jpeg", 0.35); }
        catch { throw new Error("Браузер не разрешил проверить отрисованную страницу PDF"); }
        if (currentImage !== beforeImage) return canvas;
      }
      await wait(250);
    }
    throw new Error(`Не удалось дождаться отрисовки страницы ${page}`);
  }

  async function captureViewer() {
    const input = findPageInput();
    if (!input) throw new Error("Встроенный PDF не предоставляет доступный счётчик страниц. Откройте оригинал, если LMS показывает кнопку скачивания.");
    const total = pageCount(input);
    if (!total) throw new Error("Не удалось определить число страниц PDF; сбор остановлен без предположения о размере файла.");
    const pageKey = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!pageKey) throw new Error("Не удалось управлять счётчиком страниц PDF");
    let saved = 0;
    for (let page = 1; page <= total; page++) {
      const existing = await chrome.runtime.sendMessage({ type: "viewer-page-exists", materialUrl: location.href, page, total });
      if (existing?.exists) { saved++; continue; }
      const beforePage = Number(input.value);
      const beforeCanvas = currentCanvas(beforePage, input);
      let beforeImage = null;
      if (beforeCanvas) {
        try { beforeImage = beforeCanvas.toDataURL("image/jpeg", 0.35); }
        catch { throw new Error("Браузер не разрешил проверить отрисованную страницу PDF"); }
      }
      pageKey.call(input, String(page));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
      input.blur();
      const canvas = await waitForCanvas(page, input, beforeImage, page !== beforePage);
      let dataUrl;
      try { dataUrl = canvas.toDataURL("image/jpeg", 0.88); }
      catch { throw new Error("Браузер не разрешил сохранить изображение PDF viewer"); }
      const result = await chrome.runtime.sendMessage({ type: "persist-viewer-page", materialUrl: location.href, page, total, width: canvas.width, height: canvas.height, dataUrl });
      if (!result?.ok) throw new Error(result?.error || "Не удалось сохранить страницу PDF");
      saved++;
    }
    return { saved, total };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "scan-page") {
      try { sendResponse({ ok: true, page: scanPage() }); }
      catch (error) { sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }); }
      return false;
    }
    if (message?.type === "capture-pdf-viewer") {
      captureViewer().then(result => sendResponse({ ok: true, ...result }))
        .catch(error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
      return true;
    }
    return false;
  });
})();
