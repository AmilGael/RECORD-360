import { describe, expect, it, vi } from "vitest";
import { isCrossOriginRequest } from "@/lib/request-origin";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));

function req(url: string, origin?: string) {
  return new Request(url, { method: "POST", headers: origin === undefined ? {} : { Origin: origin } });
}

describe("isCrossOriginRequest", () => {
  it("allows a request without an Origin header", () => {
    expect(isCrossOriginRequest(req("https://raphel360.com/api/x"), "https://raphel360.com")).toBe(false);
  });

  it("compares against APP_URL when it is set", () => {
    expect(isCrossOriginRequest(req("http://internal:3000/api/x", "https://raphel360.com"), "https://raphel360.com/")).toBe(false);
    expect(isCrossOriginRequest(req("http://internal:3000/api/x", "https://evil.example"), "https://raphel360.com")).toBe(true);
    // Scheme and port are part of the origin.
    expect(isCrossOriginRequest(req("https://raphel360.com/api/x", "http://raphel360.com"), "https://raphel360.com")).toBe(true);
    expect(isCrossOriginRequest(req("https://raphel360.com/api/x", "https://raphel360.com:8443"), "https://raphel360.com")).toBe(true);
  });

  it("also accepts the request's own origin (secondary domain)", () => {
    expect(isCrossOriginRequest(req("https://app.netlify.app/api/x", "https://app.netlify.app"), "https://raphel360.com")).toBe(false);
    expect(isCrossOriginRequest(req("https://app.netlify.app/api/x", "https://evil.example"), "https://raphel360.com")).toBe(true);
  });

  it("falls back to the request's own origin when APP_URL is unset", () => {
    expect(isCrossOriginRequest(req("http://localhost:3000/api/x", "http://localhost:3000"), undefined)).toBe(false);
    expect(isCrossOriginRequest(req("http://localhost:3000/api/x", "http://localhost:4000"), "")).toBe(true);
  });

  it("blocks an Origin-less request only when the browser marks it cross-site", () => {
    const cross = new Request("https://raphel360.com/api/x", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } });
    const same = new Request("https://raphel360.com/api/x", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin" } });
    expect(isCrossOriginRequest(cross, "https://raphel360.com")).toBe(true);
    expect(isCrossOriginRequest(same, "https://raphel360.com")).toBe(false);
  });

  it("rejects an opaque or malformed Origin", () => {
    expect(isCrossOriginRequest(req("https://raphel360.com/api/x", "null"), "https://raphel360.com")).toBe(true);
    expect(isCrossOriginRequest(req("https://raphel360.com/api/x", "not a url"), "https://raphel360.com")).toBe(true);
  });
});

describe("cookie-authenticated POST routes refuse cross-origin requests", () => {
  it("offline registros returns 403 before touching the session", async () => {
    const { POST } = await import("@/app/api/offline/registros/route");
    const res = await POST(req("http://localhost/api/offline/registros", "https://evil.example"));
    expect(res.status).toBe(403);
    expect(authMock).not.toHaveBeenCalled();
  });

  it("uploads presign returns 403 before touching the session", async () => {
    const { POST } = await import("@/app/api/uploads/presign/route");
    const res = await POST(req("http://localhost/api/uploads/presign", "https://evil.example"));
    expect(res.status).toBe(403);
    expect(authMock).not.toHaveBeenCalled();
  });
});
