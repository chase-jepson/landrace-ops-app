# Security Policy

## Reporting a vulnerability

If you discover a security issue in Landrace Ops (the web app, the FastAPI backend, or anything in this repository), please report it privately:

- **Email:** admin@landraceops.com
- **Subject prefix:** `[landrace-ops security]`

Please include:

- A description of the issue and its impact.
- Steps to reproduce, or a proof-of-concept.
- The affected file, route, or script.
- Your name/handle if you'd like to be credited.

Do not file public GitHub issues for suspected security problems. We aim to acknowledge new reports within 5 business days.

## Scope

In scope: the code in this repository. Please test it on your own copy, with your own Supabase project and test keys.

Out of scope: any live site, including landraceops.com, its API, and its database. Do not test them. This policy gives no permission to do so.

## Secret handling

- Secrets live in `.env.local.sh` (gitignored) and in Railway/Cloudflare/Supabase project settings. They are never committed.
- `.gitignore` excludes `.env` files and `.env.local.sh`.
- If you find a leaked secret in this repository's history, report it as a security issue and we will rotate immediately.

## Dependencies

If you spot a transitive dependency CVE that materially affects this project, include the advisory ID in your report.

## Disclosure

We follow coordinated disclosure. Once a fix is deployed, we will publish a brief postmortem (without sensitive detail) and credit reporters who wish to be named.
