# Landrace Ops

A web app for cannabis dispensary operators, built by Chase Jepson. It has a Next.js front end, a FastAPI back end, and a Supabase Postgres database.

It covers four areas:

- **Market Scan** reads menus from CSV files and scores a store's menu on 8 dimensions against up to 10 nearby stores. The report has a leaderboard and a ranked action plan.
- **Operations Academy** is a staff training platform: courses, lessons, quizzes, workbooks, certificates, and team management.
- **Curated Catalog** is a searchable catalog of products, brands, and strains.
- **Landrace Trivia** is a live team quiz game with a host screen and phone players.

There is also an `/admin` dashboard. Feature flags hide Market Scan, the catalog, and trivia from everyone but admins until you turn them on at `/admin/feature-flags`.

## Try a market scan

This needs Python 3.12 or later (tested with 3.12 and 3.13). It uses invented example menus. It makes no network calls and needs no database.

```bash
git clone https://github.com/chase-jepson/landrace-ops-app.git
cd landrace-ops-app
python3 -m venv .venv
.venv/bin/pip install -c api/constraints.txt -e "api[dev]"
.venv/bin/python scripts/example_market_scan.py
```

### Scan your own menu

1. Save your menu as a CSV file in `examples/menus/`. Use lowercase letters, digits, and hyphens in the file name, for example `my-store.csv`.
2. Run the scan with that file as the home store:

   ```bash
   .venv/bin/python scripts/example_market_scan.py --home my-store
   ```

Every other CSV file in the folder is a competitor. To keep your files in another folder, set `LOCAL_MENU_DIR` to its path.

The first row of the file holds the column names. Case, spaces, and punctuation do not matter.

| Column | Required | Also accepted |
|---|---|---|
| `Name` | yes | `Product Name`, `Item Name`, `Product`, `Title` |
| `Category` | yes | `Product Category`, `Product Type`, `Item Type` |
| `Price` | yes | `Retail Price`, `Unit Price`, `Price ($)` |
| `Brand` | no | `Brand Name`, `Manufacturer` |
| `Size` | no | `Package Size`, `Weight`, `Net Weight` |
| `Strain` | no | `Strain Name` |
| `THC` | no | `THC %`, `Total THC` |
| `CBD` | no | `CBD %`, `Total CBD` |
| `Description` | no | `Product Description` |
| `Image URL` | no | `Image`, `Photo URL`, `Picture URL` |

- A row without a name, a category, or a price is skipped.
- If a required column is missing, or two columns fit it equally well, the scan stops and names the columns to fix. It skips a competitor file with this problem and says so.
- Sizes look like `3.5g`, `100mg`, `1oz`, or `10pk`.
- In the web app, a home menu needs at least 25 products, and a competitor menu needs at least 50.

## Run the app

You need Node (tested with version 24), a Supabase project (local or hosted), and the Python setup above.

1. Copy `.env.example` to `.env.local.sh` and `web-next/.env.example` to `web-next/.env.local`. Fill in your own values.
2. Apply the database migrations in `supabase/migrations/` with the Supabase CLI.
3. Create the job queue tables, once per database: `source .env.local.sh && .venv/bin/python scripts/create_queue_tables.py`
4. Install the browser that the API uses to make the report PDF: `.venv/bin/playwright install chromium`
5. Start the API from the repo root: `source .env.local.sh && .venv/bin/uvicorn api.main:app --port 8000`
6. Start the web app: `cd web-next && npm ci && npm run dev`, then open http://localhost:3000.

A scan works without the optional services in `.env.example`. Report emails need Resend, and saved PDFs need Cloudflare R2 and `PDF_RENDER_TOKEN_SECRET`.

The API reads each store's menu from the folder in `LOCAL_MENU_DIR`, which `.env.example` sets to `examples/menus`. A store's `menu_url` names its file, as `local://<file>.csv`.

To add every store in that folder to a local database, run this command. It uses the file name as the store name.

```bash
DATABASE_URL=<your local database> .venv/bin/python scripts/example_market_scan.py --seed-db
```

To give a menu to a store that is already in the database, put the CSV file in the folder and run this in the SQL editor:

```sql
update public.dispensaries set menu_url = 'local://my-store.csv' where id = '<store id>';
```

A scan reads the files again each time. It also checks the image URLs in the menus, if there are any: it requests each image from its site, unless the site's `robots.txt` says no or the address is not public.

Lesson videos need a private Cloudflare R2 bucket. Set the `TRAINING_R2_*` values in `web-next/.env.example`. The app checks the account, then gives the browser a link that expires after one hour.

Checkout stays closed until you set the `payments_enabled` flag. Test payments in the Authorize.net sandbox first.

If the amount paid differs from the price, the payment stays pending and the app cannot refund it. The transaction ID is in the API log and in the `payment_event_audit` table. Refund it in Authorize.net.

Behind a proxy, the API sees only the proxy's address, so all visitors share one rate limit. To give each visitor their own, set one of these for the API. This applies to `api/Dockerfile` and `api/railway.toml` alike.

- `FORWARDED_ALLOW_IPS`: the address of your proxy. Never use `*`, because then any caller can choose their own address.
- `TRUSTED_IP_HEADER`: a header that your proxy always sets itself, such as `cf-connecting-ip`. Use it only if all traffic comes through that proxy. Never use `x-forwarded-for` here: proxies add to that header, so a caller can write the first part and get a new rate limit each time. The API refuses to start with it.

The maps use the [OpenStreetMap tile server](https://operations.osmfoundation.org/policies/tiles/), which needs no key. It is run by volunteers, gives no uptime promise, and can block heavy use. For a busy or commercial site, set `NEXT_PUBLIC_MAP_TILE_URL` and `NEXT_PUBLIC_MAP_TILE_CREDIT` to use another provider.

To make a user an admin, run this in the SQL editor:

```sql
insert into public.user_profiles (user_id, role)
values ('<auth user id>', 'admin')
on conflict (user_id) do update set role = 'admin';
```

## Test

```bash
.venv/bin/python -m pytest -c api/pyproject.toml --rootdir=. api/tests
cd web-next && npm ci && npx tsc --noEmit && npm test && npm run build
```

Fill in `web-next/.env.local` before you build. Placeholder values are enough. The Python and unit tests use no live service. The Playwright tests in `web-next/tests/e2e/` need a Supabase project. They ship without screenshot baselines.

## What is not included

- **Course content.** Lessons, quizzes, videos, trivia questions, and the reference library are private. The app starts without them and says so.
- **Scoring weights.** `api/services/scoring/weights.example.json` has placeholder weights. Set `SCORING_WEIGHTS_PATH` to use your own file.
- **Data.** There are no products, brands, dispensaries, or menus except the invented examples.

`supabase/migrations/20260401000000_base_catalog.sql` declares the catalog tables. It was written from the code for this release, because the original tables came from an import.

## Where things are

| Path | What it holds |
|---|---|
| `api/` | FastAPI app: routers, menu import, scoring engine, payments, email |
| `web-next/` | Next.js app for Cloudflare Workers |
| `supabase/` | Migrations and edge functions |
| `scripts/` | Example scan and maintenance scripts |
| `examples/menus/` | Invented menu CSV files |
| `docs/` | [Architecture](docs/architecture.md), [routes](docs/routes.md), [design system](docs/design-system.md), and [decision records](docs/adr/) |

Some comments cite plan, issue, or phase numbers from the private project history. You can ignore them.

## License

The code is under the [MIT License](LICENSE). The Landrace Ops name, logo, and written content are not. See [NOTICE.md](NOTICE.md).
