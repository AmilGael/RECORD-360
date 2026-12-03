"use client";
import { useActionState } from "react";
import { activateAccount, type ActivateState } from "@/app/actions/activation";
import { PasswordFields } from "@/components/password-fields";
import type { Dict } from "@/i18n/dictionaries";

const initial: ActivateState = { status: "idle" };

export function ActivateAccountForm({ token, copy, passwords }: {
  token: string;
  copy: Dict["activateAccount"];
  passwords: Pick<Dict["resetPassword"], "password" | "confirm">;
}) {
  const [state, action, pending] = useActionState(activateAccount, initial);

  return (
    <main className="grid-bg" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <form action={action} className="card" style={{ width: "100%", maxWidth: 380, padding: "26px 22px" }}>
        <div className="kicker">Raphel</div>
        <h1 className="h-md" style={{ margin: "6px 0 18px" }}>{copy.title}</h1>
        {state.status === "error" && (
          <p role="alert" style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid var(--accent)", color: "var(--accent-text)", padding: "9px 11px", borderRadius: 0, fontSize: "0.84rem", marginBottom: 14 }}>
            {state.message}
          </p>
        )}
        <input type="hidden" name="token" value={token} />
        <PasswordFields password={passwords.password} confirm={passwords.confirm} />
        <button type="submit" className="btn btn-ink" style={{ width: "100%" }} disabled={pending}>
          {pending ? copy.pending : copy.submit}
        </button>
      </form>
    </main>
  );
}
