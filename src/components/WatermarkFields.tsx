import { useState } from "react";
import { Layers, Type } from "lucide-react";
import { ChoiceTabs } from "./ChoiceTabs";
import { Field, Status } from "./ToolFrame";
import {
  clearWatermarkPreset,
  loadWatermarkPreset,
  normalizeWatermarkSettings,
  saveWatermarkPreset,
  type WatermarkSettings,
} from "../lib/watermark";

export function WatermarkFields({
  settings,
  onChange,
}: {
  settings: WatermarkSettings;
  onChange: (next: WatermarkSettings) => void;
}) {
  const [hasPreset, setHasPreset] = useState(() =>
    Boolean(loadWatermarkPreset()),
  );
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<"neutral" | "success" | "error">("neutral");

  function patch(partial: Partial<WatermarkSettings>) {
    onChange(normalizeWatermarkSettings({ ...settings, ...partial }));
  }

  return (
    <>
      <div className="watermark-preset">
        <div className="watermark-preset__head">
          <strong>水印预设</strong>
          <small>{hasPreset ? "浏览器内已有预设" : "尚未保存预设"}</small>
        </div>
        <p>保存在本机浏览器，图像与 PDF 水印共用。不会上传到 NAS。</p>
        <div className="action-row">
          <button
            type="button"
            className="secondary-action"
            onClick={() => {
              saveWatermarkPreset(settings);
              setHasPreset(true);
              setTone("success");
              setMessage("已保存到本机浏览器。");
            }}
          >
            保存预设
          </button>
          <button
            type="button"
            className="secondary-action"
            disabled={!hasPreset}
            onClick={() => {
              const preset = loadWatermarkPreset();
              if (!preset) {
                setHasPreset(false);
                setTone("error");
                setMessage("没有可读取的预设。");
                return;
              }
              onChange(preset);
              setTone("success");
              setMessage("已应用保存的水印参数。");
            }}
          >
            应用预设
          </button>
          <button
            type="button"
            className="quiet-action"
            disabled={!hasPreset}
            onClick={() => {
              if (!window.confirm("删除本机保存的水印预设？")) return;
              clearWatermarkPreset();
              setHasPreset(false);
              setTone("neutral");
              setMessage("已删除预设。");
            }}
          >
            删除预设
          </button>
        </div>
      </div>
      {message && <Status tone={tone}>{message}</Status>}
      <Field label="水印排布">
        <ChoiceTabs
          value={settings.tiled ? "tiled" : "single"}
          onChange={(next) => patch({ tiled: next === "tiled" })}
          options={[
            { value: "tiled", label: "铺满整张图", icon: Layers },
            { value: "single", label: "单条水印", icon: Type },
          ]}
        />
      </Field>
      <Field label="水印文字" hint="可换行。中文使用系统宋体或微软雅黑。">
        <textarea
          rows={4}
          value={settings.text}
          onChange={(event) => patch({ text: event.target.value })}
          placeholder="请输入水印文字"
        />
      </Field>
      <Field label="水印颜色">
        <input
          type="color"
          value={settings.color}
          onChange={(event) => patch({ color: event.target.value })}
        />
      </Field>
      <Field label={`透明度 ${Math.round(settings.opacity * 100)}%`}>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={settings.opacity}
          onChange={(event) => patch({ opacity: Number(event.target.value) })}
        />
      </Field>
      {settings.tiled && (
        <Field label={`间距 ${settings.spacing.toFixed(1)}`}>
          <input
            type="range"
            min="1"
            max="16"
            step="0.5"
            value={settings.spacing}
            onChange={(event) => patch({ spacing: Number(event.target.value) })}
          />
        </Field>
      )}
      <Field label={`字号 ${settings.size.toFixed(1)}`}>
        <input
          type="range"
          min="0.1"
          max="10"
          step="0.1"
          value={settings.size}
          onChange={(event) => patch({ size: Number(event.target.value) })}
        />
      </Field>
      <Field label={`倾斜角度 ${Math.round(settings.angle)}°`}>
        <input
          type="range"
          min="-90"
          max="90"
          step="1"
          value={settings.angle}
          onChange={(event) => patch({ angle: Number(event.target.value) })}
        />
      </Field>
      {!settings.tiled && (
        <>
          <Field label={`水平位置 ${Math.round(settings.xRatio * 100)}%`}>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={Math.round(settings.xRatio * 100)}
              onChange={(event) =>
                patch({ xRatio: Number(event.target.value) / 100 })
              }
            />
          </Field>
          <Field label={`垂直位置 ${Math.round(settings.yRatio * 100)}%`}>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={Math.round(settings.yRatio * 100)}
              onChange={(event) =>
                patch({ yRatio: Number(event.target.value) / 100 })
              }
            />
          </Field>
        </>
      )}
    </>
  );
}
