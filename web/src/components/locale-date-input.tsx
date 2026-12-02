"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { Lang } from "@/i18n/dictionaries";
import {
  displayDateTimeToLocal,
  displayDateToIso,
  isoDateToDisplay,
  localToDisplayDateTime,
} from "@/lib/time/locale-field";

const DATE_PLACEHOLDER = "dd/mm/aaaa";
const TIME_PLACEHOLDER = "dd/mm/aaaa, 4:42 p. m.";

type FieldProps = {
  name: string;
  lang: Lang;
  defaultValue?: string;
  ariaLabel?: string;
  className?: string;
  required?: boolean;
  style?: CSSProperties;
  min?: string;
  futureMessage?: string;
};

function validity(text: string, local: string, placeholder: string, min?: string, futureMessage?: string): string {
  if (text.trim() && !local) return placeholder;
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

function EsDateField({ name, defaultValue = "", ariaLabel, className, required, style }: FieldProps) {
  const initial = displayDateToIso(defaultValue, "es");
  const [text, setText] = useState(initial ? isoDateToDisplay(initial, "es") : "");
  const [iso, setIso] = useState(initial);
  const isoRef = useRef(initial);
  const visibleRef = useRef<HTMLInputElement>(null);
  useClearOnReset(visibleRef, () => {
    isoRef.current = "";
    setText("");
    setIso("");
  });
  return (
    <>
      <input type="hidden" name={name} value={iso} />
      <input
        ref={visibleRef}
        type="text"
        inputMode="numeric"
        placeholder={DATE_PLACEHOLDER}
        aria-label={ariaLabel}
        className={className}
        required={required}
        style={style}
        autoComplete="off"
        data-local-date={name}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          const parsed = displayDateToIso(next, "es");
          isoRef.current = parsed;
          setText(next);
          setIso(parsed);
          event.target.setCustomValidity(validity(next, parsed, DATE_PLACEHOLDER));
        }}
        onBlur={(event) => {
          const current = isoRef.current;
          if (current) setText(isoDateToDisplay(current, "es"));
          event.target.setCustomValidity(validity(event.target.value, current, DATE_PLACEHOLDER));
        }}
      />
    </>
  );
}

function EsDateTimeField({ name, defaultValue = "", ariaLabel, className, required, style, min, futureMessage }: FieldProps) {
  const initial = displayDateTimeToLocal(defaultValue, "es");
  const [text, setText] = useState(initial ? localToDisplayDateTime(initial, "es") : "");
  const [local, setLocal] = useState(initial);
  const localRef = useRef(initial);
  const visibleRef = useRef<HTMLInputElement>(null);
  useClearOnReset(visibleRef, () => {
    localRef.current = "";
    setText("");
    setLocal("");
  });
  return (
    <>
      <input type="hidden" name={name} value={local} />
      <input
        ref={visibleRef}
        type="text"
        placeholder={TIME_PLACEHOLDER}
        aria-label={ariaLabel}
        className={className}
        required={required}
        style={style}
        autoComplete="off"
        data-local-datetime={name}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          const parsed = displayDateTimeToLocal(next, "es");
          localRef.current = parsed;
          setText(next);
          setLocal(parsed);
          event.target.setCustomValidity(validity(next, parsed, TIME_PLACEHOLDER, min, futureMessage));
        }}
        onBlur={(event) => {
          const current = localRef.current;
          if (current) setText(localToDisplayDateTime(current, "es"));
          event.target.setCustomValidity(validity(event.target.value, current, TIME_PLACEHOLDER, min, futureMessage));
        }}
      />
    </>
  );
}

/** Spanish uses day-first text. English keeps the native control, which follows the browser locale. */
export function LocaleDateInput(props: FieldProps) {
  if (props.lang !== "es") {
    return (
      <input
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
