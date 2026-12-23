// Phase 33-14 Task 4 — coverage for the global sidebar admin entry.
//
// Two layers under test:
//   1. getVisibleNavHrefs() — server-side role + flag gate. Verifies that
//      admin users get /admin in the list and non-admin / anonymous viewers
//      never do, regardless of feature-flag state.
//   2. SidebarNav — renders the Admin link only when /admin is in
//      visibleHrefs and highlights it as active when pathname starts with
//      /admin (so /admin/feature-flags still marks the parent entry active).
//   3. Org-admin gating — "Manage Org" link only when the manage hrefs are
//      included in visibleHrefs (populated by getVisibleNavHrefs when the
//      user has an organization_admins row).

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// vi.mock factories run BEFORE module-level statements, so any references
// inside them must come from vi.hoisted(). This pattern lets the factory
// close over mutable mock state that individual tests can reset.
const hoisted = vi.hoisted(() => {
  return {
    mockState: {
      user: null as { id: string } | null,
      profile: null as { role: string } | null,
      // null = no org admin row; { org_id } = is an org admin
      orgAdminRow: null as { org_id: string } | null,
    },
    mockIsFeatureEnabled: vi.fn<(key: string) => Promise<boolean>>(async () => true),
    mockPathname: vi.fn<() => string>(() => "/operations-academy"),
  };
});

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: hoisted.mockState.user } })),
    },
    // user_profiles is read via the user-bound client.
    from: vi.fn((_table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: hoisted.mockState.profile })),
        })),
      })),
    })),
  })),
}));

vi.mock("@/lib/supabase-service-role", () => ({
  // organization_admins is read via the service-role client because the
  // user-bound RLS policy requires a co-existing organization_members row.
  createServiceRoleClient: vi.fn(() => ({
    from: vi.fn((_table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: hoisted.mockState.orgAdminRow })),
        })),
      })),
    })),
  })),
}));

vi.mock("@/lib/feature-flags", () => ({
  isFeatureEnabled: hoisted.mockIsFeatureEnabled,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => hoisted.mockPathname(),
}));

// ui/link wraps next/link; render plain anchors so the test can inspect
// href + aria-current without pulling the full Link toolchain.
vi.mock("@/components/ui/link", () => ({
  Link: ({
    href,
    children,
    className,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    [k: string]: unknown;
  }) => (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  ),
}));

import { getVisibleNavHrefs } from "./sidebar-nav-server";
import { SidebarNav } from "./sidebar-nav";

describe("getVisibleNavHrefs — admin entry visibility", () => {
  beforeEach(() => {
    hoisted.mockState.user = null;
    hoisted.mockState.profile = null;
    hoisted.mockState.orgAdminRow = null;
    hoisted.mockIsFeatureEnabled.mockReset();
    hoisted.mockIsFeatureEnabled.mockResolvedValue(true);
  });

  it("includes /admin for admin users", async () => {
    hoisted.mockState.user = { id: "u-admin" };
    hoisted.mockState.profile = { role: "admin" };

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).toContain("/admin");
  });

  it("excludes /admin for non-admin users with all flags on", async () => {
    hoisted.mockState.user = { id: "u-member" };
    hoisted.mockState.profile = { role: "member" };

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/admin");
    // Non-admin should still see the public surfaces when flags are on.
    expect(hrefs).toContain("/operations-academy");
    expect(hrefs).toContain("/market-scan");
    expect(hrefs).toContain("/curated-catalog");
  });

  it("excludes /admin for non-admin users with all flags OFF", async () => {
    hoisted.mockState.user = { id: "u-member" };
    hoisted.mockState.profile = { role: "member" };
    hoisted.mockIsFeatureEnabled.mockResolvedValue(false);

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/admin");
    expect(hrefs).not.toContain("/market-scan");
    expect(hrefs).not.toContain("/curated-catalog");
    // Operations Academy is always visible to authenticated non-admins.
    expect(hrefs).toContain("/operations-academy");
  });

  it("excludes /admin for anonymous viewers", async () => {
    hoisted.mockState.user = null;
    hoisted.mockState.profile = null;

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/admin");
  });

  it("preserves 30.1 flag-aware filtering for non-admins", async () => {
    hoisted.mockState.user = { id: "u-member" };
    hoisted.mockState.profile = { role: "member" };
    // market_scan_enabled=false, curated_catalog_enabled=true, trivia_enabled=false
    hoisted.mockIsFeatureEnabled.mockImplementation(async (key: string) =>
      key === "curated_catalog_enabled"
    );

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/market-scan");
    expect(hrefs).toContain("/curated-catalog");
    expect(hrefs).not.toContain("/admin");
  });

  it("hides /trivia for non-admins when trivia_enabled is off", async () => {
    hoisted.mockState.user = { id: "u-member" };
    hoisted.mockState.profile = { role: "member" };
    // all product flags on EXCEPT trivia
    hoisted.mockIsFeatureEnabled.mockImplementation(async (key: string) =>
      key !== "trivia_enabled"
    );

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/trivia");
    expect(hrefs).toContain("/operations-academy");
  });

  it("shows /trivia for non-admins when trivia_enabled is on", async () => {
    hoisted.mockState.user = { id: "u-member" };
    hoisted.mockState.profile = { role: "member" };
    hoisted.mockIsFeatureEnabled.mockResolvedValue(true);

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).toContain("/trivia");
  });

  it("always shows /trivia for admins regardless of trivia_enabled", async () => {
    hoisted.mockState.user = { id: "u-admin" };
    hoisted.mockState.profile = { role: "admin" };
    hoisted.mockIsFeatureEnabled.mockResolvedValue(false);

    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).toContain("/trivia");
  });
});

describe("getVisibleNavHrefs — org-admin manage hrefs gating", () => {
  beforeEach(() => {
    hoisted.mockState.user = { id: "u-org-admin" };
    hoisted.mockState.profile = { role: "member" };
    hoisted.mockState.orgAdminRow = null;
    hoisted.mockIsFeatureEnabled.mockReset();
    hoisted.mockIsFeatureEnabled.mockResolvedValue(true);
  });

  it("includes all four manage hrefs when user has an organization_admins row", async () => {
    hoisted.mockState.orgAdminRow = { org_id: "o-1" };
    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).toContain("/operations-academy/manage/team-members");
    expect(hrefs).toContain("/operations-academy/manage/required-training");
    expect(hrefs).toContain("/operations-academy/manage/team-progress");
    expect(hrefs).toContain("/operations-academy/manage/org-settings");
  });

  it("excludes all manage hrefs when user has no organization_admins row", async () => {
    hoisted.mockState.orgAdminRow = null;
    const hrefs = await getVisibleNavHrefs();
    expect(hrefs).not.toContain("/operations-academy/manage/team-members");
    expect(hrefs).not.toContain("/operations-academy/manage/required-training");
    expect(hrefs).not.toContain("/operations-academy/manage/team-progress");
    expect(hrefs).not.toContain("/operations-academy/manage/org-settings");
  });
});

describe("SidebarNav — manage children conditional rendering", () => {
  beforeEach(() => {
    hoisted.mockPathname.mockReturnValue("/operations-academy");
  });

  it("renders all four manage children when manage hrefs are in visibleHrefs", () => {
    render(
      <SidebarNav
        visibleHrefs={[
          "/operations-academy",
          "/operations-academy/manage/team-members",
          "/operations-academy/manage/required-training",
          "/operations-academy/manage/team-progress",
          "/operations-academy/manage/org-settings",
        ]}
      />,
    );
    expect(screen.getByText("Team Members")).toBeDefined();
    expect(screen.getByText("Required Training")).toBeDefined();
    expect(screen.getByText("Team Progress")).toBeDefined();
    expect(screen.getByText("Org Settings")).toBeDefined();
  });

  it("does NOT render any manage children when manage hrefs are absent", () => {
    render(<SidebarNav visibleHrefs={["/operations-academy"]} />);
    expect(screen.queryByText("Team Members")).toBeNull();
    expect(screen.queryByText("Required Training")).toBeNull();
    expect(screen.queryByText("Reports")).toBeNull();
    expect(screen.queryByText("Org Settings")).toBeNull();
  });
});

describe("SidebarNav — /admin active state", () => {
  beforeEach(() => {
    hoisted.mockPathname.mockReturnValue("/operations-academy");
  });

  // Phase 33.x option-A: Admin is now a parent group with nested children
  // (Overview/Tools/Users/...). It renders as an expandable <button>, not
  // a single <a>. The Overview child is the link to /admin itself.

  it("renders the Admin section when /admin is in visibleHrefs", () => {
    hoisted.mockPathname.mockReturnValue("/operations-academy");
    render(<SidebarNav visibleHrefs={["/operations-academy", "/admin"]} />);
    const adminButton = screen.getByRole("button", { name: /admin/i });
    expect(adminButton.getAttribute("aria-expanded")).toBeDefined();
  });

  it("does NOT render Admin section when /admin is not in visibleHrefs", () => {
    hoisted.mockPathname.mockReturnValue("/operations-academy");
    render(<SidebarNav visibleHrefs={["/operations-academy"]} />);
    expect(screen.queryByRole("button", { name: /admin/i })).toBeNull();
  });

  it("auto-expands Admin section when pathname is exactly /admin", () => {
    hoisted.mockPathname.mockReturnValue("/admin");
    // visibleHrefs needs to include /admin AND its children for them to render.
    render(
      <SidebarNav
        visibleHrefs={[
          "/operations-academy",
          "/admin",
          "/admin/users",
          "/admin/feature-flags",
        ]}
      />,
    );
    const adminButton = screen.getByRole("button", { name: /admin/i });
    expect(adminButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("auto-expands Admin section when pathname is a child of /admin", () => {
    hoisted.mockPathname.mockReturnValue("/admin/feature-flags");
    render(
      <SidebarNav
        visibleHrefs={[
          "/operations-academy",
          "/admin",
          "/admin/users",
          "/admin/feature-flags",
        ]}
      />,
    );
    const adminButton = screen.getByRole("button", { name: /admin/i });
    expect(adminButton.getAttribute("aria-expanded")).toBe("true");
  });
});
