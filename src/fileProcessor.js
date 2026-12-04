import { processPdf } from "./pdfProcessor";
import { fileKind, canAnalyze } from "./fileTypes";
export async function processFile(file, options = {}) {
  const kind = fileKind(file.name);
  if (kind === "pdf") return processPdf(file, options);
  const max = options.maxCharacters ?? 30000,
    limit = options.maxPages ?? 15;
  let pages = [],
    truncated = false,
    thumbnail = null;
  const add = (text) => {
    if (pages.length >= limit) {
      truncated = true;
      return;
    }
    pages.push({
      page: pages.length + 1,
      text: String(text).replace(/\0/g, ""),
    });
  };
  if (kind === "text") {
    const text = await file.text();
    for (let i = 0; i < text.length && i < max; i += 10000)
      add(text.slice(i, i + 10000));
    truncated ||= text.length > max;
  } else if (kind === "word") {
    const m = await import("mammoth");
    const r = await (m.default || m).extractRawText({
      arrayBuffer: await file.arrayBuffer(),
    });
    for (let i = 0; i < r.value.length && i < max; i += 10000)
      add(r.value.slice(i, i + 10000));
    truncated ||= r.value.length > max;
  } else if (kind === "spreadsheet") {
    const x = await import("xlsx");
    const w = x.read(await file.arrayBuffer(), {
      type: "array",
      sheetRows: 2000,
    });
    for (const name of w.SheetNames.slice(0, limit)) {
      const s = w.Sheets[name];
      add(name + "\n" + x.utils.sheet_to_csv(s));
      if (s["!fullref"]) truncated = true;
    }
    truncated ||= w.SheetNames.length > limit;
  } else if (kind === "slides") {
    const { default: Zip } = await import("jszip");
    const z = await Zip.loadAsync(await file.arrayBuffer());
    const names = Object.keys(z.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    for (const n of names.slice(0, limit)) {
      const xml = await z.file(n).async("string");
      const d = new DOMParser().parseFromString(xml, "application/xml");
      add(
        Array.from(d.getElementsByTagNameNS("*", "t"))
          .map((t) => t.textContent)
          .join("\n"),
      );
    }
    truncated ||= names.length > limit;
  } else if (kind === "image" && options.ocr) {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng");
    try {
      add((await worker.recognize(file)).data.text);
    } finally {
      await worker.terminate();
    }
  }
  let remaining = max;
  pages = pages.filter((p) => {
    if (remaining <= 0) {
      truncated = true;
      return false;
    }
    if (p.text.length > remaining) truncated = true;
    p.text = p.text.slice(0, remaining);
    remaining -= p.text.length;
    return true;
  });
  const text = pages.map((p) => p.text).join("\n\n");
  return {
    filename: file.name,
    fileSize: file.size,
    pageCount: null,
    pages,
    text,
    hasText: text.trim().length >= 30,
    extractedPages: pages.length,
    truncated,
    thumbnail,
  };
}
