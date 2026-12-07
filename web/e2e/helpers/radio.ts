import { expect, type Locator } from "@playwright/test";

/**
 * Radio cards (components/ui/segmented-control.tsx) hide the input inside their
 * label, so the card is what a person clicks: click it, then check the radio.
 */
export async function pickRadio(scope: Locator, name: string): Promise<void> {
  const radio = scope.getByRole("radio", { name });
  await scope.locator("label").filter({ has: scope.page().getByRole("radio", { name }) }).click();
  await expect(radio).toBeChecked();
}
