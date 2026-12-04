import React, {useEffect,useRef,useState} from 'react';
import {processFile} from './fileProcessor';

export default function PptxViewer({file,zoom=100,initialPage=1}) {
  const host=useRef(null);
  const [status,setStatus]=useState('loading');
  const [fallback,setFallback]=useState(null);
  const [page,setPage]=useState(initialPage);
  const [size,setSize]=useState({width:960,height:540});
  useEffect(()=>{
    let cancelled=false, renderer;
    const container=host.current;
    const mount=document.createElement('div');
    container.replaceChildren(mount);
    setStatus('loading');setFallback(null);setPage(initialPage);
    (async()=>{
      const buffer=await file.arrayBuffer();
      const [{init},{default:Zip}]=await Promise.all([import('pptx-preview'),import('jszip')]);
      const zip=await Zip.loadAsync(buffer);
      // Do not render presentations with externally linked media/resources.
      for(const entry of Object.values(zip.files)) {
        if(entry.dir||!entry.name.endsWith('.rels'))continue;
        const xml=new DOMParser().parseFromString(await entry.async('string'),'application/xml');
        if(Array.from(xml.getElementsByTagNameNS('*','Relationship')).some(r=>r.getAttribute('TargetMode')?.toLowerCase()==='external'))throw new Error('External relationships are not supported in private preview.');
      }
      const part=zip.file('ppt/presentation.xml');
      if(!part)throw new Error('Invalid presentation');
      const xml=new DOMParser().parseFromString(await part.async('string'),'application/xml');
      const slideSize=xml.getElementsByTagNameNS('*','sldSz')[0];
      const cx=Number(slideSize?.getAttribute('cx')),cy=Number(slideSize?.getAttribute('cy'));
      const ratio=cx>0&&cy>0?cx/cy:16/9;
      const width=960,height=Math.round(width/Math.max(.25,Math.min(4,ratio)));
      if(cancelled)return;
      setSize({width,height});
      renderer=init(mount,{width,height});
      await renderer.preview(buffer);
      if(!cancelled)setStatus('ready');
    })().catch(async()=>{
      if(cancelled)return;
      mount.replaceChildren();setStatus('error');
      try {const result=await processFile(file,{maxPages:500,maxCharacters:2000000});if(!cancelled)setFallback(result);}catch{}
    });
    return()=>{cancelled=true;try{renderer?.destroy?.();}catch{}mount.remove();};
  },[file,initialPage]);
  const current=fallback?.pages?.find(p=>p.page===Number(page))||fallback?.pages?.[0];
  return <div className="rm-pptx">
    {status==='loading'&&<p role="status" className="rm-preview-note">Rendering presentation…</p>}
    {status==='ready'&&<p className="rm-pptx-hint">Scroll through the slides. Use the viewer toolbar to zoom or enter fullscreen.</p>}
    <div className="rm-pptx-scroll" hidden={status==='error'}><div className="rm-pptx-render" style={{width:size.width,zoom:zoom/100}} ref={host}/></div>
    {status==='error'&&<div className="rm-preview-note" role="alert">Visual preview unavailable for this presentation. Download the original for full formatting.{current&&<><p>Extracted text fallback</p><select aria-label="Select slide" value={current.page} onChange={e=>setPage(Number(e.target.value))}>{fallback.pages.map(p=><option key={p.page} value={p.page}>Slide {p.page}</option>)}</select><pre className="rm-text">{current.text||'No extractable text.'}</pre></>}</div>}
  </div>;
}
