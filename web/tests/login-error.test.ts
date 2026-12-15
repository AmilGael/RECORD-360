import { describe, expect, it, vi } from "vitest";

vi.mock("next-auth", async () => ({
  CredentialsSignin: (await import("@auth/core/errors")).CredentialsSignin,
}));

import { CallbackRouteError, CredentialsSignin } from "@auth/core/errors";
import { classifySignInError, LockedOutSignin } from "@/lib/auth/errors";

describe("classifySignInError", () => {
  it("maps CredentialsSignin to '1'", () => {
    expect(classifySignInError(new CredentialsSignin())).toBe("1");
  });

  it("maps LockedOutSignin to 'locked'", () => {
    expect(classifySignInError(new LockedOutSignin())).toBe("locked");
  });

  it("maps plain CredentialsSignin-shaped objects across module realms", () => {
    expect(classifySignInError({ type: "CredentialsSignin", code: "credentials" })).toBe("1");
    expect(classifySignInError({ type: "CredentialsSignin", code: "locked" })).toBe("locked");
  });

  it("maps CallbackRouteError (e.g. database unavailable) and unexpected errors to 'service'", () => {
    expect(classifySignInError(new CallbackRouteError("Can't reach database server", { cause: new Error("ECONNREFUSED") }))).toBe("service");
    expect(classifySignInError(new Error("ECONNREFUSED"))).toBe("service");
    expect(classifySignInError(null)).toBe("service");
  });
});
