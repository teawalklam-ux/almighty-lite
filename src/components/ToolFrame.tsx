import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type ReactNode,
} from "react";
import { ArrowLeft, HardDrive, Laptop } from "lucide-react";
import { Link } from "react-router-dom";
import type { ToolDefinition } from "../lib/tools";
import { ChoiceTabs } from "./ChoiceTabs";
import { GlideSelect } from "./GlideSelect";
import { ScrubNumberField } from "./ScrubNumberField";

const FIELD_CONTROL_TYPES = new Set<unknown>([
  ChoiceTabs,
  GlideSelect,
  ScrubNumberField,
]);

function bindFirstControlId(
  node: ReactNode,
  assigned: { id: string; done: boolean },
): ReactNode {
  if (
    !isValidElement<{ id?: string; children?: ReactNode }>(node) ||
    assigned.done
  ) {
    return node;
  }
  if (
    (typeof node.type === "string" &&
      (node.type === "input" ||
        node.type === "textarea" ||
        node.type === "select")) ||
    FIELD_CONTROL_TYPES.has(node.type)
  ) {
    assigned.done = true;
    const id = node.props.id ?? assigned.id;
    assigned.id = id;
    return cloneElement(node, { id });
  }
  if (node.props.children == null) return node;
  return cloneElement(node, {
    children: Children.map(node.props.children, (child) =>
      bindFirstControlId(child, assigned),
    ),
  });
}

export function ToolFrame({
  tool,
  children,
  note,
}: {
  tool: ToolDefinition;
  children: ReactNode;
  note?: string;
}) {
  return (
    <section
      className="tool-page"
      style={{ "--tool-accent": tool.accent } as React.CSSProperties}
    >
      <div className="tool-page__head">
        <Link className="back-link" to={`/category/${tool.category}`}>
          <ArrowLeft size={16} />
          返回分类
        </Link>
        <div className="tool-title-row">
          <div>
            <p className="tool-overline">
              {tool.category.toUpperCase()} / {tool.local ? "LOCAL" : "NAS"}
            </p>
            <h1>{tool.title}</h1>
            <p>{tool.description}</p>
          </div>
          <span className="execution-badge">
            {tool.local ? <Laptop size={16} /> : <HardDrive size={16} />}
            {tool.local ? "浏览器本地处理" : "NAS 执行"}
          </span>
        </div>
        {note && <div className="tool-note">{note}</div>}
      </div>
      <div className="tool-workspace">{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const generatedId = useId();
  const assigned = { id: generatedId, done: false };
  const controls = Children.map(children, (child) =>
    bindFirstControlId(child, assigned),
  );
  return (
    <div className="field">
      <label className="field__label" htmlFor={assigned.id}>
        {label}
      </label>
      {controls}
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function Status({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "error" | "success";
  children: ReactNode;
}) {
  return (
    <div
      className={`status status--${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
