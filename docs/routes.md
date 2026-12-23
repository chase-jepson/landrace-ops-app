# Route Canonical List

**Last updated:** 2026-06-16 (gated Landrace Trivia behind the trivia_enabled feature flag)

This file is the source of truth for all application routes.

## Rule for adding to this list

Any new top-level route or subtree shipped to production must be reflected here in the same PR that introduces it. Update the "last updated" date when the list changes. Also add the route to `NAV_ITEMS` in `web-next/components/sidebar-nav.tsx` to get topbar title auto-labeling.

## Public marketing / product surfaces

- `/curated-catalog`
- `/market-scan`
- `/market-scan/my-reports`
- `/market-scan/processing/[id]`
- `/market-scan/report/[id]`
- `/operations-academy`
- `/operations-academy/[courseSlug]`
- `/operations-academy/[courseSlug]/[lessonSlug]`
- `/operations-academy/[courseSlug]/[lessonSlug]/section-quiz` (renamed from `/mastery-check` in #351; old path 301-redirects via next.config)
- `/operations-academy/[courseSlug]/workbook` (issue #52, role-buyer pilot)
- `/operations-academy/onboarding`
- `/operations-academy/reference-library`
- `/operations-academy/reference-library/[slug]`
- `/about` (issue #348)
- `/contact` (issue #348; mailto-based)
- `/privacy`
- `/terms`
- `/cert/[id]`

## Authenticated user surfaces

- `/profile`
- `/styleguide`

## Landrace Trivia

Gated by the `trivia_enabled` feature flag (#349): hidden from the sidebar and 404'd for non-admins while off. Admins always have full access. `/trivia/play/[code]` is exempt from the gate so invited players can join a host's game.

- `/trivia` (landing page with host + join CTAs; gated by `trivia_enabled`)
- `/trivia/host/new` (host: create a Landrace Trivia room; gated by `trivia_enabled`)
- `/trivia/host/[code]` (host big-screen view for a Landrace Trivia room; gated by `trivia_enabled`)
- `/trivia/play/[code]` (player phone view; public - exempt from the `trivia_enabled` gate so players can join)

## Org-admin surfaces (Operations Academy management)

- `/operations-academy/manage`
- `/operations-academy/manage/org-settings`
- `/operations-academy/manage/required-training`
- `/operations-academy/manage/team-members`
- `/operations-academy/manage/team-progress`

## Auth flows

- `/signin`
- `/signup`
- `/verify`
- `/forgot-password`
- `/auth/accept-invite`
- `/auth/callback`
- `/auth/reset-password`

## Super-admin surfaces (`/admin/*`)

- `/admin`
- `/admin/alerts`
- `/admin/alerts/[id]`
- `/admin/audit`
- `/admin/feature-flags`
- `/admin/orgs`
- `/admin/platform`
- `/admin/reports`
- `/admin/reports/[id]`
- `/admin/revenue`
- `/admin/runs`
- `/admin/system`
- `/admin/tools/compare`
- `/admin/tools/training`
- `/admin/tools/website`
- `/admin/users`
- `/admin/users/[id]`

## Do not re-add

The following routes were renamed or deleted in Plan 29-14 and must not be re-added:

- `/catalog` — renamed to `/curated-catalog`
- `/dispensaries` — merged into `/market-scan`
- `/knowledge` — renamed to `/operations-academy/reference-library`
- `/sales-tools` — deleted
- `/pricing` — deleted 2026-06-17 along with its footer link and middleware gate. The product is free; the site no longer mentions pricing anywhere user-facing. Do not re-add a pricing page or the `pricing_enabled` flag gate. (Backend payment plumbing in `lib/pricing/server.ts` and `api/services/payments/pricing.py` is a separate concern and untouched by this removal.)
