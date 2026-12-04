import { supabase } from "./supabase";
import { processFile as processPdf } from "./fileProcessor";
export async function extractSearchPages(file) {
  const processed=await processPdf(file,{maxPages:500,maxCharacters:2000000,generateThumbnail:false,ocr:true,maxOcrPages:30});
  return {pages:processed.pages.map(p=>({page_number:p.page,content:p.text.replace(/\u0000/g,"")})).filter(p=>p.content.trim()),pageCount:processed.pageCount,extractedPages:processed.extractedPages,truncated:processed.truncated};
}
export async function indexPdf(document,file){
  const result=await extractSearchPages(file);
  const {error}=await supabase.rpc("save_pdf_search_index",{p_id:document.id,p_path:document.storage_path,p_pages:result.pages,p_truncated:result.truncated});
  if(error)throw error;
}
