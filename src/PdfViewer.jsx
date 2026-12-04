import React,{useEffect,useState,useRef} from 'react';
import {X,Download,RefreshCw,ZoomIn,ZoomOut,RotateCw,Maximize,ChevronLeft,ChevronRight} from 'lucide-react';
import {getPdfFile,downloadPdf} from './documents';
import {fileKind,safeMime,extension} from './fileTypes';
import PptxViewer from './PptxViewer';
import './fileViewer.css';

function WordPreview({file}) {
 const host=useRef(null); const [error,setError]=useState('');
 useEffect(()=>{let cancelled=false; const node=host.current; const staging=document.createElement('div'); setError('');
 (async()=>{const {renderAsync}=await import('docx-preview'); await renderAsync(await file.arrayBuffer(),staging,undefined,{inWrapper:true,ignoreLastRenderedPageBreak:false,renderAltChunks:false,renderChanges:false,useBase64URL:true});
 if(!cancelled)node.replaceChildren(...staging.childNodes);})().catch(()=>{if(!cancelled)setError('Formatted preview unavailable. Download the original document.');});
 return()=>{cancelled=true;node.replaceChildren();};},[file]);
 return <>{error&&<p role="alert">{error}</p>}<div ref={host}/></>;
}
const colName=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
export default function PdfViewer({document:doc,onClose,initialPage=1}){
 const [view,setView]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[section,setSection]=useState(initialPage),[zoom,setZoom]=useState(100),[rotation,setRotation]=useState(0),[full,setFull]=useState(false);
 const kind=fileKind(doc.original_filename), ext=extension(doc.original_filename);
 useEffect(()=>{let cancelled=false,url='';setView(null);setError('');setSection(initialPage);setZoom(100);setRotation(0);
 (async()=>{const file=await getPdfFile(doc.id);if(cancelled)return;let result={file};
 if(['pdf','image','audio','video'].includes(kind)){url=URL.createObjectURL(new Blob([file],{type:safeMime(doc.original_filename)}));result.url=url;}
 else if(kind==='word'){}
 else if(kind==='spreadsheet'){const x=await import('xlsx');const w=x.read(await file.arrayBuffer(),{type:'array',sheetRows:200});result.pages=w.SheetNames.slice(0,100).map((name,i)=>({page:i+1,name,rows:x.utils.sheet_to_json(w.Sheets[name],{header:1,defval:'',blankrows:true,raw:false,range:{s:{r:0,c:0},e:{r:Math.min(199,x.utils.decode_range(w.Sheets[name]['!ref']||'A1').e.r),c:Math.min(99,x.utils.decode_range(w.Sheets[name]['!ref']||'A1').e.c)}}})}));}
 else if(kind==='text'){result.text=await file.slice(0,1000000).text();result.truncated=file.size>1000000;}
 else if(kind==='slides'){}
 else if(ext==='zip'){const {default:Zip}=await import('jszip');const z=await Zip.loadAsync(await file.arrayBuffer());result.entries=Object.values(z.files).slice(0,2000).map(e=>({name:e.name,dir:e.dir}));result.truncated=Object.keys(z.files).length>2000;}
 else result.unsupported=true;
 if(!cancelled)setView(result);})().catch(e=>{if(!cancelled)setError(e.message||'Preview unavailable.');});return()=>{cancelled=true;if(url)URL.revokeObjectURL(url);};},[doc.id,doc.storage_path,attempt,kind,ext,initialPage]);
 useEffect(()=>{const h=e=>{if(e.key==='Escape'){if(full)setFull(false);else onClose();}};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h);},[onClose,full]);
 const current=view?.pages?.find(p=>p.page===Number(section))||view?.pages?.[0];const index=view?.pages?.indexOf(current)??0;
 const zoomable=['image','word','text','spreadsheet','slides'].includes(kind);
 return <div className="modal-backdrop"><section className={'modal pdf-viewer rm-file-viewer'+(full?' rm-view-full':'')} role="dialog" aria-modal="true" aria-label={doc.title}>
 <div className="modal-heading"><div><span className="eyebrow">PRIVATE FILE · {ext.toUpperCase()}</span><h2>{doc.title}</h2><small>{doc.original_filename}</small></div><button className="icon-btn" aria-label="Close" onClick={onClose}><X/></button></div>
 <div className="pdf-reader-actions rm-view-tools"><button className="secondary" onClick={()=>setAttempt(a=>a+1)}><RefreshCw size={16}/> Refresh</button><button className="secondary" onClick={()=>downloadPdf(doc.id).catch(e=>setError(e.message))}><Download size={16}/> Download</button><button className="secondary" onClick={()=>setFull(f=>!f)}><Maximize size={16}/>{full?' Exit fullscreen':' Fullscreen'}</button>{zoomable&&<><button className="secondary" aria-label="Zoom out" onClick={()=>setZoom(z=>Math.max(50,z-25))}><ZoomOut size={16}/></button><button className="secondary" onClick={()=>setZoom(100)}>{zoom}%</button><button className="secondary" aria-label="Zoom in" onClick={()=>setZoom(z=>Math.min(250,z+25))}><ZoomIn size={16}/></button></>}{kind==='image'&&<button className="secondary" aria-label="Rotate" onClick={()=>setRotation(r=>(r+90)%360)}><RotateCw size={16}/></button>}</div>
 {error&&<p role="alert">{error}</p>}{!view&&!error&&<p>Loading private file…</p>}
 {view?.pages?.length>0&&<div className="rm-view-nav"><button className="secondary" disabled={index<=0} onClick={()=>setSection(view.pages[index-1].page)} aria-label="Previous"><ChevronLeft size={16}/></button><select aria-label="Select section" value={current?.page||1} onChange={e=>setSection(Number(e.target.value))}>{view.pages.map(p=><option key={p.page} value={p.page}>{p.name||`Slide ${p.page}`}</option>)}</select><button className="secondary" disabled={index>=view.pages.length-1} onClick={()=>setSection(view.pages[index+1].page)} aria-label="Next"><ChevronRight size={16}/></button><small>{index+1} / {view.pages.length}</small></div>}
 <div className="rm-view-stage">
 {view?.url&&kind==='pdf'&&<iframe title={doc.title} src={view.url+'#page='+Math.max(1,initialPage)}/>}
 {view?.url&&kind==='image'&&<div className="rm-image-stage"><img alt={doc.title} src={view.url} style={{width:zoom+'%',transform:`rotate(${rotation}deg)`}}/></div>}
 {view?.url&&kind==='audio'&&<audio controls src={view.url} onError={()=>setError('Audio codec unsupported by this browser.')}/>}
 {view?.url&&kind==='video'&&<video controls src={view.url} onError={()=>setError('Video codec unsupported by this browser.')}/>}
 {view&&kind==='word'&&<div className="rm-word" style={{zoom:zoom/100}}><WordPreview file={view.file}/></div>}
 {view&&kind==='spreadsheet'&&<div style={{zoom:zoom/100}}><table className="rm-sheet"><thead><tr><th>#</th>{Array.from({length:Math.max(1,...(current?.rows||[]).map(r=>r.length))},(_,i)=><th key={i}>{colName(i)}</th>)}</tr></thead><tbody>{current?.rows?.map((r,i)=><tr key={i}><th>{i+1}</th>{r.map((c,j)=><td key={j}>{String(c??'')}</td>)}</tr>)}</tbody></table></div>}
 {view&&kind==='text'&&<pre className="rm-text" style={{fontSize:14*zoom/100}}>{view.text}</pre>}
 {view&&kind==='slides'&&<PptxViewer file={view.file} zoom={zoom} initialPage={initialPage}/>}
 {view?.entries&&<table className="rm-sheet"><thead><tr><th>Archive entry</th><th>Type</th></tr></thead><tbody>{view.entries.map((e,i)=><tr key={i}><td>{e.name}</td><td>{e.dir?'Folder':'File'}</td></tr>)}</tbody></table>}
 {view?.unsupported&&<p className="rm-preview-note">Visual preview unavailable for this format. Download the original file.</p>}
 </div>{view&&kind==='spreadsheet'&&<small>Preview: up to 100 sheets, 200 rows and 100 columns per sheet.</small>}{view?.truncated&&<small>Preview is limited.</small>}
 </section></div>;
}
