"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Bell,
  ChevronRight,
  Clock,
  Folder,
  Search,
  Settings,
  Users,
} from "@/components/icons";
import { focusableIn } from "@/components/ui/focusable";

export type CommandPaletteIcon = "site" | "pending" | "notifications" | "team" | "settings" | "action";

export type CommandPaletteItem = {
  id: string;
  group: string;
  label: string;
  meta?: string;
  href: string;
  icon?: CommandPaletteIcon;
};

export type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  onToggle?: () => void;
  items: CommandPaletteItem[];
  placeholder: string;
  emptyLabel: string;
};

const subscribe = () => () => {};
/** Another modal layer owns the keyboard: the shortcut must not open over it. */
const BLOCKING_LAYER = "dialog[open], .lightbox-layer, .sheet-layer:not(.is-closing), .plano-viewer-overlay, #app-drawer.is-open";

function foldText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function matchesQuery(item: CommandPaletteItem, rawQuery: string): boolean {
  const q = foldText(rawQuery.trim());
  if (!q) return true;
  const hay = foldText(`${item.label} ${item.meta ?? ""} ${item.group}`);
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.every((token) => hay.includes(token))) return true;
  if (tokens.length === 1) {
    // Subsequence fuzzy fallback for single-token queries
    let pos = 0;
    for (const ch of q) {
      const next = hay.indexOf(ch, pos);
      if (next === -1) return false;
      pos = next + 1;
    }
    return true;
  }
  return false;
}

function ItemIcon({ icon }: { icon?: CommandPaletteIcon }) {
  switch (icon) {
    case "site":
      return <Folder size={15} />;
    case "pending":
      return <Clock size={15} />;
    case "notifications":
      return <Bell size={15} />;
    case "team":
      return <Users size={15} />;
    case "settings":
      return <Settings size={15} />;
    case "action":
    default:
      return <ChevronRight size={15} />;
  }
}

export function CommandPalette({
  open,
  onClose,
  onToggle,
  items,
  placeholder,
  emptyLabel,
}: CommandPaletteProps): JSX.Element | null {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const onCloseRef = useRef(onClose);
  const onToggleRef = useRef(onToggle);
  const openRef = useRef(open);

  useEffect(() => {
    onCloseRef.current = onClose;
    onToggleRef.current = onToggle;
    openRef.current = open;
  });

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onGlobalKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!openRef.current && document.querySelector(BLOCKING_LAYER)) return;
        event.preventDefault();
        if (onToggleRef.current) {
          onToggleRef.current();
        } else if (openRef.current) {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  const filtered = useMemo(
    () => items.filter((item) => matchesQuery(item, query)),
    [items, query],
  );

  const grouped = useMemo(() => {
    const groups: { name: string; entries: { item: CommandPaletteItem; index: number }[] }[] = [];
    const byName = new Map<string, { item: CommandPaletteItem; index: number }[]>();
    filtered.forEach((item, index) => {
      let bucket = byName.get(item.group);
      if (!bucket) {
        bucket = [];
        byName.set(item.group, bucket);
        groups.push({ name: item.group, entries: bucket });
      }
      bucket.push({ item, index });
    });
    return groups;
  }, [filtered]);

  const shown = open && mounted;

  useEffect(() => {
    if (!shown) return;
    setQuery("");
    setActiveIndex(0);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestAnimationFrame(() => inputRef.current?.focus());

    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onCaptureKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const nodes = focusableIn(dialogRef.current);
        if (nodes.length === 0) {
          event.preventDefault();
          return;
        }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onCaptureKey, true);

    return () => {
      document.removeEventListener("keydown", onCaptureKey, true);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [shown]);

  useEffect(() => {
    if (!shown || filtered.length === 0) return;
    const clamped = Math.min(activeIndex, filtered.length - 1);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmdk-index="${clamped}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [shown, activeIndex, filtered.length]);

  const navigate = (item: CommandPaletteItem) => {
    onClose();
    router.push(item.href);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (filtered.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const chosen = filtered[Math.min(activeIndex, filtered.length - 1)];
      if (chosen) navigate(chosen);
    }
  };

  if (!shown) return null;

  const clampedActive = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : -1;
  const activeOptionId = clampedActive >= 0 ? `${listboxId}-opt-${clampedActive}` : undefined;

  return createPortal(
    <div className="cmdk-layer" onKeyDown={handleKeyDown}>
      <div className="cmdk-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={placeholder}
        className="cmdk-dialog"
      >
        <div className="cmdk-head">
          <Search size={16} />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            className="cmdk-input"
            value={query}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
          />
          <kbd className="cmdk-kbd">Esc</kbd>
        </div>

        <div ref={listRef} id={listboxId} role="listbox" className="cmdk-list">
          {filtered.length === 0 ? (
            <div className="cmdk-empty" role="status">
              {emptyLabel}
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.name} className="cmdk-group" role="group" aria-label={group.name}>
                <div className="cmdk-group-title">{group.name}</div>
                {group.entries.map(({ item, index }) => {
                  const active = index === clampedActive;
                  return (
                    <button
                      key={item.id}
                      id={`${listboxId}-opt-${index}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={active}
                      data-cmdk-index={index}
                      className={`cmdk-item${active ? " is-active" : ""}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => navigate(item)}
                    >
                      <ItemIcon icon={item.icon} />
                      <span className="cmdk-item-label">{item.label}</span>
                      {item.meta && <span className="cmdk-item-meta">{item.meta}</span>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.getElementById("sheet-root") ?? document.body,
  );
}
