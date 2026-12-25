import type { LucideIcon } from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRef } from "react";

export type ChoiceTab<T extends string> = {
  value: T;
  label: string;
  icon: LucideIcon;
};

export function ChoiceTabs<T extends string>({
  id,
  value,
  options,
  "aria-label": ariaLabel,
  onChange,
}: {
  id?: string;
  value: T;
  options: ChoiceTab<T>[];
  "aria-label"?: string;
  onChange: (value: T) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  const moveFocus = (delta: number) => {
    const tabs = Array.from(
      rootRef.current?.querySelectorAll<HTMLButtonElement>("[data-choice-tab]") ??
        [],
    );
    if (!tabs.length) return;
    const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const next = index < 0 ? 0 : (index + delta + tabs.length) % tabs.length;
    tabs[next].focus({ preventScroll: true });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      moveFocus(event.key === "ArrowRight" ? 1 : -1);
    }
  };

  return (
    <div
      ref={rootRef}
      className="choice-tabs"
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            className="choice-tabs__tab"
            data-choice-tab=""
            data-active={active || undefined}
            role="radio"
            aria-checked={active}
            aria-label={option.label}
            onClick={() => onChange(option.value)}
          >
            <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
            <span className="choice-tabs__label">
              <span>{option.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
