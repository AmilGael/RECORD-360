import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries } from "../src/i18n/dictionaries";

const t = dictionaries.es;
const A = t.activity;

test.describe("activity tree diagram & folder explorer", () => {
  test("renders family-tree diagram by default on desktop, reveals children on select, switches to Carpetas, and matches header/sheet unread counts", async ({
    page,
  }) => {
    await setLang(page, "es");
    await loginAs(page, "admin");

    await expect(page.getByRole("heading", { level: 1, name: A.title })).toBeVisible();
    await assertNoHorizontalOverflow(page, "activity diagram initial");

    // View switch defaults to Árbol on desktop (>= 1024px).
    const viewSwitch = page.getByRole("radiogroup", { name: A.viewModeLabel });
    await expect(viewSwitch).toBeVisible();
    const treeRadio = viewSwitch.getByRole("radio", { name: A.viewModeTree });
    const foldersRadio = viewSwitch.getByRole("radio", { name: A.viewModeFolders });
    await expect(treeRadio).toHaveAttribute("aria-checked", "true");

    // Diagram renders root "Todas las obras" + SVG connector lines.
    const diagram = page.getByRole("tree", { name: A.diagramLabel });
    await expect(diagram).toBeVisible();
    const rootNode = diagram.locator('[role="treeitem"][data-node-id="root"]');
    await expect(rootNode).toBeVisible();
    await expect(diagram.locator("svg.activity-diagram-edges")).toBeVisible();

    // Selecting an obra or child branch updates `?node=` and breadcrumb, and shows Abrir on the card.
    const childBranch = diagram
      .locator('[role="treeitem"][aria-level="3"]:not([data-node-kind="more"])')
      .first();
    const obraNode = diagram
      .locator('[role="treeitem"][aria-level="2"][data-node-kind="obra"]')
      .first();
    const targetNode = (await childBranch.count()) > 0 ? childBranch : obraNode;

    if ((await targetNode.count()) > 0) {
      await targetNode.click();
      await expect(page).toHaveURL(/[?&]node=/);
      await expect(targetNode).toHaveAttribute("aria-selected", "true");
      await expect(targetNode.getByRole("link", { name: A.treeOpen })).toBeVisible();

      const breadcrumb = page.getByRole("navigation", { name: A.breadcrumbLabel });
      await expect(breadcrumb).toBeVisible();
      await expect(breadcrumb.locator('[aria-current="location"]')).toBeVisible();

      // Clicking "Todas las obras" in the breadcrumb resets selection and clears `?node=`.
      await breadcrumb.getByRole("button", { name: A.breadcrumbAll }).click();
      await expect(page).not.toHaveURL(/[?&]node=/);
    }

    // Switching to Carpetas renders the secondary Obsidian-style explorer list.
    await foldersRadio.click();
    await expect(foldersRadio).toHaveAttribute("aria-checked", "true");
    const onlyUnreadToggle = page.getByRole("button", { name: A.treeOnlyUnread });
    await expect(onlyUnreadToggle).toBeVisible();
    const folderTree = page.getByRole("tree", { name: A.treeLabel });
    if ((await folderTree.count()) === 0) {
      await onlyUnreadToggle.click();
    }
    await expect(folderTree).toBeVisible();

    // Switch back to Árbol so persisted preference stays clean.
    await treeRadio.click();
    await expect(diagram).toBeVisible();

    // Clicking "sin revisar" (or first clickable stat figure) opens the side sheet with matching count.
    const statLine = page.getByRole("group", { name: A.statLineLabel });
    await expect(statLine).toBeVisible();

    const unreadButton = statLine.getByRole("button", { name: /sin revisar/i });
    const targetButton =
      (await unreadButton.count()) > 0 ? unreadButton : statLine.getByRole("button").first();

    if ((await targetButton.count()) > 0) {
      const btnText = (await targetButton.textContent()) ?? "";
      const countMatch = btnText.match(/(\d+)/);

      await targetButton.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('a[href^="/app/"]').first()).toBeVisible();
      await expect(page).toHaveURL(/[?&]sheet=/);

      if (countMatch) {
        await expect(dialog).toContainText(countMatch[1]);
      }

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
