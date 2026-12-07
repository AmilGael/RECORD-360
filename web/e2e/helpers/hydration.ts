import { expect, type Locator } from "@playwright/test";

/**
 * Waits until React has hydrated this element: React attaches its props to a
 * DOM node (under a `__reactProps$` key) only once the node is hydrated, so
 * from then on a click reaches its handler. Deterministic, unlike a retry.
 */
export async function waitForHydration(locator: Locator, timeout = 15_000) {
  await expect
    .poll(
      () => locator.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps$"))),
      { message: "element hydrated", timeout },
    )
    .toBe(true);
}
