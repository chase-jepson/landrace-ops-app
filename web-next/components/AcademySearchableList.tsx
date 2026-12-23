"use client";

import { useMemo, useState, type ReactElement } from "react";
import { Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import NextLink from "next/link";
import { AcademySection, type AcademyArticle } from "@/components/AcademySection";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
} from "@/components/ui/drawer";
import { FilterPill } from "@/components/ui/filter-pill";
import { countAcademyFilters } from "@/lib/filter-utils";

interface AcademySectionData {
  title: string;
  articles: AcademyArticle[];
}

interface AcademySearchableListProps {
  sections: AcademySectionData[];
}

export function AcademySearchableList({ sections }: AcademySearchableListProps): ReactElement {
  const [query, setQuery] = useState("");
  const trimmed = query.trim().toLowerCase();
  const isSearching = trimmed.length >= 2;
  const activeCount = countAcademyFilters(query);

  // Flatten + dedupe by slug (an article can appear in multiple sections
  // in principle; dedup avoids duplicate search hits).
  const flatArticles = useMemo(() => {
    const seen = new Set<string>();
    const out: AcademyArticle[] = [];
    for (const section of sections) {
      for (const a of section.articles) {
        if (seen.has(a.slug)) continue;
        seen.add(a.slug);
        out.push(a);
      }
    }
    return out;
  }, [sections]);

  const results = useMemo(() => {
    if (!isSearching) return [];
    return flatArticles.filter((a) => {
      const hay = `${a.title} ${a.description}`.toLowerCase();
      return hay.includes(trimmed);
    });
  }, [flatArticles, isSearching, trimmed]);

  return (
    <div className="flex flex-col gap-6">
      {/* Desktop: inline search input (byte-identical to today). */}
      <div className="relative hidden md:block">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          role="searchbox"
          aria-label="Search Operations Academy"
          placeholder="Search articles by title or keyword…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        />
      </div>

      {/* Mobile: Filters trigger → bottom sheet with the same input.
          D-10 mandates the sheet pattern on this surface for consistency
          with /curated-catalog and /market-scan. Query state shared, so
          typing in the sheet live-filters the grid below. */}
      <div className="md:hidden">
        <Drawer>
          <DrawerTrigger asChild>
            <FilterPill
              label="Filters"
              count={activeCount > 0 ? activeCount : undefined}
              aria-label={
                activeCount > 0
                  ? `Open filters, ${activeCount} active`
                  : "Open filters"
              }
              className="!h-11"
            />
          </DrawerTrigger>
          <DrawerContent side="bottom">
            <DrawerHeader>
              <DrawerTitle>Filters</DrawerTitle>
            </DrawerHeader>
            <DrawerBody>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  role="searchbox"
                  aria-label="Search Operations Academy"
                  placeholder="Search articles by title or keyword…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                />
              </div>
            </DrawerBody>
          </DrawerContent>
        </Drawer>
      </div>

      {isSearching ? (
        <SearchResults query={query} results={results} />
      ) : (
        <div className="flex flex-col gap-10">
          {sections.map((s) => (
            <AcademySection key={s.title} title={s.title} articles={s.articles} />
          ))}
        </div>
      )}
    </div>
  );
}

function SearchResults({ query, results }: { query: string; results: AcademyArticle[] }): ReactElement {
  if (results.length === 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-8 text-center">
        <p className="text-sm text-text-secondary">
          No articles match <span className="font-mono text-text-primary">{query.trim()}</span>.
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-text-primary">
          {results.length} {results.length === 1 ? "result" : "results"}
        </h2>
      </div>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {results.map((a) => (
          <li key={a.slug}>
            <NextLink
              href={`/operations-academy/reference-library/${a.slug}`}
              className="group block rounded-[var(--radius-card)] outline-none focus:outline-none focus-visible:outline-none"
            >
              <Card
                variant="hover"
                className="flex h-full min-h-[140px] flex-col gap-2 p-5 ring-inset ring-mint-glow group-focus-visible:ring-2"
              >
                <h3 className="text-sm font-semibold leading-snug text-text-primary group-hover:text-mint">
                  {a.title}
                </h3>
                {a.description ? (
                  <p className="line-clamp-4 text-xs leading-relaxed text-text-secondary">
                    {a.description}
                  </p>
                ) : null}
              </Card>
            </NextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
