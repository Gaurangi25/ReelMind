import * as pdfjs from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
const MAX_TEXT_PAGES = 15;
const MAX_TEXT_LENGTH = 30000;
const THUMBNAIL_WIDTH = 400;
async function openPdf(file) {
  if (!(file instanceof Blob)) throw new Error("Please provide a valid PDF file.");
  const loadingTask = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
  try { return {pdf:await loadingTask.promise,loadingTask}; }
  catch(error) { await loadingTask.destroy().catch(()=>{}); throw error; }
}
async function renderCanvas(page, width, maxPixels=4000000) {
  const base=page.getViewport({scale:1});
  const scale=Math.min(width/base.width,Math.sqrt(maxPixels/(base.width*base.height)));
  const viewport=page.getViewport({scale});
  const canvas=document.createElement("canvas");
  canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
  try {
    const context=canvas.getContext("2d");
    if(!context) throw new Error("Canvas unavailable.");
    await page.render({canvas,canvasContext:context,viewport,background:"#ffffff"}).promise;
    return canvas;
  } catch(e) {canvas.width=0;canvas.height=0;throw e;}
}
async function extractText(pdf,maxPages,maxCharacters,{ocr=false,maxOcrPages=30}={}) {
  const pages=[]; let totalCharacters=0,textTruncated=false,ocrIncomplete=false,ocrAttempts=0,ocrPages=0,worker=null,workerFailed=false;
  try {
    for(let pageNumber=1;pageNumber<=Math.min(pdf.numPages,maxPages);pageNumber++) {
      const remaining=maxCharacters-totalCharacters;
      if(remaining<=0){textTruncated=true;break;}
      const page=await pdf.getPage(pageNumber);
      try {
        const content=await page.getTextContent();
        let text=content.items.map(item=>typeof item.str==="string"?item.str+(item.hasEOL?"\n":" "):"").join("").replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim();
        if(ocr && text.replace(/\s/g,"").length<30) {
          if(ocrAttempts>=maxOcrPages || workerFailed) ocrIncomplete=true;
          else {
            ocrAttempts++; let canvas;
            try {
              if(!worker) {
                try {const {createWorker}=await import("tesseract.js");worker=await createWorker("eng");}
                catch(e){workerFailed=true;throw e;}
              }
              canvas=await renderCanvas(page,1800);
              const {data}=await worker.recognize(canvas);
              const recognized=(data?.text||"").trim();
              if(recognized.length>text.length){text=recognized;ocrPages++;}
            } catch {ocrIncomplete=true;}
            finally {if(canvas){canvas.width=0;canvas.height=0;}}
          }
        }
        text=text.replace(/\u0000/g,"");
        const limitedText=text.slice(0,remaining);
        if(text.length>remaining)textTruncated=true;
        pages.push({page:pageNumber,text:limitedText});totalCharacters+=limitedText.length;
      } finally {page.cleanup();}
    }
  } finally {if(worker)await worker.terminate().catch(()=>{});}
  return {text:pages.filter(p=>p.text).map(p=>`[Page ${p.page}]\n${p.text}`).join("\n\n"),pages,extractedPages:pages.length,characterCount:totalCharacters,hasText:totalCharacters>30,truncated:pages.length<pdf.numPages||textTruncated||ocrIncomplete,ocrIncomplete,ocrPages};
}
async function createThumbnail(pdf) {
  const page=await pdf.getPage(1);let canvas;
  try {canvas=await renderCanvas(page,THUMBNAIL_WIDTH);return canvas.toDataURL("image/jpeg",0.8);}
  finally {page.cleanup();if(canvas){canvas.width=0;canvas.height=0;}}
}
async function extractMetadata(pdf) {
  let info;try {({info}=await pdf.getMetadata());}catch{}
  return {title:info?.Title||"",author:info?.Author||"",subject:info?.Subject||"",keywords:info?.Keywords||"",creator:info?.Creator||"",creationDate:info?.CreationDate||""};
}
export async function processPdf(file,options={}) {
  const {maxPages=MAX_TEXT_PAGES,maxCharacters=MAX_TEXT_LENGTH,generateThumbnail=true}=options;
  let loadingTask;
  try {
    const opened=await openPdf(file);const pdf=opened.pdf;loadingTask=opened.loadingTask;
    const extracted=await extractText(pdf,maxPages,maxCharacters,options);
    const metadata=await extractMetadata(pdf);let thumbnail=null;
    if(generateThumbnail)try {thumbnail=await createThumbnail(pdf);}catch{console.warn("PDF thumbnail generation failed.");}
    return {filename:file.name||"document.pdf",fileSize:file.size,pageCount:pdf.numPages,...extracted,needsOCR:!extracted.hasText||extracted.ocrIncomplete,metadata,thumbnail};
  } catch(error){throw new Error(error?.name==="PasswordException"?"This PDF is password-protected.":error?.message||"Could not process PDF.");}
  finally {if(loadingTask)await loadingTask.destroy().catch(()=>{});}
}
export function prepareAIExcerpt(processedPdf,maxLength=12000){return processedPdf?.hasText?processedPdf.text.trim().slice(0,maxLength):"";}
