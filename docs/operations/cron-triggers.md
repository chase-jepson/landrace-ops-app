# Cron Triggers

External recurring tasks that fire procrastinate jobs in the API.

Procrastinate (3.x) deliberately omits cron-style scheduling — it is
issue-and-defer only. We trigger nightly tasks by having an external
cron service POST to a small set of authenticated `/api/internal/*`
endpoints. Each endpoint defers a procrastinate task; a procrastinate
worker (queue=`maintenance`) consumes the deferred job.

## Auth model

Every internal endpoint requires the header `X-Internal-Secret` whose
value matches the `INTERNAL_CRON_SECRET` env var on the API service.

- The env var is **required**. The endpoints refuse to operate without
  it (return 500 with `code=internal_cron_secret_unset`). There is no
  fail-open default.
- Mismatched or missing header returns 401 with
  `code=invalid_internal_secret`.

Generate a secret once:

```bash
openssl rand -hex 32
```

Then set it on Railway (`INTERNAL_CRON_SECRET=<value>`) and store the
same value in your cron service's request configuration.

## Cron host

This repository does not ship a scheduler. Use any service that can send a
daily POST with a custom header, such as a GitHub Actions schedule or a
Railway cron service. The warm task is idempotent (it writes the same R2
object key each time), so a missed run only means that the next one picks up
the work.

## Endpoint registry

### POST /api/internal/warm-geojson

Runs `warm_geojson_cache_inline` in a FastAPI BackgroundTask. The endpoint
acks immediately with 202; the actual SQL + R2 upload (~1-2s) happens
after the response is sent.

| Field | Value |
|---|---|
| Schedule | Daily at 04:00 UTC |
| URL (prod) | `https://<your API host>/api/internal/warm-geojson` |
| Method | `POST` |
| Required header | `X-Internal-Secret: <INTERNAL_CRON_SECRET>` |
| Body | (empty) |
| Success | `202 Accepted` with `{ "accepted": true, "mode": "inline_background" }` |
| Failure (auth) | `401 Unauthorized` |
| Failure (config) | `500 Internal Server Error` if env var unset |

The background task:
1. Builds the unfiltered geojson FeatureCollection from Postgres.
2. Primes the in-process cache (`_geojson_cache`).
3. Uploads the gzipped payload to R2 under
   `dispensaries/geojson/all.json.gz`.
4. The `/api/dispensaries/geojson` endpoint reads from R2 first on cache
   miss, falling back to the in-process build path.

R2 upload is gated on `GEOJSON_R2_ENABLED=1` (default `1`). Setting it
to `0` preserves the prior behavior (in-process cache only).

Note: the same body is also wrapped by a procrastinate task
(`warm_geojson_cache`) in `api/services/queue/tasks.py`. If a
procrastinate worker process is provisioned later, queue-driven
scheduling can swap in without changing the cron host or this endpoint.

## Adding a new internal cron endpoint

1. Add the route under `api/routers/internal.py`.
2. Call `_verify_secret(x_internal_secret)` at the top of the handler.
3. Defer the task via `procrastinate_app.configure_task(name=...)`.
4. Return `202 Accepted` with the job id.
5. Add tests under `api/tests/test_internal.py` covering: missing
   secret → 401, wrong secret → 401, env unset → 500, happy path → 202.
6. Document the endpoint here with schedule + URL.
