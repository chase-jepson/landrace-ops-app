# ADR 0003: asyncio.gather always uses `return_exceptions=True` in api/

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson
- Context: Phase 2.1 python review H-1

## Context

Three FastAPI handlers in `api/routers/` (`products.py`, `dispensaries.py`)
fan out parallel asyncpg queries via `asyncio.gather(...)` to enrich a
single response (count + rows + per-resource attribute / cannabinoid /
concentrate joins). The original implementation called `gather` with the
default `return_exceptions=False`, which has two failure modes:

1. **Connection leak** — when one of the gathered coroutines raises, the
   asyncpg connection it acquired from the pool is not released until
   the next garbage-collection cycle. Under load this drains the
   `max_size=10` pool faster than the FastAPI worker can recover.
2. **Inappropriate user-facing 500** — a transient failure on a
   secondary enrichment query (e.g. cannabinoids fetch) propagates as a
   500 even though the primary rows query succeeded. The user could
   have rendered with empty arrays for the missing enrichment.

Phase 2.1 H-1 fixed all four call sites. We now codify the rule.

## Decision

Every `asyncio.gather(...)` call in `api/` MUST pass
`return_exceptions=True` AND inspect the results before consumption.

The per-call-site default policy is:

| Coroutine class      | On exception                                   |
|----------------------|------------------------------------------------|
| Row-fetch (the data) | Re-raise (an empty list would silently mislead) |
| Enrichment join      | Substitute `[]` matching the FLAT-shape default |
| `_count` query       | Substitute `total = None` (data still renders) |

Failures must land in `log.warning(...)` with the call-site name + a
truncated error class so they are observable in Railway logs without
breaking the response.

## Consequences

- New routers that need parallel asyncpg queries inherit this contract.
  A pre-merge grep for `asyncio.gather(` without `return_exceptions=`
  in `api/` catches regressions.
- The FLAT product / dispensary response shape stays stable under
  partial failure — clients consuming `lib/types.ts` shapes do not
  need to handle a "degraded" envelope.
- Connection-pool exhaustion under the partial-failure path is no
  longer possible because the gathered tasks finish even when one
  raises.
- This pattern does NOT extend to `asyncio.gather` outside `api/`
  (the queue worker re-raises after `log.exception` by design). The rule is api-router-tier.
