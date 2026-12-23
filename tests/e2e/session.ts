import { createHmac } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { ADMIN_TOKEN, CUSTOMER_TOKEN, E2E_ORIGIN } from "./fixtures";

// Google cannot be driven from a test, so a browser is signed in the way the
// server would have done it: the session row is seeded, and the cookie is
// signed here with the same secret (token + "." + base64 HMAC-SHA256).
export async function signIn(context: BrowserContext, who: "admin" | "customer"): Promise<void> {
  const secret = process.env["BETTER_AUTH_SECRET"];
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const token = who === "admin" ? ADMIN_TOKEN : CUSTOMER_TOKEN;
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  await context.addCookies([
    { name: "better-auth.session_token", value: encodeURIComponent(`${token}.${signature}`), url: E2E_ORIGIN, httpOnly: true, sameSite: "Lax" },
  ]);
}

export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page ${page.url()} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
}

/** Pick an option in a shared select field by its label. */
export async function choose(page: Page, label: string | RegExp, option: string | RegExp, nth = 0): Promise<void> {
  await page.getByLabel(label).nth(nth).click();
  await page.getByRole("option", { name: option }).first().click();
}
