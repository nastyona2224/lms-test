import { readZipEntries } from "./zip.mjs";

function decodeXml(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code) => {
    const lower = code.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    const number = lower.startsWith("#x") ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
    return Number.isFinite(number) ? String.fromCodePoint(number) : entity;
  });
}

function textNodes(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...String(xml).matchAll(new RegExp(`<(?:(?:[a-zA-Z0-9_]+):)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:(?:[a-zA-Z0-9_]+):)?${escaped}\\s*>`, "g"))]
    .map(match => decodeXml(match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()))
    .filter(Boolean);
}

export async function extractOfficeText(blob, type) {
  const entries = await readZipEntries(blob);
  const byName = new Map(entries.map(entry => [entry.name, new TextDecoder().decode(entry.data)]));
  if (type === "docx") {
    const xml = byName.get("word/document.xml");
    if (!xml) throw new Error("В DOCX не найден основной текст документа");
    const paragraphs = [...xml.matchAll(/<(?:[a-zA-Z0-9_]+:)?p\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?p\s*>/g)]
      .map(match => textNodes(match[1], "t").join("")).filter(Boolean);
    return paragraphs.join("\n");
  }
  if (type === "pptx") {
    const slides = entries.map(entry => entry.name).filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => Number(a.match(/slide(\d+)/i)[1]) - Number(b.match(/slide(\d+)/i)[1]));
    if (!slides.length) throw new Error("В PPTX не найдены слайды");
    return slides.map((name, index) => `Слайд ${index + 1}\n${textNodes(byName.get(name), "t").join("\n")}`).join("\n\n");
  }
  if (type === "xlsx") {
    const shared = byName.has("xl/sharedStrings.xml")
      ? [...byName.get("xl/sharedStrings.xml").matchAll(/<(?:[a-zA-Z0-9_]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?si\s*>/g)]
        .map(match => textNodes(match[1], "t").join("")) : [];
    const sheets = entries.map(entry => entry.name).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort((a, b) => Number(a.match(/sheet(\d+)/i)[1]) - Number(b.match(/sheet(\d+)/i)[1]));
    if (!sheets.length) throw new Error("В XLSX не найдены листы");
    return sheets.map((name, index) => {
      const xml = byName.get(name);
      const rows = [...xml.matchAll(/<(?:[a-zA-Z0-9_]+:)?row\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?row\s*>/g)].map(row => {
        const cells = [...row[1].matchAll(/<(?:[a-zA-Z0-9_]+:)?c\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?c\s*>/g)].map(cell => {
          const value = cell[2].match(/<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v\s*>/)?.[1] ?? "";
          const inline = textNodes(cell[2], "t").join("");
          const type = cell[1].match(/\bt="([^"]+)"/)?.[1];
          if (type === "s") return shared[Number(value)] ?? value;
          return inline || decodeXml(value.replace(/<[^>]*>/g, "").trim());
        });
        return cells.join("\t");
      }).filter(Boolean);
      return `Лист ${index + 1}\n${rows.join("\n")}`;
    }).join("\n\n");
  }
  throw new Error("Извлечение текста из этого формата Office не поддерживается");
}
