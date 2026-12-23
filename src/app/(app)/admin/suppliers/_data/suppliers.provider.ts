import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

// Suppliers are shop-wide (SPEC Exception E1): the service asserts ADMIN.

export type SupplierDto = { id: string; name: string; contact: string | null; receiptCount: number };

const select = { id: true, name: true, contact: true, _count: { select: { receipts: true } } } as const;

function toDto(row: { id: string; name: string; contact: string | null; _count: { receipts: number } }): SupplierDto {
  return { id: row.id, name: row.name, contact: row.contact, receiptCount: row._count.receipts };
}

export async function listSuppliers(tx: Tx, limit = 500): Promise<SupplierDto[]> {
  const rows = await clientOf(tx).supplier.findMany({ select, orderBy: { name: "asc" }, take: limit });
  return rows.map(toDto);
}

export async function findSupplier(tx: Tx, id: string): Promise<SupplierDto | null> {
  const row = await clientOf(tx).supplier.findUnique({ where: { id }, select });
  return row ? toDto(row) : null;
}

export async function findSupplierByName(tx: Tx, name: string): Promise<SupplierDto | null> {
  const row = await clientOf(tx).supplier.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select });
  return row ? toDto(row) : null;
}

export async function insertSupplier(tx: Tx, data: { name: string; contact: string | null }): Promise<SupplierDto> {
  return toDto(await clientOf(tx).supplier.create({ data: { name: data.name, contact: data.contact }, select }));
}

export async function updateSupplier(tx: Tx, id: string, data: { name: string; contact: string | null }): Promise<SupplierDto> {
  return toDto(await clientOf(tx).supplier.update({ where: { id }, data: { name: data.name, contact: data.contact }, select }));
}
