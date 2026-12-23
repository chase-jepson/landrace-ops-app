"""Phase 28 FastAPI routers.

Each submodule defines a single ``router = APIRouter()`` and is mounted in
``api.main``. Keep imports lightweight — routers should not execute DB work
at import time.
"""
from api.routers import (  # noqa: F401
    admin_runs,
    brands,
    compare,
    dispensaries,
    packets,
    products,
    reference_guides,
    strains,
    taxonomy,
)
