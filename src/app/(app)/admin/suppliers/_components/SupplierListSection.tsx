import { getSuppliers } from "../_data/suppliers.service";
import { EditSupplierForm } from "./SupplierForm";

export async function SupplierListSection() {
  const suppliers = await getSuppliers();

  if (suppliers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        No suppliers yet. Add the shops you buy stock from.
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {suppliers.map((supplier) => (
        <li key={`${supplier.id}-${supplier.name}-${supplier.contact ?? ""}`} className="rounded-lg border border-border bg-card p-4 text-card-foreground">
          <EditSupplierForm supplier={supplier} />
        </li>
      ))}
    </ul>
  );
}
