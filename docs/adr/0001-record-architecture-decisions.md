# ADR 0001: Record architecture decisions

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson

## Context

Landrace Ops has accumulated meaningful architecture decisions across phases (the Phase 28 Cloudflare/Railway/Supabase stack lock, the Phase 29-14 route canonical list, the Option D denormalized-sort-key pattern, the four-theme design system). These currently live in scattered working notes.

Future contributors (including AI coding agents) need a durable, in-tree record of *why* the system looks the way it does, not just *what* it does.

## Decision

We will record each significant architecture decision as a Markdown file in `docs/adr/` using the format defined in this ADR.

- Filename: `NNNN-kebab-title.md`, four-digit zero-padded sequence.
- Frontmatter (as a leading bullet list): `Status`, `Date` (ISO), `Deciders`.
- Body sections: `Context`, `Decision`, `Consequences`.
- Status values: `Proposed`, `Accepted`, `Deprecated`, `Superseded by ADR-NNNN`.
- ADRs are append-only. To change a decision, write a new ADR that supersedes the old one and update the old one's status.

The first ADR (this one) establishes the practice itself.

## Consequences

- New decisions about stack, data model, routing, or platform boundaries should be captured here before or shortly after they ship.
- AI agents reading the repo gain a stable place to look up rationale, reducing the chance they re-litigate or silently violate prior decisions.
