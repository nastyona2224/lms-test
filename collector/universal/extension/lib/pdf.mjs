const encoder = new TextEncoder();
const concat = parts => {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
};

export function buildImagePdf(images, width = 1240, height = 1754) {
  if (!images.length) throw new Error("Для PDF нет страниц");
  const objects = [];
  const pageIds = [];
  const pagesId = 2;
  const catalogId = 1;
  let nextId = 3;
  for (const image of images) {
    const pageId = nextId++;
    const imageId = nextId++;
    const contentId = nextId++;
    const imageWidth = image.width ?? width;
    const imageHeight = image.height ?? height;
    const scale = Math.min(595 / imageWidth, 842 / imageHeight);
    const drawWidth = imageWidth * scale;
    const drawHeight = imageHeight * scale;
    const left = (595 - drawWidth) / 2;
    const bottom = (842 - drawHeight) / 2;
    pageIds.push(pageId);
    objects.push({ id: pageId, body: encoder.encode(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`) });
    const jpeg = image.bytes instanceof Blob ? image.bytes : image.bytes instanceof Uint8Array ? image.bytes : new Uint8Array(image.bytes);
    const jpegLength = jpeg instanceof Blob ? jpeg.size : jpeg.length;
    objects.push({ id: imageId, stream: jpeg, dictionary: `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegLength} >>` });
    const content = encoder.encode(`q\n${drawWidth.toFixed(3)} 0 0 ${drawHeight.toFixed(3)} ${left.toFixed(3)} ${bottom.toFixed(3)} cm\n/Im0 Do\nQ\n`);
    objects.push({ id: contentId, stream: content, dictionary: `<< /Length ${content.length} >>` });
  }
  objects.push({ id: pagesId, body: encoder.encode(`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] >>`) });
  objects.push({ id: catalogId, body: encoder.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`) });
  objects.sort((a, b) => a.id - b.id);
  const parts = [encoder.encode("%PDF-1.4\n%DVFU\n")];
  const offsets = new Array(nextId).fill(0);
  let cursor = parts[0].length;
  for (const object of objects) {
    offsets[object.id] = cursor;
    let bytes;
    if (object.stream) {
      const prefix = encoder.encode(`${object.id} 0 obj\n${object.dictionary}\nstream\n`);
      const suffix = encoder.encode("\nendstream\nendobj\n");
      bytes = [prefix, object.stream, suffix];
    } else bytes = concat([encoder.encode(`${object.id} 0 obj\n`), object.body, encoder.encode("\nendobj\n")]);
    parts.push(...(Array.isArray(bytes) ? bytes : [bytes]));
    cursor += Array.isArray(bytes) ? bytes.reduce((total, part) => total + (part instanceof Blob ? part.size : part.length), 0) : bytes.length;
  }
  const xrefOffset = cursor;
  let xref = `xref\n0 ${nextId}\n0000000000 65535 f \n`;
  for (let id = 1; id < nextId; id++) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${nextId} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  parts.push(encoder.encode(xref));
  return new Blob(parts, { type: "application/pdf" });
}

export async function renderTextImages(lines, title) {
  const width = 1240;
  const height = 1754;
  const margin = 76;
  const lineHeight = 32;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  const images = [];
  let pageNumber = 0;
  let y = 0;
  const newPage = () => {
    pageNumber++;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#14243a";
    context.font = "bold 34px Arial, sans-serif";
    context.fillText(String(title).slice(0, 80), margin, margin + 30, width - margin * 2);
    context.strokeStyle = "#d9e1ea";
    context.beginPath(); context.moveTo(margin, margin + 52); context.lineTo(width - margin, margin + 52); context.stroke();
    context.fillStyle = "#68788d";
    context.font = "18px Arial, sans-serif";
    context.fillText(`Страница ${pageNumber}`, margin, height - 38);
    y = margin + 94;
  };
  const save = async () => {
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Не удалось отобразить текст в PDF")), "image/jpeg", 0.9));
    images.push({ bytes: blob, width, height });
  };
  newPage();
  context.fillStyle = "#1b2735";
  context.font = "22px Arial, sans-serif";
  for (const source of lines) {
    const words = String(source ?? "").split(/\s+/);
    let line = "";
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (line && context.measureText(trial).width > width - margin * 2) {
        if (y > height - margin - lineHeight) { await save(); newPage(); context.fillStyle = "#1b2735"; context.font = "22px Arial, sans-serif"; }
        context.fillText(line, margin, y, width - margin * 2);
        y += lineHeight;
        line = word;
      } else line = trial;
    }
    if (line) {
      if (y > height - margin - lineHeight) { await save(); newPage(); context.fillStyle = "#1b2735"; context.font = "22px Arial, sans-serif"; }
      context.fillText(line, margin, y, width - margin * 2);
      y += lineHeight;
    } else y += lineHeight;
  }
  await save();
  return images;
}
