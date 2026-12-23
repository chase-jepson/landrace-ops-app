"use client";

import { useState, type ReactElement } from "react";
import { cn } from "@/lib/cn";
import type { HomepageCourse, HomepageCourseGroup } from "@/lib/homepage/courses";

interface CourseGridProps {
  groups: HomepageCourseGroup[];
}

// Flatten for a stable "first course" default (the detail panel always shows
// something, even before any hover/focus).
function firstCourse(groups: HomepageCourseGroup[]): HomepageCourse | null {
  for (const g of groups) {
    if (g.courses.length > 0) return g.courses[0];
  }
  return null;
}

/**
 * #355: the interactive course grid that fills the Operations Academy act's
 * media slot. A scrollable, grouped list of every course (left) paired with a
 * detail panel (right) that reveals the hovered/focused course's description.
 * Coming-soon courses are badged and not interactive beyond the reveal.
 *
 * Interaction model: hover (desktop) and focus (keyboard) both set the active
 * course; on touch, tapping a row focuses it and shows the description. Pure
 * presentation - no links yet (#355 leaves click-through to a follow-up).
 */
export function CourseGrid({ groups }: CourseGridProps): ReactElement {
  const [active, setActive] = useState<HomepageCourse | null>(firstCourse(groups));

  return (
    // Desktop: list + side detail panel (row). Mobile: list on top, the active
    // course's description below it (column) - the side panel is hidden on
    // narrow screens, so without this mobile users saw no description (#mobile).
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-bg-elevated text-left md:flex-row">
      {/* Course list (scrollable). On mobile it shares height with the
          description block below, so cap it; on md+ it fills the row.
          overscroll-contain + touch-pan-y keep this inner scroll from chaining
          into the page (the homepage is a scroll-driven scrollytelling act, so
          a chained scroll advances the animation instead of scrolling the
          list - matches the dropdown pattern in components/ui/*-multi-select). */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y p-4 md:p-5">
        {groups.map((group) => (
          <div key={group.group} className="mb-4 last:mb-0">
            <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {group.courses.map((course) => {
                const isActive = active?.slug === course.slug;
                return (
                  <li key={course.slug}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(course)}
                      onFocus={() => setActive(course)}
                      onClick={() => setActive(course)}
                      aria-pressed={isActive}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-[var(--radius-pill)] px-3 py-1.5 text-left transition",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
                        isActive
                          ? "bg-mint-dim text-text-primary"
                          : "text-text-secondary hover:bg-mint-dim/50 hover:text-text-primary"
                      )}
                    >
                      <span className="truncate text-sm font-medium">{course.title}</span>
                      {!course.isLive && (
                        <span className="shrink-0 rounded-[var(--radius-pill)] border border-mint/40 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-mint">
                          Soon
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {/* Mobile-only: active course's description below the list (the side
          panel is md-only). Fixed-ish height so the box doesn't jump as
          descriptions vary in length. */}
      {active ? (
        <div className="shrink-0 border-t border-border bg-bg-base/40 p-4 md:hidden">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold leading-tight text-text-primary">
              {active.title}
            </h3>
            {!active.isLive && (
              <span className="shrink-0 rounded-[var(--radius-pill)] border border-mint/40 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-mint">
                Soon
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
            {active.description}
          </p>
        </div>
      ) : null}

      {/* Detail panel - hidden on the narrowest screens; the list itself stays
          usable and the active row is highlighted. */}
      <div className="hidden w-[44%] shrink-0 flex-col justify-center border-l border-border bg-bg-base/40 p-5 md:flex lg:p-6">
        {active ? (
          <div className="flex flex-col gap-3">
            {!active.isLive && (
              <span className="self-start rounded-[var(--radius-pill)] border border-mint/40 bg-mint-dim px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-mint">
                Coming soon
              </span>
            )}
            <h3 className="text-lg font-semibold leading-tight text-text-primary lg:text-xl">
              {active.title}
            </h3>
            <p className="text-sm leading-relaxed text-text-secondary">
              {active.description}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
