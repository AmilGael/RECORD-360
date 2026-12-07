"use client";
import { useId } from "react";

/** The password + confirm pair used by the activate and reset pages.
 *  Field names are contract: server actions read "password" and "confirm".
 *  minLength mirrors MIN_PASSWORD_LENGTH (12). The server re-validates. */
export function PasswordFields({ password, confirm }: { password: string; confirm: string }) {
  const passwordId = useId();
  const confirmId = useId();
  return (
    <>
      <div className="form-group" style={{ marginBottom: 10 }}>
        <label className="form-label" htmlFor={passwordId}>{password}</label>
        <input id={passwordId} name="password" type="password" placeholder={password} required minLength={12} className="input" autoComplete="new-password" />
      </div>
      <div className="form-group" style={{ marginBottom: 18 }}>
        <label className="form-label" htmlFor={confirmId}>{confirm}</label>
        <input id={confirmId} name="confirm" type="password" placeholder={confirm} required minLength={12} className="input" autoComplete="new-password" />
      </div>
    </>
  );
}
