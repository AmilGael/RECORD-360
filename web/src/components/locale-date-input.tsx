"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { Lang } from "@/i18n/dictionaries";
import { Calendar } from "@/components/icons";
import { dateFieldCopy } from "@/i18n/date-field-copy";
import {
  displayDateTimeToLocal,
  displayDateToIso,
  isoDateToDisplay,
  localToDisplayDateTime,
  maskDateText,
  maskDateTimeText,
} from "@/lib/time/locale-field";

const DATE_PLACEHOLDER = "dd/mm/aaaa";
const TIME_PLACEHOLDER = "dd/mm/aaaa, 4:42 p. m.";

type FieldProps = {
  name: string;
  lang: Lang;
  id?: string;
  defaultValue?: string;
  ariaLabel?: string;
  className?: string;
  required?: boolean;
  style?: CSSProperties;
  min?: string;
  futureMessage?: string;
};

function validity(text: string, local: string, placeholder: string, min?: string, futureMessage?: string): string {
  // Any text that does not parse is an error, so blanks cannot pass `required`.
  if (text && !local) return placeholder;
  if (min && local && local < min) return futureMessage || placeholder;
  return "";
}

function useClearOnReset(ref: RefObject<HTMLInputElement | null>, clear: () => void) {
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => {
    const input = ref.current;
    const form = input?.form;
    if (!input || !form) return;
    const onReset = () => {
      queueMicrotask(() => {
        clearRef.current();
        input.setCustomValidity("");
      });
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [ref]);
}

/** Reformats only while typing at the end; editing in the middle is left alone. */
function masked(input: HTMLInputElement, mask: (text: string) => string): string {
  return input.selectionStart === input.value.length ? mask(input.value) : input.value;
}

/**
 * The native picker behind an icon button. The invisible input covers the
 * button because a phone opens its picker only from a tap on the input itself;
 * `form` points nowhere so it is never submitted or validated.
 */
function Picker({ type, value, min, onPick }: { type: "date" | "datetime-local"; value: string; min?: string; onPick: (value: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    try {
      ref.current?.showPicker();
    } catch {
      ref.current?.focus();
    }
  };
  return (
    <span className="date-field-pick">
      <button type="button" className="date-field-button" aria-label={dateFieldCopy.es.openPicker} title={dateFieldCopy.es.openPicker} onClick={open}>
        <Calendar size={16} />
      </button>
      <input
        ref={ref}
        type={type}
        className="date-field-native"
        form="date-field-none"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        onClick={open}
        onChange={(event) => onPick(event.target.value)}
      />
    </span>
  );
}

function EsDateField({ name, id, defaultValue = "", ariaLabel, className, required, style }: FieldProps) {
  const initial = displayDateToIso(defaultValue, "es");
  const [text, setText] = useState(initial ? isoDateToDisplay(initial, "es") : "");
  const [iso, setIso] = useState(initial);
  const isoRef = useRef(initial);
  const visibleRef = useRef<HTMLInputElement>(null);
  const apply = (next: string, parsed: string) => {
    isoRef.current = parsed;
    setText(next);
    setIso(parsed);
    visibleRef.current?.setCustomValidity(validity(next, parsed, DATE_PLACEHOLDER));
  };
  useClearOnReset(visibleRef, () => {
    isoRef.current = "";
    setText("");
    setIso("");
  });
  return (
    <>
      <input type="hidden" name={name} value={iso} />
      <span className="date-field-wrap" style={style}>
        <span className="date-field">
          <input
            ref={visibleRef}
            id={id}
            type="text"
            inputMode="numeric"
            placeholder={DATE_PLACEHOLDER}
            aria-label={ariaLabel}
            className={className}
            required={required}
            autoComplete="off"
            data-local-date={name}
            value={text}
            onChange={(event) => {
              const next = masked(event.target, maskDateText);
              apply(next, displayDateToIso(next, "es"));
            }}
            onBlur={(event) => {
              const current = isoRef.current;
              if (current) setText(isoDateToDisplay(current, "es"));
              event.target.setCustomValidity(validity(event.target.value, current, DATE_PLACEHOLDER));
            }}
          />
          <Picker type="date" value={iso} onPick={(value) => apply(isoDateToDisplay(value, "es"), value)} />
        </span>
      </span>
    </>
  );
}

function EsDateTimeField({ name, id, defaultValue = "", ariaLabel, className, required, style, min, futureMessage }: FieldProps) {
  const initial = displayDateTimeToLocal(defaultValue, "es");
  const [text, setText] = useState(initial ? localToDisplayDateTime(initial, "es") : "");
  const [local, setLocal] = useState(initial);
  const localRef = useRef(initial);
  const visibleRef = useRef<HTMLInputElement>(null);
  const apply = (next: string, parsed: string) => {
    localRef.current = parsed;
    setText(next);
    setLocal(parsed);
    visibleRef.current?.setCustomValidity(validity(next, parsed, TIME_PLACEHOLDER, min, futureMessage));
  };
  useClearOnReset(visibleRef, () => {
    localRef.current = "";
    setText("");
    setLocal("");
  });
  useEffect(() => {
    if (!text && !local) return;
    visibleRef.current?.setCustomValidity(validity(text, local, TIME_PLACEHOLDER, min, futureMessage));
  }, [text, local, min, futureMessage]);
  return (
    <>
      <input type="hidden" name={name} value={local} />
      <span className="date-field-wrap" style={style}>
        <span className="date-field">
          <input
            ref={visibleRef}
            id={id}
            type="text"
            inputMode="numeric"
            placeholder={TIME_PLACEHOLDER}
            aria-label={ariaLabel}
            className={className}
            required={required}
            autoComplete="off"
            data-local-datetime={name}
            value={text}
            onChange={(event) => {
              const next = masked(event.target, maskDateTimeText);
              apply(next, displayDateTimeToLocal(next, "es"));
            }}
            onBlur={(event) => {
              const current = localRef.current;
              if (current) setText(localToDisplayDateTime(current, "es"));
              event.target.setCustomValidity(validity(event.target.value, current, TIME_PLACEHOLDER, min, futureMessage));
            }}
          />
          <Picker type="datetime-local" value={local} min={min} onPick={(value) => {
            const picked = value.slice(0, 16);
            apply(localToDisplayDateTime(picked, "es"), picked);
          }} />
        </span>
      </span>
    </>
  );
}

/** Spanish uses day-first text. English keeps the native control, which follows the browser locale. */
export function LocaleDateInput(props: FieldProps) {
  if (props.lang !== "es") {
    return (
      <input
        id={props.id}
        type="date"
        name={props.name}
        defaultValue={props.defaultValue}
        aria-label={props.ariaLabel}
        className={props.className}
        required={props.required}
        style={props.style}
      />
    );
  }
  return <EsDateField {...props} />;
}

export function LocaleDateTimeInput(props: FieldProps) {
  if (props.lang !== "es") {
    return (
      <input
        id={props.id}
        type="datetime-local"
        name={props.name}
        defaultValue={props.defaultValue}
        min={props.min}
        aria-label={props.ariaLabel}
        className={props.className}
        required={props.required}
        style={props.style}
      />
    );
  }
  return <EsDateTimeField {...props} />;
}
