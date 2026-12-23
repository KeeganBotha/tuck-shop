import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit, isUniqueViolation, withSerializableTx } from "@/lib/server/tx";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import {
  findSupplier,
  findSupplierByName,
  insertSupplier,
  listSuppliers,
  updateSupplier as updateSupplierRow,
  type SupplierDto,
} from "./suppliers.provider";
import type { CreateSupplierPayload, UpdateSupplierPayload } from "./suppliers.schemas";

// Admin-only. Suppliers are never deleted: receipts point at them.

const NAME_TAKEN = "A supplier with that name already exists.";

export async function getSuppliers(): Promise<SupplierDto[]> {
  await verifyAdmin();
  return listSuppliers(autocommit());
}

export async function createSupplier(input: CreateSupplierPayload): Promise<SupplierDto> {
  const admin = await verifyAdmin();
  try {
    return await withSerializableTx(async (tx) => {
      if (await findSupplierByName(tx, input.name)) throw new DomainError("VALIDATION", NAME_TAKEN);
      const supplier = await insertSupplier(tx, input);
      await insertAuditEvent(tx, { actorId: admin.userId, entity: "supplier", entityId: supplier.id, action: "SUPPLIER_CREATED" });
      return supplier;
    });
  } catch (error) {
    if (isUniqueViolation(error, "name")) throw new DomainError("VALIDATION", NAME_TAKEN);
    throw error;
  }
}

export async function updateSupplier(input: UpdateSupplierPayload): Promise<SupplierDto> {
  const admin = await verifyAdmin();
  try {
    return await withSerializableTx(async (tx) => {
      if (!(await findSupplier(tx, input.id))) throw new DomainError("NOT_FOUND", "That supplier does not exist.");
      const clash = await findSupplierByName(tx, input.name);
      if (clash && clash.id !== input.id) throw new DomainError("VALIDATION", NAME_TAKEN);
      const supplier = await updateSupplierRow(tx, input.id, { name: input.name, contact: input.contact });
      await insertAuditEvent(tx, { actorId: admin.userId, entity: "supplier", entityId: supplier.id, action: "SUPPLIER_UPDATED" });
      return supplier;
    });
  } catch (error) {
    if (isUniqueViolation(error, "name")) throw new DomainError("VALIDATION", NAME_TAKEN);
    throw error;
  }
}
