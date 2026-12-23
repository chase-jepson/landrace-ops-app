"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { createRoleAction } from "@/lib/operations-academy/org/actions/create-role";
import type { CourseWithStats } from "@/lib/training/types";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { waitForDom, hasExactText } from "./wait-for-dom";

interface RoleCreateDialogProps {
  open: boolean;
  onClose: () => void;
  courses: CourseWithStats[];
}

type Phase = "idle" | "saving" | "refreshing";

export function RoleCreateDialog({ open, onClose, courses }: RoleCreateDialogProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const router = useRouter();

  if (!open) return <></>;

  const busy = phase !== "idle";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const formData = new FormData(event.currentTarget);
    const newName = String(formData.get("name") ?? "").trim();

    setPhase("saving");
    const result = await createRoleAction(undefined, formData);
    if (!result.ok) {
      setError(result.error ?? "Could not create role.");
      setFieldErrors(result.fieldErrors ?? {});
      setPhase("idle");
      return;
    }

    setPhase("refreshing");
    router.refresh();
    // Wait until the new role's name appears in the matrix table. Re-query
    // the table on each check — Next replaces the table element wholesale
    // during the RSC swap, so a captured ref goes stale immediately.
    await waitForDom(() => {
      const table = document.querySelector<HTMLElement>("table");
      return !!table && hasExactText(newName, table);
    });
    onClose();
  }

  const buttonLabel = phase === "saving" ? "Saving..." : phase === "refreshing" ? "Refreshing..." : "Save";

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <ModalContent aria-describedby={undefined}>
        <ModalHeader>
          <ModalTitle>Create role</ModalTitle>
        </ModalHeader>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Role name" required>
            <Input
              name="name"
              placeholder="e.g. Floor Lead"
              aria-invalid={!!fieldErrors.name}
            />
          </Field>
          {fieldErrors.name ? (
            <p className="text-xs text-destructive" role="alert">{fieldErrors.name}</p>
          ) : null}

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-text-secondary">Required courses</p>
            {courses.length === 0 ? (
              <p className="text-xs text-text-muted">No courses available yet.</p>
            ) : (
              <ul className="flex flex-col gap-1 max-h-48 overflow-y-auto rounded border border-border p-2">
                {courses.map((course) => (
                  <li key={course.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`create-course-${course.id}`}
                      name="course_ids"
                      value={course.id}
                      className="h-3.5 w-3.5 accent-mint"
                    />
                    <label
                      htmlFor={`create-course-${course.id}`}
                      className="text-xs text-text-primary cursor-pointer"
                    >
                      {course.title}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error ? (
            <p className="text-xs text-destructive" role="alert">{error}</p>
          ) : null}

          <ModalFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={busy}>
              {buttonLabel}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
