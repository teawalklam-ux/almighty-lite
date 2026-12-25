export type WatermarkSettings = {
  tiled: boolean;
  text: string;
  color: string;
  opacity: number;
  spacing: number;
  size: number;
  angle: number;
  xRatio: number;
  yRatio: number;
};

export type WatermarkCanvasContext = {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

export const WATERMARK_PRESET_KEY = "allmighty-lite:watermark:v1";
export const WATERMARK_FONT_FAMILY =
  '"SimSun","宋体","Songti SC","NSimSun","Microsoft YaHei",serif';
export const WATERMARK_TEXT_LIMIT = 500;
export const WATERMARK_PREVIEW_LONG_EDGE = 800;

export const defaultWatermarkSettings: WatermarkSettings = {
  tiled: true,
  text: "仅供 xxx 验证使用",
  color: "#0000ff",
  opacity: 0.3,
  spacing: 5,
  size: 2,
  angle: 30,
  xRatio: 0.5,
  yRatio: 0.5,
};

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value);
}

export function normalizeWatermarkSettings(input: unknown): WatermarkSettings {
  const source =
    input && typeof input === "object"
      ? (input as Partial<WatermarkSettings>)
      : {};
  const text =
    typeof source.text === "string"
      ? source.text.slice(0, WATERMARK_TEXT_LIMIT)
      : defaultWatermarkSettings.text;
  return {
    tiled: typeof source.tiled === "boolean" ? source.tiled : true,
    text,
    color: isHexColor(source.color)
      ? source.color
      : defaultWatermarkSettings.color,
    opacity: clampNumber(
      source.opacity,
      defaultWatermarkSettings.opacity,
      0,
      1,
    ),
    spacing: clampNumber(
      source.spacing,
      defaultWatermarkSettings.spacing,
      1,
      16,
    ),
    size: clampNumber(source.size, defaultWatermarkSettings.size, 0.1, 10),
    angle: clampNumber(source.angle, defaultWatermarkSettings.angle, -90, 90),
    xRatio: clampNumber(source.xRatio, defaultWatermarkSettings.xRatio, 0, 1),
    yRatio: clampNumber(source.yRatio, defaultWatermarkSettings.yRatio, 0, 1),
  };
}

export function watermarkFontSize(width: number, height: number, size: number) {
  return size * Math.max(15, Math.min(width, height) / 25);
}

export function fitPreviewPixels(
  sourceWidth: number,
  sourceHeight: number,
  longEdge = WATERMARK_PREVIEW_LONG_EDGE,
) {
  const width =
    sourceWidth > 0 && Number.isFinite(sourceWidth) ? sourceWidth : 1;
  const height =
    sourceHeight > 0 && Number.isFinite(sourceHeight) ? sourceHeight : 1;
  const edge = longEdge > 0 && Number.isFinite(longEdge) ? longEdge : 800;
  const scale = edge / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function serializeWatermarkPreset(settings: WatermarkSettings) {
  return JSON.stringify({
    version: 1,
    settings: normalizeWatermarkSettings(settings),
  });
}

export function parseWatermarkPreset(
  raw: string | null | undefined,
): WatermarkSettings | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      version?: number;
      settings?: unknown;
    };
    if (parsed?.version !== 1 || !parsed.settings) return null;
    return normalizeWatermarkSettings(parsed.settings);
  } catch {
    return null;
  }
}

export function loadWatermarkPreset(): WatermarkSettings | null {
  try {
    return parseWatermarkPreset(localStorage.getItem(WATERMARK_PRESET_KEY));
  } catch {
    return null;
  }
}

export function saveWatermarkPreset(settings: WatermarkSettings) {
  localStorage.setItem(
    WATERMARK_PRESET_KEY,
    serializeWatermarkPreset(settings),
  );
}

export function clearWatermarkPreset() {
  localStorage.removeItem(WATERMARK_PRESET_KEY);
}

export function drawWatermark(
  context: WatermarkCanvasContext,
  width: number,
  height: number,
  settings: WatermarkSettings,
) {
  const options = normalizeWatermarkSettings(settings);
  const lines = options.text.split(/\r?\n/);
  if (!options.text.trim()) return;

  const textSize = watermarkFontSize(width, height, options.size);
  const lineHeight = textSize * 1.15;
  context.save();
  context.font = `bold ${textSize}px ${WATERMARK_FONT_FAMILY}`;
  context.fillStyle = options.color;
  context.globalAlpha = options.opacity;

  if (options.tiled) {
    context.textAlign = "left";
    context.textBaseline = "top";
    context.translate(width / 2, height / 2);
    context.rotate((options.angle * Math.PI) / 180);
    const margin = Math.max(context.measureText("哈").width, textSize * 0.6);
    const maxWidth = Math.max(
      ...lines.map((line) => context.measureText(line || " ").width),
      1,
    );
    const stepX = maxWidth + margin;
    const stepY = Math.max(textSize * options.spacing, lineHeight);
    const diag = Math.hypot(width, height) * 1.15;
    const maxCells = 12_000;
    let cells = 0;
    for (let x = -diag; x < diag; x += stepX) {
      for (let y = -diag; y < diag; y += stepY) {
        cells += 1;
        if (cells > maxCells) break;
        lines.forEach((line, lineIndex) => {
          if (!line) return;
          context.fillText(line, x, y + lineIndex * lineHeight);
        });
      }
      if (cells > maxCells) break;
    }
  } else {
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.translate(width * options.xRatio, height * options.yRatio);
    context.rotate((options.angle * Math.PI) / 180);
    const start = -((lines.length - 1) / 2) * lineHeight;
    lines.forEach((line, lineIndex) => {
      context.fillText(line, 0, start + lineIndex * lineHeight);
    });
  }

  context.restore();
  context.globalAlpha = 1;
}
