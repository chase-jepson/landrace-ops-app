"""Pydantic shapes for /api/admin/* (Plan 33-09).

Every output model uses ``extra='forbid'`` (SP-10) so accidental row dicts
with internal columns can't leak through. Generic ``Paginated[T]`` mirrors
the cursor/has_more shape returned by every admin list endpoint.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Generic, TypeVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

T = TypeVar('T')


class KPIResponse(BaseModel):
    """Top-of-dashboard KPI cards. SC #2 in ROADMAP §Phase 33.

    All counters are integers; revenue is in cents. ``revenue_today_cents``
    sums ``stripe_payments.amount_cents`` for ``status='succeeded'`` rows
    created today.
    """

    model_config = ConfigDict(extra='forbid')
    today_events: int
    errors_24h: int
    active_users_24h: int
    signups_today: int
    revenue_today_cents: int
    runs_today: int
    lessons_today: int


class EventOut(BaseModel):
    """Single row from public.events. ``properties`` is opaque jsonb."""

    model_config = ConfigDict(extra='forbid')
    id: UUID
    occurred_at: datetime
    surface: str
    event_type: str
    user_id: UUID | None = None
    session_id: UUID
    properties: dict[str, Any] = Field(default_factory=dict)


class ErrorOut(BaseModel):
    """Single row from public.errors."""

    model_config = ConfigDict(extra='forbid')
    id: UUID
    occurred_at: datetime
    level: str
    surface: str
    route: str | None = None
    message: str
    user_id: UUID | None = None


class AuditOut(BaseModel):
    """Single row from public.admin_audit_log."""

    model_config = ConfigDict(extra='forbid')
    id: UUID
    occurred_at: datetime
    actor_user_id: UUID | None = None
    route: str
    verb: str
    target_id: str | None = None
    response_status: int | None = None
    duration_ms: int | None = None


class UserOut(BaseModel):
    """One row from public.user_metrics.

    Wave 10 (ECC database/M-9): the columns are now read directly from the
    precomputed user_metrics table (refreshed in real time by triggers and
    hourly by pg_cron) instead of joining auth.users + user_profiles +
    events + payments at query time. ``created_at`` is preserved as the
    public name for ``signup_at`` so 33-09 callers don't break.
    """

    model_config = ConfigDict(extra='forbid')
    user_id: UUID
    email: str | None = None
    display_name: str | None = None
    role: str | None = None
    created_at: datetime | None = None
    last_active_at: datetime | None = None
    tools_used: list[str] = Field(default_factory=list)
    total_spend_cents: int = 0


class Paginated(BaseModel, Generic[T]):
    """Generic cursor-paginated payload.

    ``next_cursor`` is opaque (base64url JSON of the last row's sort tuple).
    ``has_more`` lets clients render a Next button without re-fetching.
    """

    model_config = ConfigDict(extra='forbid')
    items: list[T] = Field(default_factory=list)
    next_cursor: str | None = None
    has_more: bool = False


__all__ = [
    'AuditOut',
    'ErrorOut',
    'EventOut',
    'KPIResponse',
    'Paginated',
    'UserOut',
]
