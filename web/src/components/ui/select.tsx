"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Check, ChevronDown, X } from "@/components/icons";

export type SelectOption = {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
};

export type CustomSelectProps = {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (val: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  required?: boolean;
  /** Set false when the enclosing form validates selection itself (keeps aria-required). */
  nativeRequired?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
};

export type MultiSelectOption = {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
};

export type MultiSelectProps = {
  id?: string;
  name?: string;
  values?: string[];
  defaultValues?: string[];
  onChange?: (vals: string[]) => void;
  options: MultiSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  required?: boolean;
  /** Set false when the enclosing form validates selection itself (keeps aria-required). */
  nativeRequired?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  /** Chip remove button label; "{name}" is replaced by the option label. */
  removeLabel: string;
};

/** A typed character that should drive typeahead (no modifiers, one glyph). */
function isTypeaheadKey(event: KeyboardEvent): boolean {
  return event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
}

function foldText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function nextEnabledIndex<T extends { disabled?: boolean }>(
  list: T[],
  start: number,
  step: 1 | -1,
): number {
  if (list.length === 0) return -1;
  let idx = start;
  for (let i = 0; i < list.length; i += 1) {
    idx = (idx + step + list.length) % list.length;
    if (!list[idx]?.disabled) return idx;
  }
  return -1;
}

export function CustomSelect({
  id,
  name,
  value,
  defaultValue = "",
  onChange,
  options,
  placeholder = "",
  searchable = false,
  searchPlaceholder = "",
  emptyText = "",
  required = false,
  nativeRequired = true,
  disabled = false,
  className,
  ariaLabel,
}: CustomSelectProps) {
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue);
  const current = controlled ? value : internalValue;

  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typeaheadRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const listboxId = useId();

  const filtered = useMemo(() => {
    const q = foldText(query.trim());
    if (!q) return options;
    return options.filter((opt) => {
      const hay = foldText(`${opt.label} ${opt.meta ?? ""}`);
      return hay.includes(q);
    });
  }, [options, query]);

  /** Index of the next enabled option whose label starts with the typed prefix. */
  const typeaheadMatch = (key: string, from: number): number => {
    const now = Date.now();
    const prev = typeaheadRef.current;
    const text = now - prev.at < 600 ? prev.text + key : key;
    typeaheadRef.current = { text, at: now };
    const prefix = foldText(text);
    // A fresh single letter cycles past the current match; a longer prefix may stay on it.
    const start = text.length === 1 ? from + 1 : Math.max(from, 0);
    for (let i = 0; i < options.length; i += 1) {
      const idx = (start + i) % options.length;
      const opt = options[idx];
      if (opt && !opt.disabled && foldText(opt.label).startsWith(prefix)) return idx;
    }
    return -1;
  };

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === current),
    [options, current],
  );

  const selectValue = (nextVal: string) => {
    if (!controlled) setInternalValue(nextVal);
    onChange?.(nextVal);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };

  const openMenu = () => {
    if (disabled) return;
    setQuery("");
    const currentIdx = options.findIndex((o) => o.value === current && !o.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : nextEnabledIndex(options, -1, 1));
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    if (restoreFocus) triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) {
      setAbove(false);
      return;
    }
    const triggerEl = triggerRef.current;
    const popEl = popoverRef.current;
    if (!triggerEl || !popEl) return;
    const triggerRect = triggerEl.getBoundingClientRect();
    const popHeight = Math.min(popEl.offsetHeight || 260, 320);
    const spaceBelow = window.innerHeight - triggerRect.bottom;
    const spaceAbove = triggerRect.top;
    setAbove(spaceBelow < popHeight + 16 && spaceAbove > spaceBelow);
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      searchRef.current?.focus();
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        closeMenu(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, searchable]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMenu();
        return;
      }
      if (!searchable && isTypeaheadKey(event)) {
        event.preventDefault();
        const currentIdx = options.findIndex((o) => o.value === current);
        const match = typeaheadMatch(event.key, currentIdx);
        openMenu();
        if (match >= 0) setActiveIndex(match);
      }
      return;
    }

    // Non-searchable lists jump by first letters, like a native select.
    if (!searchable && isTypeaheadKey(event)) {
      event.preventDefault();
      const match = typeaheadMatch(event.key, activeIndex);
      if (match >= 0) setActiveIndex(match);
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => nextEnabledIndex(filtered, prev, 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        nextEnabledIndex(filtered, prev < 0 ? filtered.length : prev, -1),
      );
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(nextEnabledIndex(filtered, -1, 1));
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(nextEnabledIndex(filtered, filtered.length, -1));
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[activeIndex];
      if (target && !target.disabled) {
        selectValue(target.value);
      }
    }
  };

  const activeOptionId = open && activeIndex >= 0 && activeIndex < filtered.length ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div
      ref={rootRef}
      className={className ? `ui-select ${className}` : "ui-select"}
      onKeyDown={handleKeyDown}
    >
      {name && <input type="hidden" name={name} value={current} disabled={disabled} />}
      {required && nativeRequired && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          className="ui-select-required-proxy"
          disabled={disabled}
          required={!current}
          value={current}
          onChange={() => {}}
          onInvalid={() => triggerRef.current?.focus()}
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        disabled={disabled}
        className={`ui-select-trigger${open ? " is-open" : ""}`}
        onClick={() => (open ? closeMenu(false) : openMenu())}
      >
        <span className={selectedOption ? "ui-select-value" : "ui-select-placeholder"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown size={15} className="ui-select-chevron" />
      </button>

      {open && (
        <div
          ref={popoverRef}
          className={`ui-select-popover${above ? " is-above" : ""}`}
        >
          {searchable && (
            <div className="ui-select-search">
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder || ariaLabel}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            className="ui-select-list"
          >
            {filtered.length === 0 ? (
              <li className="ui-select-empty" role="status">
                {emptyText || "..."}
              </li>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === current;
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={opt.value}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                    data-option-index={idx}
                    className={`ui-select-option${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      if (!opt.disabled) selectValue(opt.value);
                    }}
                  >
                    <span>{opt.label}</span>
                    {opt.meta && <span className="ui-select-option-meta">{opt.meta}</span>}
                    {isSelected && <Check size={14} />}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function MultiSelect({
  id,
  name,
  values,
  defaultValues = [],
  onChange,
  options,
  placeholder = "",
  searchPlaceholder = "",
  emptyText = "",
  required = false,
  nativeRequired = true,
  disabled = false,
  className,
  ariaLabel,
  removeLabel,
}: MultiSelectProps) {
  const controlled = values !== undefined;
  const [internalValues, setInternalValues] = useState<string[]>(defaultValues);
  const current = controlled ? values : internalValues;
  const selectedSet = useMemo(() => new Set(current), [current]);

  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listboxId = useId();

  const showSearch = Boolean(searchPlaceholder) || options.length > 5;

  const filtered = useMemo(() => {
    const q = foldText(query.trim());
    if (!q) return options;
    return options.filter((opt) => {
      const hay = foldText(`${opt.label} ${opt.meta ?? ""}`);
      return hay.includes(q);
    });
  }, [options, query]);

  const selectedOptions = useMemo(() => {
    const byValue = new Map(options.map((o) => [o.value, o]));
    return current.map((v) => byValue.get(v)).filter((o): o is MultiSelectOption => Boolean(o));
  }, [current, options]);

  const toggleValue = (val: string) => {
    const next = selectedSet.has(val)
      ? current.filter((v) => v !== val)
      : [...current, val];
    if (!controlled) setInternalValues(next);
    onChange?.(next);
  };

  const openMenu = () => {
    if (disabled) return;
    setQuery("");
    setActiveIndex(nextEnabledIndex(options, -1, 1));
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    if (restoreFocus) triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) {
      setAbove(false);
      return;
    }
    const triggerEl = triggerRef.current;
    const popEl = popoverRef.current;
    if (!triggerEl || !popEl) return;
    const triggerRect = triggerEl.getBoundingClientRect();
    const popHeight = Math.min(popEl.offsetHeight || 280, 340);
    const spaceBelow = window.innerHeight - triggerRect.bottom;
    const spaceAbove = triggerRect.top;
    setAbove(spaceBelow < popHeight + 16 && spaceAbove > spaceBelow);
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    if (showSearch) {
      searchRef.current?.focus();
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        closeMenu(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, showSearch]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (
        (event.key === "ArrowDown" ||
          event.key === "ArrowUp" ||
          event.key === "Enter" ||
          event.key === " ") &&
        event.target === triggerRef.current
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => nextEnabledIndex(filtered, prev, 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        nextEnabledIndex(filtered, prev < 0 ? filtered.length : prev, -1),
      );
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(nextEnabledIndex(filtered, -1, 1));
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(nextEnabledIndex(filtered, filtered.length, -1));
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[activeIndex];
      if (target && !target.disabled) {
        toggleValue(target.value);
      }
    }
  };

  const activeOptionId = open && activeIndex >= 0 && activeIndex < filtered.length ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div
      ref={rootRef}
      className={className ? `ui-select ${className}` : "ui-select"}
      onKeyDown={handleKeyDown}
    >
      {name &&
        current.map((val) => (
          <input key={val} type="hidden" name={name} value={val} disabled={disabled} />
        ))}
      {required && nativeRequired && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          className="ui-select-required-proxy"
          disabled={disabled}
          required={current.length === 0}
          value={current.length > 0 ? "selected" : ""}
          onChange={() => {}}
          onInvalid={() => triggerRef.current?.focus()}
        />
      )}
      <button
        ref={triggerRef as unknown as React.RefObject<HTMLButtonElement>}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        disabled={disabled}
        className={`ui-select-trigger${open ? " is-open" : ""}`}
        onClick={() => (open ? closeMenu(false) : openMenu())}
      >
        <span className={selectedOptions.length > 0 ? "ui-select-value" : "ui-select-placeholder"}>
          {selectedOptions.length > 0
            ? selectedOptions.map((o) => o.label).join(", ")
            : placeholder}
        </span>
        <ChevronDown size={15} className="ui-select-chevron" />
      </button>

      {selectedOptions.length > 0 && (
        <div className="ui-select-chips">
          {selectedOptions.map((opt) => (
            <span key={opt.value} className="ui-select-chip">
              <span>{opt.label}</span>
              <button
                type="button"
                className="ui-select-chip-remove"
                disabled={disabled}
                aria-label={removeLabel.replace("{name}", opt.label)}
                onClick={() => toggleValue(opt.value)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      {open && (
        <div
          ref={popoverRef}
          className={`ui-select-popover${above ? " is-above" : ""}`}
        >
          {showSearch && (
            <div className="ui-select-search">
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder || ariaLabel}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={ariaLabel}
            className="ui-select-list"
          >
            {filtered.length === 0 ? (
              <li className="ui-select-empty" role="status">
                {emptyText || "..."}
              </li>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = selectedSet.has(opt.value);
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={opt.value}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                    data-option-index={idx}
                    className={`ui-select-option${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      if (!opt.disabled) toggleValue(opt.value);
                    }}
                  >
                    <span className="ui-select-checkbox" aria-hidden="true">
                      {isSelected && <Check size={12} />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span>{opt.label}</span>
                      {opt.meta && <span className="ui-select-option-meta">{opt.meta}</span>}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
