import type { Role } from "@prisma/client";

/** Who may start a supervision. View and reply use project access alone. */
export const SUPERVISION_CREATE_ROLES: readonly Role[] = ["SUPERADMIN", "ADMIN", "MANAGER", "SUPERVISOR"];

export const MAX_OBSERVATIONS = 200;
export const MAX_PHOTOS_PER_OBSERVATION = 10;
export const MAX_PHOTOS_PER_SUPERVISION = 300;
export const MAX_DESCRIPTION = 2000;
export const MAX_REPLY = 2000;
export const MAX_CONFIRM_BATCH = 20;
export const MAX_OPEN_SUPERVISIONS = 3;
export const MAX_STAGED_PHOTOS_PER_DAY = 1000;
export const STAGING_TTL_MS = 24 * 60 * 60 * 1000;
export const PUT_TOKEN_TTL_MS = 15 * 60 * 1000;
export const FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

/** View photo after the phone resize. The server rejects anything larger. */
export const VIEW_MAX_BYTES = Math.floor(1.5 * 1024 * 1024);

/**
 * PDF sibling: longest edge, byte cap, and how far its aspect may drift.
 * 300 siblings at this cap stay under Netlify's 6 MB buffered response
 * (the worst-case PDF test asserts under 5.5 MB).
 */
export const PDF_MAX_EDGE = 320;
export const PDF_MAX_BYTES = 16 * 1024;
export const PDF_ASPECT_TOLERANCE = 0.02;

export const PAGE_SIZE = 20;

export const GENESIS_HASH = "0".repeat(64);
