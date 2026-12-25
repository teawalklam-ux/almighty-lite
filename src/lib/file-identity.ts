const fileKeys = new WeakMap<File, string>();
let fallbackCount = 0;

function uniqueSuffix() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // LAN HTTP is not a secure context, so randomUUID is missing. Keep keys unique anyway.
  fallbackCount += 1;
  return `lan-${Date.now().toString(36)}-${fallbackCount}-${Math.random().toString(36).slice(2, 10)}`;
}

export function fileIdentity(file: File) {
  const existing = fileKeys.get(file);
  if (existing) return existing;
  const next = `${file.name}:${file.size}:${file.lastModified}:${uniqueSuffix()}`;
  fileKeys.set(file, next);
  return next;
}
