export function countText(text: string) {
  const normalized = text.replace(/\r\n?/g, "\n");
  const chars = [...normalized].length;
  const han = (normalized.match(/\p{Script=Han}/gu) || []).length;
  const lines = normalized.length === 0 ? 0 : normalized.split("\n").length;
  const bytes = new TextEncoder().encode(normalized).length;
  const withoutWhitespace = [...normalized.replace(/\s/g, "")].length;
  return { han, chars, lines, bytes, withoutWhitespace };
}
