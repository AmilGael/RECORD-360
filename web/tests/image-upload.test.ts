import { describe, it, expect } from "vitest";
import { uploadBrandedImage } from "@/lib/storage/image-upload";
import type { Storage } from "@/lib/storage/types";
import { rejectedText } from "./helpers/user-message";
import { makeFixtureFile, makePngBuffer, makeJpegBuffer } from "./helpers/fixtures";

const fakeStorage: Storage = {
  async put(file) {
    return { key: `fake-${file.contentType.split("/")[1]}.bin`, url: "/api/media/x" };
  },
  async get() {
    throw new Error("not used");
  },
};

function file(type: string, bytes = 0): File {
  return makeFixtureFile("img", type, bytes);
}

describe("uploadBrandedImage", () => {
  it("accepts jpeg/png/webp for general images", async () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      await expect(uploadBrandedImage(file(type), fakeStorage)).resolves.toBeTruthy();
    }
  });
  it("rejects non-image and dangerous types", async () => {
    await expect(uploadBrandedImage(file("image/svg+xml"), fakeStorage)).rejects.toThrow();
    await expect(uploadBrandedImage(file("application/pdf"), fakeStorage)).rejects.toThrow();
  });
  it("pngOnly mode rejects everything but PNG (firma/seal contract)", async () => {
    await expect(uploadBrandedImage(file("image/png"), fakeStorage, { pngOnly: true })).resolves.toBeTruthy();
    expect(await rejectedText(uploadBrandedImage(file("image/jpeg"), fakeStorage, { pngOnly: true }))).toMatch(/PNG/i);
  });
  it("rejects spoofed magic bytes (JPEG bytes declared as image/png)", async () => {
    const spoofed = new File([new Uint8Array(makeJpegBuffer())], "fake.png", { type: "image/png" });
    expect(await rejectedText(uploadBrandedImage(spoofed, fakeStorage, { pngOnly: true }))).toMatch(/PNG/i);
    expect(await rejectedText(uploadBrandedImage(spoofed, fakeStorage))).toMatch(/imagen|image/i);
  });
  it("rejects oversize PNG dimensions for seal/firma via IHDR", async () => {
    const hugePng = new File([new Uint8Array(makePngBuffer(3000, 3000))], "huge.png", { type: "image/png" });
    expect(await rejectedText(uploadBrandedImage(hugePng, fakeStorage, { pngOnly: true }))).toMatch(/2000/);
  });
  it("rejects > 40 MP general images", async () => {
    const hugeJpg = new File([new Uint8Array(makeJpegBuffer(8000, 6000))], "huge.jpg", { type: "image/jpeg" });
    expect(await rejectedText(uploadBrandedImage(hugeJpg, fakeStorage))).toMatch(/40 MP/);
  });
  it("rejects oversize files", async () => {
    expect(await rejectedText(uploadBrandedImage(file("image/png", 9 * 1024 * 1024), fakeStorage))).toMatch(/8 MB/);
  });
});
