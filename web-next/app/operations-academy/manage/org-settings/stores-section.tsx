"use client";

import { useActionState, type ReactElement } from "react";
import { createStoreAction } from "@/lib/operations-academy/org/actions/create-store";
import { deleteStoreAction } from "@/lib/operations-academy/org/actions/delete-store";
import type { OrgStore, ActionResult } from "@/lib/operations-academy/org/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface StoresSectionProps {
  stores: OrgStore[];
}

const initialState: ActionResult | undefined = undefined;

export function StoresSection({ stores }: StoresSectionProps): ReactElement {
  const [createState, createFormAction, createPending] = useActionState(createStoreAction, initialState);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Stores</h3>

      {/* Add store inline form */}
      <form action={createFormAction} className="flex items-end gap-2">
        <div className="flex flex-col gap-1 flex-1">
          <label htmlFor="store-name" className="text-xs font-medium text-text-secondary">
            Store name
          </label>
          <Input id="store-name" name="name" placeholder="e.g. Main St" />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={createPending}
        >
          {createPending ? "Adding..." : "Add store"}
        </Button>
      </form>

      {createState && !createState.ok ? (
        <p className="text-xs text-destructive" role="alert">{createState.error}</p>
      ) : null}
      {createState?.ok === true ? (
        <p className="text-xs text-mint" role="status">Store added.</p>
      ) : null}

      {/* Store list */}
      <ul className="flex flex-col divide-y divide-border rounded-[var(--radius-card)] border border-border">
        {stores.map((store) => (
          <StoreRow key={store.id} store={store} />
        ))}
        {stores.length === 0 ? (
          <li className="px-4 py-4 text-sm text-text-muted text-center">No stores yet.</li>
        ) : null}
      </ul>
    </section>
  );
}

function StoreRow({ store }: { store: OrgStore }): ReactElement {
  const [deleteState, deleteFormAction, deletePending] = useActionState(deleteStoreAction, initialState);

  return (
    <li className="flex items-center justify-between px-4 py-3">
      <span className="text-sm">{store.name}</span>
      <div className="flex flex-col items-end gap-0.5">
        <form action={deleteFormAction}>
          <input type="hidden" name="store_id" value={store.id} />
          <Button
            type="submit"
            variant="destructive"
            size="sm"
            disabled={deletePending}
          >
            {deletePending ? "Deleting..." : "Delete"}
          </Button>
        </form>
        {deleteState && !deleteState.ok ? (
          <p className="text-xs text-destructive" role="alert">{deleteState.error}</p>
        ) : null}
      </div>
    </li>
  );
}
