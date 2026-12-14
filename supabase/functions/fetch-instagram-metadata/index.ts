import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.0";
import { secure } from "../_shared/security.ts";

// 1. Allowed frontend origins
const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://reelmind-henna.vercel.app",
  "chrome-extension://aokpapdiediddnonkngcacfngkcfapll"
];

// 2. CORS headers
function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin":
      origin && allowedOrigins.includes(origin)
        ? origin
        : allowedOrigins[0],
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// 3. JSON response helper
function respond(
  data: unknown,
  status: number,
  origin: string | null
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

// 4. Validate and normalize Instagram URLs
function normalizeInstagramUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return null;

  try {
    const url = new URL(value.trim());

    if (
      url.protocol !== "https:" ||
      !["instagram.com", "www.instagram.com", "m.instagram.com"]
        .includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }

    const match = url.pathname.match(
      /^\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)\/?$/
    );

    if (!match) return null;

    const type = url.pathname.startsWith("/p/")
      ? "p"
      : "reel";

    return `https://www.instagram.com/${type}/${match[1]}/`;
  } catch {
    return null;
  }
}

// 5. Clean extracted metadata
function cleanText(value: unknown) {
  if (typeof value !== "string") return "";

  return value
    .replace(/View all (?:\d+ )?comments\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

// 6. Validate Instagram CDN image URLs
function validateThumbnail(value: unknown): string | null {
  if (typeof value !== "string") return null;

  try {
    const url = new URL(value);
    const host = url.hostname;

    const trustedHost = [
      "cdninstagram.com",
      "fbcdn.net",
    ].some(
      domain =>
        host === domain ||
        host.endsWith(`.${domain}`)
    );

    if (
      url.protocol !== "https:" ||
      !trustedHost ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }

    // Preserve the original signed CDN URL.
    return value;
  } catch {
    return null;
  }
}

// 7. Estimate available image resolution
function getImageQuality(
  imageUrl: string,
  candidate: unknown
): number {
  let width = 0;
  let height = 0;

  // Prefer explicit dimensions when provided.
  if (candidate && typeof candidate === "object") {
    const image = candidate as Record<string, unknown>;

    width = Number(image.width) || 0;
    height = Number(image.height) || 0;

    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0 &&
      width <= 10000 &&
      height <= 10000
    ) {
      return width * height;
    }
  }

  try {
    const url = new URL(imageUrl);

    // Read URL information without changing it.
    const imageInfo = [
      url.pathname,
      url.searchParams.get("stp") || "",
      url.searchParams.get("size") || "",
    ].join(" ");

    // Detect Instagram resolution markers:
    // s150x150, p640x640, s1080x1080, etc.
    const matches = [
      ...imageInfo.matchAll(
        /(?:^|[^0-9])(?:[sp])?(\d{2,4})x(\d{2,4})(?!\d)/gi
      ),
    ];

    const resolutions = matches
      .map(match => ({
        width: Number(match[1]),
        height: Number(match[2]),
      }))
      .filter(
        size =>
          size.width > 0 &&
          size.height > 0 &&
          size.width <= 10000 &&
          size.height <= 10000
      );

    if (resolutions.length > 0) {
      // Use the smallest indicated dimensions
      // to avoid overestimating resized images.
      return Math.min(
        ...resolutions.map(
          size => size.width * size.height
        )
      );
    }

    const queryWidth = Number(
      url.searchParams.get("width") ||
      url.searchParams.get("w")
    );

    const queryHeight = Number(
      url.searchParams.get("height") ||
      url.searchParams.get("h")
    );

    if (
      queryWidth > 0 &&
      queryHeight > 0 &&
      queryWidth <= 10000 &&
      queryHeight <= 10000
    ) {
      return queryWidth * queryHeight;
    }
  } catch {
    // Resolution information unavailable.
  }

  return 0;
}

// 8. Select the best available thumbnail
function selectBestThumbnail(
  candidates: unknown[]
): string | null {
  const images: {
    url: string;
    quality: number;
    index: number;
  }[] = [];

  const seen = new Set<string>();

  candidates.forEach((candidate, index) => {
    let rawThumbnail: unknown = candidate;

    if (
      candidate &&
      typeof candidate === "object"
    ) {
      const image = candidate as Record<string, unknown>;

      rawThumbnail =
        image.url ||
        image.secure_url ||
        image.src;
    }

    const validUrl = validateThumbnail(rawThumbnail);

    if (!validUrl || seen.has(validUrl)) return;

    seen.add(validUrl);

    images.push({
      url: validUrl,
      quality: getImageQuality(validUrl, candidate),
      index,
    });
  });

  if (images.length === 0) return null;

  // Prefer higher known resolution.
  // Preserve original order when scores are equal.
  images.sort(
    (a, b) =>
      b.quality - a.quality ||
      a.index - b.index
  );

  return images[0].url;
}

// 9. Provider fallback and cache
export default {
  fetch: secure("fetch-instagram-metadata", 8192, async (req) => {
    const origin = req.headers.get("origin");
    try {
      const body = await req.json().catch(() => null);
      const url = normalizeInstagramUrl(body?.url);
      if (!url) return respond({error: "Invalid Instagram URL"}, 400, origin);
      const opts = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
      const dbUrl = Deno.env.get("SUPABASE_URL")!;
      const token = req.headers.get("authorization")!.replace(/^Bearer /i, "");
      const {data: auth,error: authError} = await createClient(dbUrl,Deno.env.get("SUPABASE_ANON_KEY")!,opts).auth.getUser(token);
      if (authError || !auth.user) return respond({error:"Invalid session"},401,origin);
      const db = createClient(dbUrl,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opts);
      const {data: cached,error: cacheError} = await db.from("reelmind_instagram_cache").select("metadata").eq("user_id",auth.user.id).eq("url",url).gt("expires_at",new Date().toISOString()).maybeSingle();
      if (cacheError) return respond({error:"Metadata cache unavailable"},503,origin);
      if (cached) return respond(cached.metadata,200,origin);

      let providerAttempted = false;

      for (const provider of ["microlink", "igramapi", "opengraph"] as const) {
        const key = provider === "igramapi" ? Deno.env.get("IGRAM_API_KEY") : Deno.env.get("OPENGRAPH_API_KEY");
        if (provider !== "microlink" && !key) continue;
        const {data: allowed,error: budgetError} = provider === "opengraph"
          ? await db.rpc("reserve_instagram_credit")
          : await db.rpc("reserve_provider_credit", {p_provider:provider,p_cost:1});
        if (budgetError) {
          console.error("Provider budget unavailable", provider);
          continue;
        }
        if (allowed !== true) continue;
        providerAttempted = true;
        try {
          let endpoint: URL;
          const headers: Record<string,string> = {};
          if (provider === "microlink") {
            endpoint = new URL("https://api.microlink.io/");
            endpoint.searchParams.set("url",url);
          } else if (provider === "igramapi") {
            endpoint = new URL("https://api.igramapi.com/v1/media");
            endpoint.searchParams.set("url",url);
            headers.Authorization = `Bearer ${key}`;
          } else {
            endpoint = new URL(`https://opengraph.io/api/1.1/site/${encodeURIComponent(url)}`);
            endpoint.searchParams.set("app_id",key!);
          }
          const response = await fetch(endpoint,{headers,signal:AbortSignal.timeout(6000),redirect:"error"});
          if (!response.ok) {
            console.error("Metadata provider status",provider,response.status);
            if (response.status === 429 && provider !== "opengraph") {
              const retryAfter = response.headers.get("Retry-After")?.trim();
              let cooldownMs = 30 * 60 * 1000;
              if (retryAfter) {
                if (/^\d+$/.test(retryAfter)) {
                  const seconds = Number(retryAfter);
                  if (Number.isFinite(seconds)) {
                    cooldownMs = Math.max(60000, seconds * 1000);
                  }
                } else {
                  const retryDate = Date.parse(retryAfter);
                  if (Number.isFinite(retryDate)) {
                    cooldownMs = Math.max(60000, retryDate - Date.now());
                  }
                }
              }
              const deadline = Date.now() + cooldownMs;
              const cooldownUntil = new Date(
                deadline <= 8640000000000000 ? deadline : Date.now() + 1800000
              ).toISOString();
              const { error: cooldownError } = await db
                .from("reelmind_provider_budget")
                .update({ cooldown_until: cooldownUntil })
                .eq("provider", provider)
                .or(`cooldown_until.is.null,cooldown_until.lt.${cooldownUntil}`);
              if (cooldownError) {
                console.error("Failed to set provider cooldown", provider);
              } else {
                console.log("Provider cooldown recorded", provider, cooldownUntil);
              }
              continue;
            }

            if (provider === "opengraph" && [401,403,402,429].includes(response.status)) await db.rpc("pause_instagram_provider");
            if (provider !== "opengraph" && [401,402,403].includes(response.status)) await db.from("reelmind_provider_budget").update({enabled:false}).eq("provider",provider);
            continue;
          }
          const data = await response.json();
          let rawTitle = "", description = "", creator: string | null = null;
          let candidates: unknown[] = [];
          if (provider === "microlink") {
            if (data.status !== "success") continue;
            const m = data.data || {};
            rawTitle = cleanText(m.title);
            description = cleanText(m.description);
            candidates = [m.image];
          } else if (provider === "igramapi") {
            const m = data.data || data;
            description = cleanText(m.caption);
            creator = cleanText(m.author?.username) || null;
            candidates = [m.thumbnail];
          } else {
            const m = data.hybridGraph || {}, og = data.openGraph || {}, html = data.htmlInferred || {};
            rawTitle = cleanText(m.title || og.title);
            description = cleanText(m.description || og.description);
            creator = cleanText(m.site_name || m.siteName || og.site_name).match(/^([A-Za-z0-9_.]+)\s+on Instagram/i)?.[1] || null;
            candidates = [m.image,og.image,html.image,...[m,og,html].flatMap(x=>Array.isArray(x.images)?x.images:[])];
          }
          const unwrap = (s: string) => s.replace(/^(?:[\d,.]+[KMB]?\s+likes?,?\s*[\d,.]+[KMB]?\s+comments?\s*[-–:]\s*)?/i, "").replace(/^[\w.]+\s+on (?:Instagram|[A-Za-z]+ \d{1,2}, \d{4}):\s*/i, "").replace(/^["“]|["”]$/g, "").trim();
          creator ||= (rawTitle || description).match(/([\w.]+)\s+on (?:Instagram|[A-Za-z]+ \d{1,2}, \d{4}):/i)?.[1] || null;
          const usable = (s: string) => !!s && !/^(instagram|log in|sign up|login • instagram)$/i.test(s) && !/^(log in to instagram|create an account)/i.test(s);
          const title = unwrap(rawTitle);
          const desc = unwrap(description);
          const caption = usable(desc) ? desc : usable(title) ? title : "";
          if (!caption) continue;
          const result = {success:true,platform:"instagram",url,title:(usable(title)?title:caption).slice(0,200),description:caption.slice(0,5000),creator,hashtags:[...new Set(caption.match(/#[\p{L}\p{N}_]+/gu)||[])].slice(0,30),thumbnailUrl:selectBestThumbnail(candidates)};
          const {error: writeError} = await db.from("reelmind_instagram_cache").upsert({user_id:auth.user.id,url,metadata:result,expires_at:new Date(Date.now()+86400000).toISOString()});
          if (writeError) console.error("Instagram cache write failed");
          return respond(result,200,origin);
        } catch (error) {
          console.error("Metadata provider failed",provider,error instanceof Error ? error.name : "Unknown");
        }
      }
      const failure = {
        success: false,
        reason: "metadata_unavailable",
        message: "Please enter a caption manually."
      };

      if (providerAttempted) {
        const { error: failureCacheError } = await db
          .from("reelmind_instagram_cache")
          .upsert({
            user_id: auth.user.id,
            url,
            metadata: failure,
            expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString()
          }, {
            onConflict: "user_id,url",
            ignoreDuplicates: true
          });
        if (failureCacheError) {
          console.error("Failed metadata cache write");
        }
      }

      return respond(failure, 200, origin);
    } catch (error) {
      console.error("Instagram metadata error",error instanceof Error ? error.name : "Unknown");
      return respond({error:"Unable to retrieve Instagram metadata"},500,origin);
    }
  }),
};
