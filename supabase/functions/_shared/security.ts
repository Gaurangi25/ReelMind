import { createClient } from "npm:@supabase/supabase-js@2.49.0";

type Handler = (req: Request) => Promise<Response>;
export function secure(name: string, maxBytes: number, handler: Handler): Handler {
  return async (req) => {
    const origin = req.headers.get("origin");
    const allowed = ["http://localhost:5173", "http://127.0.0.1:5173", "https://reelmind-henna.vercel.app", "chrome-extension://aokpapdiediddnonkngcacfngkcfapll"];
    const headers = { "Access-Control-Allow-Origin": origin && allowed.includes(origin) ? origin : allowed[0], "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin", "Cache-Control": "no-store", "Content-Type": "application/json" };
    const reply = (status: number, error: string) => new Response(JSON.stringify({error}), {status, headers: {...headers, ...(status === 429 ? {"Retry-After":"60"} : {})}});
    if (origin && !allowed.includes(origin)) return reply(403,"Origin not allowed");
    if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
    if (req.method !== "POST") return reply(405,"Method not allowed");
    const token = req.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return reply(401,"Authentication required");
    try {
      const url = Deno.env.get("SUPABASE_URL");
      const anon = Deno.env.get("SUPABASE_ANON_KEY");
      const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!url || !anon || !service) return reply(503,"Security service unavailable");
      const opts = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
      const {data, error} = await createClient(url,anon,opts).auth.getUser(token);
      if (error || !data.user || data.user.is_anonymous) return reply(401,"Invalid session");
      if (Number(req.headers.get("content-length")) > maxBytes) return reply(413,"Request too large");
      if (!req.body) return reply(400,"JSON body required");
      const reader = req.body.getReader();
      const chunks: Uint8Array[] = []; let total = 0;
      try {
        while (true) {
          const {done,value} = await reader.read(); if (done) break;
          total += value.byteLength;
          if (total > maxBytes) { await reader.cancel(); return reply(413,"Request too large"); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(total); let offset = 0;
      for (const chunk of chunks) {bytes.set(chunk,offset);offset += chunk.length;}
      try { JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); } catch {return reply(400,"Invalid JSON");}
      const {data: permitted,error: limitError} = await createClient(url,service,opts).rpc("consume_reelmind_api_quota",{p_user:data.user.id,p_endpoint:name});
      if (limitError) return reply(503,"Rate limiter unavailable");
      if (permitted !== true) return reply(429,"Rate limit reached. Try again later.");
      const h = new Headers(req.headers); h.delete("content-length");
      return await handler(new Request(req.url,{method:"POST",headers:h,body:bytes}));
    } catch { return reply(503,"Request could not be processed"); }
  };
}
