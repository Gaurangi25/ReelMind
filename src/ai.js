import { supabase } from "./supabase";
async function invoke(name, body) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const {data,error} = await supabase.functions.invoke(name,{body});
  if (error) {
    const details = error.context instanceof Response ? await error.context.json().catch(()=>null) : null;
    throw new Error(details?.error || error.message);
  }
  return data;
}
export async function classifyVideo(title, description = "") { return invoke("classify-video",{title,description}); }
export async function fetchVideoTitle(url) {
  const data = await invoke("fetch-video-title",{url});
  if (!data?.title) throw new Error("No video title returned.");
  return data.title;
}
export async function fetchInstagramMetadata(url) {
  const data = await invoke("fetch-instagram-metadata",{url});
  if (!data?.success) throw new Error(data?.message || "Instagram metadata is unavailable.");
  const clean = value => typeof value === "string" ? value.replace(/View all (?:[\d,.]+ )?comments\s*$/i, "").replace(/([^\s#])#/g,"$1 #").trim() : "";
  const description = clean(data.description) || clean(data.title);
  if (!description) throw new Error("No Instagram caption returned.");
  const title = description.replace(/#[\p{L}\p{N}_]+/gu, "").trim() || description;
  return {title:title.slice(0,200),description:description.slice(0,5000),thumbnailUrl:data.thumbnailUrl || null};
}
