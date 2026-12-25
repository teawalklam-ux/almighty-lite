import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { readSelectOptions } from "../lib/select-options";

type GlideSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  compact?: boolean;
};

const CLOSE_MS = 240;
const TYPEAHEAD_MS = 700;

export function GlideSelect({
  id,
  value,
  defaultValue,
  onChange,
  disabled,
  children,
  className,
  compact = false,
  "aria-label": ariaLabel,
  ...rest
}: GlideSelectProps) {
  const options = readSelectOptions(children);
  const generatedId = useId();
  const listId = `${generatedId}-list`;
  const nativeRef = useRef<HTMLSelectElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ query: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState<number>();
  const [cursor, setCursor] = useState(0);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 0, up: false });

  const selectedValue = value === undefined ? undefined : String(value);
  const selected =
    options.find((option) => option.value === selectedValue) ?? options[0];
  const optionKey = options
    .map((option) => `${option.value}:${option.disabled ? 1 : 0}`)
    .join("|");

  const placePanel = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimated = Math.min(
      options.length * (compact ? 40 : 44) + 12,
      320,
    );
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const up = spaceBelow < estimated && rect.top > spaceBelow;
    setCoords({
      top: up ? rect.top - 6 : rect.bottom + 6,
      left: rect.left,
      width: Math.max(rect.width, compact ? 168 : rect.width),
      up,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    setVisible(true);
    placePanel();
    const selectedIndex = Math.max(
      0,
      options.findIndex((option) => option.value === selectedValue),
    );
    setCursor(selectedIndex);
  }, [open, optionKey, selectedValue]);

  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setVisible(false), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useLayoutEffect(() => {
    if (!visible) return;
    setHeight(listRef.current?.offsetHeight);
  }, [visible, optionKey, open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onReposition = () => {
      placePanel();
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, options, compact]);

  const emit = (next: string) => {
    const select = nativeRef.current;
    if (select) {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      setter?.call(select, next);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const moveCursor = (delta: number) => {
    if (!options.length) return;
    let index = cursor;
    for (let step = 0; step < options.length; step += 1) {
      index = (index + delta + options.length) % options.length;
      if (!options[index]?.disabled) {
        setCursor(index);
        return;
      }
    }
  };

  const selectCursor = () => {
    const option = options[cursor];
    if (!option || option.disabled) return;
    emit(option.value);
  };

  const handleTypeahead = (key: string) => {
    const now = Date.now();
    const query =
      now - typeahead.current.at > TYPEAHEAD_MS ? key : typeahead.current.query + key;
    typeahead.current = { query, at: now };
    const start = cursor + 1;
    const pool = options
      .map((option, index) => ({ option, index }))
      .filter(({ option }) => !option.disabled);
    const hit =
      pool.find(
        ({ option, index }) =>
          index >= start &&
          option.label.toLowerCase().startsWith(query.toLowerCase()),
      ) ??
      pool.find(({ option }) =>
        option.label.toLowerCase().startsWith(query.toLowerCase()),
      );
    if (hit) setCursor(hit.index);
  };

  const onTriggerKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (event.key === "Enter" || event.key === " ") selectCursor();
      else moveCursor(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setCursor(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setCursor(Math.max(0, options.length - 1));
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      handleTypeahead(event.key);
    }
  };

  const panel = visible
    ? createPortal(
        <div
          ref={panelRef}
          className={`glide-select__panel${open ? " is-open" : " is-closed"}${
            coords.up ? " is-up" : ""
          }`}
          style={{
            top: coords.up ? undefined : coords.top,
            bottom: coords.up ? window.innerHeight - coords.top : undefined,
            left: coords.left,
            width: coords.width,
          }}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
        >
          <div className="glide-select__clip" style={{ height }}>
            <div ref={listRef} className="glide-select__list">
              <span
                className="glide-select__cursor"
                style={{
                  transform: `translateY(${cursor * (compact ? 40 : 44)}px)`,
                }}
                aria-hidden="true"
              />
              {options.map((option, index) => {
                const active = option.value === selectedValue;
                return (
                  <button
                    key={`${option.value}-${index}`}
                    type="button"
                    role="option"
                    className="glide-select__option"
                    disabled={option.disabled}
                    aria-selected={active}
                    onMouseEnter={() => setCursor(index)}
                    onClick={() => {
                      if (!option.disabled) emit(option.value);
                    }}
                  >
                    <span>{option.label}</span>
                    {active && <Check size={14} strokeWidth={2} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div
      className={`glide-select${compact ? " glide-select--compact" : ""}${
        className ? ` ${className}` : ""
      }`}
    >
      <select
        ref={nativeRef}
        className="glide-select__native"
        id={id ? `${id}-native` : undefined}
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        value={selectedValue}
        defaultValue={
          defaultValue === undefined ? undefined : String(defaultValue)
        }
        onChange={onChange}
        {...rest}
      >
        {children}
      </select>
      <button
        ref={triggerRef}
        type="button"
        className="glide-select__trigger"
        id={id}
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          if (!disabled) setOpen((current) => !current);
        }}
        onKeyDown={onTriggerKey}
      >
        <span>{selected?.label ?? "请选择"}</span>
        <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {panel}
    </div>
  );
}
