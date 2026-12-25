import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { getCookiePath } from "./engine.mjs";

export async function cookieRevision(platform) {
  const path = getCookiePath(platform);
  if (!path) return null;
  try {
    const info = await stat(path);
    return `${info.mtimeMs}:${info.ctimeMs}:${info.size}`;
  } catch {
    return null;
  }
}

export function createResolutionStore({
  now = Date.now,
  ttlMs = 2 * 60_000,
  limit = 100,
} = {}) {
  const entries = new Map();
  function prune() {
    for (const [id, entry] of entries)
      if (entry.expiresAt <= now()) entries.delete(id);
  }
  return {
    put({ sourceUrl, platform, access, media, revision = null }) {
      prune();
      while (entries.size >= limit) entries.delete(entries.keys().next().value);
      const resolutionId = randomUUID();
      const expiresAt = now() + ttlMs;
      entries.set(resolutionId, {
        sourceUrl,
        platform,
        access,
        media: structuredClone(media),
        revision,
        expiresAt,
      });
      return {
        resolutionId,
        resolutionExpiresAt: new Date(expiresAt).toISOString(),
      };
    },
    get(id, sourceUrl, revision = null) {
      prune();
      const entry = entries.get(id);
      if (!entry || entry.sourceUrl !== sourceUrl) return null;
      if (
        entry.access === "authenticated" &&
        (!revision || revision !== entry.revision)
      ) {
        entries.delete(id);
        return null;
      }
      return structuredClone(entry);
    },
  };
}

// Signed media URLs stay in bounded process memory, not API responses or job.json.
export const mediaResolutions = createResolutionStore();
