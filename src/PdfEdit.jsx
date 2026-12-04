import React, { useState, useRef } from "react";
import { X, Sparkles } from "lucide-react";
import { getPdfFile, updateDocument } from "./documents";
import { analyzeDocument } from "./documentAI";
import { taxonomyV3 } from "./taxonomy";

export default function PdfEdit({ document: doc, onClose, onSaved }) {
  const [draft, setDraft] = useState({title:doc.title || "", category:doc.category || "", subcategory:doc.subcategory || "", subject:doc.subject || "", tags:(doc.tags || []).join(", "), notes:doc.notes || "", summary:doc.summary || "", needs_review:!!doc.needs_review, ai_confidence:doc.ai_confidence ?? null, ai_analyzed_at:doc.ai_analyzed_at || null});
  const [consent,setConsent] = useState(false);
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const lock = useRef(false);
  const change = (key,value) => setDraft(old=>({...old,[key]:value}));
  const subs = taxonomyV3[draft.category] || [];
  async function analyze() {
    if(lock.current || !consent) return;
    lock.current=true; setBusy("analysis"); setError("");
    try {
      const file = await getPdfFile(doc.id);
      const result = await analyzeDocument(file,{consent:true});
      setDraft(old=>({...old,title:result.title,category:result.category,subcategory:result.subcategory,subject:result.subject,tags:result.tags.join(", "),summary:result.summary,needs_review:result.needsReview,ai_confidence:result.confidence,ai_analyzed_at:result.analyzedAt}));
    } catch(e) {setError(e.message || "Analysis failed.");}
    finally {lock.current=false;setBusy("");}
  }
  async function save(e) {
    e.preventDefault(); if(lock.current) return;
    if(!draft.title.trim()) {setError("Enter a title.");return;}
    lock.current=true;setBusy("save");setError("");
    try {
      const saved = await updateDocument(doc.id,{...draft,title:draft.title.trim(),category:draft.category || null,subcategory:draft.subcategory || null,subject:draft.subject.trim() || null,summary:draft.summary.trim() || null,notes:draft.notes.trim() || null,tags:[...new Set(draft.tags.split(",").map(t=>t.trim()).filter(Boolean))].slice(0,20)});
      onSaved(saved);
    } catch(e) {setError(e.message || "Could not save changes.");}
    finally {lock.current=false;setBusy("");}
  }
  return <div className="modal-backdrop"><div className="modal save-modal" role="dialog" aria-modal="true" aria-label="Edit file details" style={{maxHeight:"90vh",overflowY:"auto"}}>
    <div className="modal-heading"><div><span className="eyebrow">YOUR LIBRARY</span><h2>Edit file details</h2></div><button type="button" className="icon-btn" disabled={!!busy} onClick={onClose} aria-label="Close"><X size={20}/></button></div>
    <form onSubmit={save}>
      <fieldset disabled={!!busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <label>Title<input required value={draft.title} onChange={e=>change("title",e.target.value)}/></label>
        <label>Category<select value={draft.category} onChange={e=>setDraft(old=>({...old,category:e.target.value,subcategory:"",ai_confidence:null}))}><option value="">Uncategorized</option>{[...new Set([...Object.keys(taxonomyV3),...(draft.category?[draft.category]:[])])].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Subcategory<select value={draft.subcategory} onChange={e=>setDraft(old=>({...old,subcategory:e.target.value,ai_confidence:null}))}><option value="">None</option>{[...new Set([...subs,...(draft.subcategory?[draft.subcategory]:[])])].map(s=><option key={s}>{s}</option>)}</select></label>
        <label>Subject<input value={draft.subject} onChange={e=>change("subject",e.target.value)}/></label>
        <label>Tags (comma separated)<input value={draft.tags} onChange={e=>change("tags",e.target.value)}/></label>
        <label>Summary<textarea rows={4} value={draft.summary} onChange={e=>change("summary",e.target.value)}/></label>
        <label>Personal notes<textarea rows={3} value={draft.notes} onChange={e=>change("notes",e.target.value)}/></label>
        {draft.needs_review && <button type="button" className="secondary" onClick={()=>change("needs_review",false)}>Mark as reviewed</button>}
        <div style={{marginTop:16,marginBottom:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" style={{width:"auto"}} checked={consent} onChange={e=>setConsent(e.target.checked)}/> Allow sending an extracted text excerpt to Gemini for analysis.</label>
        <button type="button" className="secondary" disabled={!consent || !!busy} onClick={analyze}><Sparkles size={16}/> {busy==="analysis"?"Analyzing…":draft.ai_analyzed_at?"Reanalyze with AI":"Analyze with AI"}</button><p className="folder-picker-hint">AI suggestions replace the draft metadata only. Notes and folders are preserved. Save changes to confirm.</p></div>
      </fieldset>
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="modal-buttons"><button type="button" className="secondary" disabled={!!busy} onClick={onClose}>Cancel</button><button className="primary" disabled={!!busy} type="submit">{busy==="save"?"Saving…":"Save changes"}</button></div>
    </form>
  </div></div>;
}
