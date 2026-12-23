"use client";

import {
  useState,
  useMemo,
  useTransition,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from "react";
import { ChevronUp, ChevronDown, Search, X } from "lucide-react";
import type {
  OrgMember,
  OrgInvite,
  OrgRoleWithRequiredCourses,
  OrgStore,
  SeatMath,
  MemberRequiredProgress,
} from "@/lib/operations-academy/org/types";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "@/components/ui/toast";
import { deactivateMemberAction } from "@/lib/operations-academy/org/actions/deactivate-member";
import { reactivateMemberAction } from "@/lib/operations-academy/org/actions/reactivate-member";
import { InviteDialog } from "./invite-dialog";
import { MemberDetailDrawer } from "./member-detail-drawer";
import { CancelInviteDialog } from "./cancel-invite-dialog";

interface OrgContext {
  id: string;
  name: string;
  seatCap: number;
  overdueDays: number;
}

interface MembersTableProps {
  org: OrgContext;
  seats: SeatMath;
  members: OrgMember[];
  invites: OrgInvite[];
  roles: OrgRoleWithRequiredCourses[];
  stores: OrgStore[];
  progress: MemberRequiredProgress[];
}

type MemberRow = { kind: "member"; data: OrgMember; progress: MemberRequiredProgress };
type InviteRow = { kind: "invite"; data: OrgInvite };
type Row = MemberRow | InviteRow;

type SortKey = "name" | "role" | "lastActive" | "status";
type SortDir = "asc" | "desc";

function getDefaultProgress(userId: string): MemberRequiredProgress {
  return {
    userId,
    roleSlug: null,
    totalRequired: 0,
    totalCompleted: 0,
    pctComplete: 0,
    isOverdue: false,
  };
}

function getMemberName(m: OrgMember): string {
  return m.displayName ?? m.email;
}

function compareRows(
  a: Row,
  b: Row,
  key: SortKey,
  dir: SortDir,
  roleNameBySlug: Map<string, string>
): number {
  const sign = dir === "asc" ? 1 : -1;

  if (key === "name") {
    const nameA = a.kind === "member" ? getMemberName(a.data) : a.data.email;
    const nameB = b.kind === "member" ? getMemberName(b.data) : b.data.email;
    return sign * nameA.localeCompare(nameB);
  }

  if (key === "role") {
    const slugA = a.data.roleSlug ?? "";
    const slugB = b.data.roleSlug ?? "";
    const roleA = slugA ? roleNameBySlug.get(slugA) ?? slugA : "";
    const roleB = slugB ? roleNameBySlug.get(slugB) ?? slugB : "";
    return sign * roleA.localeCompare(roleB);
  }

  if (key === "lastActive") {
    const tsA = a.kind === "member" ? (a.data.acceptedInviteAt ?? a.data.joinedAt) : a.data.createdAt;
    const tsB = b.kind === "member" ? (b.data.acceptedInviteAt ?? b.data.joinedAt) : b.data.createdAt;
    return sign * tsA.localeCompare(tsB);
  }

  if (key === "status") {
    const statusA = a.kind === "member" ? a.data.status : "pending";
    const statusB = b.kind === "member" ? b.data.status : "pending";
    return sign * statusA.localeCompare(statusB);
  }

  return 0;
}

export function MembersTable({
  seats,
  members,
  invites,
  roles,
  stores,
  progress,
}: MembersTableProps): ReactElement {
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [cancellingInvite, setCancellingInvite] = useState<OrgInvite | null>(null);
  // Issue #27 (#4): cross-member typeahead. Substring match against name,
  // email, and role - small enough at <100 members that client-side filter
  // beats a DB roundtrip. Always-visible search input rather than a hidden
  // command palette so the affordance is obvious.
  const [query, setQuery] = useState("");

  const progressByUser = useMemo(() => {
    const map = new Map<string, MemberRequiredProgress>();
    for (const p of progress) map.set(p.userId, p);
    return map;
  }, [progress]);

  const roleNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of roles) map.set(r.slug, r.name);
    return map;
  }, [roles]);

  const allRows = useMemo<Row[]>(() => {
    const memberRows: MemberRow[] = members.map((m) => ({
      kind: "member",
      data: m,
      progress: progressByUser.get(m.userId) ?? getDefaultProgress(m.userId),
    }));
    const inviteRows: InviteRow[] = invites
      .filter((inv) => inv.status === "pending")
      .map((inv) => ({ kind: "invite", data: inv }));
    return [...memberRows, ...inviteRows];
  }, [members, invites, progressByUser]);

  const filteredRows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) => {
      if (row.kind === "member") {
        const m = row.data;
        const name = (m.displayName ?? "").toLowerCase();
        const email = (m.email ?? "").toLowerCase();
        const roleName = m.roleSlug
          ? (roleNameBySlug.get(m.roleSlug) ?? m.roleSlug).toLowerCase()
          : "";
        return name.includes(q) || email.includes(q) || roleName.includes(q);
      }
      return (row.data.email ?? "").toLowerCase().includes(q);
    });
  }, [allRows, query, roleNameBySlug]);

  const sortedRows = useMemo<Row[]>(() => {
    return [...filteredRows].sort((a, b) => compareRows(a, b, sortKey, sortDir, roleNameBySlug));
  }, [filteredRows, sortKey, sortDir, roleNameBySlug]);

  const selectedMember = useMemo(() => {
    if (!selectedMemberId) return null;
    return members.find((m) => m.userId === selectedMemberId) ?? null;
  }, [selectedMemberId, members]);

  const selectedProgress = useMemo(() => {
    if (!selectedMemberId) return null;
    return progressByUser.get(selectedMemberId) ?? null;
  }, [selectedMemberId, progressByUser]);

  function handleSort(key: SortKey): void {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function handleMemberClick(userId: string): void {
    setSelectedMemberId(userId);
    setDrawerOpen(true);
  }

  function SortButton({ colKey, label }: { colKey: SortKey; label: string }): ReactElement {
    const isActive = sortKey === colKey;
    return (
      <button
        type="button"
        onClick={() => handleSort(colKey)}
        className="inline-flex items-center gap-1 font-medium text-text-secondary hover:text-text-primary"
      >
        {label}
        {isActive ? (
          sortDir === "asc" ? (
            <ChevronUp className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          )
        ) : null}
      </button>
    );
  }

  const noSeats = seats.available <= 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 sm:min-w-[16rem] sm:max-w-[20rem]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search members"
            aria-label="Search members by name, email, or role"
            className="w-full rounded-[var(--radius-input)] border border-border bg-bg-base py-2 pl-9 pr-9 text-sm text-text-primary placeholder:text-text-muted focus:border-mint focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-glow"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        <span className="ml-auto text-sm text-text-secondary">
          {seats.consumed} / {seats.cap} seats consumed
        </span>
        <div title={noSeats ? "No seats available" : undefined}>
          <Button
            variant="primary"
            size="sm"
            disabled={noSeats}
            onClick={() => setInviteOpen(true)}
          >
            Invite member
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-md border border-border bg-bg-elevated">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-border">
              <th className="w-10 min-w-[2.5rem]" />
              <th className="px-4 py-3 text-left">
                <SortButton colKey="name" label="Team Member" />
              </th>
              <th className="px-4 py-3 text-left">
                <SortButton colKey="role" label="Role" />
              </th>
              <th className="px-4 py-3 text-left">
                <SortButton colKey="status" label="Status" />
              </th>
              <th className="px-4 py-3 text-left">
                <SortButton colKey="lastActive" label="Last Active" />
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-text-muted"
                >
                  {query.trim()
                    ? `No matches for "${query.trim()}".`
                    : "No members found."}
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                if (row.kind === "member") {
                  const m = row.data;
                  const isOverdue = row.progress.isOverdue;
                  return (
                    <tr
                      key={`member-${m.userId}`}
                      onClick={() => handleMemberClick(m.userId)}
                      className="cursor-pointer border-b border-border last:border-0 hover:bg-surface-1"
                      data-testid="member-row"
                      data-member-id={m.userId}
                    >
                      <td className="w-10 min-w-[2.5rem] px-1 py-2">
                        <MemberKebab
                          member={m}
                          onEdit={() => handleMemberClick(m.userId)}
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-text-primary">
                        {getMemberName(m)}
                        {isOverdue ? (
                          <span className="ml-2 inline-flex items-center rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                            Overdue
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {m.roleSlug ? (
                          roleNameBySlug.get(m.roleSlug) ?? m.roleSlug
                        ) : (
                          <span className="text-text-muted">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            m.status === "active"
                              ? "inline-flex items-center rounded-full bg-mint-soft/40 px-2 py-0.5 text-[10px] font-semibold text-mint"
                              : "inline-flex items-center rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-muted"
                          }
                        >
                          {m.status === "active" ? "Active" : "Deactivated"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {m.acceptedInviteAt
                          ? new Date(m.acceptedInviteAt).toLocaleDateString()
                          : "-"}
                      </td>
                    </tr>
                  );
                }

                // Invite row
                const inv = row.data;
                return (
                  <tr
                    key={`invite-${inv.id}`}
                    className="border-b border-border last:border-0"
                    data-testid="invite-row"
                  >
                    <td className="w-10 min-w-[2.5rem] px-1 py-2">
                      <InviteKebab
                        onCancel={() => setCancellingInvite(inv)}
                      />
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{inv.email}</td>
                    <td className="px-4 py-3 text-text-secondary">
                      {inv.roleSlug ? (
                        roleNameBySlug.get(inv.roleSlug) ?? inv.roleSlug
                      ) : (
                        <span className="text-text-muted">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold text-orange-400">
                        Pending
                      </span>
                    </td>
                    <td className="px-4 py-3 text-text-muted">-</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Dialogs */}
      <InviteDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        seats={seats}
        roles={roles}
        stores={stores}
      />

      {cancellingInvite ? (
        <CancelInviteDialog
          open={true}
          onClose={() => setCancellingInvite(null)}
          invite={cancellingInvite}
        />
      ) : null}

      {selectedMember ? (
        <MemberDetailDrawer
          open={drawerOpen}
          onClose={() => {
            setDrawerOpen(false);
            setSelectedMemberId(null);
          }}
          member={selectedMember}
          progress={selectedProgress}
          roles={roles}
          stores={stores}
        />
      ) : null}
    </div>
  );
}

interface MemberKebabProps {
  member: OrgMember;
  onEdit: () => void;
}

function MemberKebab({ member, onEdit }: MemberKebabProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const isDeactivated = member.status === "deactivated";

  function stop(e: ReactMouseEvent): void {
    e.stopPropagation();
  }

  function handleEdit(): void {
    setOpen(false);
    onEdit();
  }

  function handleToggleActive(): void {
    setOpen(false);
    if (!isDeactivated) {
      const ok = window.confirm(
        `Deactivate ${getMemberName(member)}? They will lose access to this organization but their training progress will be preserved.`
      );
      if (!ok) return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.append("user_id", member.userId);
      const action = isDeactivated ? reactivateMemberAction : deactivateMemberAction;
      const result = await action(undefined, fd);
      if (!result?.ok) {
        toast.error(result?.error ?? "Action failed. Try again.");
      }
    });
  }

  return (
    <div onClick={stop}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${getMemberName(member)}`}
            disabled={pending}
            className="flex h-7 w-7 items-center justify-center rounded text-text-muted hover:bg-surface-1 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-mint-glow disabled:opacity-50"
          >
            <KebabIcon />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-40 p-1">
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={handleEdit}
              className="flex w-full items-center px-3 py-1.5 text-left text-sm text-text-primary rounded hover:bg-surface-1"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={handleToggleActive}
              className={
                isDeactivated
                  ? "flex w-full items-center px-3 py-1.5 text-left text-sm text-text-primary rounded hover:bg-surface-1"
                  : "flex w-full items-center px-3 py-1.5 text-left text-sm text-destructive rounded hover:bg-destructive/10"
              }
            >
              {isDeactivated ? "Reactivate" : "Deactivate"}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

interface InviteKebabProps {
  onCancel: () => void;
}

function InviteKebab({ onCancel }: InviteKebabProps): ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Invite actions"
          className="flex h-7 w-7 items-center justify-center rounded text-text-muted hover:bg-surface-1 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-mint-glow"
        >
          <KebabIcon />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-40 p-1">
        <button
          type="button"
          onClick={() => { setOpen(false); onCancel(); }}
          className="flex w-full items-center px-3 py-1.5 text-left text-sm text-destructive rounded hover:bg-destructive/10"
        >
          Cancel invite
        </button>
      </PopoverContent>
    </Popover>
  );
}

function KebabIcon(): ReactElement {
  return (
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
  );
}
