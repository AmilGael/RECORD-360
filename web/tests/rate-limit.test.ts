import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { rateLimit, clientIp } from "@/lib/auth/rate-limit";

const key = `rl-test-${Date.now()}`;
afterAll(async () => { await prisma.loginAttempt.deleteMany({ where: { key } }); await prisma.$disconnect(); });
beforeEach(async () => { await prisma.loginAttempt.deleteMany({ where: { key } }); });

describe("rateLimit", () => {
  it("blocks after exceeding max within the window", async () => {
    for (let i = 0; i < 3; i += 1) expect(await rateLimit(key, 3, 60_000)).toBe(false);
    expect(await rateLimit(key, 3, 60_000)).toBe(true); // 4th call exceeds max=3
  });

  it("resets after the window elapses", async () => {
    const past = new Date(Date.now() - 120_000);
    expect(await rateLimit(key, 1, 60_000, past)).toBe(false);
    expect(await rateLimit(key, 1, 60_000)).toBe(false); // new window
  });
});

describe("clientIp", () => {
  it("uses leftmost x-forwarded-for when no trusted proxy header is present", () => {
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    expect(clientIp(h)).toBe("1.2.3.4");
  });

  it("prefers x-nf-client-connection-ip over cf-connecting-ip, x-real-ip, and x-forwarded-for", () => {
    const h = new Headers({
      "x-nf-client-connection-ip": "198.51.100.1",
      "cf-connecting-ip": "198.51.100.2",
      "x-real-ip": "198.51.100.3",
      "x-forwarded-for": "203.0.113.9, 10.0.0.1",
    });
    expect(clientIp(h)).toBe("198.51.100.1");
  });

  it("prefers cf-connecting-ip over x-real-ip and x-forwarded-for", () => {
    const h = new Headers({
      "cf-connecting-ip": "198.51.100.2",
      "x-real-ip": "198.51.100.3",
      "x-forwarded-for": "203.0.113.9, 10.0.0.1",
    });
    expect(clientIp(h)).toBe("198.51.100.2");
  });

  it("prefers x-real-ip over x-forwarded-for", () => {
    const h = new Headers({
      "x-real-ip": "198.51.100.3",
      "x-forwarded-for": "203.0.113.9, 10.0.0.1",
    });
    expect(clientIp(h)).toBe("198.51.100.3");
  });

  it("skips blank trusted headers and falls back to unknown", () => {
    const h = new Headers({ "x-nf-client-connection-ip": "   ", "cf-connecting-ip": "" });
    expect(clientIp(h)).toBe("unknown");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
