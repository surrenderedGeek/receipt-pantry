// The path the video follows: photo, review, shelves, eat first, finished, shopping list.
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const photo = fileURLToPath(new URL("../../public/demo/receipt.jpg", import.meta.url));

test("demo: from a receipt photo to the shopping list", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("Demo data reset.")).toBeVisible();

  await page.getByRole("link", { name: "+ Receipt" }).click();
  await page.locator("#photo").setInputFiles(photo);
  await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
  await expect(page.getByText("this is the saved reading of the sample receipt")).toBeVisible();
  await expect(page.locator("#sum")).toContainText("add up to the total");
  await expect(page.locator(".rline.unsure")).toContainText("PK CHOI");

  // A wrong price is flagged, and fixing it clears the flag.
  const price = page.getByRole("textbox", { name: "Price of Eggs" });
  await price.fill("9.99");
  await price.press("Tab");
  await expect(page.locator("#sum")).toContainText("but the total says");
  await price.fill("3.15");
  await price.press("Tab");
  await expect(page.locator("#sum")).toContainText("add up to the total");

  await page.getByRole("button", { name: "Save to the pantry" }).click();
  await expect(page.getByRole("status")).toContainText("Ticked off your list: Milk, Tomatoes, Chicken");
  const fridge = page.locator('[data-zone="fridge"]');
  for (const name of ["Spinach", "Green beans", "Tomatoes", "Chicken", "Pak choi"]) await expect(fridge.getByText(name, { exact: true })).toBeVisible();
  const first = page.getByRole("region", { name: "Eat first" });
  await expect(first.getByRole("button").first()).toHaveAccessibleName(/^Spinach, about 1 day left/);
  await expect(page.locator(".tonight h3")).toHaveText("Chicken and spinach curry with rice");

  await page.getByRole("link", { name: "Meals" }).click();
  await expect(page.locator(".meal h3").first()).toHaveText("Chicken and spinach curry with rice");
  await page.getByRole("link", { name: "In the house" }).click();

  await fridge.getByRole("button", { name: /^Spinach/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finished", exact: true }).click();
  await expect(fridge.getByText("Spinach", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Add Spinach to the shopping list" }).click();
  await page.getByRole("link", { name: /Shopping/ }).click();
  await expect(page.locator("#list .li:not(.done)").filter({ hasText: "Spinach" })).toBeVisible();

  await page.getByRole("button", { name: "By shop" }).click();
  for (const shop of ["Fernleaf Market", "Pennybright Grocers", "Quillmoor Foods"]) await expect(page.getByRole("heading", { name: shop })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No price yet" })).toBeVisible();
  await expect(page.locator("#list .li:not(.done)").filter({ hasText: "Spinach" })).toContainText("Cheapest: Fernleaf Market €1.45 (Pennybright Grocers €1.60)");
  await page.reload();
  await expect(page.getByRole("heading", { name: "No price yet" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Coffee bought" }).click();
  await expect(page.getByRole("checkbox", { name: "Coffee bought" })).toHaveAttribute("aria-checked", "true");

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.locator("#finished")).toContainText("Spinach");
  await page.getByRole("link", { name: "Meals" }).click();
  await page.getByRole("button", { name: /ideas/i }).click();
  await expect(page.getByText("Example ideas bundled with the demo")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chicken and spinach curry with rice" })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
