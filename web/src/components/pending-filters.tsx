"use client";

import { useRef } from "react";
import { CustomSelect, type CustomSelectProps } from "@/components/ui/select";

/**
 * CustomSelect wrapper for GET filter forms that auto-submits the enclosing
 * form right after React commits the updated hidden input value.
 */
export function AutoSubmitSelect(props: CustomSelectProps) {
  const wrapRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={wrapRef}>
      <CustomSelect
        {...props}
        onChange={(val) => {
          props.onChange?.(val);
          window.setTimeout(() => {
            const form = wrapRef.current?.closest("form");
            form?.requestSubmit();
          }, 0);
        }}
      />
    </div>
  );
}
