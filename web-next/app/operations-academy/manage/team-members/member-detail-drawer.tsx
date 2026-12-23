"use client";

import { useActionState, useState, type ReactElement } from "react";
import { updateMemberAction } from "@/lib/operations-academy/org/actions/update-member";
import { deactivateMemberAction } from "@/lib/operations-academy/org/actions/deactivate-member";
import { reactivateMemberAction } from "@/lib/operations-academy/org/actions/reactivate-member";
import type {
  OrgMember,
  OrgRoleWithRequiredCourses,
  OrgStore,
  MemberRequiredProgress,
  ActionResult,
} from "@/lib/operations-academy/org/types";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
} from "@/components/ui/drawer";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalDescription,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

interface MemberDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  member: OrgMember;
  progress: MemberRequiredProgress | null;
  roles: OrgRoleWithRequiredCourses[];
  stores: OrgStore[];
}

const initialState: ActionResult | undefined = undefined;

export function MemberDetailDrawer({
  open,
  onClose,
  member,
  progress: _progress,
  roles,
  stores,
}: MemberDetailDrawerProps): ReactElement {
  const [confirmDeactivateOpen, setConfirmDeactivateOpen] = useState(false);

  const [saveState, saveAction, savePending] = useActionState(updateMemberAction, initialState);
  const [deactivateState, deactivateAction, deactivatePending] = useActionState(
    deactivateMemberAction,
    initialState
  );
  const [reactivateState, reactivateAction, reactivatePending] = useActionState(
    reactivateMemberAction,
    initialState
  );

  const isDeactivated = member.deactivatedAt !== null;
  const displayName = member.displayName ?? member.email;

  const saveErrors = saveState && !saveState.ok ? saveState.fieldErrors : undefined;
  const saveGlobalError = saveState && !saveState.ok ? saveState.error : undefined;
  const deactivateError = deactivateState && !deactivateState.ok ? deactivateState.error : undefined;
  const reactivateError = reactivateState && !reactivateState.ok ? reactivateState.error : undefined;

  return (
    <>
      <Drawer open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DrawerContent side="right">
          <DrawerHeader>
            <DrawerTitle>{displayName}</DrawerTitle>
            <p className="text-sm text-text-secondary">
              {isDeactivated ? "Deactivated" : "Active"} member &middot; joined{" "}
              {new Date(member.joinedAt).toLocaleDateString()}
            </p>
          </DrawerHeader>

          <DrawerBody>
            <form action={saveAction} className="flex flex-col gap-5">
              <input type="hidden" name="user_id" value={member.userId} />

              <Field label="Email">
                <input
                  type="text"
                  readOnly
                  value={member.email}
                  className="h-10 w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 text-sm text-text-muted opacity-60"
                />
              </Field>

              <Field label="Role" error={saveErrors?.["role_slug"]}>
                <select
                  name="role_slug"
                  defaultValue={member.roleSlug ?? ""}
                  className="h-10 w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 text-sm text-text-primary focus:border-mint-glow focus:outline-none focus:shadow-[0_0_0_3px_var(--mint-dim)]"
                >
                  <option value="">Unassigned</option>
                  {roles.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Stores" required error={saveErrors?.["store_ids"]}>
                <div
                  className="flex flex-col gap-1.5 rounded-[var(--radius-input)] border border-border bg-bg-elevated p-3"
                  role="group"
                  aria-label="Store selection"
                >
                  {stores.map((s) => (
                    <label
                      key={s.id}
                      className="flex cursor-pointer items-center gap-2 text-sm text-text-primary"
                    >
                      <input
                        type="checkbox"
                        name="store_ids"
                        value={s.id}
                        defaultChecked={member.storeIds.includes(s.id)}
                        className="h-4 w-4 accent-mint"
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
              </Field>

              {member.acceptedInviteAt ? (
                <p className="text-xs text-text-muted">
                  Accepted invite:{" "}
                  {new Date(member.acceptedInviteAt).toLocaleDateString()}
                </p>
              ) : null}

              {saveGlobalError ? (
                <p role="alert" className="text-xs text-destructive">
                  {saveGlobalError}
                </p>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={savePending}
              >
                {savePending ? "Saving..." : "Save"}
              </Button>
            </form>

            {/* Deactivate / Reactivate section */}
            <div className="mt-8 border-t border-border pt-6">
              {isDeactivated ? (
                <>
                  <form action={reactivateAction}>
                    <input type="hidden" name="user_id" value={member.userId} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="md"
                      disabled={reactivatePending}
                    >
                      {reactivatePending ? "Reactivating..." : "Reactivate member"}
                    </Button>
                  </form>
                  {reactivateError ? (
                    <p role="alert" className="mt-2 text-xs text-destructive">
                      {reactivateError}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    size="md"
                    onClick={() => setConfirmDeactivateOpen(true)}
                  >
                    Deactivate member
                  </Button>
                  {deactivateError ? (
                    <p role="alert" className="mt-2 text-xs text-destructive">
                      {deactivateError}
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Deactivate confirmation modal */}
      <Modal
        open={confirmDeactivateOpen}
        onOpenChange={(o) => { if (!o) setConfirmDeactivateOpen(false); }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>Deactivate {displayName}?</ModalTitle>
            <ModalDescription>
              Deactivation does not free this seat. The seat remains consumed until you contact
              support. The member will immediately lose access to all courses.
            </ModalDescription>
          </ModalHeader>
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => setConfirmDeactivateOpen(false)}
            >
              Cancel
            </Button>
            <form
              action={(fd) => {
                setConfirmDeactivateOpen(false);
                deactivateAction(fd);
              }}
              className="inline"
            >
              <input type="hidden" name="user_id" value={member.userId} />
              <Button
                type="submit"
                variant="destructive"
                size="md"
                disabled={deactivatePending}
              >
                {deactivatePending ? "Deactivating..." : "Deactivate"}
              </Button>
            </form>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
