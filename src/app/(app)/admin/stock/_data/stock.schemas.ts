import { z } from "zod";
import { isoDate, optionalRand, optionalText, randOrZero, requiredText, wholeNumber } from "@/lib/shared/form-schemas";
import { PRODUCT_CATEGORIES } from "./products.types";

// Strict objects: an unknown key is a rejected request (SPEC rule 1).

const productFields = {
  sku: requiredText(40, "Enter a stock code, for example DRK-COKE-330.")
    .transform((value) => value.toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]*$/, "Use letters, numbers and dashes only.")),
  name: requiredText(80, "Enter the product's name."),
  size: requiredText(30, "Enter the size, for example 330ml."),
  category: z.enum(PRODUCT_CATEGORIES, "Choose a category."),
  price: optionalRand,
  lowStockThreshold: wholeNumber(0, 9999, "Enter a whole number, 0 or more."),
  active: z.boolean(),
};

export const createProductSchema = z.strictObject(productFields);
export const updateProductSchema = z.strictObject({ id: z.uuid(), ...productFields });
export const productIdSchema = z.strictObject({ id: z.uuid() });

export const receiveStockSchema = z.strictObject({
  requestId: z.uuid(),
  supplierId: z.uuid("Choose a supplier."),
  invoiceRef: requiredText(60, "Enter the invoice or till slip number."),
  receivedOn: isoDate("Choose the date the stock arrived."),
  fundsSource: z.enum(["CASH_BOX", "BANK", "PAYABLE", "OWNER_PERSONAL"], "Choose how it was paid for."),
  directCost: randOrZero,
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid("Choose a product."),
        packs: wholeNumber(1, 9999, "Enter how many packs."),
        unitsPerPack: wholeNumber(1, 9999, "Enter units per pack."),
        lineCost: randOrZero,
      }),
    )
    .min(1, "Add at least one line.")
    .max(50),
});

export const stockAdjustmentSchema = z.strictObject({
  requestId: z.uuid(),
  kind: z.enum(["LOSS", "OWNER_WITHDRAWAL"]),
  productId: z.uuid("Choose a product."),
  quantity: wholeNumber(1, 9999, "Enter how many units."),
  reason: requiredText(200, "Say what happened to the stock."),
});

export const stockCountSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        counted: wholeNumber(0, 99999, "Enter the number you counted."),
        reason: optionalText(200),
      }),
    )
    .min(1)
    .max(500),
});

export const countIdSchema = z.strictObject({ countId: z.uuid() });

export type CreateProductPayload = z.output<typeof createProductSchema>;
export type UpdateProductPayload = z.output<typeof updateProductSchema>;
export type ReceiveStockPayload = z.output<typeof receiveStockSchema>;
export type StockAdjustmentPayload = z.output<typeof stockAdjustmentSchema>;
export type StockCountPayload = z.output<typeof stockCountSchema>;
