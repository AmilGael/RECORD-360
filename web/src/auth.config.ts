import type { NextAuthConfig } from "next-auth";

/** Absolute session lifetime: Auth.js re-signs the JWT on every request, so without this a session slides forever. */
export const SESSION_ABSOLUTE_MAX_SECONDS = 12 * 60 * 60;

export const authConfig = {
  session: { strategy: "jwt", maxAge: 60 * 60 },
  jwt: { maxAge: 60 * 60 },
  pages: { signIn: "/login" },
  providers: [], // real providers are added in auth.ts (Node runtime only)
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      // Public: landing ("/") and the login page. Everything else (the /app/* product) requires a session.
      // Edge middleware only checks the signed JWT here; DB-backed freshness/revocation
      // (disabled user, changed tenant/role) is enforced by requireFreshSession in the
      // /app layout and in every server action/API route (Node runtime — Prisma can't
      // run on the edge, and a self-fetch from middleware breaks behind a proxy/tunnel).
      const isPublic =
        pathname === "/" ||
        pathname.startsWith("/login") ||
        pathname.startsWith("/request-access") ||
        pathname.startsWith("/activate") ||
        pathname.startsWith("/forgot-password") ||
        pathname.startsWith("/reset") ||
        pathname.startsWith("/verify/");
      if (isPublic) return true;
      return !!auth?.user;
    },
    jwt({ token, user }) {
      const now = Math.floor(Date.now() / 1000);
      if (user) {
        token.role = (user as { role?: string }).role;
        token.companyId = (user as { companyId?: string }).companyId;
        token.uid = (user as { id?: string }).id;
        // Only set at sign-in; never taken from an "update" trigger payload.
        token.sv = (user as { sessionVersion?: number }).sessionVersion ?? 0;
        token.authTime = now;
      }
      // Tokens issued before authTime existed get 12h from their first request after deploy.
      if (typeof token.authTime !== "number") token.authTime = now;
      if (now - (token.authTime as number) > SESSION_ABSOLUTE_MAX_SECONDS) return null;
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.uid as string;
        (session.user as { role?: string }).role = token.role as string;
        (session.user as { companyId?: string }).companyId = token.companyId as string;
        (session.user as { sessionVersion?: number }).sessionVersion =
          typeof token.sv === "number" ? token.sv : 0;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
