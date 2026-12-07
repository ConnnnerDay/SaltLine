"""`/v1/forecasts` router (sprint 25; cache-wired in the caching-wiring
follow-up; sprint 43 added a `forecast_generated` analytics event).

`GET /v1/forecasts/{location_id}` resolves *location_id* (via the same
`resolve_location_id` helper the locations router uses — see
`app.api.deps`) and serves a forecast through
`app.domain.forecast_cache.get_or_assemble_forecast`: a fresh cached
envelope if one exists, otherwise a live `assemble_forecast` (sprint
21), subject to sprint 24's `SnapshotCache` fresh/stale/miss/expiry
policy — see that module's docstring for the full behavior, including
why `ForecastState.STALE` is a documented-but-practically-dormant path.

`POST /v1/forecasts/{location_id}/refresh` uses
`refresh_and_assemble_forecast` instead: it bypasses the cache's
freshness check entirely and forces a live assemble, repopulating the
cache for subsequent `GET`s — the distinguishing behavior this endpoint
was always meant to have, once caching wiring landed (see this
module's git history / `docs/CANONICAL_ROADMAP.md`'s checkpoint for
sprint 25 and the scoring/confidence-wiring follow-ups that preceded
this one).

Every route on this router requires ADR-004's internal request signature
(`app.api.internal_auth.require_internal_signature`), same as the
locations router — see that module's docstring for why this is wired now
and not before.

`get_forecast` (sprint 43, "Privacy-safe analytics") records a
`forecast_generated` event -- the envelope's own `state` (fresh/stale/
partial/unavailable, `docs/product-definition.md`'s vocabulary) and the
wall-clock time this handler itself took, not `POST .../refresh`'s
explicit-refresh path, to keep the signal to the common read case. See
`app.domain.analytics`'s own docstring for why this never fails the
actual forecast request even if the write itself does.
"""

from __future__ import annotations

import logging
import time
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import AppState, get_app_state, resolve_location_id
from app.api.internal_auth import require_internal_signature
from app.api.v1.permits import load_held_permits
from app.domain.analytics import AnalyticsEventIn, AnalyticsEventType, try_record_event
from app.domain.forecast_cache import (
    get_or_assemble_forecast,
    refresh_and_assemble_forecast,
)
from app.domain.models import ForecastEnvelope
from app.domain.personalize import legal_today, personalize
from app.domain.preferences import PreferencesOut, UserPreferences
from app.providers.locations import load_water_temp_profiles, parse_dynamic_id

router = APIRouter(
    prefix="/v1/forecasts",
    tags=["forecasts"],
    dependencies=[Depends(require_internal_signature)],
)


_logger = logging.getLogger(__name__)


async def load_preferences(
    user_id: str | None, state: AppState
) -> PreferencesOut | None:
    """The signed-in user's fishing profile, or None (anonymous, no profile,
    or any failure loading it)."""
    if not user_id or state.db_sessionmaker is None:
        return None
    try:
        async with state.db_sessionmaker() as session:
            row = await session.get(UserPreferences, user_id)
    except Exception:
        _logger.warning("could not load preferences", exc_info=True)
        return None
    return PreferencesOut.model_validate(row, from_attributes=True) if row else None


_HOME_STATES: dict[str, str | None] = {}
"""Home spot id -> its state (a spot's state never changes)."""


async def home_state_of(prefs: PreferencesOut | None, state: AppState) -> str | None:
    """The state the angler lives in, taken from their home spot (the saved
    default location); None without one, or if it can't be resolved."""
    spot = prefs.default_location_id if prefs else None
    if not spot:
        return None
    if spot not in _HOME_STATES:
        try:
            location = await resolve_location_id(spot, state)
        except HTTPException:
            found = None
        except Exception:
            _logger.warning("could not resolve home spot", exc_info=True)
            return None  # maybe transient: don't remember it
        else:
            found = location.state or None
            if parse_dynamic_id(spot) is not None:
                # A dropped pin's state can fall back to a nearby station's
                # (across a state line) when the county lookup blips; its
                # lookups are cached underneath, so it isn't pinned here.
                return found
        if len(_HOME_STATES) > 10_000:
            _HOME_STATES.clear()
        _HOME_STATES[spot] = found
    return _HOME_STATES[spot]


def personalized_with(
    envelope: ForecastEnvelope,
    prefs: PreferencesOut | None,
    home_state: str | None = None,
    permits: frozenset[str] | None = None,
) -> ForecastEnvelope:
    """*envelope* with the profile applied (app.domain.personalize); the
    shared envelope unchanged without one, or on any failure --
    personalization never costs anyone the forecast."""
    if prefs is None:
        try:
            return legal_today(envelope, shore_only=True)
        except Exception:
            _logger.warning("could not re-check today's rules", exc_info=True)
            return envelope
    try:
        return personalize(envelope, prefs, home_state=home_state, permits=permits)
    except Exception:
        _logger.warning("could not personalize forecast", exc_info=True)
    try:
        return legal_today(envelope)
    except Exception:
        _logger.warning("could not re-check today's rules", exc_info=True)
        return envelope


async def _personalized(
    envelope: ForecastEnvelope, user_id: str | None, state: AppState
) -> ForecastEnvelope:
    """Apply the signed-in user's fishing profile (app.domain.personalize)."""
    prefs = await load_preferences(user_id, state)
    return personalized_with(
        envelope,
        prefs,
        await home_state_of(prefs, state),
        await load_held_permits(user_id, state),
    )


@router.get("/{location_id}")
async def get_forecast(
    location_id: str,
    state: AppState = Depends(get_app_state),  # noqa: B008
    user_id: str | None = Depends(require_internal_signature),
) -> ForecastEnvelope:
    started = time.perf_counter()
    location = await resolve_location_id(location_id, state)
    envelope = await get_or_assemble_forecast(
        state.forecast_cache,
        location,
        state.http_client,
        load_water_temp_profiles(),
        now=datetime.now(UTC),
    )
    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    await try_record_event(
        state.db_sessionmaker,
        AnalyticsEventIn(
            event_type=AnalyticsEventType.FORECAST_GENERATED,
            location_id=location.id,
            state=envelope.state.value,
            latency_ms=latency_ms,
        ),
        now=datetime.now(UTC),
    )
    return await _personalized(envelope, user_id, state)


@router.post("/{location_id}/refresh")
async def refresh_forecast(
    location_id: str,
    state: AppState = Depends(get_app_state),  # noqa: B008
) -> ForecastEnvelope:
    location = await resolve_location_id(location_id, state)
    return await refresh_and_assemble_forecast(
        state.forecast_cache,
        location,
        state.http_client,
        load_water_temp_profiles(),
        now=datetime.now(UTC),
    )
