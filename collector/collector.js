(() => {
  "use strict";
  const MATERIALS = [
    ["О курсе. Введение в Макроэкономику", "3886169"],
    ["Лекция 1: Базовые показатели", "3967115"],
    ["Экономический рост: как управлять развитием", "3967117"],
    ["Почему экономики растут: модель Солоу без лишней математики", "3967119"],
    ["Эндогенный экономический рост", "3967120"],
    ["Догоняющее развитие и конвергенция", "3967121"],
    ["Единая теория роста: от Мальтуса к современному росту", "3967122"],
    ["От долгосрочного роста к краткосрочным колебаниям", "3967123"],
    ["Экономические циклы, безработица и инфляция", "3967124"],
    ["Деньги и банковская система", "3967125"]
  ];
  const DB_NAME = "DVFU_LMS_COLLECTOR";
  const STORE = "pages";
  const currentId = location.pathname.match(/\/materials\/(\d+)/)?.[1];
  if (!currentId) { alert("Открой материал курса в LMS перед запуском сборщика."); return; }

  const old = document.getElementById("dvfu-collector-panel");
  if (old) old.remove();
  const panel = document.createElement("section");
  panel.id = "dvfu-collector-panel";
  panel.style.cssText = "position:fixed;z-index:2147483647;right:10px;bottom:10px;width:min(340px,calc(100vw - 20px));max-height:75vh;overflow:auto;background:#fff;color:#111;border:2px solid #333;border-radius:12px;padding:12px;font:14px Arial;box-shadow:0 4px 24px #0006";
  panel.innerHTML = '<b>DVFU — сборщик материалов</b><div id="dvfu-status" style="margin:8px 0">Подключение к хранилищу…</div><div style="display:grid;gap:7px"><button id="dvfu-collect">Собрать страницы этого PDF</button><button id="dvfu-next">Открыть следующий материал</button><button id="dvfu-export">Сформировать общий документ</button><button id="dvfu-count">Проверить собранное</button><button id="dvfu-close">Закрыть панель</button></div><small style="display:block;margin-top:8px">После перехода на следующий материал запусти эту закладку ещё раз. Прогресс хранится в IndexedDB.</small>';
  document.body.appendChild(panel);
  const status = panel.querySelector("#dvfu-status");
  const say = s => { status.textContent = s; };
  const button = id => panel.querySelector("#" + id);
  const openDB = () => new Promise((resolve,reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, {keyPath:"key"});
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const put = async record => {
    const db = await openDB();
    await new Promise((resolve,reject) => {
      const tx = db.transaction(STORE,"readwrite");
      tx.objectStore(STORE).put(record);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  };
  const all = async () => {
    const db = await openDB();
    const result = await new Promise((resolve,reject) => {
      const req = db.transaction(STORE,"readonly").objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    db.close(); return result;
  };
  const wait = ms => new Promise(r => setTimeout(r,ms));
  const getCanvas = page => {
    const canvases = [...document.querySelectorAll("canvas.react-pdf__Page__canvas")];
    return canvases.find(c => Number(c.closest("[data-page-number]")?.getAttribute("data-page-number")) === page)
      || canvases.find(c => Number(c.getAttribute("data-page-number")) === page)
      || (page === Number(document.querySelector("input.pdf-controls__value")?.value) ? canvases.find(c => c.width > 500 && c.height > 300) : null);
  };
  const getTotal = () => {
    const input = document.querySelector("input.pdf-controls__value");
    const candidates = [input?.max, input?.getAttribute("max"), input?.getAttribute("aria-valuemax")];
    for (const x of candidates) if (x && /^\d+$/.test(String(x)) && Number(x)>0) return Number(x);
    const root = input?.parentElement?.parentElement || document.body;
    const text = (root.innerText || "").replace(/\s+/g," ");
    const patterns = [/\/\s*(\d{1,4})\b/, /из\s*(\d{1,4})/i, /of\s*(\d{1,4})/i];
    for (const re of patterns) { const m = text.match(re); if (m && Number(m[1])>0) return Number(m[1]); }
    return null;
  };
  const setPage = async page => {
    const input = document.querySelector("input.pdf-controls__value");
    if (!input) throw new Error("Не найдено поле номера страницы PDF.");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
    setter.call(input,String(page));
    input.dispatchEvent(new Event("input",{bubbles:true}));
    input.dispatchEvent(new Event("change",{bubbles:true}));
    input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
    input.dispatchEvent(new KeyboardEvent("keyup",{key:"Enter",bubbles:true}));
    input.blur();
    for (let i=0;i<35;i++) {
      await wait(250);
      const canvas = getCanvas(page);
      if (canvas && canvas.width>500 && canvas.height>300) return canvas;
    }
    throw new Error("Страница " + page + ": PDF не успел отрисоваться.");
  };
  const blobOf = canvas => new Promise((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Не удалось получить изображение страницы.")),"image/png"));
  const collect = async () => {
    const input = document.querySelector("input.pdf-controls__value");
    if (!input) throw new Error("На странице не найден PDF viewer. Возможно, это не PDF-материал.");
    const total = getTotal();
    if (!total) throw new Error("Не удалось надёжно определить общее число страниц. Сбор остановлен, чтобы не потерять страницы.");
    const title = MATERIALS.find(x=>x[1]===currentId)?.[0] || document.title;
    let done=0;
    for (let page=1; page<=total; page++) {
      say("Материал " + currentId + ": страница " + page + " из " + total);
      const canvas = await setPage(page);
      const blob = await blobOf(canvas);
      await put({key:currentId+":"+String(page).padStart(4,"0"),materialId:currentId,title,page,total,blob,savedAt:Date.now()});
      done++;
    }
    say("Готово: сохранено " + done + " страниц материала " + currentId + ".");
  };
  const dataUrl = blob => new Promise((resolve,reject) => {
    const reader = new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(blob);
  });
  button("dvfu-collect").onclick = async () => {
    button("dvfu-collect").disabled=true;
    try { await collect(); } catch(e) { say("Ошибка: " + e.message); }
    finally { button("dvfu-collect").disabled=false; }
  };
  button("dvfu-next").onclick = () => {
    const i=MATERIALS.findIndex(x=>x[1]===currentId);
    if (i<0 || i===MATERIALS.length-1) { say("Это последний материал в списке."); return; }
    location.href="/education/listener/course_player/sessions/1472957/materials/"+MATERIALS[i+1][1];
  };
  button("dvfu-count").onclick = async () => {
    try {
      const records=await all();
      const ids=[...new Set(records.map(x=>x.materialId))];
      say("В хранилище: " + records.length + " страниц; материалов: " + ids.length + " (" + ids.join(", ") + ").");
    } catch(e) { say("Ошибка хранилища: "+e.message); }
  };
  button("dvfu-export").onclick = async () => {
    button("dvfu-export").disabled=true;
    try {
      const records=(await all()).sort((a,b)=>MATERIALS.findIndex(x=>x[1]===a.materialId)-MATERIALS.findIndex(x=>x[1]===b.materialId) || a.page-b.page);
      if (!records.length) throw new Error("Сначала собери страницы хотя бы одного PDF.");
      const win=window.open("about:blank","_blank");
      if (!win) throw new Error("Браузер заблокировал окно экспорта. Разреши всплывающие окна для LMS и повтори.");
      win.document.write("<!doctype html><html><head><meta charset='utf-8'><title>Материалы макроэкономики — ДВФУ</title><style>@page{size:A4;margin:5mm}body{margin:0}figure{margin:0;page-break-after:always;break-after:page}img{display:block;width:100%;height:auto;max-height:287mm;object-fit:contain}figcaption{font:9px Arial;color:#555;text-align:center;margin:2mm}</style></head><body><h3>Материалы курса «Макроэкономика»</h3></body></html>");
      const body=win.document.body;
      for (const rec of records) {
        const fig=win.document.createElement("figure");
        const img=win.document.createElement("img");
        img.src=await dataUrl(rec.blob);
        fig.appendChild(img);
        const cap=win.document.createElement("figcaption");
        cap.textContent=rec.title+" — страница "+rec.page+" из "+rec.total;
        fig.appendChild(cap); body.appendChild(fig);
      }
      win.document.close();
      say("Документ подготовлен ("+records.length+" страниц). В открывшемся окне выбери печать → Сохранить как PDF.");
    } catch(e) { say("Ошибка экспорта: "+e.message); }
    finally { button("dvfu-export").disabled=false; }
  };
  button("dvfu-close").onclick=()=>panel.remove();
  say("Материал " + currentId + ". Готов к сбору.");
})();