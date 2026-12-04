import { extension, fileKind } from "./fileTypes";
import React, { useEffect, useState } from "react";
import { FileText, FileSpreadsheet, Presentation, Image, Archive, Music, Video, FileCode, File, Folder, Eye, Download, Trash2, X, Sparkles, ChevronDown, AlertCircle, Check, Pencil, FileUp } from "lucide-react";
import { formatFileSize, getPdfThumbnailUrl, getPdfFile } from "./documents";
export default function PdfCard({document:doc,folders,selectedIds,inFolder,onOpen,onDownload,onFolders,onDelete,onEdit,onReplace,busy}) {
  const [preview,setPreview] = useState(null);
  const kind = fileKind(doc.original_filename);
  const [Glyph,tint] = ({pdf:[FileText,'#c96b70'],word:[FileText,'#6999e8'],spreadsheet:[FileSpreadsheet,'#55a87c'],slides:[Presentation,'#e99b59'],image:[Image,'#a28ae5'],archive:[Archive,'#c8a35a'],audio:[Music,'#d487b4'],video:[Video,'#5da9bc'],text:[FileCode,'#8b9bab']})[kind] || [File,'#8b9bab'];
  const isAnalyzed = Boolean(doc.ai_analyzed_at);
  const thumbnailUrl = preview?.id===doc.id && preview?.path===doc.thumbnail_path ? preview.url : null;
  const names = folders.filter(f=>selectedIds.includes(f.id)).map(f=>f.name).join(", ");
  useEffect(()=>{
    let cancelled=false, objectUrl="";
    async function loadThumbnail(){
      setPreview(null); if(!doc.thumbnail_path && kind!=="image")return;
      try {const url=doc.thumbnail_path ? await getPdfThumbnailUrl(doc.id) : await getPdfFile(doc.id).then(file=>{if(cancelled)return null;objectUrl=URL.createObjectURL(file);return objectUrl;});if(!cancelled)setPreview({id:doc.id,path:doc.thumbnail_path,url});}
      catch {if(!cancelled)setPreview(null);}
    }
    void loadThumbnail();return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[doc.id,doc.thumbnail_path,doc.storage_path,kind]);
  return <article className="video-card visual-card pdf-card">
    <button type="button" className={`video-cover pdf-cover ${thumbnailUrl?"has-thumbnail":""}`} style={thumbnailUrl?undefined:{background:`${tint}18`,color:tint}} onClick={onOpen} aria-label={`Open ${doc.title}`}>
      {thumbnailUrl?<img src={thumbnailUrl} alt={`Preview of ${doc.title}`} className="pdf-thumbnail-image" onError={()=>setPreview(null)}/>:<span className="cover-placeholder"><Glyph size={42} style={{color:tint}}/></span>}
      <span className="cover-platform">{extension(doc.original_filename).toUpperCase()}{doc.page_count?` · ${doc.page_count} ${doc.page_count===1?"page":"pages"}`:" document"}</span><span className="cover-open"><Eye size={17}/></span>
    </button>
    <div className="video-body">
      <div className="video-meta"><span>{new Date(doc.created_at).toLocaleDateString()}</span><span>{formatFileSize(doc.file_size)}</span>{doc.page_count>0&&<span>{doc.page_count} {doc.page_count===1?"page":"pages"}</span>}</div>
      <h3><button type="button" className="pdf-title" onClick={onOpen}>{doc.title}</button></h3>
      <div className="tags">{doc.category&&<span className="tag">{doc.category}</span>}{doc.subcategory&&<span className="tag muted">{doc.subcategory}</span>}</div>
      {doc.subject&&<p className="pdf-card-subject">{doc.subject}</p>}
      {(isAnalyzed||doc.needs_review)&&<div className="pdf-card-ai-status">{doc.needs_review?<span className="pdf-card-review"><AlertCircle size={13}/>Needs review</span>:<span className="pdf-card-analyzed"><Check size={13}/>AI analyzed</span>}</div>}
      {doc.summary&&<details className="pdf-card-summary"><summary><Sparkles size={14}/><span>{isAnalyzed?"AI summary":"Summary"}</span><ChevronDown size={14} className="pdf-summary-chevron"/></summary><div className="pdf-summary-content"><p>{doc.summary}</p>{isAnalyzed&&<small>Based on extracted document text; may have been edited.</small>}</div></details>}
      {doc.notes&&<p className="video-note">{doc.notes}</p>}
      <div className="tags mini-tags">{(Array.isArray(doc.tags)?doc.tags:[]).map((tag,i)=><span className="tag muted" key={i}>#{tag}</span>)}</div>
      <div className="card-footer"><span className="folder-hint" title={names}><Folder size={13}/>{names||"Saved to library"}</span><div className="card-actions">
        <button type="button" title={isAnalyzed?"Edit details / reanalyze":"Edit details / analyze with AI"} aria-label="Edit file details" disabled={busy} onClick={onEdit}><Pencil size={17}/></button>
        <button type="button" title="Replace file" aria-label="Replace file" disabled={busy} onClick={onReplace}><FileUp size={17}/></button>
        <button type="button" title="Manage folders" aria-label="Manage folders" disabled={busy} onClick={onFolders}><Folder size={17}/></button>
        <button type="button" title="Download file" aria-label="Download file" disabled={busy} onClick={onDownload}><Download size={17}/></button>
        <button type="button" title={inFolder?"Remove from folder":"Delete file"} aria-label={inFolder?"Remove from folder":"Delete file"} disabled={busy} onClick={onDelete}>{inFolder?<X size={17}/>:<Trash2 size={17}/>}</button>
      </div></div>
    </div>
  </article>;
}
