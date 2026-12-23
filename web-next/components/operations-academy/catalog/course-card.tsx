import Link from "next/link";
import type { ReactElement } from "react";
import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import type { CourseWithStats } from "@/lib/training/types";

interface CourseCardProps {
  course: CourseWithStats;
  variant?: "default" | "feature" | "compact";
  recommended?: boolean;
}

const ROLE_LABELS: Record<string, string> = {
  budtender: "Budtender",
  "compliance-manager": "Compliance",
  "store-manager-gm": "Store GM",
  "front-of-house": "Front of House",
  "back-of-house": "Back of House",
  buyer: "Buyer",
  manager: "Manager",
  "operations-leader": "Operations Leader"
};

function formatHours(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 10) return `${hours.toFixed(1)} hrs`;
  return `${Math.round(hours)} hrs`;
}

function courseSubtitle(course: CourseWithStats): string {
  if (course.type === "core") return "Foundation • Required prerequisite";
  if (course.type === "role" && course.roleSlug) {
    return `Role track • Built for ${ROLE_LABELS[course.roleSlug] ?? course.roleSlug}`;
  }
  return "Elective • Deep specialty module";
}

export function CourseCard({ course, variant = "default", recommended = false }: CourseCardProps): ReactElement {
  const href = `/operations-academy/${course.slug}`;
  const isFeature = variant === "feature";
  const isCompact = variant === "compact";

  return (
    <Link
      href={href}
      className={cn(
        "group relative block overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated transition",
        "hover:border-border-active hover:shadow-[var(--shadow-hover)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
      )}
    >
      {recommended && (
        <span
          className="absolute right-4 top-4 z-10 inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-mint/40 bg-mint-dim px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-mint"
        >
          Recommended for you
        </span>
      )}

      {/* Top accent, uses theme mint with low opacity for premium glow */}
      <div
        aria-hidden
        className={cn(
          "h-1 w-full",
          course.type === "core"
            ? "bg-gradient-to-r from-mint via-mint/60 to-transparent"
            : course.type === "role"
              ? "bg-gradient-to-r from-mint/70 via-mint/30 to-transparent"
              : "bg-gradient-to-r from-mint/40 via-mint/10 to-transparent"
        )}
      />

      <div className={cn("flex flex-col gap-4", isFeature ? "p-7" : isCompact ? "p-5" : "p-6")}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
              {courseSubtitle(course)}
            </p>
            <h3
              className={cn(
                "font-semibold leading-tight text-text-primary",
                isFeature ? "text-2xl" : "text-lg"
              )}
            >
              {course.title}
            </h3>
          </div>
          <ArrowUpRight
            className="mt-1 h-5 w-5 shrink-0 text-text-muted transition group-hover:text-mint group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            aria-hidden
          />
        </div>

        {!isCompact && (
          <p className="text-sm leading-relaxed text-text-secondary">
            {course.description}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Badge variant="default">{course.lessonCount} lessons</Badge>
          <Badge variant="default">{formatHours(course.totalMinutes)}</Badge>
          <Badge variant="default">{course.totalQuestions} section quizzes</Badge>
        </div>
      </div>
    </Link>
  );
}
