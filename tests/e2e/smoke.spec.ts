import { expect, test } from "@playwright/test";

// Signed-out behaviour at every viewport: the sign-in page renders without
// horizontal overflow, every app route sends a visitor there, and a refused
// sign-in explains itself.

async function expectNoOverflow(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
}

test("sign-in page renders without horizontal overflow", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Tuckshop" })).toBeVisible();
  const button = page.getByRole("button", { name: "Continue with Google" });
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
});

for (const route of ["/", "/history", "/account", "/admin"]) {
  test(`signed-out visitor to ${route} is sent to sign-in`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  });
}

test("a refused sign-in says why, and an unknown code reads as a generic failure", async ({ page }) => {
  await page.goto("/sign-in?error=not_invited");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("has not been invited");
  await expectNoOverflow(page);

  await page.goto("/sign-in?error=account_disabled");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("has been disabled");

  await page.goto("/sign-in?error=%3Cscript%3Ealert(1)%3C%2Fscript%3E");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Sign-in did not finish. Try again.");
});
