import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { PDF_MAX_BYTES, VIEW_MAX_BYTES } from "@/lib/supervision/limits";
import { verifyPutGrant, type PutPart } from "@/lib/supervision/put-grant";
import { storage } from "@/lib/storage";

/**
 * One photo per request, for the local disk driver. The phone PUTs the bytes
 * here the same way it PUTs to a presigned R2 URL. Confirm re-reads the object.
 */
export async function PUT(req: Request) {
  const { t } = await getDict();
  const url = new URL(req.url);
  const part = url.searchParams.get("part");
  const grant = {
    userId: url.searchParams.get("userId") ?? "",
    projectId: url.searchParams.get("projectId") ?? "",
    idempotencyKey: url.searchParams.get("idempotencyKey") ?? "",
    clientPhotoId: url.searchParams.get("clientPhotoId") ?? "",
    key: url.searchParams.get("key") ?? "",
    part: (part === "pdf" ? "pdf" : "view") as PutPart,
    size: Number(url.searchParams.get("size")),
    exp: Number(url.searchParams.get("exp")),
    token: url.searchParams.get("token") ?? "",
  };
  if (part !== "view" && part !== "pdf") {
    return Response.json({ error: t.serverErrors.invalidRequest, errorCode: "invalid" }, { status: 400 });
  }
  grant.part = part;
  if (!verifyPutGrant(grant)) {
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: "forbidden" }, { status: 403 });
  }
  const cap = grant.part === "pdf" ? PDF_MAX_BYTES : VIEW_MAX_BYTES;
  if (grant.size > cap) {
    return Response.json({ error: t.serverErrors.supervisionPhotoInvalid, errorCode: "photo_invalid" }, { status: 413 });
  }

  const row = await prisma.supervisionPhotoStaging.findUnique({
    where: {
      projectId_idempotencyKey_clientPhotoId: {
        projectId: grant.projectId,
        idempotencyKey: grant.idempotencyKey,
        clientPhotoId: grant.clientPhotoId,
      },
    },
  });
  const expectedKey = grant.part === "pdf" ? row?.pdfKey : row?.key;
  if (!row || row.userId !== grant.userId || expectedKey !== grant.key || row.expiresAt.getTime() < Date.now()) {
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: "forbidden" }, { status: 403 });
  }

  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length !== grant.size) {
    return Response.json({ error: t.serverErrors.supervisionPhotoInvalid, errorCode: "photo_invalid" }, { status: 400 });
  }
  if (typeof storage.putAt !== "function") {
    return Response.json({ error: t.serverErrors.uploadFailed, errorCode: "generic" }, { status: 500 });
  }
  try {
    await storage.putAt(grant.key, { buffer: bytes, contentType: "image/jpeg" });
  } catch (error) {
    console.error("[supervision put]", error);
    return Response.json({ error: t.serverErrors.fileSaveFailed, errorCode: "generic" }, { status: 500 });
  }
  return new Response(null, { status: 204 });
}
