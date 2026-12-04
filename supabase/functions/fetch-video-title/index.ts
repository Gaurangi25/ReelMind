import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { secure } from "../_shared/security.ts";
export default { fetch: secure("fetch-video-title",8192,async req => {
 const origin=req.headers.get("origin") || "http://localhost:5173";
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Vary":"Origin"}});
 const body=await req.json();
 if(typeof body?.url!=="string" || body.url.length>2048) return reply({error:"Invalid URL length"},400);
 let id:string|null=null;
 try {const u=new URL(body.url.trim()); if(!["https:","http:"].includes(u.protocol)||u.username||u.password||u.port) throw Error();
 if(["youtu.be","www.youtu.be"].includes(u.hostname)) id=u.pathname.split("/")[1];
 else if(["youtube.com","www.youtube.com","m.youtube.com"].includes(u.hostname)) id=u.pathname==="/watch"?u.searchParams.get("v"):u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1]??null;
 } catch {return reply({error:"Invalid YouTube URL"},400);}
 if(!id||!/^[a-zA-Z0-9_-]{11}$/.test(id)) return reply({error:"Invalid YouTube URL"},400);
 try {const endpoint=new URL("https://www.youtube.com/oembed");endpoint.searchParams.set("url",`https://www.youtube.com/watch?v=${id}`);endpoint.searchParams.set("format","json");
 const response=await fetch(endpoint,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000),redirect:"error"});
 if(!response.ok) return reply({error:"Video title unavailable",reason:"upstream_error",upstreamStatus:response.status},404);
 if(!response.headers.get("content-type")?.includes("application/json")) return reply({error:"Video title unavailable",reason:"unexpected_content_type"},404);
 const data=await response.json();if(typeof data?.title!=="string"||!data.title.trim()) return reply({error:"Video title unavailable",reason:"missing_title"},404);
 return reply({title:data.title.trim().slice(0,200),platform:"youtube"});
 } catch(e){const timeout=e instanceof Error && ["TimeoutError","AbortError"].includes(e.name);return reply({error:timeout?"YouTube metadata request timed out":"Unable to fetch video title"},timeout?504:502);}
})};
