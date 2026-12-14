import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries } from "../src/i18n/dictionaries";

const t = dictionaries.es;
const A = t.activity;

test.describe("activity tree explorer", () => {
  test("renders ARIA tree, expands obra to reveal bloque, updates URL ?node= and breadcrumb, and opens stat side sheet", async ({
    page,
  }) => {
    await setLang(page, "es");
    await loginAs(page, "admin");

    await expect(page.getByRole("heading", { level: 1, name: A.title })).toBeVisible();
    await assertNoHorizontalOverflow(page, "activity tree initial");

    // Ensure full tree is visible even if all sites are already caught up.
    const onlyUnreadToggle = page.getByRole("button", { name: A.treeOnlyUnread });
    await expect(onlyUnreadToggle).toBeVisible();
    const tree = page.getByRole("tree", { name: A.treeLabel });
    if ((await tree.count()) === 0) {
      await onlyUnreadToggle.click();
    }
    await expect(tree).toBeVisible();

    // Expand an obra node to reveal a nested level-2 branch (bloque / planos / solicitudes).
    const expandableObra = tree
      .locator('[role="treeitem"][aria-level="1"][aria-expanded]')
      .first();
    if ((await expandableObra.count()) > 0) {
      if ((await expandableObra.getAttribute("aria-expanded")) === "false") {
        await expandableObra.click();
        await expect(expandableObra).toHaveAttribute("aria-expanded", "true");
      }

      const childBranch = tree.locator('[role="treeitem"][aria-level="2"]').first();
      await expect(childBranch).toBeVisible();

      // Selecting the child node updates URL `?node=` and the breadcrumb.
      await childBranch.click();
      await expect(page).toHaveURL(/[?&]node=/);

      const breadcrumb = page.getByRole("navigation", { name: A.breadcrumbLabel });
      await expect(breadcrumb).toBeVisible();
      await expect(breadcrumb.locator('[aria-current="location"]')).toBeVisible();

      // Clicking "Todas las obras" resets selection and clears `?node=`.
      await breadcrumb.getByRole("button", { name: A.breadcrumbAll }).click();
      await expect(page).not.toHaveURL(/[?&]node=/);
    }

    // Clicking "sin revisar" (or first clickable stat figure) opens the side sheet dialog with item links.
    const statLine = page.getByRole("group", { name: A.statLineLabel });
    await expect(statLine).toBeVisible();

    const unreadButton = statLine.getByRole("button", { name: /sin revisar/i });
    const targetButton =
      (await unreadButton.count()) > 0 ? unreadButton : statLine.getByRole("button").first();

    if ((await targetButton.count()) > 0) {
      await targetButton.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('a[href^="/app/"]').first()).toBeVisible();
      await expect(page).toHaveURL(/[?&]sheet=/);

      await dialog.getByRole("button", { name: t.sheet.close }).click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test("ignores unknown or inaccessible ?node= id without error", async ({ page }) => {
    await setLang(page, "es");
    await loginAs(page, "admin");

    await page.goto("/app?node=p:nonexistent-tenant-obra");
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("heading", { level: 1, name: A.title })).toBeVisible();
    const breadcrumb = page.getByRole("navigation", { name: A.breadcrumbLabel });
    await expect(
      breadcrumb.getByRole("button", { name: A.breadcrumbAll }),
    ).toHaveAttribute("aria-current", "location");
  });
});
