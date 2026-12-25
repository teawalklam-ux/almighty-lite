import { Children, isValidElement, type ReactNode } from "react";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export function readSelectOptions(children: ReactNode): SelectOption[] {
  const list: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (
      !isValidElement<{
        children?: ReactNode;
        value?: string | number;
        disabled?: boolean;
      }>(child)
    ) {
      return;
    }
    if (child.type === "optgroup") {
      list.push(...readSelectOptions(child.props.children));
      return;
    }
    if (child.type !== "option") return;
    const value = String(child.props.value ?? "");
    const label = String(child.props.children ?? value);
    list.push({
      value,
      label,
      disabled: Boolean(child.props.disabled),
    });
  });
  return list;
}
