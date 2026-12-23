FROM python:3.12-slim

WORKDIR /app

# DejaVu Sans (regular + bold) is what Pillow loads in api/routers/cert_png.py.
# python:3.12-slim doesn't include any TrueType fonts; without this apt install
# the cert PNG falls back to PIL's default bitmap font and looks wrong.
#
# The remaining packages are Chromium runtime deps (for the report PDF). Without them,
# `playwright install chromium` succeeds but the browser fails to launch with
# missing-shared-library errors. List taken from playwright's official
# Debian-slim recipe.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        fonts-dejavu-core \
        ca-certificates \
        libnss3 \
        libnspr4 \
        libdbus-1-3 \
        libatk1.0-0 \
        libatk-bridge2.0-0 \
        libcups2 \
        libdrm2 \
        libxkbcommon0 \
        libxcomposite1 \
        libxdamage1 \
        libxext6 \
        libxfixes3 \
        libxrandr2 \
        libgbm1 \
        libpango-1.0-0 \
        libcairo2 \
        libasound2 \
        libatspi2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Install deps via pyproject.toml (no wheel cache to keep image slim)
COPY api/pyproject.toml /app/api/pyproject.toml
# constraints.txt pins every dependency to a known-good version. Without it a
# rebuild pulls the newest releases.
COPY api/constraints.txt /app/api/constraints.txt
RUN pip install --no-cache-dir -c /app/api/constraints.txt -e /app/api

# The API renders the report PDF in Chromium. Install it into the image so
# the browser is there at run time.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN playwright install --with-deps chromium

# Application code
COPY api /app/api

ENV PORT=8080
# Pitfall 2: a single Railway instance + Supabase's tight back-end slots
# means one uvicorn worker. Horizontal scaling comes from Supabase pooler.
#
# --proxy-headers reads X-Forwarded-For only from the proxies that
# FORWARDED_ALLOW_IPS names. Set it to your proxy's address, never to '*', or
# set TRUSTED_IP_HEADER. Without either, all visitors share one rate limit.
# api/railway.toml replaces this command on Railway. Keep them the same.
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1", "--proxy-headers"]
