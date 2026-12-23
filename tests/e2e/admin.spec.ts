import { expect, test, type Page } from "@playwright/test";
import { choose, expectNoOverflow, signIn } from "./session";

// The owner's whole working day, in a real browser at every viewport: set up
// a supplier and a product, receive stock, sell, take a return, record money,
// reverse an entry, look after a customer, count stock. Each run uses names
// that carry its viewport, so the six runs share one database without clashing.

const ROUTES = [
  ["/admin", "Overview"],
  ["/admin/sales", "Sales"],
  ["/admin/sales/new", "Record a sale"],
  ["/admin/payments", "Payments"],
  ["/admin/customers", "Customers"],
  ["/admin/customers/requests", "Correction requests"],
  ["/admin/stock", "Stock"],
  ["/admin/stock/receive", "Receive stock"],
  ["/admin/stock/products/new", "Add a product"],
  ["/admin/stock/count", "Count stock"],
  ["/admin/stock/adjust", "Record a loss"],
  ["/admin/suppliers", "Suppliers"],
  ["/admin/money", "Money"],
  ["/admin/accounting", "Journal"],
  ["/admin/settings", "Settings"],
] as const;

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
/** The visible table row (wide screens) or card (narrow screens) that mentions `text`. */
const rowWith = (page: Page, text: string) =>
  page.getByRole("row").or(page.getByRole("listitem")).filter({ hasText: text }).locator("visible=true");
const toast = (page: Page, text: string) => page.getByRole("region", { name: /notifications/i }).getByText(text).first();

test.describe("owner", () => {
  test.beforeEach(async ({ context }) => signIn(context, "admin"));

  test("every admin screen renders with its heading and never scrolls sideways", async ({ page }) => {
    for (const [route, title] of ROUTES) {
      await page.goto(route);
      await expect(heading(page, title)).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible();
      await expectNoOverflow(page);
    }
  });

  test("an unknown id is a 404, not an error", async ({ page }) => {
    for (const route of ["/admin/sales/not-an-id", "/admin/customers/00000000-0000-4000-8000-000000000000", "/admin/accounting/entries/x"]) {
      await page.goto(route);
      await expect(page.getByText("This page could not be found.")).toBeVisible();
    }
  });

  test("a full day: supplier, product, receipt, sale, return, money, reversal, customer, count", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const run = testInfo.project.name;
    const supplier = `Makro ${run}`;
    const product = `Cola ${run}`;

    // ——— supplier ———
    await page.goto("/admin/suppliers");
    await page.getByLabel("Supplier name").first().fill(supplier);
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(toast(page, "Supplier added")).toBeVisible();
    await page.getByLabel("Supplier name").first().fill(supplier.toUpperCase());
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();

    // ——— product: needs a price before it can go on sale ———
    await page.goto("/admin/stock/products/new");
    await page.getByLabel("Name").fill(product);
    await page.getByLabel(/^Size/).fill("330ml");
    await page.getByLabel(/^Stock code/).fill(`e2e-cola-${run}`);
    await page.getByRole("checkbox", { name: "On sale in the shop" }).click();
    await page.getByRole("button", { name: "Add product" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Set a price" })).toBeVisible();
    await expectNoOverflow(page);
    await page.getByLabel(/^Selling price/).fill("25.00");
    await page.getByRole("button", { name: "Add product" }).click();
    await expect(page).toHaveURL(/\/admin\/stock$/);
    await expect(page.getByRole("link", { name: `${product} 330ml` })).toBeVisible();

    // ——— receive 2 packs of 6 for R240 plus R12 transport ———
    await page.goto("/admin/stock/receive");
    await page.getByRole("button", { name: "Receive stock" }).click();
    await expect(page.getByText("Choose a supplier.")).toBeVisible(); // field errors, nothing saved
    await choose(page, "Supplier", supplier);
    await page.getByLabel("Invoice or till slip number").fill(`INV-${run}`);
    await choose(page, "Product", `${product} 330ml`);
    await page.getByLabel("Packs").fill("2");
    await page.getByLabel("Units in a pack").fill("6");
    await page.getByLabel("Cost of this line in rand").fill("240");
    await page.getByLabel(/^Transport and other direct costs/).fill("12");
    await expect(page.getByText("12 units, about R20.00 each before extra costs")).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Receive stock" }).click();
    await expect(page).toHaveURL(/\/admin\/stock$/);
    await expect(toast(page, "Stock received")).toBeVisible();
    await expectNoOverflow(page);

    // The receipt links to the entry it posted: inventory up by the landed cost.
    await rowWith(page, `INV-${run}`).getByRole("link", { name: "View entry" }).click();
    await expect(heading(page, /^Entry no\./)).toBeVisible();
    await expect(page.getByText("1200 Inventory").locator("visible=true")).toBeVisible();
    await expect(page.getByText("R252.00").locator("visible=true").first()).toBeVisible();
    await expect(page.getByText("Stock moved with this entry")).toBeVisible(); // cannot be reversed from the journal
    await expectNoOverflow(page);

    // ——— a walk-up cash sale of 2 ———
    await page.goto("/admin/sales/new");
    await choose(page, "Product", new RegExp(`^${product} 330ml`));
    await page.getByLabel("How many").fill("2");
    await expect(page.getByText("Total: R50.00")).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Record sale" }).click();
    await expect(heading(page, /^Sale on /)).toBeVisible();
    await expect(page.getByText("Paid by Cash")).toBeVisible();
    await expect(page.getByText("Walk-up buyer, no account")).toBeVisible();
    await expectNoOverflow(page);

    // ——— one comes back for a cash refund ———
    await page.getByLabel("How many came back").fill("5");
    await page.getByLabel("Reason").fill("Wrong flavour");
    await page.getByRole("button", { name: "Record return" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "can still be returned" })).toBeVisible();
    await page.getByLabel("How many came back").fill("1");
    await page.getByRole("button", { name: "Record return" }).click();
    await expect(toast(page, "Return recorded")).toBeVisible();
    await expect(page.getByText("refunded in cash. Wrong flavour")).toBeVisible();
    await expect(page.getByText("Up to 1 can come back.")).toBeVisible();
    await expectNoOverflow(page);

    // ——— an expense, then reverse it from its journal entry ———
    await page.goto("/admin/money");
    await page.getByLabel("Amount in rand").fill("45");
    await choose(page, "Kind of expense", "Transport");
    await page.getByLabel("Description").fill(`Uber ${run}`);
    await page.getByRole("button", { name: "Record money event" }).click();
    await expect(toast(page, "Money event recorded")).toBeVisible();
    await expect(page.getByText(`Uber ${run}`).locator("visible=true")).toBeVisible();
    await expectNoOverflow(page);
    await rowWith(page, `Uber ${run}`).getByRole("link", { name: "View entry" }).click();
    await expect(page.getByText("5300 Transport").locator("visible=true")).toBeVisible();
    await page.getByRole("button", { name: "Reverse entry" }).click();
    await expect(page.getByText("Say why this entry is being reversed.")).toBeVisible();
    await page.getByLabel("Why this entry is wrong").fill("Entered by mistake");
    await page.getByRole("button", { name: "Reverse entry" }).click();
    await expect(page.getByRole("link", { name: /^This reverses entry no\./ })).toBeVisible();
    await expect(page.getByText("Reason: Entered by mistake")).toBeVisible();
    await expect(page.getByText("A reversal cannot be reversed.")).toBeVisible();
    await expectNoOverflow(page);

    // A different kind of event shows different fields.
    await page.goto("/admin/money");
    await choose(page, "What happened", "Zapper payout");
    await expect(page.getByLabel("Fee Zapper kept, in rand")).toBeVisible();
    await expect(page.getByLabel("Kind of expense")).toHaveCount(0);
    await expectNoOverflow(page);

    // ——— a customer: invite, give a tab, take a payment ———
    await page.goto("/admin/customers");
    await page.getByLabel("Name").fill(`Thabo ${run}`);
    await page.getByLabel("Google email address").fill(`thabo-${run}@example.test`);
    await page.getByRole("button", { name: "Invite customer" }).click();
    await expect(toast(page, "Customer invited")).toBeVisible();
    await page.getByRole("link", { name: `Thabo ${run}` }).click();
    await expect(heading(page, `Thabo ${run}`)).toBeVisible();
    await expect(page.getByText("Not signed in yet")).toBeVisible();
    await page.getByLabel(/^Tab limit in rand/).fill("150");
    await page.getByRole("button", { name: "Change tab limit" }).click();
    await expect(toast(page, "Tab limit changed")).toBeVisible();
    await page.getByLabel("Amount in rand").fill("60");
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(toast(page, "Payment recorded")).toBeVisible();
    await expect(page.getByText("R60.00 in credit")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pay out unused credit" })).toBeVisible();
    await expectNoOverflow(page);

    // Disabling asks first.
    await page.getByRole("button", { name: "Disable customer" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("signed out everywhere");
    await expectNoOverflow(page);
    await page.getByRole("alertdialog").getByRole("button", { name: "Disable customer" }).click();
    await expect(page.getByRole("button", { name: "Enable customer" })).toBeVisible();

    // ——— the payments queue: approve one seeded claim ———
    await page.goto("/admin/payments");
    const claims = page.getByRole("listitem").filter({ hasText: "Their reference" });
    const before = await claims.count();
    expect(before).toBeGreaterThan(0);
    await expect(page.getByText(/^Possible duplicate/)).toHaveCount(0);
    await claims.first().getByLabel(/^Reference as it shows/).fill(`BANK-${run}`);
    await claims.first().getByRole("button", { name: "Approve payment" }).click();
    await expect(toast(page, "Payment approved")).toBeVisible();
    await expect(claims).toHaveCount(before - 1);
    await expectNoOverflow(page);

    // ——— a correction request: close one with a note ———
    await page.goto("/admin/customers/requests");
    const requests = page.getByRole("listitem").filter({ hasText: "charged twice" });
    const open = await requests.count();
    await requests.first().getByLabel(/^What you did/).fill("Checked: one sale only");
    await requests.first().getByRole("button", { name: "Close request" }).click();
    await expect(toast(page, "Request closed")).toBeVisible();
    await expect(requests).toHaveCount(open - 1);
    await page.getByRole("link", { name: "Show closed requests" }).click();
    await expect(page.getByText("Checked: one sale only").first()).toBeVisible();
    await expectNoOverflow(page);

    // ——— count stock: one of ours is missing ———
    await page.goto("/admin/stock/count");
    const rows = page.locator("form > div").filter({ hasText: "The books say" });
    const total = await rows.count();
    for (let index = 0; index < total; index += 1) {
      const row = rows.nth(index);
      const expected = Number((await row.getByText(/^The books say \d+$/).innerText()).replace(/\D/g, ""));
      const ours = (await row.innerText()).includes(`${product} 330ml`);
      await row.getByLabel("You counted").fill(String(ours ? expected - 1 : expected));
      if (ours) {
        expect(expected).toBe(11); // 12 received, 2 sold, 1 returned to the shelf
        await row.getByLabel("Why it differs").fill("One missing from the fridge");
      }
    }
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Save count for review" }).click();
    await expect(heading(page, /^Count on /)).toBeVisible();
    await expect(page.getByText("1 short").locator("visible=true")).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Approve count and post differences" }).click();
    await expect(toast(page, "Count approved")).toBeVisible();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve count/ })).toHaveCount(0);

    // ——— a loss, then the product shows what is left ———
    await page.goto("/admin/stock/adjust");
    await choose(page, "Product", new RegExp(`^${product} 330ml \\(10 in stock\\)`));
    await page.getByLabel("How many units").fill("1");
    await page.getByLabel("Reason").fill("Dropped");
    await page.getByRole("button", { name: "Record it" }).click();
    await expect(toast(page, "Stock updated")).toBeVisible();

    await page.goto("/admin/stock");
    await page.getByRole("link", { name: `${product} 330ml` }).click();
    await expect(page.getByText(/^9 in stock, worth R189\.00 at cost/)).toBeVisible(); // 252 / 12 = 21.00 each
    await page.getByRole("button", { name: "Archive product" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archive product" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "still has 9 in stock" })).toBeVisible();
    await expectNoOverflow(page);

    // ——— settings ———
    await page.goto("/admin/settings");
    await page.getByLabel("Paying by EFT").fill(`Bank 123, use your name as the reference (${run})`);
    await page.getByRole("button", { name: "Save instructions" }).click();
    await expect(toast(page, "Payment instructions saved")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Paying by EFT")).toHaveValue(`Bank 123, use your name as the reference (${run})`);

    // ——— the journal lists it all, newest first ———
    await page.goto("/admin/accounting");
    await expect(page.getByText("Stock loss").locator("visible=true").first()).toBeVisible();
    await expect(page.getByText("Reversed", { exact: true }).locator("visible=true").first()).toBeVisible();
    await expectNoOverflow(page);
  });
});

test.describe("customer", () => {
  test.beforeEach(async ({ context }) => signIn(context, "customer"));

  test("a signed-in customer who opens an admin page gets a 404", async ({ page }) => {
    for (const route of ["/admin", "/admin/customers", "/admin/accounting"]) {
      // The page streams, so the status is already sent: what matters is what is shown.
      await page.goto(route);
      await expect(page.getByText("This page could not be found.")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Admin" })).toHaveCount(0);
    }
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
  });
});
