import assert from "node:assert/strict";
import { Blob as NodeBlob } from "node:buffer";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { TransformStream } from "node:stream/web";
globalThis.Blob ??= NodeBlob;
globalThis.DecompressionStream ??= class {
  constructor(format) {
    assert.equal(format, "deflate-raw");
    const chunks = [];
    return new TransformStream({
      transform(chunk) { chunks.push(Buffer.from(chunk)); },
      flush(controller) { controller.enqueue(inflateRawSync(Buffer.concat(chunks))); }
    });
  }
};
import {
  compareOrder, fileNameFromUrl, isLmsUrl, materialKey, materialRoute, normalizeLmsUrl, pageHasUsefulContent,
  safeName, sessionIdFromUrl, typeFromFileName, viewerPageKey
} from "../lib/core.mjs";
import { crc32, makeZip, readZipEntries } from "../lib/zip.mjs";
import { extractOfficeText } from "../lib/office.mjs";
import { buildImagePdf } from "../lib/pdf.mjs";

assert.equal(isLmsUrl("https://go.teachbase.ru/education/listener/home"), true);
assert.equal(isLmsUrl("https://lms.dvfu.ru/education/listener/home"), true);
assert.equal(isLmsUrl("https://example.org/education/listener/home"), false);
assert.equal(isLmsUrl("http://go.teachbase.ru/education/listener/home"), false);
assert.equal(normalizeLmsUrl("/education/listener/course_sessions/123"), "https://go.teachbase.ru/education/listener/course_sessions/123");
assert.equal(normalizeLmsUrl("https://example.org/file.pdf"), null);
assert.equal(sessionIdFromUrl("https://go.teachbase.ru/education/listener/course_player/sessions/4321/materials/99"), "4321");
assert.equal(pageHasUsefulContent({ bodyText: "Главная Моё обучение", links: [{ kind: "page" }] }, "https://lms.dvfu.ru/education/listener/course_sessions/123"), false);
assert.equal(pageHasUsefulContent({ heading: "Экономика", bodyText: "Содержание курса ".repeat(20), links: [] }, "https://lms.dvfu.ru/education/listener/course_sessions/123"), true);
assert.equal(pageHasUsefulContent({ bodyText: "", links: [{ kind: "material" }] }, "https://lms.dvfu.ru/education/listener/course_sessions/123"), true);
assert.deepEqual(materialRoute("https://go.teachbase.ru/education/listener/course_player/sessions/4321/materials/99"), { sessionId: "4321", materialId: "99" });
assert.equal(materialKey("https://go.teachbase.ru/materials/99"), "material:https://go.teachbase.ru/materials/99");
assert.equal(viewerPageKey("https://go.teachbase.ru/materials/99", 4), "viewer:https://go.teachbase.ru/materials/99:000004");
assert.equal(typeFromFileName("lecture.PDF"), "pdf");
assert.equal(typeFromFileName("notes.docx"), "docx");
assert.equal(typeFromFileName("slides.pptx"), "pptx");
assert.equal(typeFromFileName("table.xlsx"), "xlsx");
assert.equal(typeFromFileName("brief.html"), "html");
assert.equal(typeFromFileName("unknown.bin"), "unknown");
assert.equal(fileNameFromUrl("https://go.teachbase.ru/files/%D0%9B%D0%B5%D0%BA%D1%86%D0%B8%D1%8F%201.pdf"), "Лекция 1.pdf");
assert.ok(!/[\\/:*?"<>|]/.test(safeName("Тема/Неделя: 1?")));
assert.deepEqual([{ order: 4 }, { order: 1 }].sort(compareOrder).map(item => item.order), [1, 4]);

const zip = await makeZip([
  { name: "тест/имя.txt", data: "Привет, LMS" },
  { name: "empty.bin", data: new Uint8Array() }
]);
const unpacked = await readZipEntries(zip);
assert.equal(unpacked.length, 2);
assert.equal(unpacked[0].name, "тест/имя.txt");
assert.equal(new TextDecoder().decode(unpacked[0].data), "Привет, LMS");
assert.equal(unpacked[1].data.length, 0);
assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);

function u16(value) { return new Uint8Array([value & 255, (value >>> 8) & 255]); }
function u32(value) { return new Uint8Array([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]); }
function joinBytes(parts) { const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0)); let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.length; } return result; }
function makeDeflatedZip(name, text) {
  const nameBytes = new TextEncoder().encode(name);
  const data = new TextEncoder().encode(text);
  const packed = new Uint8Array(deflateRawSync(data));
  const crc = crc32(data);
  const local = joinBytes([u32(0x04034b50), u16(20), u16(0x0800), u16(8), u16(0), u16(0), u32(crc), u32(packed.length), u32(data.length), u16(nameBytes.length), u16(0), nameBytes, packed]);
  const central = joinBytes([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(8), u16(0), u16(0), u32(crc), u32(packed.length), u32(data.length), u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0), nameBytes]);
  const end = joinBytes([u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(central.length), u32(local.length), u16(0)]);
  return new Blob([local, central, end], { type: "application/zip" });
}
const compressed = await readZipEntries(makeDeflatedZip("word/document.xml", "<w:document><w:p><w:t>Сжатый DOCX</w:t></w:p></w:document>"));
assert.equal(new TextDecoder().decode(compressed[0].data), "<w:document><w:p><w:t>Сжатый DOCX</w:t></w:p></w:document>");
assert.equal(await extractOfficeText(makeDeflatedZip("word/document.xml", "<w:document><w:p><w:t>Сжатый DOCX</w:t></w:p></w:document>"), "docx"), "Сжатый DOCX");

const docx = await makeZip([{ name: "word/document.xml", data: "<w:document xmlns:w='urn:w'><w:body><w:p><w:r><w:t>Первый &amp; второй</w:t></w:r></w:p><w:p><w:r><w:t>Абзац два</w:t></w:r></w:p></w:body></w:document>" }]);
assert.equal(await extractOfficeText(docx, "docx"), "Первый & второй\nАбзац два");

const pptx = await makeZip([
  { name: "ppt/slides/slide2.xml", data: "<p:sld><a:t>Второй слайд</a:t></p:sld>" },
  { name: "ppt/slides/slide1.xml", data: "<p:sld><a:t>Первый слайд</a:t></p:sld>" }
]);
assert.equal(await extractOfficeText(pptx, "pptx"), "Слайд 1\nПервый слайд\n\nСлайд 2\nВторой слайд");

const xlsx = await makeZip([
  { name: "xl/sharedStrings.xml", data: "<sst><si><t>Предмет</t></si><si><t>Оценка</t></si></sst>" },
  { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row><c r="A2" t="inlineStr"><is><t>Экономика</t></is></c><c r="B2"><v>5</v></c></row></sheetData></worksheet>` }
]);
assert.equal(await extractOfficeText(xlsx, "xlsx"), "Лист 1\nПредмет\tОценка\nЭкономика\t5");

const pdf = buildImagePdf([{ bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9), width: 10, height: 10 }]);
const pdfText = new TextDecoder().decode(await pdf.arrayBuffer());
assert.ok(pdfText.startsWith("%PDF-1.4"));
assert.match(pdfText, /\/Count 1/);
assert.match(pdfText, /\/Subtype \/Image/);
const xrefMatch = pdfText.match(/startxref\n(\d+)\n%%EOF$/);
assert.ok(xrefMatch);
assert.equal(pdfText.slice(Number(xrefMatch[1]), Number(xrefMatch[1]) + 4), "xref");

console.log("smoke tests: 36 assertions passed");
