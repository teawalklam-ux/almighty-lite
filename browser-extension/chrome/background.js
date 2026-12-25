import { captureUrlPatterns, describeCapture } from "./sniff-core.mjs";

function headerValue(details, name) {
  const found = details.responseHeaders?.find(
    (item) => item.name?.toLowerCase() === name,
  );
  return found?.value || "";
}

chrome.webRequest.onCompleted.addListener(
  async (details) => {
    if (!details || details.tabId < 0) return;
    const described = describeCapture({
      url: details.url,
      contentType: headerValue(details, "content-type"),
      size: Number(headerValue(details, "content-length")) || 0,
      referer: details.documentUrl || "",
    });
    if (!described) return;
    const stored = await chrome.storage.session.get("captures");
    const list = Array.isArray(stored.captures) ? stored.captures : [];
    if (list.some((item) => item.url === described.url)) return;
    list.unshift({ ...described, seenAt: Date.now() });
    await chrome.storage.session.set({ captures: list.slice(0, 30) });
  },
  { urls: captureUrlPatterns() },
  ["responseHeaders"],
);
