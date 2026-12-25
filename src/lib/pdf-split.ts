export type PageRange = {
  start: number;
  end: number;
};

function padPage(page: number) {
  return String(page).padStart(3, "0");
}

function parsePageNumber(value: string) {
  if (!/^\d+$/.test(value)) {
    throw new Error("页码范围格式无效，请使用 1-3,5,8-10。");
  }
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("页码范围格式无效，请使用 1-3,5,8-10。");
  }
  return page;
}

export function rangeFileStem(range: PageRange) {
  return range.start === range.end
    ? `pages-${padPage(range.start)}`
    : `pages-${padPage(range.start)}-${padPage(range.end)}`;
}

export function rangeIndices(range: PageRange) {
  return Array.from(
    { length: range.end - range.start + 1 },
    (_, index) => range.start - 1 + index,
  );
}

export function parsePageRanges(input: string, pageCount: number): PageRange[] {
  const normalized = input
    .replace(/[，、]/g, ",")
    .replace(/[–—～~到至]/g, "-")
    .trim();
  if (!normalized) {
    throw new Error("请填写页码范围，例如 1-3,5,8-10。");
  }
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error("无法读取 PDF 页数。");
  }

  const parts = normalized
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) {
    throw new Error("请填写页码范围，例如 1-3,5,8-10。");
  }

  return parts.map((part) => {
    const pieces = part
      .split("-")
      .map((piece) => piece.trim())
      .filter(Boolean);
    let start: number;
    let end: number;
    if (pieces.length === 1) {
      start = parsePageNumber(pieces[0]);
      end = start;
    } else if (pieces.length === 2) {
      start = parsePageNumber(pieces[0]);
      end = parsePageNumber(pieces[1]);
    } else {
      throw new Error("页码范围格式无效，请使用 1-3,5,8-10。");
    }
    if (start > end) {
      throw new Error("每一段的起始页不能大于结束页。");
    }
    if (start > pageCount || end > pageCount) {
      throw new Error(
        `页码范围只能填写 1 到 ${pageCount}，例如 1-3,5,8-10。`,
      );
    }
    return { start, end };
  });
}
