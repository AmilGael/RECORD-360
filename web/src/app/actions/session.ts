"use server";

import { signOut } from "@/auth";

/** Sign the current user out. Shared by the sidebar and Settings → Seguridad. */
export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}
