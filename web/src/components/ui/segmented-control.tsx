"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

export type SegmentedItem<T extends string = string> = {
  value: T;
  label: ReactNode;
  href?: string;
  count?: number;
  disabled?: boolean;
};

export type SegmentedControlProps<T extends string = string> = {
  items: SegmentedItem<T>[];
  value: T;
  onChange?: (value: T) => void;
  ariaLabel?: string;
  className?: string;
};

export function SegmentedControl<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const isNav = items.some((item) => Boolean(item.href));

  return (
    <div
      role={isNav ? "navigation" : "radiogroup"}
      aria-label={ariaLabel}
      className={className ? `ui-segmented ${className}` : "ui-segmented"}
    >
      {items.map((item) => {
        const active = item.value === value;
        const itemClass = `ui-segmented-item${active ? " is-active" : ""}`;

        if (item.href) {
          return (
            <Link
              key={item.value}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={itemClass}
            >
              <span>{item.label}</span>
              {item.count !== undefined && <span className="ui-segmented-count">{item.count}</span>}
            </Link>
          );
        }

        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={item.disabled}
            className={itemClass}
            onClick={() => onChange?.(item.value)}
            onKeyDown={(event) => {
              const enabled = items.filter((it) => !it.disabled);
              const idx = enabled.findIndex((it) => it.value === item.value);
              if (idx === -1) return;
              let nextIdx = -1;
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                nextIdx = (idx + 1) % enabled.length;
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                nextIdx = (idx - 1 + enabled.length) % enabled.length;
              } else if (event.key === "Home") {
                nextIdx = 0;
              } else if (event.key === "End") {
                nextIdx = enabled.length - 1;
              }
              if (nextIdx >= 0) {
                event.preventDefault();
                const target = enabled[nextIdx];
                onChange?.(target.value);
                const parent = event.currentTarget.parentElement;
                const btns = parent?.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not([disabled])');
                btns?.[nextIdx]?.focus();
              }
            }}
          >
            <span>{item.label}</span>
            {item.count !== undefined && <span className="ui-segmented-count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export type RadioCardOption<T extends string = string> = {
  value: T;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  disabled?: boolean;
};

export type RadioCardGroupProps<T extends string = string> = {
  name: string;
  options: RadioCardOption<T>[];
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  columns?: 2 | 3;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
};

export function RadioCardGroup<T extends string = string>({
  name,
  options,
  value,
  defaultValue,
  onChange,
  columns = 2,
  required = false,
  ariaLabel,
  className,
}: RadioCardGroupProps<T>) {
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<T | undefined>(defaultValue ?? options[0]?.value);
  const current = controlled ? value : internalValue;

  const select = (next: T) => {
    if (!controlled) setInternalValue(next);
    onChange?.(next);
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`ui-radio-grid cols-${columns}${className ? ` ${className}` : ""}`}
    >
      {options.map((opt) => {
        const checked = current === opt.value;
        return (
          <label
            key={opt.value}
            className={`ui-radio-card${checked ? " is-checked" : ""}${opt.disabled ? " is-disabled" : ""}`}
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={opt.value}
              checked={checked}
              required={required}
              disabled={opt.disabled}
              onChange={() => select(opt.value)}
            />
            <span className="ui-radio-card-head">
              <span className="ui-radio-card-title">{opt.title}</span>
              <span className="ui-radio-card-indicator" aria-hidden="true" />
            </span>
            {opt.description && <span className="ui-radio-card-desc">{opt.description}</span>}
            {opt.meta && <span className="ui-radio-card-meta">{opt.meta}</span>}
          </label>
        );
      })}
    </div>
  );
}
