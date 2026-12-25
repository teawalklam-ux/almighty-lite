import { useEffect, useId, useMemo, useState } from "react";
import {
  Copy,
  Download,
  Fingerprint,
  Link2,
  QrCode,
  RotateCcw,
  Upload,
  WandSparkles,
} from "lucide-react";
import QRCode from "qrcode";
import { GlideSelect } from "../components/GlideSelect";
import { Field, Status, ToolFrame } from "../components/ToolFrame";
import { copyText } from "../lib/clipboard";
import { md5Hex, sha256Hex } from "../lib/file-hash";
import { downloadBlob, formatBytes } from "../lib/files";
import { countText } from "../lib/text-stats";
import type { ToolDefinition } from "../lib/tools";
import { stripTrackingParams } from "../lib/url-clean";

function encodeBase64(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function decodeBase64(value: string) {
  const binary = atob(value.replace(/\s/g, ""));
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}

function ActionBar({
  output,
  onReset,
}: {
  output: string;
  onReset: () => void;
}) {
  const [notice, setNotice] = useState("");
  return (
    <div className="action-row">
      <button
        className="secondary-action"
        onClick={() =>
          copyText(output)
            .then(() => setNotice("已复制"))
            .catch((error) => setNotice(error.message))
        }
        disabled={!output}
      >
        <Copy size={17} />
        复制结果
      </button>
      {notice && <span role="status">{notice}</span>}
      <button className="quiet-action" onClick={onReset}>
        <RotateCcw size={16} />
        清空
      </button>
    </div>
  );
}

function QrGenerator({ tool }: { tool: ToolDefinition }) {
  const [value, setValue] = useState("https://example.com");
  const [size, setSize] = useState(320);
  const [dark, setDark] = useState("#11130f");
  const [preview, setPreview] = useState("");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const clean = value;
    setError("");
    setPreview("");
    setSvg("");
    if (!clean) {
      setPreview("");
      setSvg("");
      return;
    }
    Promise.all([
      QRCode.toDataURL(clean, {
        width: size,
        margin: 2,
        color: { dark, light: "#ffffff" },
        errorCorrectionLevel: "M",
      }),
      QRCode.toString(clean, {
        type: "svg",
        width: size,
        margin: 2,
        color: { dark, light: "#ffffff" },
        errorCorrectionLevel: "M",
      }),
    ])
      .then(([png, svgText]) => {
        if (!active) return;
        setPreview(png);
        setSvg(svgText);
        setError("");
      })
      .catch(() => {
        if (active) setError("二维码生成失败，请缩短输入内容后重试。");
      });
    return () => {
      active = false;
    };
  }, [value, size, dark]);

  return (
    <ToolFrame
      tool={tool}
      note="二维码在当前浏览器生成，输入内容不会发送到 NAS。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <Field label="文本、链接或编码内容">
            <textarea
              rows={10}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="输入需要生成二维码的内容"
            />
          </Field>
          <div className="inline-fields">
            <Field label="输出尺寸">
              <GlideSelect
                value={size}
                onChange={(event) => setSize(Number(event.target.value))}
              >
                <option value={256}>256 × 256</option>
                <option value={320}>320 × 320</option>
                <option value={512}>512 × 512</option>
                <option value={768}>768 × 768</option>
              </GlideSelect>
            </Field>
            <Field label="前景颜色">
              <input
                type="color"
                value={dark}
                onChange={(event) => setDark(event.target.value)}
              />
            </Field>
          </div>
          {error && <Status tone="error">{error}</Status>}
        </div>
        <div className="result-panel qr-result">
          <div className="result-panel__head">
            <span>实时预览</span>
            <QrCode size={18} />
          </div>
          {preview ? (
            <img src={preview} alt="生成的二维码预览" />
          ) : (
            <div className="empty-result">等待输入内容</div>
          )}
          <div className="action-row">
            <button
              className="primary-action"
              disabled={!preview}
              onClick={() => {
                const anchor = document.createElement("a");
                anchor.href = preview;
                anchor.download = "qrcode.png";
                anchor.click();
              }}
            >
              <Download size={17} />
              下载 PNG
            </button>
            <button
              className="secondary-action"
              disabled={!svg}
              onClick={() =>
                downloadBlob(
                  new Blob([svg], { type: "image/svg+xml" }),
                  "qrcode.svg",
                )
              }
            >
              <Download size={17} />
              下载 SVG
            </button>
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

function CodecTool({ tool }: { tool: ToolDefinition }) {
  const outputId = useId();
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const mode = tool.id === "base64" ? "Base64" : "URL";

  function run(direction: "encode" | "decode") {
    try {
      const result =
        mode === "Base64"
          ? direction === "encode"
            ? encodeBase64(input)
            : decodeBase64(input)
          : direction === "encode"
            ? encodeURIComponent(input)
            : decodeURIComponent(input);
      setOutput(result);
      setError("");
    } catch {
      setError(`输入不是有效的 ${mode} 编码。`);
      setOutput("");
    }
  }

  return (
    <ToolFrame tool={tool} note="转换完全在当前页面完成，不记录输入内容。">
      <div className="stack-workspace">
        <div className="control-panel">
          <Field label="输入内容">
            <textarea
              rows={9}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={`输入需要处理的${mode}内容`}
            />
          </Field>
          <div className="action-row">
            <button
              className="primary-action"
              onClick={() => run("encode")}
              disabled={!input}
            >
              <WandSparkles size={17} />
              编码
            </button>
            <button
              className="secondary-action"
              onClick={() => run("decode")}
              disabled={!input}
            >
              解码
            </button>
          </div>
          {error && <Status tone="error">{error}</Status>}
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <label htmlFor={outputId}>处理结果</label>
            <small>{output.length} 字符</small>
          </div>
          <textarea
            id={outputId}
            rows={9}
            readOnly
            value={output}
            placeholder="结果会显示在这里"
          />
          <ActionBar
            output={output}
            onReset={() => {
              setInput("");
              setOutput("");
              setError("");
            }}
          />
        </div>
      </div>
    </ToolFrame>
  );
}

function CleanTool({ tool }: { tool: ToolDefinition }) {
  const outputId = useId();
  const [input, setInput] = useState("");
  const [trim, setTrim] = useState(true);
  const [empty, setEmpty] = useState(true);
  const [duplicates, setDuplicates] = useState(true);
  const [spaces, setSpaces] = useState(false);
  const output = useMemo(() => {
    let lines = input.replace(/\r\n?/g, "\n").split("\n");
    if (trim) lines = lines.map((line) => line.trim());
    if (spaces) lines = lines.map((line) => line.replace(/[\t ]+/g, " "));
    if (empty) lines = lines.filter(Boolean);
    if (duplicates) lines = [...new Set(lines)];
    return lines.join("\n");
  }, [input, trim, empty, duplicates, spaces]);
  return (
    <ToolFrame tool={tool} note="适合整理复制文本、链接列表和批量任务清单。">
      <div className="stack-workspace">
        <div className="control-panel">
          <Field label="原始文本">
            <textarea
              rows={11}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="每行一条内容"
            />
          </Field>
          <div className="option-grid">
            <label>
              <input
                type="checkbox"
                checked={trim}
                onChange={(event) => setTrim(event.target.checked)}
              />
              清除首尾空格
            </label>
            <label>
              <input
                type="checkbox"
                checked={spaces}
                onChange={(event) => setSpaces(event.target.checked)}
              />
              合并连续空格
            </label>
            <label>
              <input
                type="checkbox"
                checked={empty}
                onChange={(event) => setEmpty(event.target.checked)}
              />
              移除空行
            </label>
            <label>
              <input
                type="checkbox"
                checked={duplicates}
                onChange={(event) => setDuplicates(event.target.checked)}
              />
              删除重复行
            </label>
          </div>
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <label htmlFor={outputId}>清理结果</label>
            <small>{output ? output.split("\n").length : 0} 行</small>
          </div>
          <textarea
            id={outputId}
            rows={11}
            readOnly
            value={output}
            placeholder="结果会显示在这里"
          />
          <ActionBar output={output} onReset={() => setInput("")} />
        </div>
      </div>
    </ToolFrame>
  );
}

function StatsTool({ tool }: { tool: ToolDefinition }) {
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const stats = useMemo(() => countText(input), [input]);
  const summary = [
    `汉字\t${stats.han}`,
    `字符\t${stats.chars}`,
    `不含空白\t${stats.withoutWhitespace}`,
    `行数\t${stats.lines}`,
    `UTF-8 字节\t${stats.bytes}`,
  ].join("\n");
  return (
    <ToolFrame tool={tool} note="统计在当前页面完成，不会保存或上传文本。">
      <div className="stack-workspace">
        <div className="control-panel">
          <Field label="待统计文本">
            <textarea
              rows={12}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="粘贴或输入文本"
            />
          </Field>
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <span>统计结果</span>
            <small>{stats.chars} 字符</small>
          </div>
          <div className="stat-grid">
            <div className="stat-card">
              <span>汉字</span>
              <strong>{stats.han}</strong>
            </div>
            <div className="stat-card">
              <span>字符</span>
              <strong>{stats.chars}</strong>
            </div>
            <div className="stat-card">
              <span>不含空白</span>
              <strong>{stats.withoutWhitespace}</strong>
            </div>
            <div className="stat-card">
              <span>行数</span>
              <strong>{stats.lines}</strong>
            </div>
            <div className="stat-card">
              <span>UTF-8 字节</span>
              <strong>{stats.bytes}</strong>
            </div>
          </div>
          <div className="action-row">
            <button
              className="secondary-action"
              disabled={!input}
              onClick={() =>
                copyText(summary)
                  .then(() => setNotice("已复制"))
                  .catch((error) => setNotice(error.message))
              }
            >
              <Copy size={17} />
              复制统计
            </button>
            {notice && <span role="status">{notice}</span>}
            <button className="quiet-action" onClick={() => setInput("")}>
              <RotateCcw size={16} />
              清空
            </button>
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

function UntrackTool({ tool }: { tool: ToolDefinition }) {
  const outputId = useId();
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const parsed = useMemo(() => {
    if (!input.trim()) return { value: null, error: "" };
    try {
      return { value: stripTrackingParams(input), error: "" };
    } catch (caught) {
      return {
        value: null,
        error:
          caught instanceof Error ? caught.message : "无法处理这段链接。",
      };
    }
  }, [input]);
  const href = parsed.value?.href || "";
  return (
    <ToolFrame
      tool={tool}
      note="只做本机解析，不会请求或展开短链。平台短链请使用作品媒体采集。"
    >
      <div className="stack-workspace">
        <div className="control-panel">
          <Field label="分享文案或链接">
            <textarea
              rows={9}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setNotice("");
              }}
              placeholder="粘贴完整网址，或带链接的分享文案"
            />
          </Field>
          {parsed.error && <Status tone="error">{parsed.error}</Status>}
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <label htmlFor={outputId}>清理后的链接</label>
            <small>
              {parsed.value
                ? parsed.value.removed.length
                  ? `去掉 ${parsed.value.removed.length} 项`
                  : "无需去掉跟踪参数"
                : "等待输入"}
            </small>
          </div>
          <textarea
            id={outputId}
            rows={5}
            readOnly
            value={href}
            placeholder="结果会显示在这里"
          />
          {parsed.value && (
            <p>
              <small>
                {parsed.value.host}
                {parsed.value.pathname}
                {parsed.value.removed.length
                  ? ` · 已移除 ${parsed.value.removed.join("、")}`
                  : ""}
              </small>
            </p>
          )}
          <div className="action-row">
            <button
              className="primary-action"
              disabled={!href}
              onClick={() =>
                copyText(href)
                  .then(() => setNotice("已复制"))
                  .catch((error) => setNotice(error.message))
              }
            >
              <Link2 size={17} />
              复制链接
            </button>
            {notice && <span role="status">{notice}</span>}
            <button
              className="quiet-action"
              onClick={() => {
                setInput("");
                setNotice("");
              }}
            >
              <RotateCcw size={16} />
              清空
            </button>
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

function HashTool({ tool }: { tool: ToolDefinition }) {
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<
    { name: string; size: number; sha256: string; md5: string }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function hashSelected(nextFiles: File[]) {
    if (!nextFiles.length) {
      setRows([]);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = [];
      for (const file of nextFiles) {
        if (file.size > 200 * 1024 * 1024) {
          throw new Error(`${file.name} 超过 200 MB，请拆分后再计算。`);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        next.push({
          name: file.name,
          size: file.size,
          sha256: await sha256Hex(bytes),
          md5: md5Hex(bytes),
        });
      }
      setRows(next);
    } catch (caught) {
      setRows([]);
      setError(caught instanceof Error ? caught.message : "无法计算哈希。");
    } finally {
      setBusy(false);
    }
  }

  const digest = rows
    .map(
      (row) =>
        `${row.name}\nSHA-256  ${row.sha256}\nMD5       ${row.md5}`,
    )
    .join("\n\n");

  return (
    <ToolFrame
      tool={tool}
      note="哈希在浏览器内计算，文件不会上传。MD5 仅用于兼容旧校验，新文件请优先使用 SHA-256。"
    >
      <div className="stack-workspace">
        <div className="control-panel">
          <label className="drop-zone">
            <input
              type="file"
              multiple
              onChange={(event) => {
                const next = Array.from(event.target.files || []);
                setFiles(next);
                void hashSelected(next);
              }}
            />
            <Upload size={24} />
            <strong>{files.length ? "重新选择文件" : "选择要校验的文件"}</strong>
            <span>任意本地文件，单文件最大 200 MB</span>
          </label>
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            disabled={!files.length || busy}
            onClick={() => void hashSelected(files)}
          >
            <Fingerprint size={17} />
            {busy ? "正在计算" : "重新计算"}
          </button>
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <span>校验值</span>
            <small>{rows.length ? `${rows.length} 个文件` : "等待选择"}</small>
          </div>
          {rows.length ? (
            <div className="hash-list">
              {rows.map((row, index) => (
                <article key={`${index}-${row.sha256}`}>
                  <strong>{row.name}</strong>
                  <small>{formatBytes(row.size)}</small>
                  <p>
                    <span>SHA-256</span>
                    <code className="hash-value">{row.sha256}</code>
                  </p>
                  <p>
                    <span>MD5</span>
                    <code className="hash-value">{row.md5}</code>
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-result">选择文件后会显示真实哈希</div>
          )}
          <div className="action-row">
            <button
              className="secondary-action"
              disabled={!digest}
              onClick={() =>
                copyText(digest)
                  .then(() => setNotice("已复制"))
                  .catch((caught) => setNotice(caught.message))
              }
            >
              <Copy size={17} />
              复制全部
            </button>
            {notice && <span role="status">{notice}</span>}
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

export default function TextTools({ tool }: { tool: ToolDefinition }) {
  if (tool.id === "qr-code") return <QrGenerator tool={tool} />;
  if (tool.id === "text-clean") return <CleanTool tool={tool} />;
  if (tool.id === "text-stats") return <StatsTool tool={tool} />;
  if (tool.id === "url-untrack") return <UntrackTool tool={tool} />;
  if (tool.id === "file-hash") return <HashTool tool={tool} />;
  return <CodecTool tool={tool} />;
}
