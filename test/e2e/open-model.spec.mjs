// An open model: the OpenAI-compatible provider inside the Workers runtime, against a stub.
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const photo = fileURLToPath(new URL("../../public/demo/receipt.jpg", import.meta.url));

test("the app says where the photo goes, then reads and saves it", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Household password").fill("e2e-household-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Add your first receipt" }).click();
  await expect(page.locator("#where")).toContainText("Read on your own computer");
  await page.locator("#photo").setInputFiles(photo);
  await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
  await page.getByRole("button", { name: "Save to the pantry" }).click();
  await expect(page.locator('[data-zone="fridge"]')).toContainText("Green beans");
});
