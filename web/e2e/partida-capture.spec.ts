import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { openTestPartida } from "./helpers/partida";
import { dictionaries } from "../src/i18n/dictionaries";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

for (const lang of ["es", "en"] as const) {
  const t = dictionaries[lang];
  const labels = lang === "es" ? ["Voz", "Foto", "Video", "Nota"] : ["Voice", "Photo", "Video", "Note"];
  for (const theme of ["dark", "light"] as const) {
    test(`four capture buttons with photo and video previews (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      if (!phone) await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await openTestPartida(page, t);
      const bar = page.locator(".partida-capture-bar");
      await expect(bar.getByRole("button")).toHaveText(labels);
      const buttons = await bar.getByRole("button").all();
      const boxes = await Promise.all(buttons.map((button) => button.boundingBox()));
      expect(Math.max(...boxes.map((box) => box!.width)) - Math.min(...boxes.map((box) => box!.width))).toBeLessThan(1);
      if (phone) {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const box = (await bar.boundingBox())!;
        expect(Math.round(box.y + box.height)).toBe(page.viewportSize()!.height);
      }
      const note = page.locator("#composer textarea");
      await bar.getByRole("button", { name: labels[3], exact: true }).click();
      await expect(note).toBeFocused();
      await note.blur();
      const chooser = page.waitForEvent("filechooser");
      await bar.getByRole("button", { name: labels[1], exact: true }).click();
      const photo = await chooser;
      expect(await photo.element().getAttribute("accept")).toBe("image/*");
      expect(await photo.element().getAttribute("capture")).toBe("environment");
      await photo.setFiles({ name: "capture.png", mimeType: "image/png", buffer: png });
      const preview = page.locator("#composer img");
      await expect(preview).toBeVisible();
      await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
      const videoChooser = page.waitForEvent("filechooser");
      await bar.getByRole("button", { name: labels[2], exact: true }).click();
      const video = await videoChooser;
      expect(await video.element().getAttribute("accept")).toBe("video/*");
      expect(await video.element().getAttribute("capture")).toBe("environment");
      const clip = await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext("2d")!;
        const stream = canvas.captureStream(10);
        const recorder = new MediaRecorder(stream, { mimeType: "video/mp4" });
        const blob = new Promise<Blob>((resolve) => { recorder.ondataavailable = (event) => resolve(event.data); });
        recorder.start();
        ctx.fillStyle = "#e14a1f";
        ctx.fillRect(0, 0, 16, 16);
        await new Promise((resolve) => setTimeout(resolve, 250));
        recorder.stop();
        stream.getTracks().forEach((track) => track.stop());
        return Array.from(new Uint8Array(await (await blob).arrayBuffer()));
      });
      await video.setFiles({ name: "capture.mp4", mimeType: "video/mp4", buffer: Buffer.from(clip) });
      const videoPreview = page.locator("#composer video");
      await expect(videoPreview).toBeVisible();
      await expect.poll(() => videoPreview.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(16);
      for (const [name, mimeType, field] of [
        ["capture.webm", "video/webm", "captureVideo"],
        ["capture.3gp", "video/3gpp", "captureVideo"],
        ["capture.heic", "image/heic", "capturePhoto"],
      ]) {
        await page.locator(`input[name="${field}"]`).setInputFiles({ name, mimeType, buffer: Buffer.from("unsupported") });
        await expect(page.locator("#composer").getByRole("alert")).toContainText(name, { timeout: 3000 });
        await expect(page.locator(".capture-attachments li")).toHaveCount(2);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(videoPreview).toBeInViewport();
      await page.screenshot({ path: `e2e/artifacts/partida-capture/${lang}-${theme}-${info.project.name}.png` });
    });
  }
}
