"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";

type Row = {
  team_id: string;
  name: string;
  avatar: string;
  score: number;
  topic: string;
  source_course: string;
  correct: number;
  total: number;
};

const COURSE_LABELS: Record<string, string> = {
  "core-cannabis": "Core Cannabis",
  "elective-product-expertise": "Product Expertise",
  "elective-compliance-mastery": "Compliance Mastery",
  "elective-advanced-retail": "Retail Strategy",
  "elective-financial-acumen": "Financial Acumen",
  "elective-discount-optimization": "Discounts and Promotions",
  "elective-loyalty-programs": "Loyalty Programs",
  "elective-retail-data": "Operational Analytics",
  "role-manager": "Manager",
  "role-operations-leader": "Operations Leader",
  "role-buyer": "Buyer",
  "role-back-of-house": "Back of House",
  "role-front-of-house": "Front of House",
};

type Props = { game: string; breakdown: Row[] };

export function WrapUp({ game: _game, breakdown }: Props) {
  const teams = new Map<string, { name: string; avatar: string; score: number; topics: Row[] }>();
  for (const row of breakdown) {
    if (!teams.has(row.team_id)) {
      teams.set(row.team_id, { name: row.name, avatar: row.avatar, score: row.score, topics: [] });
    }
    teams.get(row.team_id)!.topics.push(row);
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="text-center">
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-text-secondary">
          Wrap-up
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-text-primary sm:text-4xl">
          Final standings
        </h1>
      </header>

      <div className="flex flex-col gap-4">
        {[...teams.entries()].map(([id, team]) => {
          const weak = team.topics.filter((t) => t.correct / t.total < 0.5);
          const courses = new Set(weak.map((t) => t.source_course));
          return (
            <Card key={id} className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="text-4xl" aria-hidden="true">
                    {team.avatar}
                  </span>
                  <h2 className="text-xl font-semibold text-text-primary">
                    {team.name}
                  </h2>
                </div>
                <span className="font-mono text-4xl font-bold text-mint sm:text-5xl">
                  {team.score}
                </span>
              </div>

              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {team.topics.map((t) => {
                  const ratio = t.total > 0 ? t.correct / t.total : 0;
                  const weakRow = ratio < 0.5;
                  return (
                    <li
                      key={t.topic}
                      className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border bg-bg-base px-3 py-2 text-sm"
                    >
                      <span className="text-text-secondary">
                        {t.topic.replaceAll("_", " ")}
                      </span>
                      <span
                        className={`font-mono ${
                          weakRow ? "text-destructive" : "text-text-primary"
                        }`}
                      >
                        {t.correct}/{t.total}
                      </span>
                    </li>
                  );
                })}
              </ul>

              {courses.size > 0 ? (
                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                    Courses to brush up on
                  </p>
                  <ul className="flex flex-wrap gap-2">
                    {[...courses].map((slug) => (
                      <li key={slug}>
                        <Link
                          href={`/operations-academy/${slug}`}
                          className="inline-flex items-center rounded-[var(--radius-pill)] border border-mint-glow bg-mint-soft px-3 py-1 text-xs font-medium text-mint transition hover:bg-mint-dim"
                        >
                          {COURSE_LABELS[slug] ?? slug}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
