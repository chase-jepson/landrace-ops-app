"use client";

import { LogOut, UserRound } from "lucide-react";
import NextLink from "next/link";
import type { ReactElement } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { signOutAction } from "@/app/profile/actions";

export function UserMenu(): ReactElement {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Open user menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-bg-elevated text-text-secondary transition hover:border-border-active hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          <UserRound className="h-4 w-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-48 p-1"
        aria-label="User menu"
      >
        <NextLink
          href="/profile"
          className="flex items-center gap-2 rounded-[var(--radius-input)] px-3 py-2 text-sm text-text-primary hover:bg-surface-1 focus-visible:bg-surface-1 focus-visible:outline-none"
        >
          <UserRound className="h-4 w-4" aria-hidden="true" />
          View profile
        </NextLink>
        <form action={signOutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-2 rounded-[var(--radius-input)] px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-1 focus-visible:bg-surface-1 focus-visible:outline-none"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
