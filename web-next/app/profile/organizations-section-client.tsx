"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CreateOrgDialog } from "./create-org-dialog";

interface Props {
  existingOrg: { id: string; name: string } | null;
}

export function OrganizationsSectionClient({ existingOrg }: Props): ReactElement {
  const [open, setOpen] = useState(false);

  if (existingOrg) {
    return (
      <div className="flex items-center justify-between rounded-md border border-border-subtle p-4">
        <div>
          <p className="font-medium">{existingOrg.name}</p>
          <p className="text-xs text-text-secondary">You are an admin of this organization.</p>
        </div>
        <Link
          href="/operations-academy/manage/team-members"
          className="text-sm text-accent hover:underline"
        >
          Manage team
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-border-subtle p-4">
      <p className="text-sm text-text-secondary">
        Buying seats for your team? Create an organization to invite staff and track training.
      </p>
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="mt-3"
        onClick={() => setOpen(true)}
      >
        Create an organization
      </Button>
      <CreateOrgDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
