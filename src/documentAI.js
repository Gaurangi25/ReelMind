import {supabase} from './supabase';
import {processFile} from './fileProcessor';
import {baseName} from './fileTypes';
import {isValidClassificationV3} from './taxonomy';
export async function analyzeDocument(file,options={}){
 if(options.consent!==true)throw Error('Please approve AI analysis.');
 const {data:auth,error:authError}=await supabase.auth.getUser();if(authError||!auth?.user)throw Error('Please sign in.');
 const processed=options.processedPdf||await processFile(file,{ocr:true});const excerpt=processed.text.trim().slice(0,12000);if(excerpt.length<30)throw Error('Not enough extractable text. You can save without AI.');
 const {data,error}=await supabase.functions.invoke('classify-document',{body:{consent:true,excerpt}});if(error){let msg='AI analysis failed.';try{msg=(await error.context?.json())?.error||msg;}catch{}throw Error(msg + ' You can retry analysis or save without AI.');}if(!data||data.error)throw Error(data?.error||'No suggestions received.');
 const valid=isValidClassificationV3(data.category,data.subcategory),confidence=Number.isFinite(data.confidence)?Math.max(0,Math.min(1,data.confidence)):0;
 return {title:data.title?.trim()||baseName(file.name),category:valid?data.category:'Miscellaneous',subcategory:valid?data.subcategory:'Unclear Context',subject:data.subject||'',tags:Array.isArray(data.tags)?data.tags:[],summary:data.summary||'',suggestedFolders:Array.isArray(data.suggestedFolders)?data.suggestedFolders:[],confidence,needsReview:data.needsReview===true||!valid||confidence<.7,analyzedAt:new Date().toISOString(),processedPdf:processed};
}
