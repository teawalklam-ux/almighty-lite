import {
  useRef,
  useState,
  type AnimationEvent as ReactAnimationEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

type ScrubNumberFieldProps = {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  "aria-label"?: string;
  onValueChange: (value: number) => void;
};

const PIXELS_PER_STEP = 2;
const DRAG_THRESHOLD = 3;

function stepFor(event: { altKey: boolean; shiftKey: boolean }, base: number) {
  if (event.shiftKey) return base * 10;
  if (event.altKey) return Math.max(base / 10, 0.1);
  return base;
}

function decimalsOf(step: number) {
  const text = String(step);
  const index = text.indexOf(".");
  return index === -1 ? 0 : text.length - index - 1;
}

function roundTo(value: number, step: number) {
  const factor = 10 ** decimalsOf(step);
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function numeric(raw: string) {
  return raw.replace(/[^\d.-]/g, "").replace(/(?!^)-/g, "").replace(/(\..*)\./g, "$1");
}

export function ScrubNumberField({
  id,
  value,
  min,
  max,
  step = 1,
  disabled,
  "aria-label": ariaLabel,
  onValueChange,
}: ScrubNumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [bound, setBound] = useState<"min" | "max" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reverting = useRef(false);
  const drag = useRef({
    origin: 0,
    base: value,
    value,
    step,
    pinned: "",
    moved: false,
  });

  const settle = (next: number) => {
    const rounded = roundTo(next, step);
    const clamped = clamp(rounded, min, max);
    if (clamped !== rounded) setBound(clamped === min ? "min" : "max");
    drag.current.value = clamped;
    onValueChange(clamped);
    setDraft(null);
  };

  const startScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || document.activeElement === inputRef.current) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      origin: event.clientX,
      base: value,
      value,
      step: stepFor(event, step),
      pinned: "",
      moved: false,
    };
  };

  const moveScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const held = stepFor(event, step);
    if (held !== drag.current.step) {
      drag.current = {
        ...drag.current,
        origin: event.clientX,
        base: drag.current.value,
        step: held,
        moved: true,
      };
    }
    const travel = event.clientX - drag.current.origin;
    if (!drag.current.moved && Math.abs(travel) < DRAG_THRESHOLD) return;
    drag.current.moved = true;
    setScrubbing(true);
    const wanted = roundTo(
      drag.current.base + Math.round(travel / PIXELS_PER_STEP) * held,
      step,
    );
    const pinned = wanted > max ? "max" : wanted < min ? "min" : "";
    if (pinned && pinned !== drag.current.pinned) setBound(pinned);
    drag.current.pinned = pinned;
    drag.current.value = clamp(wanted, min, max);
    onValueChange(drag.current.value);
  };

  const endScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setScrubbing(false);
    if (!drag.current.moved) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  };

  const commit = () => {
    const parsed = draft === null ? Number.NaN : Number.parseFloat(draft);
    if (!reverting.current && Number.isFinite(parsed)) settle(parsed);
    reverting.current = false;
    setDraft(null);
  };

  const handleKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      event.currentTarget.blur();
      return;
    }
    if (event.key === "Escape") {
      reverting.current = true;
      event.currentTarget.blur();
      return;
    }
    const direction = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    settle(value + direction * stepFor(event, step));
  };

  const clearBound = (event: ReactAnimationEvent<HTMLDivElement>) => {
    if (event.animationName === "scrub-number-nudge") setBound(null);
  };

  return (
    <div
      className="scrub-field"
      data-scrubbing={scrubbing || undefined}
      data-bound={bound ?? undefined}
      onAnimationEnd={clearBound}
      onPointerDown={startScrub}
      onPointerMove={moveScrub}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        aria-label={ariaLabel}
        value={draft ?? String(value)}
        onChange={(event) => {
          const next = numeric(event.target.value);
          setDraft(next);
          const parsed = Number.parseFloat(next);
          if (Number.isFinite(parsed)) {
            drag.current.value = clamp(roundTo(parsed, step), min, max);
            onValueChange(drag.current.value);
          }
        }}
        onKeyDown={handleKey}
        onBlur={commit}
      />
    </div>
  );
}
