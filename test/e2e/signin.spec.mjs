// Not demo mode: sign-in, then a receipt read by the real Anthropic client inside the Workers runtime, against a stub.
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const photo = fileURLToPath(new URL("../../public/demo/receipt.jpg", import.meta.url));

test("sign in, read a receipt with the key, save it", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Household password").fill("wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/wrong/);
  await page.getByLabel("Household password").fill("e2e-household-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Your pantry is empty" })).toBeVisible();
  await expect(page.getByText("Demo")).toBeHidden();
  await page.getByRole("link", { name: "Add your first receipt" }).click();
  await page.locator("#photo").setInputFiles(photo);
  await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
  await page.getByRole("button", { name: "Save to the pantry" }).click();
  await expect(page.locator('[data-zone="fridge"]')).toContainText("Green beans");

  await page.getByRole("link", { name: "History" }).click();
  await page.getByRole("button", { name: "Sign out on this device" }).click();
  await expect(page.getByLabel("Household password")).toBeVisible();
});
