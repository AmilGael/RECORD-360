import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "../src/i18n/dictionaries";

const root = path.resolve(__dirname, "../..");

describe("R-29 visible labels and account-screen languages", () => {
  it("keeps the Spanish account screens and adds English", () => {
    expect(dictionaries.es.requestAccess).toMatchObject({
      title: "Solicitar acceso",
      sent: "Gracias. Revisaremos tu solicitud y te contactaremos por correo.",
      business: "Nombre de la empresa",
      name: "Tu nombre",
      email: "Correo",
      phone: "Teléfono",
      phoneHint: "809 000 0000",
      website: "Sitio web o red social (opcional)",
      message: "Cuéntanos sobre tu empresa (opcional)",
      submit: "Enviar solicitud →",
      haveAccount: "¿Ya tienes cuenta? Inicia sesión",
    });
    expect(dictionaries.en.requestAccess).toMatchObject({
      title: "Request access",
      sent: "Thanks. We will review your request and contact you by email.",
      business: "Company name",
      name: "Your name",
      email: "Email",
      phone: "Phone",
      phoneHint: "809 000 0000",
      website: "Website or social profile (optional)",
      message: "Tell us about your company (optional)",
      submit: "Send request →",
      haveAccount: "Already have an account? Sign in",
    });
    expect(dictionaries.es.forgotPassword).toMatchObject({
      title: "Restablecer contraseña",
      sent: "Si existe una cuenta con ese correo, enviaremos un enlace para restablecer la contraseña.",
      email: "Correo",
      submit: "Enviar enlace →",
      back: "← Volver a iniciar sesión",
    });
    expect(dictionaries.en.forgotPassword.title).toBe("Reset password");
    expect(dictionaries.es.resetPassword).toMatchObject({
      title: "Nueva contraseña",
      password: "Nueva contraseña",
      confirm: "Confirmar contraseña",
      submit: "Guardar contraseña →",
    });
    expect(dictionaries.en.resetPassword.title).toBe("New password");
    expect(dictionaries.es.activateAccount).toMatchObject({
      title: "Define tu contraseña",
      submit: "Activar cuenta →",
    });
    expect(dictionaries.en.activateAccount.title).toBe("Set your password");
    expect(dictionaries.es.common.optional).toBe("(opcional)");
    expect(dictionaries.en.common.optional).toBe("(optional)");
  });

  it("drops the account-screens question once those screens follow the language", () => {
    const questions = readFileSync(path.join(root, "FIX-QUESTIONS.md"), "utf8");
    expect(questions).not.toContain("Should they follow the language choice?");
    expect(questions).toContain("Export Progress Record");
  });

  it("ties a visible label to the login fields and stops hardcoding the account screens", () => {
    const login = readFileSync(path.resolve(__dirname, "../src/app/login/page.tsx"), "utf8");
    expect(login).toContain('htmlFor="login-email"');
    expect(login).toContain('htmlFor="login-password"');
    const access = readFileSync(path.resolve(__dirname, "../src/app/request-access/page.tsx"), "utf8");
    const forgot = readFileSync(path.resolve(__dirname, "../src/app/forgot-password/page.tsx"), "utf8");
    const reset = readFileSync(path.resolve(__dirname, "../src/app/reset/[token]/page.tsx"), "utf8");
    const activate = readFileSync(path.resolve(__dirname, "../src/app/activate/[token]/page.tsx"), "utf8");
    for (const source of [access, forgot, reset, activate]) {
      expect(source).not.toContain("Solicitar acceso");
      expect(source).not.toContain("Restablecer contraseña");
      expect(source).not.toContain("Nueva contraseña");
      expect(source).not.toContain("Define tu contraseña");
      expect(source).toContain("getDict");
    }
    const passwords = readFileSync(path.resolve(__dirname, "../src/components/password-fields.tsx"), "utf8");
    expect(passwords).not.toContain("Nueva contraseña");
    expect(passwords).toContain("htmlFor");
  });
});
