import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { secure } from "../_shared/security.ts";

// 1. Allowed frontend origins
const allowedOrigins = [
  "http://localhost:5173",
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

// 9. Main Edge Function
export default {
  fetch: secure("fetch-instagram-metadata", 8192, async (req) => {
      const origin = req.headers.get("origin");

      if (req.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: corsHeaders(origin),
        });
      }

      if (origin && !allowedOrigins.includes(origin)) {
        return respond(
          { error: "Origin not allowed" },
          403,
          origin
        );
      }

      if (req.method !== "POST") {
        return respond(
          { error: "Method not allowed" },
          405,
          origin
        );
      }

      try {
        const body = await req.json().catch(() => null);
        const url = normalizeInstagramUrl(body?.url);

        if (!url) {
          return respond(
            { error: "Invalid Instagram URL" },
            400,
            origin
          );
        }

        const apiKey = Deno.env.get("OPENGRAPH_API_KEY");

        if (!apiKey) {
          return respond(
            { error: "Metadata service is not configured" },
            500,
            origin
          );
        }

        // 10. Retrieve metadata from OpenGraph.io
        const endpoint = new URL(
          `https://opengraph.io/api/1.1/site/${encodeURIComponent(url)}`
        );

        endpoint.searchParams.set("app_id", apiKey);

        const response = await fetch(endpoint, {
          signal: AbortSignal.timeout(15000),
        });

        if (!response.ok) {
          return respond(
            { error: "Instagram metadata service unavailable" },
            502,
            origin
          );
        }

        const data = await response.json();

        const metadata = data.hybridGraph || {};
        const openGraph = data.openGraph || {};
        const htmlInferred = data.htmlInferred || {};

        // 11. Collect available thumbnail variants
        const thumbnailCandidates = [
          metadata.image,
          openGraph.image,
          htmlInferred.image,

          ...(Array.isArray(metadata.images)
            ? metadata.images
            : []),

          ...(Array.isArray(openGraph.images)
            ? openGraph.images
            : []),

          ...(Array.isArray(htmlInferred.images)
            ? htmlInferred.images
            : []),
        ];

        // Select the highest estimated quality.
        const thumbnailUrl = selectBestThumbnail(
          thumbnailCandidates
        );

        const rawTitle = cleanText(
          metadata.title || openGraph.title
        );

        const description = cleanText(
          metadata.description || openGraph.description
        );

        const siteName = cleanText(
          metadata.site_name ||
          metadata.siteName ||
          openGraph.site_name
        );

        // 12. Extract the creator
        const creatorMatch = (siteName || rawTitle).match(
          /^([A-Za-z0-9_.]+)\s+on Instagram/i
        );

        const creator = creatorMatch?.[1] || null;

        // 13. Remove unnecessary Instagram title formatting
        const cleanedTitle = rawTitle
          .replace(/^[\w.]+\s+on Instagram:\s*/i, "")
          .replace(/^["“]|["”]$/g, "")
          .trim();

        const caption = description || cleanedTitle;

        // 14. Reject generic metadata
        if (
          !caption ||
          /^(instagram|log in|sign up|login • instagram)$/i
            .test(caption) ||
          /^(log in to instagram|create an account)/i
            .test(caption)
        ) {
          return respond(
            {
              success: false,
              reason: "metadata_unavailable",
              message: "Please enter a caption manually.",
            },
            200,
            origin
          );
        }

        const hashtags = [
          ...new Set(
            caption.match(/#[\p{L}\p{N}_]+/gu) || []
          ),
        ].slice(0, 30);

        // 15. Return structured metadata
        return respond(
          {
            success: true,
            platform: "instagram",
            url,
            title: (cleanedTitle || caption).slice(0, 200),
            description: caption.slice(0, 5000),
            creator,
            hashtags,
            thumbnailUrl,
          },
          200,
          origin
        );
      } catch (error) {
        console.error(
          "Instagram metadata error:",
          error instanceof Error
            ? error.name
            : "Unknown"
        );

        return respond(
          { error: "Unable to retrieve Instagram metadata" },
          500,
          origin
        );
      }
    }
  ),
};