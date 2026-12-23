import { getArtifact, putArtifact } from "./lib/store.mjs";
import { isLmsUrl, viewerPageKey } from "./lib/core.mjs";

chrome.action.onClicked.addListener(async tab => {
  if (tab?.id && isLmsUrl(tab.url ?? "")) {
    await chrome.storage.local.set({ sourceTabId: tab.id });
  }
  const appUrl = chrome.runtime.getURL("app.html");
  const existing = await chrome.tabs.query({ url: appUrl });
  if (existing[0]?.id) await chrome.tabs.update(existing[0].id, { active: true });
  else await chrome.tabs.create({ url: appUrl, active: true });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "viewer-page-exists") {
    if (!isLmsUrl(sender?.url ?? "")) { sendResponse({ exists: false }); return false; }
    getArtifact(viewerPageKey(message.materialUrl, message.page)).then(record => sendResponse({ exists: !!record && record.total === message.total })).catch(() => sendResponse({ exists: false }));
    return true;
  }
  if (message?.type !== "persist-viewer-page") return false;
  (async () => {
    if (!isLmsUrl(sender?.url ?? "")) throw new Error("Страница не принадлежит LMS ДВФУ");
    const match = String(message.dataUrl ?? "").match(/^data:image\/jpeg;base64,([a-z0-9+/=]+)$/i);
    if (!match) throw new Error("Не удалось получить изображение страницы PDF");
    const binary = atob(match[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: "image/jpeg" });
    await putArtifact({
      key: viewerPageKey(message.materialUrl, message.page),
      kind: "viewer-page",
      materialUrl: message.materialUrl,
      page: message.page,
      total: message.total,
      width: Number(message.width) || 1240,
      height: Number(message.height) || 1754,
      filename: `${String(message.page).padStart(4, "0")}.jpg`,
      mimeType: "image/jpeg",
      blob,
      savedAt: Date.now()
    });
    return { ok: true };
  })().then(sendResponse).catch(error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true;
});
