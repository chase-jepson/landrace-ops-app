"use client";

import { useState, useTransition, type ReactElement } from "react";
import { updateRoleAction } from "@/lib/operations-academy/org/actions/update-role";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";
import type { CourseWithStats } from "@/lib/training/types";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toast } from "@/components/ui/toast";
import { RoleRenameDialog } from "./role-rename-dialog";
import { RoleDeleteDialog } from "./role-delete-dialog";
import { RoleCreateDialog } from "./role-create-dialog";

export interface RolesMatrixProps {
  org: { id: string; name: string };
  roles: OrgRoleWithRequiredCourses[];
  courses: CourseWithStats[];
  rolesHeldCounts: Record<string, number>;
}

type DialogState =
  | { mode: "rename"; role: OrgRoleWithRequiredCourses }
  | { mode: "delete"; role: OrgRoleWithRequiredCourses }
  | { mode: "create" }
  | null;

/** Tracks the per-row save state for UI feedback */
type RowSaveState = "idle" | "saving" | "saved" | "error";

export function RolesMatrix({ roles, courses, rolesHeldCounts }: RolesMatrixProps): ReactElement {
  // Optimistic local state: role.id → Set of required course ids
  const [requiredMap, setRequiredMap] = useState<Record<string, Set<string>>>(() => {
    const init: Record<string, Set<string>> = {};
    for (const r of roles) init[r.id] = new Set(r.requiredCourseIds);
    return init;
  });

  const [rowSave, setRowSave] = useState<Record<string, RowSaveState>>({});
  const [dialog, setDialog] = useState<DialogState>(null);
  const [, startTransition] = useTransition();

  function handleToggle(role: OrgRoleWithRequiredCourses, courseId: string): void {
    const prev = requiredMap[role.id] ?? new Set<string>();
    const next = new Set(prev);
    if (next.has(courseId)) next.delete(courseId);
    else next.add(courseId);

    // Optimistic update
    setRequiredMap((m) => ({ ...m, [role.id]: next }));
    setRowSave((s) => ({ ...s, [role.id]: "saving" }));

    const courseIds = Array.from(next);

    startTransition(async () => {
      const fd = new FormData();
      fd.append("role_id", role.id);
      // Always send course_ids key so the action knows to replace mappings.
      // If empty, send no values — the action detects hasCourseIds by fd.has("course_ids").
      // We need at least an empty sentinel to signal "replace with empty".
      // The action uses fd.has("course_ids") to know we intend to set it.
      // Send a special empty-array sentinel: append the key with empty string,
      // then filter it in the action. Actually looking at the action: it does
      //   hasCourseIds = formData.has("course_ids")
      //   rawCourseIds = formData.getAll("course_ids").map(String).filter(Boolean)
      // So appending an empty string will make has() return true and getAll returns [""]
      // which after filter(Boolean) becomes []. Perfect — that's the intent.
      if (courseIds.length === 0) {
        fd.append("course_ids", "");
      } else {
        for (const id of courseIds) fd.append("course_ids", id);
      }

      const result = await updateRoleAction(undefined, fd);
      if (result.ok) {
        setRowSave((s) => ({ ...s, [role.id]: "saved" }));
        setTimeout(() => {
          setRowSave((s) => {
            if (s[role.id] === "saved") return { ...s, [role.id]: "idle" };
            return s;
          });
        }, 1500);
      } else {
        // Revert optimistic update
        setRequiredMap((m) => ({ ...m, [role.id]: prev }));
        setRowSave((s) => ({ ...s, [role.id]: "error" }));
        toast.error("Could not save change. Try again.");
        setTimeout(() => {
          setRowSave((s) => {
            if (s[role.id] === "error") return { ...s, [role.id]: "idle" };
            return s;
          });
        }, 2000);
      }
    });
  }

  const dialogRole =
    dialog && (dialog.mode === "rename" || dialog.mode === "delete") ? dialog.role : null;

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-4">
        {/* Header row */}
        <div className="flex items-center justify-between">
          <p className="text-sm text-text-muted">
            {roles.length} role{roles.length !== 1 ? "s" : ""}
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setDialog({ mode: "create" })}
          >
            + Create role
          </Button>
        </div>

        {roles.length === 0 ? (
          <p className="text-sm text-text-muted py-4">
            No roles yet. Create one to assign required training.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border bg-bg-elevated">
            <table className="min-w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-border">
                  {/* Kebab column header */}
                  <th className="sticky left-0 z-10 bg-bg-elevated w-10 min-w-[2.5rem]" />
                  {/* Role name column header */}
                  <th className="sticky left-10 z-10 bg-bg-elevated text-left px-3 py-2 font-medium text-text-secondary min-w-[10rem]">
                    Role
                  </th>
                  {/* Course column headers — narrow columns force consistent 2-line wrap */}
                  {courses.map((course) => (
                    <th
                      key={course.id}
                      className="px-2 py-2 text-center align-middle w-20 min-w-[5rem] max-w-[5rem]"
                    >
                      <span
                        className="block text-xs font-medium text-text-secondary leading-tight line-clamp-2 break-words"
                      >
                        {course.title}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => {
                  const required = requiredMap[role.id] ?? new Set<string>();
                  const saveState = rowSave[role.id] ?? "idle";
                  const heldCount = rolesHeldCounts[role.id] ?? 0;

                  return (
                    <tr key={role.id} className="border-b border-border last:border-0 hover:bg-surface-1/40">
                      {/* Kebab cell — sticky left */}
                      <td className="sticky left-0 z-10 bg-bg-elevated w-10 min-w-[2.5rem] px-1 py-2">
                        <KebabMenu
                          role={role}
                          heldCount={heldCount}
                          onRename={() => setDialog({ mode: "rename", role })}
                          onDelete={() => setDialog({ mode: "delete", role })}
                        />
                      </td>
                      {/* Role name cell — sticky left (after kebab) */}
                      <td className="sticky left-10 z-10 bg-bg-elevated px-3 py-2 font-normal text-text-primary whitespace-nowrap">
                        {role.name}
                      </td>
                      {/* Checkbox cells */}
                      {courses.map((course) => (
                        <td key={course.id} className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${role.name} requires ${course.title}`}
                            checked={required.has(course.id)}
                            onChange={() => handleToggle(role, course.id)}
                            disabled={saveState === "saving"}
                            className="h-4 w-4 accent-mint cursor-pointer disabled:cursor-wait"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Dialogs */}
        {dialog?.mode === "rename" && dialogRole ? (
          <RoleRenameDialog
            open={true}
            onClose={() => setDialog(null)}
            role={dialogRole}
          />
        ) : null}
        {dialog?.mode === "delete" && dialogRole ? (
          <RoleDeleteDialog
            open={true}
            onClose={() => setDialog(null)}
            role={dialogRole}
          />
        ) : null}
        {dialog?.mode === "create" ? (
          <RoleCreateDialog
            open={true}
            onClose={() => setDialog(null)}
            courses={courses}
          />
        ) : null}
      </div>
    </TooltipProvider>
  );
}

interface KebabMenuProps {
  role: OrgRoleWithRequiredCourses;
  heldCount: number;
  onRename: () => void;
  onDelete: () => void;
}

function KebabMenu({ role, heldCount, onRename, onDelete }: KebabMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const canDelete = heldCount === 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${role.name}`}
          className="flex h-7 w-7 items-center justify-center rounded text-text-muted hover:bg-surface-1 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-mint-glow"
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="currentColor"
          >
            <circle cx="8" cy="3" r="1.5" />
            <circle cx="8" cy="8" r="1.5" />
            <circle cx="8" cy="13" r="1.5" />
          </svg>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-40 p-1">
        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => { setOpen(false); onRename(); }}
            className="flex w-full items-center px-3 py-1.5 text-left text-sm text-text-primary rounded hover:bg-surface-1"
          >
            Rename
          </button>
          {canDelete ? (
            <button
              type="button"
              onClick={() => { setOpen(false); onDelete(); }}
              className="flex w-full items-center px-3 py-1.5 text-left text-sm text-destructive rounded hover:bg-destructive/10"
            >
              Delete
            </button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled
                  className="flex w-full items-center px-3 py-1.5 text-left text-sm text-destructive opacity-50 cursor-not-allowed rounded"
                >
                  Delete
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Roles cannot be deleted when assigned to a user.
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
