import type { Page } from "@playwright/test";
import { expect } from "./guards";

/**
 * A native file input draws its own button and "No file chosen" text in the
 * browser's language. The app hides every one behind its own button, so none
 * may take up visible room.
 */
export async function assertNoNativeFileInput(page: Page, where: string) {
  const visible = await page.locator('input[type="file"]').evaluateAll((els) =>
    els
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 2 && box.height > 2 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      })
      .map((el) => el.getAttribute("name") ?? "(unnamed)"),
  );
  expect(visible, `visible native file inputs on ${where}`).toEqual([]);
}
