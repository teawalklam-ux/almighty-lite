import { lookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { isIP } from "node:net";
import { readFile } from "node:fs/promises";
import { cookieHeader } from "./cookie-jar.mjs";
import { absorbResponseCookies, getCookiePath } from "./engine.mjs";
import {
  guestPageUrls,
  inspectMediaUrl,
  PLATFORM_RULES,
} from "./platforms.mjs";

export { cookieHeader };

export const ASSET_HOSTS = [
  "douyinpic.com",
  "douyincdn.com",
  "douyinvod.com",
  "snssdk.com",
  "douyin.com",
  "iesdouyin.com",
  "byteimg.com",
  "ibytedtos.com",
  "bytecdn.cn",
  "bytevcloud.com",
  "volcvideo.com",
  "pstatp.com",
  "xhscdn.com",
  "xiaohongshu.com",
  "bilivideo.com",
  "hdslb.com",
  "cdninstagram.com",
  "fbcdn.net",
];
export const hostAllowed = (host, domains) =>
  domains.some((domain) => host === domain || host.endsWith(`.${domain}`));

export function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b))
    );
  }
  // Accept globally routable IPv6 only; reject mapped IPv4 and local ranges.
  return (
    isIP(address) === 6 &&
    /^[23][0-9a-f]{3}:/i.test(address) &&
    !/^2001:db8:/i.test(address)
  );
}

export async function publicResponse(
  value,
  { hosts, platform, signal, referer, useCookies = true } = {},
  redirects = 0,
) {
  const url = new URL(value);
  if (
    !hostAllowed(url.hostname, hosts || ASSET_HOSTS) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    throw new Error("资源地址不在可信平台范围内。");
  let cookies = "";
  if (platform && useCookies) {
    const path = getCookiePath(platform);
    if (path) cookies = cookieHeader(await readFile(path, "utf8"), url);
  }
  const response = await new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
          "Accept-Encoding": "identity",
          ...(cookies ? { Cookie: cookies } : {}),
          ...(referer ? { Referer: referer } : {}),
        },
        lookup(hostname, options, callback) {
          lookup(hostname, { all: true }, (error, addresses) => {
            if (error) return callback(error);
            if (
              !addresses.length ||
              addresses.some(({ address }) => !isPublicAddress(address))
            )
              return callback(new Error("拒绝访问非公网资源地址。"));
            if (options.all) callback(null, addresses);
            else callback(null, addresses[0].address, addresses[0].family);
          });
        },
      },
      resolve,
    );
    request.setTimeout(25_000, () =>
      request.destroy(new Error("平台响应超时。")),
    );
    request.on("error", reject);
    request.end();
  });
  if (platform && useCookies)
    await absorbResponseCookies(platform, url, response.headers);
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    response.destroy();
    if (!response.headers.location || redirects >= 5)
      throw new Error("平台跳转次数过多。");
    return publicResponse(
      new URL(response.headers.location, url),
      { hosts, platform, signal, referer, useCookies },
      redirects + 1,
    );
  }
  if (response.statusCode !== 200) {
    response.destroy();
    const error = new Error(`平台返回 ${response.statusCode}。`);
    error.statusCode = response.statusCode;
    throw error;
  }
  return { response, url: url.href };
}

export async function fetchPage(
  value,
  platform,
  signal,
  { useCookies = true } = {},
) {
  const hosts = PLATFORM_RULES.find((rule) => rule.id === platform).hosts;
  const origin = new URL(value);
  const { response, url } = await publicResponse(value, {
    hosts,
    platform,
    signal,
    useCookies,
    referer: `${origin.protocol}//${origin.hostname}/`,
  });
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 12 * 1024 * 1024) {
      response.destroy();
      throw new Error("页面内容超过解析上限。");
    }
    chunks.push(chunk);
  }
  return { html: Buffer.concat(chunks).toString("utf8"), url };
}

function jsonLiteral(text) {
  // Replace undefined only outside JSON strings; never evaluate website code.
  return JSON.parse(
    text.replace(/"(?:\\.|[^"\\])*"|\bundefined\b/g, (token) =>
      token === "undefined" ? "null" : token,
    ),
  );
}

export function extractStates(html) {
  const states = [];
  const render = html.match(
    /<script[^>]*id=["']RENDER_DATA["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (render) {
    try {
      states.push(jsonLiteral(decodeURIComponent(render[1])));
    } catch {}
  }
  const jsonScripts =
    /<script[^>]*(?:type=["']application\/json["']|\bdata-sjs\b)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(jsonScripts)) {
    const source = match[1]
      .trim()
      .replace(/^<!--|-->$/g, "")
      .trim();
    if (!source || source.length > 8 * 1024 * 1024) continue;
    try {
      states.push(JSON.parse(source));
    } catch {}
  }
  const assignments = /(?:window\.)?(?:__INITIAL_STATE__|_ROUTER_DATA)\s*=\s*/g;
  for (const match of html.matchAll(assignments)) {
    const start = match.index + match[0].length;
    if (html[start] !== "{") continue;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let index = start; index < html.length; index++) {
      const char = html[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) {
        try {
          states.push(jsonLiteral(html.slice(start, index + 1)));
        } catch {}
        break;
      }
    }
  }
  return states;
}

export function walkObjects(value, visit, depth = 0) {
  if (!value || typeof value !== "object" || depth > 30) return;
  visit(value);
  for (const child of Object.values(value))
    if (child && typeof child === "object")
      walkObjects(child, visit, depth + 1);
}

function safeImage(value) {
  try {
    const url = new URL(value);
    return hostAllowed(url.hostname, ASSET_HOSTS) &&
      ["http:", "https:"].includes(url.protocol)
      ? url.href
      : null;
  } catch {
    return null;
  }
}
function imageUrl(image, platform) {
  const candidates =
    platform === "douyin"
      ? [...(image.url_list || []), ...(image.display_image?.url_list || [])]
      : [
          image.urlDefault,
          ...(image.infoList || [])
            .filter((item) => item.imageScene === "WB_DFT")
            .map((item) => item.url),
          image.url,
          ...(image.infoList || []).map((item) => item.url),
        ];
  return candidates.map(safeImage).find(Boolean);
}

function urlList(value) {
  if (!value) return [];
  if (Array.isArray(value.url_list)) return value.url_list;
  if (Array.isArray(value.urlList)) return value.urlList;
  if (Array.isArray(value)) return value;
  return [];
}

function isWatermarkVideoUrl(url) {
  return /playwm|[?&]watermark=1(?:&|$)/i.test(url);
}

function isPlaylistVideoUrl(url) {
  return /\.m3u8(?:$|[?#])/i.test(url);
}

export function collectDouyinVideos(video) {
  if (!video || typeof video !== "object") return [];
  const ranked = [];
  for (const rate of video.bit_rate || video.bitRate || []) {
    if (!rate || typeof rate !== "object") continue;
    const play = rate.play_addr || rate.playAddr;
    const width = Number(play?.width || rate.width || 0);
    const height = Number(play?.height || rate.height || 0);
    for (const candidate of urlList(play))
      ranked.push({ url: candidate, score: width * height || width || height });
  }
  for (const candidate of [
    ...urlList(video.play_addr),
    ...urlList(video.playAddr),
    ...urlList(video.play_addr_h264),
    ...urlList(video.playAddrH264),
    ...urlList(video.download_addr),
    ...urlList(video.downloadAddr),
  ])
    ranked.push({ url: candidate, score: 0 });
  const seen = new Set();
  const clean = [];
  const watermarked = [];
  for (const item of ranked.sort((a, b) => b.score - a.score)) {
    const url = safeImage(item.url);
    if (!url || seen.has(url) || isPlaylistVideoUrl(url)) continue;
    seen.add(url);
    (isWatermarkVideoUrl(url) ? watermarked : clean).push(url);
  }
  return clean.length ? clean : watermarked;
}

function collectNoteVideos(video) {
  return collectLiveVideoUrls(video).filter(
    (url) => !isPlaylistVideoUrl(url) && !isWatermarkVideoUrl(url),
  );
}

function collectLiveVideoUrls(value, key = "") {
  const urls = [];
  const visit = (current, currentKey, depth = 0) => {
    if (depth > 12 || current == null) return;
    if (typeof current === "string") {
      if (/(?:video|master|stream|live.?photo).?(?:url)?/i.test(currentKey)) {
        const url = safeImage(current);
        if (url) urls.push(url);
      }
      return;
    }
    if (Array.isArray(current)) {
      for (const item of current) visit(item, currentKey, depth + 1);
      return;
    }
    if (typeof current === "object")
      for (const [childKey, child] of Object.entries(current))
        visit(child, childKey, depth + 1);
  };
  visit(value, key);
  return [...new Set(urls)];
}

function instagramImageUrl(node) {
  const candidates = [
    ...(node.image_versions2?.candidates || []),
    ...(node.display_resources || []),
  ]
    .sort(
      (a, b) =>
        (Number(b.width) || 0) * (Number(b.height) || 0) -
        (Number(a.width) || 0) * (Number(a.height) || 0),
    )
    .map((item) => item.url || item.src)
    .concat([
      node.display_url,
      node.image_url,
      node.thumbnail_src,
      node.thumbnail_url,
    ]);
  return candidates.map(safeImage).find(Boolean) || null;
}

function instagramVideoUrl(node) {
  const candidates = [...(node.video_versions || [])]
    .sort(
      (a, b) =>
        (Number(b.width) || 0) * (Number(b.height) || 0) -
        (Number(a.width) || 0) * (Number(a.height) || 0),
    )
    .map((item) => item.url)
    .concat([node.video_url]);
  return candidates.map(safeImage).find(Boolean) || null;
}

function instagramCaption(node) {
  return (
    node.caption?.text ||
    node.edge_media_to_caption?.edges?.[0]?.node?.text ||
    node.title ||
    "Instagram 作品"
  );
}

export function instagramMediaFromStates(states, wantedCode) {
  const candidates = [];
  for (const state of states)
    walkObjects(state, (node) => {
      const code = String(node.code || node.shortcode || "");
      const hasMedia = Boolean(
        node.carousel_media ||
        node.edge_sidecar_to_children?.edges ||
        node.image_versions2?.candidates ||
        node.display_resources ||
        node.display_url ||
        node.image_url ||
        node.video_versions ||
        node.video_url,
      );
      if (!hasMedia || (wantedCode && code !== wantedCode)) return;
      candidates.push({
        node,
        code,
        score:
          (code === wantedCode ? 100 : 0) +
          (node.carousel_media?.length ||
            node.edge_sidecar_to_children?.edges?.length ||
            1),
      });
    });
  const candidate = candidates.sort((a, b) => b.score - a.score)[0];
  if (!candidate) return null;
  const { node } = candidate;
  const children = node.carousel_media?.length
    ? node.carousel_media
    : node.edge_sidecar_to_children?.edges?.length
      ? node.edge_sidecar_to_children.edges.map((edge) => edge.node)
      : [node];
  const assets = [];
  for (const child of children) {
    const video = instagramVideoUrl(child);
    const image = instagramImageUrl(child);
    if (video) assets.push({ type: "video", url: video });
    else if (image) assets.push({ type: "image", url: image });
  }
  const uniqueAssets = assets
    .filter(
      (asset, index) =>
        assets.findIndex(
          (candidateAsset) => candidateAsset.url === asset.url,
        ) === index,
    )
    .slice(0, 50);
  if (!uniqueAssets.length) return null;
  const images = uniqueAssets
    .filter((asset) => asset.type === "image")
    .map((asset) => asset.url);
  const creator =
    node.user?.username ||
    node.owner?.username ||
    node.user?.full_name ||
    "Instagram 创作者";
  return {
    id: candidate.code || String(node.pk || node.id || "instagram-post"),
    title: instagramCaption(node),
    creator,
    images,
    assets: uniqueAssets,
    videos: [],
    thumbnail: images[0] || instagramImageUrl(node),
  };
}

export function mediaFromStates(states, platform, wantedId) {
  const candidates = [];
  for (const state of states)
    walkObjects(state, (node) => {
      const id = String(
        node.aweme_id || node.awemeId || node.noteId || node.note_id || "",
      );
      const images = node.images || node.imageList;
      if (
        id &&
        (!wantedId || id === wantedId) &&
        (Array.isArray(images) || node.video)
      )
        candidates.push({ node, id });
    });
  const candidate = candidates.sort(
    (a, b) =>
      (b.node.images?.length || b.node.imageList?.length || 0) -
      (a.node.images?.length || a.node.imageList?.length || 0),
  )[0];
  if (!candidate) return null;
  const { node, id } = candidate;
  const listedImages = [
    ...new Set(
      (node.images || node.imageList || [])
        .map((item) => imageUrl(item, platform))
        .filter(Boolean),
    ),
  ].slice(0, 50);
  const itemLiveVideos = (node.images || node.imageList || []).flatMap((item) =>
    collectLiveVideoUrls(item),
  );
  const separateLiveVideos = [
    ...collectLiveVideoUrls(node.image_live_photos, "videoUrl"),
    ...collectLiveVideoUrls(node.imageLivePhotos, "videoUrl"),
    ...collectLiveVideoUrls(node.livePhotos, "videoUrl"),
  ];
  const liveVideos = [
    ...new Set([...itemLiveVideos, ...separateLiveVideos]),
  ].slice(0, 50);
  const pageVideos = (
    platform === "douyin"
      ? collectDouyinVideos(node.video)
      : collectNoteVideos(node.video)
  ).filter((url) => !liveVideos.includes(url) && !listedImages.includes(url));
  // XHS video notes reuse imageList for the video cover, not published photos.
  const images =
    platform === "xiaohongshu" && node.type === "video" && !liveVideos.length
      ? []
      : listedImages;
  const videos = images.length ? [] : pageVideos.slice(0, 8);
  const assets = [
    ...images.map((url) => ({ type: "image", url })),
    ...liveVideos.map((url) => ({ type: "video", url })),
    ...videos.map((url) => ({ type: "video", url })),
  ].slice(0, 50);
  return {
    id,
    title: node.title || node.desc || "未命名作品",
    creator:
      node.author?.nickname ||
      node.user?.nickname ||
      node.user?.nickName ||
      "创作者",
    images,
    videos,
    assets,
    thumbnail:
      listedImages[0] ||
      node.video?.cover?.url_list?.map(safeImage).find(Boolean) ||
      node.video?.cover?.urlList?.map(safeImage).find(Boolean) ||
      null,
  };
}

export function accountFromStates(states, platform, sourceUrl, offset = 0) {
  if (platform === "instagram")
    return instagramAccountFromStates(states, sourceUrl, offset);
  const entries = new Map();
  let creator = "创作者";
  for (const state of states)
    walkObjects(state, (node) => {
      // Only explicit profile feed lists, never recommendations or liked collections.
      const feed =
        platform === "douyin" ? node.aweme_list || node.awemeList : node.notes;
      if (!Array.isArray(feed)) return;
      for (const item of feed.flat()) {
        if (!item || typeof item !== "object") continue;
        const card = item.noteCard || item.note_card || item;
        const id = String(
          item.aweme_id || item.awemeId || item.noteId || item.id || "",
        );
        if (
          !(platform === "douyin"
            ? /^\d{10,24}$/.test(id)
            : /^[\da-f]{24}$/i.test(id))
        )
          continue;
        creator =
          card.author?.nickname ||
          card.user?.nickname ||
          card.user?.nickName ||
          creator;
        const url = new URL(
          platform === "douyin"
            ? `https://www.douyin.com/video/${id}`
            : `https://www.xiaohongshu.com/explore/${id}`,
        );
        if (item.xsecToken || card.xsecToken) {
          url.searchParams.set("xsec_token", item.xsecToken || card.xsecToken);
          url.searchParams.set("xsec_source", "pc_user");
        }
        entries.set(id, {
          id,
          title: card.title || card.displayTitle || card.desc || "未命名作品",
          url: url.href,
          creator,
          thumbnail:
            imageUrl(card.cover || card.video?.cover || {}, platform) || null,
          timestamp: Number(item.create_time) || null,
        });
      }
    });
  const pageEntries = [...entries.values()]
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(offset, offset + 20);
  return {
    platform,
    title: creator,
    creator,
    sourceUrl,
    entries: pageEntries,
    offset,
    pageSize: 20,
    hasPrevious: offset > 0,
    // A full page is optimistic: the next request confirms whether more exist.
    hasNext: entries.size > offset + 20 || pageEntries.length === 20,
  };
}

export function instagramAccountFromStates(states, sourceUrl, offset = 0) {
  const entries = new Map();
  const profileName = new URL(sourceUrl).pathname.split("/").filter(Boolean)[0];
  let creator = profileName || "Instagram 创作者";
  for (const state of states)
    walkObjects(state, (node) => {
      const timelines = [
        node.edge_owner_to_timeline_media,
        node.xdt_api__v1__feed__user_timeline_graphql_connection,
        node.timeline_media,
      ].filter(Boolean);
      for (const timeline of timelines) {
        const cards = (timeline.edges || timeline.items || [])
          .map((item) => item?.node || item)
          .filter(Boolean);
        for (const card of cards) {
          const code = String(card.code || card.shortcode || "");
          if (!/^[A-Za-z0-9_-]{5,32}$/.test(code)) continue;
          creator = card.user?.username || card.owner?.username || creator;
          entries.set(code, {
            id: code,
            title: instagramCaption(card),
            url: `https://www.instagram.com/p/${code}/`,
            creator,
            thumbnail: instagramImageUrl(card),
            timestamp: Number(card.taken_at || card.taken_at_timestamp) || null,
          });
        }
      }
    });
  const pageEntries = [...entries.values()]
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(offset, offset + 20);
  return {
    platform: "instagram",
    title: creator,
    creator,
    sourceUrl,
    entries: pageEntries,
    offset,
    pageSize: 20,
    hasPrevious: offset > 0,
    hasNext: entries.size > offset + 20 || pageEntries.length === 20,
  };
}

function pageHasMedia(media) {
  return Boolean(media?.images?.length || media?.videos?.length);
}

async function inspectFetchedPage(html, url, platform, { account, offset }) {
  const states = extractStates(html);
  if (account) return accountFromStates(states, platform.id, url, offset);
  if (platform.id === "instagram") {
    const code = new URL(url).pathname.match(
      /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i,
    )?.[1];
    const media = instagramMediaFromStates(states, code);
    return media
      ? {
          ...media,
          videos: media.videos || [],
          sourceUrl: url,
          platform: platform.id,
        }
      : null;
  }
  const id = new URL(url).pathname.match(
    /(?:video|note|explore|discovery\/item|share\/video|share\/note)\/([\da-f]+)/i,
  )?.[1];
  const media = mediaFromStates(states, platform.id, id);
  return media ? { ...media, sourceUrl: url, platform: platform.id } : null;
}

export async function inspectPlatformPage(
  value,
  { account = false, offset = 0, signal, useCookies = true } = {},
) {
  const { parsed, platform } = inspectMediaUrl(value);
  if (!["douyin", "xiaohongshu", "instagram"].includes(platform.id))
    return null;
  const candidates = account
    ? [parsed.href]
    : guestPageUrls(parsed.href, platform.id);
  let lastError = null;
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    try {
      const { html, url } = await fetchPage(candidate, platform.id, signal, {
        useCookies,
      });
      const media = await inspectFetchedPage(html, url, platform, {
        account,
        offset,
      });
      if (account || pageHasMedia(media)) return media;
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") throw error;
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return null;
}
