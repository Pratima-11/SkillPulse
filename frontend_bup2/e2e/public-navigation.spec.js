
import { test, expect } from "@playwright/test";

test.describe("SkillPulse Public Navigation", () => {

  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("Homepage loads successfully", async ({ page }) => {
    await expect(page.locator("body")).toBeVisible();

    await expect(
      page.getByText("SkillPulse", { exact: true }).first()
    ).toBeVisible();
  });

  const pages = [
    "Home",
    "Find Jobs",
    "Find Workers",
    "How It Works",
    "AI Voice Assistant",
  ];

  for (const name of pages) {
    test(`${name} navigation works`, async ({ page }) => {
      const navigation = page.getByRole("navigation");

      const item = navigation.getByText(name, {
        exact: true,
      }).first();

      await expect(item).toBeVisible();
      await item.click();

      await expect(page.locator("body")).toBeVisible();
      await expect(item).toBeVisible();
    });
  }
});
