import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries } from "../src/i18n/dictionaries";

const t = dictionaries.es;
const A = t.activity;

test.describe("activity tree diagram & folder explorer", () => {
  test("renders default view per viewport, reveals children on select, switches modes, and matches header/sheet counts", async ({
    page,
  }, testInfo) => {
    const isPhone = testInfo.project.name === "phone";

    await setLang(page, "es");
    await loginAs(page, "admin");

    await expect(page.getByRole("heading", { level: 1, name: A.title })).toBeVisible();
    await assertNoHorizontalOverflow(page, "activity diagram initial");

    // View switch defaults to Árbol on desktop (>= 1024px) and Carpetas on phone (< 640px).
    const viewSwitch = page.getByRole("radiogroup", { name: A.viewModeLabel });
    await expect(viewSwitch).toBeVisible();
    const treeRadio = viewSwitch.getByRole("radio", { name: A.viewModeTree });
    const foldersRadio = viewSwitch.getByRole("radio", { name: A.viewModeFolders });

    if (isPhone) {
      await expect(foldersRadio).toHaveAttribute("aria-checked", "true");
      await expect(treeRadio).toHaveAttribute("aria-checked", "false");
      await expect(page.getByRole("tree", { name: A.treeLabel })).toBeVisible();
      // Switch to Árbol to exercise the diagram view on phone as well.
      await treeRadio.click();
    }
    await expect(treeRadio).toHaveAttribute("aria-checked", "true");

    // Diagram renders root "Todas las obras" + SVG connector lines.
    const diagramShell = page.locator(".activity-diagram-shell");
    const diagram = page.getByRole("tree", { name: A.diagramLabel });
    await expect(diagram).toBeVisible();
    const rootNode = diagram.locator('[role="treeitem"][data-node-id="root"]');
    await expect(rootNode).toBeVisible();
    await expect(diagram.locator("svg.activity-diagram-edges")).toBeVisible();

    // Selecting an obra node updates `?node=` and breadcrumb, and shows an Abrir link.
    const obraNode = diagram
      .locator('[role="treeitem"][aria-level="2"][data-node-kind="obra"]')
      .first();
    await expect(obraNode).toBeVisible();
    await obraNode.click();
    await expect(page).toHaveURL(/[?&]node=/);
    await expect(obraNode).toHaveAttribute("aria-selected", "true");
    await expect(diagramShell.getByRole("link", { name: A.treeOpen })).toBeVisible();

    const breadcrumb = page.getByRole("navigation", { name: A.breadcrumbLabel });
    await expect(breadcrumb).toBeVisible();
    await expect(breadcrumb.locator('[aria-current="location"]')).toBeVisible();

    // Clicking "Todas las obras" in the breadcrumb resets selection and clears `?node=`.
    await breadcrumb.getByRole("button", { name: A.breadcrumbAll }).click();
    await expect(page).not.toHaveURL(/[?&]node=/);

    // Switching to Carpetas renders the secondary Obsidian-style explorer list.
    await foldersRadio.click();
    await expect(foldersRadio).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("button", { name: A.treeOnlyUnread })).toBeVisible();
    await expect(page.getByRole("tree", { name: A.treeLabel })).toBeVisible();

    // Restore viewport default so persisted preference stays clean.
    if (!isPhone) {
      await treeRadio.click();
      await expect(diagram).toBeVisible();
    }

    // Clicking the first non-zero stat figure opens the side sheet with exact item count & subtitle.
    const statLine = page.getByRole("group", { name: A.statLineLabel });
    await expect(statLine).toBeVisible();

    const targetButton = statLine.getByRole("button").first();
    await expect(targetButton).toBeVisible();
    const btnText = (await targetButton.textContent()) ?? "";
    const countMatch = btnText.match(/(\d+)/);
    expect(countMatch, `expected numeric stat figure in "${btnText}"`).not.toBeNull();
    const expectedCount = Number(countMatch![1]);
    expect(expectedCount).toBeGreaterThan(0);

    await targetButton.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('a[href^="/app/"]').first()).toBeVisible();
    await expect(page).toHaveURL(/[?&]sheet=/);

    await expect(dialog.locator(".activity-sheet-item")).toHaveCount(expectedCount);
    const subtitleText = (await dialog.locator(".sheet-subtitle").textContent()) ?? "";
    const subtitleMatch = subtitleText.match(/^(\d+)\+?\s/);
    expect(subtitleMatch, `expected leading count in subtitle "${subtitleText}"`).not.toBeNull();
    expect(Number(subtitleMatch![1])).toBe(expectedCount);

    await dialog.getByRole("button", { name: t.sheet.close }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]sheet=/);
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

  test("redirects legacy /app?view=activas&sort=... bookmarks to /app/obras preserving params", async ({
    page,
  }) => {
    await setLang(page, "es");
    await loginAs(page, "admin");

    await page.goto("/app?view=activas&sort=name&dir=asc");
    await page.waitForURL(/\/app\/obras\?/);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/app/obras");
    expect(url.searchParams.get("view")).toBe("activas");
    expect(url.searchParams.get("sort")).toBe("name");
    expect(url.searchParams.get("dir")).toBe("asc");
  });

  test("ignores bogus ?sheet= param and opens no dialog", async ({ page }) => {
    await setLang(page, "es");
    await loginAs(page, "admin");

    await page.goto("/app?sheet=bogus");
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("heading", { level: 1, name: A.title })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
