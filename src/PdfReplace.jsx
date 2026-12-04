import React, { useState, useRef } from "react";
import { X, FileUp, Sparkles, FileText, Check, ChevronDown } from "lucide-react";
import { validatePdf, replacePdf, formatFileSize } from "./documents";
import { analyzeDocument } from "./documentAI";

const preferenceKey = "reelmind.files.autoAI.v1";
export default function PdfReplace({ document: doc, onClose, onSaved }) {
  const [file, setFile] = useState(null);
  const [autoAI, setAutoAI] = useState(() => { try { return localStorage.getItem(preferenceKey) === "true"; } catch { return false; } });
  const [ai, setAi] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const picker = useRef(null);
  async function analyze(next) {
    setBusy("analysis"); setAi(null);
    try { setAi(await analyzeDocument(next, { consent: true })); }
    catch (e) { setError(e.message || "Analysis failed. You can retry or replace without AI."); }
  }
  async function select(e) {
    const next = e.target.files?.[0]; e.target.value = "";
    if (!next || lock.current) return;
    lock.current = true; setBusy("validate"); setError(""); setFile(null); setAi(null);
    try { await validatePdf(next); setFile(next); if (autoAI) await analyze(next); }
    catch (e) { setError(e.message || "Invalid file."); }
    finally { lock.current = false; setBusy(""); }
  }
  async function retry() {
    if (lock.current || !file || !autoAI) return;
    lock.current = true; setError("");
    try { await analyze(file); } finally { lock.current = false; setBusy(""); }
  }
  function changePreference(enabled) {
    setAutoAI(enabled);
    try { localStorage.setItem(preferenceKey, String(enabled)); } catch { /* session only */ }
    if (!enabled) setAi(null);
    else if (file && !lock.current) {
      lock.current = true; setError("");
      void analyze(file).finally(() => { lock.current = false; setBusy(""); });
    }
  }
  async function save(e) {
    e.preventDefault(); if (lock.current || !file) return;
    if (!confirm("Replace the original file permanently? Your folders and notes will be kept.")) return;
    lock.current = true; setBusy("save"); setError("");
    try { await onSaved(await replacePdf(doc.id, file, { ai, processedPdf: ai?.processedPdf })); }
    catch (e) { setError(e.message || "Replacement failed."); }
    finally { lock.current = false; setBusy(""); }
  }
  const panel = { border: "1px solid currentColor", borderColor: "rgba(128,128,128,.3)", borderRadius: 10, padding: 12 };
  return <div className="modal-backdrop"><div className="modal save-modal" role="dialog" aria-modal="true" aria-label="Replace file" style={{maxHeight:"90vh",overflowY:"auto"}}>
    <div className="modal-heading"><div><span className="eyebrow">YOUR LIBRARY</span><h2>Replace file</h2></div><button type="button" className="icon-btn" disabled={!!busy} onClick={onClose} aria-label="Close"><X size={20}/></button></div>
    <div style={{...panel,display:"flex",gap:10,alignItems:"center",marginBottom:14}}><FileText size={20} style={{flexShrink:0}}/><div style={{minWidth:0}}><small>Current document</small><div style={{fontWeight:600,overflowWrap:"anywhere"}}>{doc.title}</div></div></div>
    <form onSubmit={save}><fieldset disabled={!!busy} style={{border:0,padding:0,margin:0,minWidth:0,display:"grid",gap:12}}>
      <div style={{...panel,display:"flex",alignItems:"flex-start",gap:10}}><input id="replace-auto-ai" type="checkbox" checked={autoAI} onChange={e=>changePreference(e.target.checked)} style={{width:16,height:16,margin:"3px 0 0",flexShrink:0,padding:0}}/><div><label htmlFor="replace-auto-ai" style={{display:"block",margin:0,fontWeight:600}}>Automatic AI analysis</label><small style={{display:"block",marginTop:4,lineHeight:1.45,opacity:.8}}>Uses your saved upload preference. Sends up to 12,000 extracted characters to Google Gemini. Turn off before choosing sensitive files.</small></div></div>
      <input ref={picker} type="file"  onChange={select} hidden style={{display:"none"}}/>
      <button type="button" className="secondary" onClick={()=>picker.current?.click()} style={{...panel,width:"100%",display:"flex",justifyContent:"center",alignItems:"center",gap:10,padding:16,textAlign:"left"}}><FileUp size={22} style={{flexShrink:0}}/><span style={{minWidth:0,overflowWrap:"anywhere"}}>{file ? file.name : "Choose replacement file"}<small style={{display:"block",opacity:.75,marginTop:4}}>{file ? `${formatFileSize(file.size)} · Click to change` : "Files · Up to 20 MB"}</small></span></button>
      {busy && <small role="status">{busy === "analysis" ? "Analyzing replacement with AI…" : busy === "validate" ? "Checking file…" : "Saving replacement…"}</small>}
      {ai && <div style={{...panel,display:"grid",gap:8}}><small style={{display:"flex",alignItems:"center",gap:6}}><Sparkles size={14}/> AI suggestions ready</small><strong style={{overflowWrap:"anywhere"}}>{ai.title}</strong><div className="tags"><span className="tag">{ai.category}</span><span className="tag muted">{ai.subcategory}</span></div><details><summary style={{cursor:"pointer"}}>View AI summary</summary><p style={{fontSize:13,lineHeight:1.5,margin:"8px 0 0"}}>{ai.summary}</p></details><button type="button" className="secondary" onClick={()=>setAi(null)}>Keep existing metadata instead</button></div>}
      {file && !ai && !busy && <><small style={{lineHeight:1.5}}>Existing title and classification will be kept. Old AI summary and confidence will be cleared.</small>{autoAI && <button type="button" className="secondary" onClick={retry}><Sparkles size={15}/> Analyze replacement</button>}</>}
      <small style={{display:"flex",alignItems:"center",gap:6,lineHeight:1.4}}><Check size={15} style={{flexShrink:0}}/> Folders and notes stay unchanged. The old file is removed after saving.</small>
    </fieldset>{error && <p className="notice" role="alert">{error}</p>}
    <div className="modal-buttons"><button type="button" className="secondary" disabled={!!busy} onClick={onClose}>Cancel</button><button className="primary" disabled={!file||!!busy} type="submit"><FileUp size={16}/> {busy==="save"?"Replacing…":"Replace file"}</button></div></form>
  </div></div>;
}
