-- Eager PDF generation for paid market-scan reports.
--
-- Today the Download Report button blocks for 5-15 seconds while
-- Playwright spins up, renders the print page, and uploads to R2. The
-- new flow renders the PDF asynchronously right after a paid run
-- completes (via Procrastinate) and writes the resulting URL back to
-- the run row, so subsequent clicks resolve to a real <a download>
-- and start the file transfer instantly.
--
-- pdf_url        : R2 download URL once the async render lands.
-- pdf_generated_at: when the render completed (for staleness sanity
--                  checks + observability).
alter table comparison_runs
    add column if not exists pdf_url text,
    add column if not exists pdf_generated_at timestamptz;
