import { afterEach, describe, expect, it, vi } from "vitest";
import type { JWT } from "next-auth/jwt";
import { authConfig, SESSION_ABSOLUTE_MAX_SECONDS } from "@/auth.config";

type JwtArgs = Parameters<typeof authConfig.callbacks.jwt>[0];
const jwt = (args: Partial<JwtArgs> & { token: JWT }) => authConfig.callbacks.jwt(args as JwtArgs) as JWT | null;
const session = (token: JWT) =>
  authConfig.callbacks.session({ session: { user: {}, expires: "" }, token } as never) as unknown as {
    user: { sessionVersion?: number };
  };

const NOW = new Date("2026-12-09T12:00:00Z");
const nowSec = Math.floor(NOW.getTime() / 1000);
const signInUser = { id: "u1", role: "ADMIN", companyId: "co1", sessionVersion: 4 };

afterEach(() => vi.useRealTimers());

describe("JWT session version and absolute lifetime", () => {
  it("copies sessionVersion and the sign-in time into the token at sign-in", () => {
    vi.useFakeTimers({ now: NOW });
    const token = jwt({ token: {}, user: signInUser as never })!;
    expect(token.sv).toBe(4);
    expect(token.authTime).toBe(nowSec);
    expect(session(token).user.sessionVersion).toBe(4);
  });

  it("never takes sv or authTime from an update payload", () => {
    vi.useFakeTimers({ now: NOW });
    const token = jwt({
      token: { uid: "u1", sv: 4, authTime: nowSec - 60 },
      trigger: "update",
      session: { sv: 99, authTime: nowSec, user: { sessionVersion: 99 } },
    })!;
    expect(token.sv).toBe(4);
    expect(token.authTime).toBe(nowSec - 60);
  });

  it("keeps a token younger than 12 hours and drops one older", () => {
    vi.useFakeTimers({ now: NOW });
    expect(jwt({ token: { uid: "u1", authTime: nowSec - SESSION_ABSOLUTE_MAX_SECONDS + 5 } })).not.toBeNull();
    expect(jwt({ token: { uid: "u1", authTime: nowSec - SESSION_ABSOLUTE_MAX_SECONDS - 5 } })).toBeNull();
  });

  it("gives a pre-existing token without authTime 12 hours from its next request", () => {
    vi.useFakeTimers({ now: NOW });
    const legacy = jwt({ token: { uid: "u1" } })!;
    expect(legacy.authTime).toBe(nowSec);
    vi.setSystemTime(new Date(NOW.getTime() + (SESSION_ABSOLUTE_MAX_SECONDS + 1) * 1000));
    expect(jwt({ token: legacy })).toBeNull();
  });

  it("reports sessionVersion 0 for an old token that has no sv", () => {
    expect(session({ uid: "u1" }).user.sessionVersion).toBe(0);
  });
});
