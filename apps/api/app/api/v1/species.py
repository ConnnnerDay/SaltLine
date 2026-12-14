"""`/v1/species`: the fish catalogue behind "What's biting"
(`app/data/guidance_species.json`), for the web app's Fish guide.

- `GET /v1/species` lists every fish with what the guide's list needs
  (regions, access, season months, temperature range, target groups).
- `GET /v1/species/{id}` is one fish in full: bait, rig, tackle, both
  seasonal write-ups, and its recreational limits in every state the
  regulations snapshot covers (each with that state's official source).
- `GET /v1/species/{id}/spots?ids=...` ranks the given spots (the user's
  home and saved spots) for this fish today: each spot's current forecast
  (the same 4-hour cache the forecast page uses), scored for this one fish
  exactly as "What's biting" scores it.

Read-only, profile-independent data; signed like every apps/api route.
"""

from __future__ import annotations

import asyncio
import re
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.api.deps import AppState, get_app_state, resolve_location_id
from app.api.internal_auth import require_internal_signature
from app.api.v1.forecasts import home_state_of, load_preferences, personalized_with
from app.api.v1.permits import load_held_permits
from app.domain.forecast_cache import get_or_assemble_forecast
from app.domain.guidance import (
    Regulation,
    build_fishing_guidance,
    load_catalogue,
    load_permit_catalog,
    load_regulations,
    load_verified_regulations,
    regulation_for,
    tier_for_day,
)
from app.domain.preferences import PreferencesOut
from app.domain.regulation_areas import regulation_areas
from app.domain.scoring import wind_orientation_for
from app.infra.timezones import safe_zone
from app.providers.locations import load_water_temp_profiles

router = APIRouter(
    prefix="/v1/species",
    tags=["species"],
    dependencies=[Depends(require_internal_signature)],
)


class Spawn(BaseModel):
    """When and at what water temperature the fish spawns (legacy
    SPAWNING_DATA), with what that means for anglers."""

    months: list[int]
    temp_low: float
    temp_high: float
    note: str


class RegionSeason(BaseModel):
    peak_months: list[int] = []
    good_months: list[int] = []
    absent: bool = False
    """True for a local fishing area the fish isn't found in, although its
    broad region has it (snook in Jacksonville)."""


class SpeciesSummary(BaseModel):
    id: str
    name: str
    regions: list[str]
    access: str
    """shore | boat | tidal | incidental | protected (see app.domain.guidance)."""
    temp_min: float
    temp_max: float
    temp_ideal_low: float
    temp_ideal_high: float
    peak_months: list[int]
    good_months: list[int]
    season_by_region: dict[str, RegionSeason] = {}
    """Peak/good months for regions, or local fishing areas
    (`app/data/season_zones.json`), where they differ from the above."""
    targets: list[str] = []
    spawn: Spawn | None = None
    also_called: list[str] = []
    """Other names anglers use for it ("spotted seatrout" for speckled
    trout), so a catch logged under one still finds the fish."""


class SpeciesDetail(SpeciesSummary):
    bait: str
    rig: str
    hook_size: str
    sinker: str
    lures: str
    explanation_cold: str
    explanation_warm: str
    conditions: list[str] = []
    table_fare: str | None = None
    """How often anglers keep it to eat (see `SpeciesPick.table_fare`)."""
    eating_note: str | None = None
    tackle: str | None = None
    """The rod and line it's usually fished with (see `SpeciesPick.tackle`)."""
    regulations: list[Regulation] = []
    """Recreational limits by state (provisional snapshot -- check the
    official source linked on each)."""


# Words in a catalogue's old "Name (note)" that qualify the name rather
# than being another name for the fish: "Spadefish (Atlantic)".
_NOT_A_NAME = re.compile(
    r"^(atlantic|pacific|gulf|gray|flats|spotted|coastal|shore|sport|recreational|"
    r"sacramento|invasive|anadromous|sea-run|whitefin)$|juvenile|hawaii|florida|/",
    re.IGNORECASE,
)


def _also_called(species: dict[str, object]) -> list[str]:
    """The other names in the catalogue's old "Name (other, names)" label."""
    legacy = species.get("legacy_name")
    if not isinstance(legacy, str):
        return []
    match = re.search(r"\(([^)]*)\)", legacy)
    # "(juvenile, banded)" describes a stage, not other names.
    if not match or "juvenile" in match.group(1).lower():
        return []
    parts = (part.strip() for part in match.group(1).split(","))
    return [part for part in parts if part and not _NOT_A_NAME.search(part)]


def _summary(species: dict[str, object]) -> dict[str, object]:
    return {"access": "shore", **species, "also_called": _also_called(species)}


@router.get("")
async def list_species() -> list[SpeciesSummary]:
    return [SpeciesSummary.model_validate(_summary(s)) for s in load_catalogue()]


class LegalNow(BaseModel):
    status: str | None
    """Today's season for keeping one at the spot: "open", "closed",
    "release_only", "prohibited", "check" (varies or can't be confirmed),
    or None when no rule covers it there."""
    boat_status: str | None = None
    """From a boat, where that differs ("closed" while open from shore)."""
    state: str


@router.get("/legal-now")
async def legal_now(
    spot: str = Query(min_length=1, max_length=64),
    home: str | None = Query(default=None, pattern=r"^[A-Z]{2}$"),
    state: AppState = Depends(get_app_state),  # noqa: B008
) -> dict[str, LegalNow]:
    """Whether each fish may be kept at *spot* today (its local date), for
    the Fish guide's "in season" lists: a fish that bites now but is closed
    to keeping is never shown as in season. *home* is the angler's home
    state (resident or nonresident limits)."""
    location = await resolve_location_id(spot, state)
    today = datetime.now(safe_zone(location.timezone)).date()
    areas = regulation_areas(
        location.state,
        location.lat,
        location.lng,
        location.conditions_region,
        location.season_zone,
    )
    out: dict[str, LegalNow] = {}
    for species in load_catalogue():
        rule = regulation_for(
            species["id"],
            location.state,
            today,
            areas,
            resident=None if home is None else home == location.state,
        )
        out[species["id"]] = LegalNow(
            status=rule.season_status if rule else None,
            boat_status=rule.boat_season_status if rule else None,
            state=location.state,
        )
    return out


@router.get("/{species_id}")
async def get_species(
    species_id: str,
    home: str | None = Query(default=None, pattern=r"^[A-Z]{2}$"),
    permits: str | None = Query(default=None, max_length=2000),
    spot: str | None = Query(default=None, min_length=1, max_length=64),
    state: AppState = Depends(get_app_state),  # noqa: B008
) -> SpeciesDetail:
    """*species_id* and its limits in every state. With *home* (the state of
    the angler's home spot) each state's limits are the ones for them:
    resident limits at home, nonresident limits everywhere else; without
    it, rules that differ say so for both. *permits* (comma-separated
    permit ids the angler holds; empty for none) marks each rule's permits
    as on file or not; without it, nothing is assumed either way. *spot*
    (the angler's home spot) narrows its state's rules to the water it's
    on: Boca Grande Pass's tarpon gear only there, not statewide."""
    species = next((s for s in load_catalogue() if s["id"] == species_id), None)
    if species is None:
        raise HTTPException(status_code=404, detail="unknown species")
    today = datetime.now(UTC).date()
    held = (
        None
        if permits is None
        else frozenset(p for p in permits.split(",") if p in load_permit_catalog())
    )
    here: tuple[str, frozenset[str]] | None = None
    if spot is not None:
        try:
            location = await resolve_location_id(spot, state)
        except HTTPException:
            location = None
        if location is not None:
            here = (
                location.state,
                regulation_areas(
                    location.state,
                    location.lat,
                    location.lng,
                    location.conditions_region,
                    location.season_zone,
                ),
            )
    states = set(load_regulations()["states"]) | set(load_verified_regulations())
    regulations = [
        regulation
        for code in sorted(states)
        if (
            regulation := regulation_for(
                species_id,
                code,
                today,
                here[1] if here and here[0] == code else frozenset(),
                resident=None if home is None else code == home,
                permits=held,
            )
        )
        is not None
    ]
    return SpeciesDetail.model_validate(
        {**_summary(species), "regulations": regulations}
    )


MAX_SPOTS = 12
_DAY_RANK = {"Excellent": 4, "Good": 3, "Fair": 2, "Challenging": 1, "Poor": 0}


class SpotForSpecies(BaseModel):
    location_id: str
    label: str
    biting: bool
    """In range and in season enough to be a "What's biting" pick here."""
    score: int | None = None
    tier: str | None = None
    reasons: list[str] = []
    water_temp_f: float | None = None
    water_temp_is_fallback: bool = False
    """True when *water_temp_f* is the monthly average, not a live reading."""
    day_verdict: str | None = None
    """The spot's overall verdict today (wind, waves...)."""


def _pair(value: Any) -> tuple[float, float] | None:
    if isinstance(value, list | tuple) and len(value) == 2:
        return float(value[0]), float(value[1])
    return None


async def _spot_for(
    species_id: str,
    location_id: str,
    state: AppState,
    now: datetime,
    prefs: PreferencesOut | None = None,
    home_state: str | None = None,
    permits: frozenset[str] | None = None,
) -> SpotForSpecies | None:
    try:
        location = await resolve_location_id(location_id, state)
        envelope = await get_or_assemble_forecast(
            state.forecast_cache,
            location,
            state.http_client,
            load_water_temp_profiles(),
            now=now,
        )
    except HTTPException:  # an unknown or out-of-range spot just drops out
        return None
    # The day as the signed-in angler sees it on the forecast page (their
    # main style, their comfort limits).
    envelope = personalized_with(envelope, prefs, home_state, permits)
    conditions = envelope.conditions or {}
    basis = (envelope.recommendations or {}).get("basis") or {}
    water = (conditions.get("water_temperature") or {}).get("value")
    water_is_fallback = bool(
        (conditions.get("water_temperature") or {}).get("is_fallback", False)
    )
    verdict = (conditions.get("score") or {}).get("verdict")
    out = SpotForSpecies(
        location_id=location.id,
        label=envelope.location.label,
        biting=False,
        water_temp_f=water,
        water_temp_is_fallback=water_is_fallback,
        day_verdict=verdict,
    )
    if water is None:
        return out
    every = build_fishing_guidance(
        region=location.conditions_region,
        zone=location.season_zone,
        reg_areas=regulation_areas(
            location.state,
            location.lat,
            location.lng,
            location.conditions_region,
            location.season_zone,
        ),
        state=location.state,
        water_temp_f=float(water),
        water_temp_is_fallback=bool(basis.get("water_temp_is_fallback", True)),
        month=int(
            basis.get("month") or now.astimezone(safe_zone(location.timezone)).month
        ),
        wave_range_ft=_pair(conditions.get("wave_range_ft")),
        coast=wind_orientation_for(location),
        wind_direction=conditions.get("wind_direction"),
        wind_range_kt=_pair(conditions.get("wind_range_kt")),
        hour=now.astimezone(safe_zone(location.timezone)).hour,
        max_picks=10_000,
    )
    pick = next(
        (
            p
            # Freshwater river fish (`tidal_species`) aren't scored at
            # saltwater spots.
            for p in [*every.species, *every.boat_species, *every.release_species]
            if p.id == species_id
        ),
        None,
    )
    if pick is not None:
        out.biting = True
        out.score = pick.score
        out.tier = tier_for_day(pick.score, verdict).value
        out.reasons = pick.reasons
    return out


@router.get("/{species_id}/spots")
async def spots_for_species(
    species_id: str,
    ids: list[str] = Query(default=[], max_length=MAX_SPOTS),  # noqa: B008
    state: AppState = Depends(get_app_state),  # noqa: B008
    user_id: str | None = Depends(require_internal_signature),
) -> list[SpotForSpecies]:
    """*ids* (the user's spots) ranked for this fish today: biting spots by
    score, best first; the rest after, in the order given. Each spot's day
    is rated as the signed-in user sees it."""
    if not any(s["id"] == species_id for s in load_catalogue()):
        raise HTTPException(status_code=404, detail="unknown species")
    now = datetime.now(UTC)
    unique = list(dict.fromkeys(ids))[:MAX_SPOTS]
    prefs = await load_preferences(user_id, state)
    home_state = await home_state_of(prefs, state)
    held = await load_held_permits(user_id, state)
    found = await asyncio.gather(
        *(_spot_for(species_id, i, state, now, prefs, home_state, held) for i in unique)
    )
    spots = [spot for spot in found if spot is not None]
    # Best for this fish first; on a tie, the spot with the better day overall
    # (wind, waves) -- the same fish at a calmer beach is the better trip.
    biting = sorted(
        (s for s in spots if s.biting),
        key=lambda s: (s.score or 0, _DAY_RANK.get(s.day_verdict or "", 0)),
        reverse=True,
    )
    return biting + [s for s in spots if not s.biting]
