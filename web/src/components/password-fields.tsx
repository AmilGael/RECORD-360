"use client";
import { useId, useState } from "react";
import { AlertCircle, Check, Eye, EyeOff } from "@/components/icons";

const MIN_LEN = 12;

export function PasswordField({
  id,
  name = "password",
  autoComplete = "current-password",
  required = true,
  minLength,
  showLabel = "Mostrar contraseña",
  hideLabel = "Ocultar contraseña",
}: {
  id: string;
  name?: string;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  showLabel?: string;
  hideLabel?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="auth-password-wrap">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        required={required}
        minLength={minLength}
        className="input"
        autoComplete={autoComplete}
      />
      <button
        type="button"
        className="auth-password-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

/** The password + confirm pair used by the activate and reset pages.
 *  Field names are contract: server actions read "password" and "confirm".
 *  minLength mirrors MIN_PASSWORD_LENGTH (12). The server re-validates. */
export function PasswordFields({
  password,
  confirm,
  showLabel = "Mostrar contraseña",
  hideLabel = "Ocultar contraseña",
  ruleLabel = "Mínimo 12 caracteres",
  matchLabel = "Las contraseñas coinciden",
  differLabel = "Las contraseñas no coinciden",
}: {
  password: string;
  confirm: string;
  showLabel?: string;
  hideLabel?: string;
  ruleLabel?: string;
  matchLabel?: string;
  differLabel?: string;
}) {
  const passwordId = useId();
  const confirmId = useId();
  const [pw, setPw] = useState("");
  const [cf, setCf] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showCf, setShowCf] = useState(false);

  const lengthOk = pw.length >= MIN_LEN;
  const lengthStarted = pw.length > 0;
  const confirmStarted = cf.length > 0;
  const matches = confirmStarted && pw === cf;

  return (
    <>
      <div className="form-group">
        <label className="form-label" htmlFor={passwordId}>{password}</label>
        <div className="auth-password-wrap">
          <input
            id={passwordId}
            name="password"
            type={showPw ? "text" : "password"}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            required
            minLength={MIN_LEN}
            className="input"
            autoComplete="new-password"
          />
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? hideLabel : showLabel}
            aria-pressed={showPw}
          >
            {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={confirmId}>{confirm}</label>
        <div className="auth-password-wrap">
          <input
            id={confirmId}
            name="confirm"
            type={showCf ? "text" : "password"}
            value={cf}
            onChange={(e) => setCf(e.target.value)}
            required
            minLength={MIN_LEN}
            className="input"
            autoComplete="new-password"
          />
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setShowCf((v) => !v)}
            aria-label={showCf ? hideLabel : showLabel}
            aria-pressed={showCf}
          >
            {showCf ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      <div className="auth-password-hints" aria-live="polite">
        <span
          className={`auth-hint-item${lengthOk ? " is-ok" : lengthStarted ? " is-bad" : ""}`}
        >
          <Check size={13} />
          <span>{ruleLabel}</span>
        </span>
        {confirmStarted && (
          <span className={`auth-hint-item ${matches ? "is-ok" : "is-bad"}`}>
            {matches ? <Check size={13} /> : <AlertCircle size={13} />}
            <span>{matches ? matchLabel : differLabel}</span>
          </span>
        )}
      </div>
    </>
  );
}
