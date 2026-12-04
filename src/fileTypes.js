export const extension = (name) =>
  (
    String(name || "").match(/\.([a-z0-9]{1,12})$/i)?.[1] || "bin"
  ).toLowerCase();
export const baseName = (name) =>
  String(name || "File").replace(/\.[a-z0-9]{1,12}$/i, "");
const groups = {
  pdf: "pdf",
  word: "docx",
  spreadsheet: "xlsx xls csv tsv",
  slides: "pptx",
  text: "txt md json xml html htm css js jsx ts tsx py java c cpp h hpp sql sh yaml yml log ini rtf",
  image: "png jpg jpeg gif webp bmp",
  audio: "mp3 wav m4a ogg flac aac",
  video: "mp4 webm mov m4v",
  archive: "zip rar 7z tar gz",
};
export function fileKind(name) {
  const e = extension(name);
  return (
    Object.keys(groups).find((k) => groups[k].split(" ").includes(e)) || "other"
  );
}
export const canAnalyze = (name) =>
  ["pdf", "word", "spreadsheet", "slides", "text", "image"].includes(
    fileKind(name),
  );
const mime = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/mp4",
};
export const safeMime = (name) =>
  mime[extension(name)] || "application/octet-stream";
export async function validateFile(file) {
  if (!(file instanceof File) || !file.size)
    throw Error("Choose a nonempty file.");
  if (file.size > 20 * 1024 * 1024) throw Error("Maximum 20 MB per file.");
  if (
    /\.(exe|msi|dll|com|scr|bat|cmd|ps1|vbs|jar|apk|app|dmg|iso|lnk|hta|reg|sys)$/i.test(
      file.name,
    )
  )
    throw Error("Executable files are not allowed.");
  if (
    extension(file.name) === "pdf" &&
    (await file.slice(0, 5).text()) !== "%PDF-"
  )
    throw Error("Invalid PDF.");
}
