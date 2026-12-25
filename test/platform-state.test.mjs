import test from "node:test";
import assert from "node:assert/strict";
import {
  extractStates,
  mediaFromStates,
  accountFromStates,
  cookieHeader,
  hostAllowed,
  isPublicAddress,
  instagramMediaFromStates,
  collectDouyinVideos,
} from "../api/platform-state.mjs";
import { resolveFromInspectedMedia } from "../api/resolver.mjs";

test("extracts JSON state without executing website JavaScript", () => {
  const states = extractStates(
    '<script>window.__INITIAL_STATE__={"note":{"text":"undefined; }", "empty":undefined}};evil()</script>',
  );
  assert.equal(states[0].note.text, "undefined; }");
  assert.equal(states[0].note.empty, null);
  assert.deepEqual(
    extractStates(
      '<script>window.__INITIAL_STATE__={"x":process.exit()}</script>',
    ),
    [],
  );
});
test("extracts inert Instagram data-sjs JSON", () => {
  const states = extractStates(
    '<script data-sjs>{"payload":{"code":"ABC123","display_url":"https://scontent.cdninstagram.com/photo.jpg"}}</script>',
  );
  assert.equal(states[0].payload.code, "ABC123");
});
test("supports encoded Douyin RENDER_DATA and exact work IDs", () => {
  const state = {
    aweme_id: "7381313496199253288",
    desc: "测试图集",
    images: [
      { url_list: ["https://p3.douyinpic.com/image-1.jpeg"] },
      { url_list: ["https://p3.douyinpic.com/image-2.jpeg"] },
    ],
    video: { cover: { url_list: ["https://p3.douyinpic.com/cover.jpeg"] } },
  };
  const states = extractStates(
    `<script id="RENDER_DATA" type="application/json">${encodeURIComponent(JSON.stringify(state))}</script>`,
  );
  const media = mediaFromStates(states, "douyin", state.aweme_id);
  assert.equal(media.images.length, 2);
  assert.deepEqual(media.videos, []);
  assert.equal(
    media.images.some((url) => url.includes("cover")),
    false,
  );
  assert.equal(mediaFromStates(states, "douyin", "1111111111111111111"), null);
});
test("Douyin public videos prefer highest non-watermark play_addr", () => {
  const state = {
    aweme_id: "7381313496199253288",
    desc: "公开视频",
    author: { nickname: "fixture-creator" },
    video: {
      play_addr: {
        url_list: [
          "https://aweme.snssdk.com/aweme/v1/playwm/?video_id=watermark",
          "https://aweme.snssdk.com/aweme/v1/play/?video_id=guest",
        ],
      },
      bit_rate: [
        {
          play_addr: {
            width: 720,
            height: 1280,
            url_list: ["https://v3-web.douyinvod.com/720.mp4"],
          },
        },
        {
          play_addr: {
            width: 1080,
            height: 1920,
            url_list: ["https://v3-web.douyinvod.com/best.mp4"],
          },
        },
      ],
      cover: { url_list: ["https://p3.douyinpic.com/cover.jpeg"] },
    },
  };
  const media = mediaFromStates([state], "douyin", state.aweme_id);
  assert.deepEqual(media.images, []);
  assert.equal(media.videos[0], "https://v3-web.douyinvod.com/best.mp4");
  assert.equal(
    media.videos.some((url) => url.includes("playwm")),
    false,
  );
  assert.match(media.thumbnail, /cover\.jpeg$/);
  const resolved = resolveFromInspectedMedia({
    ...media,
    platform: "douyin",
    sourceUrl: "https://www.douyin.com/video/7381313496199253288",
  });
  assert.equal(resolved.formats[0].id, "best");
  assert.equal(
    resolved.formats.some((format) => format.id === "images"),
    false,
  );
});
test("watermark-only Douyin addresses are still offered when no clean URL exists", () => {
  assert.deepEqual(
    collectDouyinVideos({
      play_addr: {
        url_list: ["https://aweme.snssdk.com/aweme/v1/playwm/?video_id=only"],
      },
    }),
    ["https://aweme.snssdk.com/aweme/v1/playwm/?video_id=only"],
  );
});
test("XHS original image list excludes unsafe URLs and deduplicates", () => {
  const state = {
    note: {
      noteDetailMap: {
        abc: {
          note: {
            noteId: "1234567890abcdef12345678",
            imageList: [
              { urlDefault: "https://sns-webpic-qc.xhscdn.com/a" },
              { urlDefault: "https://sns-webpic-qc.xhscdn.com/a" },
              { urlDefault: "http://127.0.0.1/secret" },
            ],
          },
        },
      },
    },
  };
  assert.deepEqual(mediaFromStates([state], "xiaohongshu").images, [
    "https://sns-webpic-qc.xhscdn.com/a",
  ]);
});
test("XHS video cover is not a published photo gallery", () => {
  const state = {
    noteId: "1234567890abcdef12345678",
    type: "video",
    video: { media: {} },
    imageList: [{ urlDefault: "https://sns-webpic-qc.xhscdn.com/cover" }],
  };
  const media = mediaFromStates([state], "xiaohongshu");
  assert.deepEqual(media.images, []);
  assert.match(media.thumbnail, /\/cover$/);
});
test("XHS Live Photo keeps static images and paired motion videos", () => {
  const state = {
    noteId: "1234567890abcdef12345678",
    type: "normal",
    imageList: [
      {
        urlDefault: "https://sns-webpic-qc.xhscdn.com/live-1",
        livePhoto: {
          media: {
            stream: {
              h264: [
                {
                  masterUrl: "https://sns-video-hs.xhscdn.com/live-1.mp4",
                },
              ],
            },
          },
        },
      },
      { urlDefault: "https://sns-webpic-qc.xhscdn.com/still-2" },
    ],
    image_live_photos: ["https://sns-video-hs.xhscdn.com/live-3.mp4"],
  };
  const media = mediaFromStates([state], "xiaohongshu");
  assert.equal(media.images.length, 2);
  assert.deepEqual(
    media.assets.map((asset) => asset.type),
    ["image", "image", "video", "video"],
  );
  assert.match(media.assets[2].url, /live-1\.mp4$/);
});
test("XHS video notes expose the stream URL instead of the cover gallery", () => {
  const state = {
    noteId: "1234567890abcdef12345678",
    type: "video",
    title: "视频笔记",
    user: { nickname: "fixture-note" },
    video: {
      media: {
        stream: {
          h264: [
            { masterUrl: "https://sns-video-hs.xhscdn.com/note.m3u8" },
            { masterUrl: "https://sns-video-hs.xhscdn.com/note.mp4" },
          ],
        },
      },
    },
    imageList: [{ urlDefault: "https://sns-webpic-qc.xhscdn.com/cover" }],
  };
  const media = mediaFromStates([state], "xiaohongshu");
  assert.deepEqual(media.images, []);
  assert.deepEqual(media.videos, ["https://sns-video-hs.xhscdn.com/note.mp4"]);
  const resolved = resolveFromInspectedMedia({
    ...media,
    platform: "xiaohongshu",
    sourceUrl: "https://www.xiaohongshu.com/explore/1234567890abcdef12345678",
  });
  assert.equal(resolved.formats[0].id, "best");
  assert.equal(resolved.creator, "fixture-note");
});
test("Instagram posts preserve image and video carousel assets", () => {
  const post = {
    code: "DExample01",
    caption: { text: "混合轮播" },
    user: { username: "fixture_creator" },
    carousel_media: [
      {
        image_versions2: {
          candidates: [
            {
              width: 1080,
              height: 1350,
              url: "https://scontent.cdninstagram.com/photo-1.jpg",
            },
          ],
        },
      },
      {
        video_versions: [
          {
            width: 1080,
            height: 1920,
            url: "https://scontent.cdninstagram.com/video-2.mp4",
          },
        ],
        thumbnail_url: "https://scontent.cdninstagram.com/poster-2.jpg",
      },
    ],
  };
  const media = instagramMediaFromStates([{ post }], "DExample01");
  assert.equal(media.title, "混合轮播");
  assert.equal(media.creator, "fixture_creator");
  assert.deepEqual(
    media.assets.map((asset) => asset.type),
    ["image", "video"],
  );
  assert.equal(media.images.length, 1);
});
test("profile lists enforce max20 and carry access context without cookies", () => {
  const notes = Array.from({ length: 30 }, (_, index) => ({
    id: index.toString(16).padStart(24, "0"),
    xsecToken: "test-link-context",
    noteCard: {
      displayTitle: `Item ${index}`,
      user: { nickname: "fixture-author" },
    },
  }));
  const result = accountFromStates(
    [{ user: { notes: [notes] } }],
    "xiaohongshu",
    "https://www.xiaohongshu.com/user/profile/example",
  );
  assert.equal(result.entries.length, 20);
  assert.match(result.entries[0].url, /xsec_token=test-link-context/);
  assert.equal(result.creator, "fixture-author");
  assert.equal(result.hasPrevious, false);
  assert.equal(result.hasNext, true);
  const next = accountFromStates(
    [{ user: { notes: [notes] } }],
    "xiaohongshu",
    "https://www.xiaohongshu.com/user/profile/example",
    20,
  );
  assert.equal(next.entries.length, 10);
  assert.equal(next.entries[0].id, notes[20].id);
  assert.equal(next.hasPrevious, true);
  assert.equal(next.hasNext, false);
});
test("Instagram profile timelines produce batch entries", () => {
  const edges = Array.from({ length: 21 }, (_, index) => ({
    node: {
      shortcode: `Code_${String(index).padStart(5, "0")}`,
      taken_at_timestamp: 1000 - index,
      edge_media_to_caption: {
        edges: [{ node: { text: `Post ${index}` } }],
      },
      owner: { username: "fixture_instagram" },
      display_url: `https://scontent.cdninstagram.com/${index}.jpg`,
    },
  }));
  const result = accountFromStates(
    [{ profile: { edge_owner_to_timeline_media: { edges } } }],
    "instagram",
    "https://www.instagram.com/fixture_instagram/",
  );
  assert.equal(result.entries.length, 20);
  assert.equal(result.creator, "fixture_instagram");
  assert.equal(
    result.entries[0].url,
    "https://www.instagram.com/p/Code_00000/",
  );
  assert.equal(result.hasNext, true);
});
test("cookie domain, path, secure and expiry isolation", () => {
  const content =
    "# Netscape HTTP Cookie File\n.douyin.com\tTRUE\t/\tTRUE\t0\tsession\tfixture\n.evil.test\tTRUE\t/\tFALSE\t0\tsession\tother\n.douyin.com\tTRUE\t/private\tTRUE\t0\tsecret\tno\n.douyin.com\tTRUE\t/\tTRUE\t1\texpired\tno";
  assert.equal(
    cookieHeader(content, "https://www.douyin.com/video/1"),
    "session=fixture",
  );
  assert.equal(
    cookieHeader(
      "# Netscape HTTP Cookie File\nxiaohongshu.com\tFALSE\t/\tTRUE\t0\tweb_session\tfixture\n",
      "https://xiaohongshu.com/user/profile/aaaaaaaaaaaaaaaaaaaaaaaa",
    ),
    "web_session=fixture",
  );
  assert.equal(cookieHeader(content, "http://www.douyin.com/video/1"), "");
  assert.equal(cookieHeader(content, "https://p3.douyinpic.com/image"), "");
  assert.equal(
    cookieHeader(
      "# Netscape HTTP Cookie File\nxiaohongshu.com\tFALSE\t/\tTRUE\t0\thost_only\tfixture\n",
      "https://sub.xiaohongshu.com/",
    ),
    "",
  );
});
test("network restrictions reject lookalike domains and LAN addresses", () => {
  assert.equal(hostAllowed("douyin.com.evil.test", ["douyin.com"]), false);
  for (const address of [
    "127.0.0.1",
    "10.0.0.2",
    "192.168.1.2",
    "172.16.1.1",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
  ])
    assert.equal(isPublicAddress(address), false);
  assert.equal(isPublicAddress("8.8.8.8"), true);
});
