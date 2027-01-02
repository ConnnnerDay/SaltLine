"""Forecast personalization (`app.domain.personalize`)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from app.domain.models import (
    Confidence,
    ConfidenceLevel,
    ForecastEnvelope,
    ForecastState,
    Location,
)
from app.domain.personalize import comfort_breaches, personalize
from app.domain.preferences import FishingType, GearUse, PreferencesOut

# 9 AM in New York: neither low light nor midday, so the time of day
# (applied when a forecast is served) moves no fish.
_NO_HOUR_EFFECT = datetime(2026, 11, 14, 14, tzinfo=UTC)


def _envelope(
    wind: list[float] | None = None, waves: list[float] | None = None
) -> ForecastEnvelope:
    return ForecastEnvelope(
        location=Location(
            id="wrightsville-beach-nc",
            label="Wrightsville Beach",
            lat=34.2,
            lng=-77.8,
            timezone="America/New_York",
            marine_zone="AMZ158",
            station_ids=[],
        ),
        generated_at=datetime(2026, 11, 17, 12, tzinfo=UTC),
        state=ForecastState.FRESH,
        confidence=Confidence(level=ConfidenceLevel.HIGH, reasons=[]),
        conditions={
            "score": {
                "verdict": "Good",
                "score": 70,
                "summary": "Clean offshore wind.",
            },
            "wind_range_kt": wind,
            "wave_range_ft": waves,
        },
        recommendations={
            "pack": {
                "headline": "Tackle for Red drum",
                "rows": [
                    {"kind": "lure", "label": "Lures", "value": "Spoons"},
                    {"kind": "color", "label": "Color/action", "value": "Bright"},
                    {"kind": "bait", "label": "Bait", "value": "Shrimp"},
                    {"kind": "rig", "label": "Rig", "value": "Fish finder"},
                ],
            }
        },
    )


def test_no_limits_means_no_change() -> None:
    envelope = _envelope(wind=[10, 20], waves=[3, 5])
    out = personalize(envelope, PreferencesOut())
    assert out.conditions == envelope.conditions
    assert out.warnings == []


def test_over_wind_limit_downgrades_and_explains() -> None:
    envelope = _envelope(wind=[10, 20], waves=[1, 2])
    out = personalize(envelope, PreferencesOut(wind_threshold_kt=15))
    assert out.conditions is not None
    score = out.conditions["score"]
    assert score["verdict"] == "Fair"
    assert score["personalized_from"] == "Good"
    assert score["score"] == 70  # the score itself is unchanged
    assert "wind up to 20 kt (your limit 15 kt)" in score["summary"]
    assert [w.code for w in out.warnings] == ["over_comfort_limit"]
    assert envelope.conditions is not None
    assert envelope.conditions["score"]["verdict"] == "Good"  # input untouched


def test_within_limits_is_not_flagged() -> None:
    out = personalize(
        _envelope(wind=[5, 12], waves=[1, 2]),
        PreferencesOut(wind_threshold_kt=15, surf_threshold_ft=3),
    )
    assert out.warnings == []


def test_surf_limit_uses_the_high_end_of_the_range() -> None:
    reasons = comfort_breaches(
        {"wave_range_ft": [2, 4]}, PreferencesOut(surf_threshold_ft=3)
    )
    assert reasons == ["surf up to 4 ft (your limit 3 ft)"]


def test_poor_cannot_go_lower() -> None:
    envelope = _envelope(wind=[25, 30])
    assert envelope.conditions is not None
    envelope.conditions["score"]["verdict"] = "Poor"
    out = personalize(envelope, PreferencesOut(wind_threshold_kt=15))
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Poor"


def test_gear_filters_pack_rows() -> None:
    no_lures = personalize(_envelope(), PreferencesOut(uses_lures=GearUse.NO))
    assert no_lures.recommendations is not None
    kinds = [row["kind"] for row in no_lures.recommendations["pack"]["rows"]]
    assert kinds == ["bait", "rig"]

    no_bait = personalize(
        _envelope(), PreferencesOut(uses_live_bait=GearUse.NO, uses_cut_bait=GearUse.NO)
    )
    assert no_bait.recommendations is not None
    kinds = [row["kind"] for row in no_bait.recommendations["pack"]["rows"]]
    assert kinds == ["lure", "color", "rig"]

    some_bait = personalize(
        _envelope(),
        PreferencesOut(uses_live_bait=GearUse.NO, uses_cut_bait=GearUse.SOMETIMES),
    )
    assert some_bait.recommendations is not None
    assert "bait" in [row["kind"] for row in some_bait.recommendations["pack"]["rows"]]


async def test_forecast_route_personalizes_only_for_a_user_with_a_profile() -> None:
    import httpx
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.api.deps import AppState
    from app.api.v1.forecasts import _personalized
    from app.domain.preferences import UserPreferences
    from app.infra.database import Base, create_sessionmaker
    from app.infra.http_client import BoundedHTTPClient
    from app.infra.snapshot_cache import SnapshotCache
    from app.providers.stations import StationCatalogCache

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sessionmaker = create_sessionmaker(engine)
    state = AppState(
        http_client=BoundedHTTPClient(
            transport=httpx.MockTransport(lambda r: httpx.Response(500))
        ),
        coops_tide_cache=StationCatalogCache(),
        coops_watertemp_cache=StationCatalogCache(),
        ndbc_cache=StationCatalogCache(),
        forecast_cache=SnapshotCache(),
        db_sessionmaker=sessionmaker,
    )
    async with sessionmaker() as session:
        session.add(UserPreferences(user_id="user-1", wind_threshold_kt=15))
        await session.commit()

    envelope = _envelope(wind=[10, 20])
    assert await _personalized(envelope, None, state) is envelope  # anonymous
    assert await _personalized(envelope, "user-2", state) is envelope  # no profile
    mine = await _personalized(envelope, "user-1", state)
    assert mine.conditions is not None
    assert mine.conditions["score"]["verdict"] == "Fair"

    await engine.dispose()
    broken = AppState(**{**state.__dict__, "db_sessionmaker": sessionmaker})
    assert await _personalized(envelope, "user-1", broken) is envelope  # DB gone


# --- targets, usual times, tide preference, experience ----------------------


def _pick(pick_id: str, score: int, targets: list[str]) -> dict[str, object]:
    return {
        "id": pick_id,
        "name": pick_id.title(),
        "score": score,
        "tier": "prime" if score >= 88 else "good" if score >= 70 else "fair",
        "reasons": ["Water in range"],
        "explanation": "",
        "bait": "Fresh shrimp; cut mullet",
        "rig": "Fish finder rig",
        "hook_size": "2/0",
        "sinker": "2 oz",
        "lures": "Spoons",
        "targets": targets,
    }


def _guided_envelope() -> ForecastEnvelope:
    envelope = _envelope(wind=[5, 10], waves=[1, 2])
    return envelope.model_copy(
        update={
            "recommendations": {
                "basis": {
                    "water_temp_f": 65.0,
                    "water_temp_is_fallback": False,
                    "month": 11,
                    "region": "atlantic_mid",
                },
                "species": [
                    _pick("bluefish", 70, ["pelagic"]),
                    _pick("red-drum", 66, ["bottom", "inshore_slam"]),
                    _pick("spot", 40, ["bottom"]),
                ],
                "pack": {"headline": "x", "rows": []},
            }
        }
    )


def test_target_groups_boost_and_rerank_with_reason() -> None:
    from app.domain.preferences import TargetGroup

    out = personalize(
        _guided_envelope(),
        PreferencesOut(target_groups=[TargetGroup.BOTTOM]),
        now=_NO_HOUR_EFFECT,
    )
    assert out.recommendations is not None
    species = out.recommendations["species"]
    assert [p["id"] for p in species] == ["red-drum", "bluefish", "spot"]
    assert species[0]["score"] == 76
    assert species[0]["matches_profile"] is True
    assert "Matches what you fish for (bottom fish)" in species[0]["reasons"]
    assert species[0]["tier"] == "good"  # 66 + 10 = 76 crosses into "good"
    assert out.recommendations["pack"]["headline"].startswith("Tackle for Red-Drum")


def test_beginner_gets_a_start_simple_row_first() -> None:
    from app.domain.preferences import Experience

    out = personalize(
        _guided_envelope(), PreferencesOut(experience=Experience.BEGINNER)
    )
    assert out.recommendations is not None
    rows = out.recommendations["pack"]["rows"]
    assert rows[0]["kind"] == "tip"
    assert rows[0]["value"].startswith("Fish finder rig with fresh shrimp for bluefish")


def _hour(hour: int, tag: str) -> dict[str, object]:
    return {
        "hour": hour,
        "time": f"2026-11-17T{hour:02d}:00:00-05:00",
        "level": {"low": 20, "med": 45, "high": 65, "prime": 85}[tag],
        "tag": tag,
        "reasons": ["Dawn"] if hour in (6, 7) else [],
    }


# Early on the fixture day, so no hour has passed yet.
_TIMED_NOW = datetime(2026, 11, 17, 5, 0, tzinfo=UTC)


def _timed_envelope() -> ForecastEnvelope:
    tags = {6: "high", 7: "high", 10: "prime", 11: "prime", 18: "high", 19: "med"}
    hours = [_hour(h, tags.get(h, "low")) for h in range(24)]
    return _envelope().model_copy(
        update={
            "hourly_outlook": {"hours": hours},
            "tides": {
                "station_id": "x",
                "predictions": [
                    {
                        "time": "2026-11-17T08:00:00-05:00",
                        "kind": "high",
                        "height_ft": 4.0,
                    },
                    {
                        "time": "2026-11-17T14:00:00-05:00",
                        "kind": "low",
                        "height_ft": 0.5,
                    },
                    {
                        "time": "2026-11-17T20:00:00-05:00",
                        "kind": "high",
                        "height_ft": 4.1,
                    },
                ],
            },
        }
    )


def test_your_window_stays_inside_usual_times() -> None:
    from app.domain.preferences import FishingTime

    out = personalize(
        _timed_envelope(),
        PreferencesOut(fishing_times=[FishingTime.DAWN]),
        now=_TIMED_NOW,
    )
    assert out.hourly_outlook is not None
    window = out.hourly_outlook["your_window"]
    assert (window["start"][11:13], window["end"][11:13]) == ("06", "07")
    assert window["tag"] == "high"
    assert "Dawn" in window["reasons"]


def test_your_window_prefers_the_users_tide() -> None:
    from app.domain.preferences import FishingTime, TidePreference

    prefs = PreferencesOut(
        fishing_times=[FishingTime.MORNING, FishingTime.EVENING],
        tide_preference=TidePreference.INCOMING,
    )
    out = personalize(_timed_envelope(), prefs, now=_TIMED_NOW)
    assert out.hourly_outlook is not None
    window = out.hourly_outlook["your_window"]
    # 10-11 AM is prime but on the falling (outgoing) tide; 6-7 PM is the
    # best incoming-tide stretch in the morning/evening hours.
    assert (window["start"][11:13], window["end"][11:13]) == ("18", "18")
    assert "incoming tide (your preference)" in window["reasons"]


def test_no_usual_times_means_no_window() -> None:
    out = personalize(_timed_envelope(), PreferencesOut())
    assert out.hourly_outlook is not None
    assert "your_window" not in out.hourly_outlook


def test_boat_fish_join_for_boaters_and_freshwater_fish_never_do() -> None:
    from app.domain.guidance import build_fishing_guidance
    from app.domain.preferences import FishingType

    guidance = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=80.0,
        water_temp_is_fallback=False,
        month=7,
    ).model_dump(mode="json")
    assert guidance["boat_species"] and guidance["tidal_species"]
    envelope = _envelope().model_copy(update={"recommendations": guidance})
    shore_ids = [pick["id"] for pick in guidance["species"]]
    boat_ids = {pick["id"] for pick in guidance["boat_species"]}
    tidal_ids = {pick["id"] for pick in guidance["tidal_species"]}

    def picks(*kinds: FishingType) -> list[str]:
        prefs = PreferencesOut(fishing_types=list(kinds) or None)
        out = personalize(envelope, prefs, now=_NO_HOUR_EFFECT).recommendations or {}
        return [pick["id"] for pick in out["species"]]

    # Surf anglers: shore fish only, unchanged.
    assert picks(FishingType.SURF) == shore_ids
    assert picks() == shore_ids
    # Inshore boat only: boat fish lead; never tidal-creek fish.
    boat = picks(FishingType.INSHORE)
    assert set(boat) & boat_ids and not set(boat) & tidal_ids
    # Surf and an inshore boat: the lists take turns, shore first -- even
    # when shore fish score higher (condition bonuses boat fish never get).
    mixed = picks(FishingType.SURF, FishingType.INSHORE)
    assert mixed[0] in shore_ids and mixed[1] in boat_ids and mixed[2] in shore_ids
    # Kayak, wading, bridge: shore fish only -- the "tidal" list is
    # freshwater river fish, never a saltwater spot's pick.
    for kind in (FishingType.KAYAK, FishingType.WADE, FishingType.BRIDGE):
        assert picks(kind) == shore_ids
    # Inshore boat: boat fish join, freshwater ones still don't.
    assert not set(picks(FishingType.INSHORE)) & tidal_ids


def test_favorite_fish_lead_when_biting() -> None:
    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=80.0,
        water_temp_is_fallback=False,
        month=7,
    ).model_dump(mode="json")
    envelope = _envelope().model_copy(update={"recommendations": guidance})
    shore = [pick["id"] for pick in guidance["species"]]
    # Tarpon (shore) and mahi (a boat fish) are biting in Florida in July;
    # winter flounder isn't here at all.
    favorites = ["mahi-mahi-dolphinfish", "winter-flounder", "tarpon"]
    out = personalize(envelope, PreferencesOut(favorite_species=favorites))
    picks = (out.recommendations or {})["species"]
    ids = [pick["id"] for pick in picks]
    assert ids[0] in {"mahi-mahi-dolphinfish", "tarpon"}
    assert {"mahi-mahi-dolphinfish", "tarpon"} <= set(ids)
    assert "winter-flounder" not in ids
    assert len(ids) == len(shore)
    fav = next(pick for pick in picks if pick["id"] == "tarpon")
    assert "One of your fish" in fav["reasons"] and fav["matches_profile"]


def test_your_window_skips_hours_that_have_passed() -> None:
    """At 9 AM a 6-7 AM dawn window is over; the next stretch is used."""
    from app.domain.preferences import FishingTime

    prefs = PreferencesOut(fishing_times=[FishingTime.DAWN, FishingTime.EVENING])
    nine_am = datetime(2026, 11, 17, 14, 0, tzinfo=UTC)  # 9 AM Eastern
    out = personalize(_timed_envelope(), prefs, now=nine_am)
    assert out.hourly_outlook is not None
    window = out.hourly_outlook["your_window"]
    assert window["start"][11:13] == "18"


def _styled_envelope() -> ForecastEnvelope:
    envelope = _envelope(wind=[5, 10], waves=[4, 6])
    assert envelope.conditions is not None
    envelope.conditions["score_by_style"] = {
        "surf": {"verdict": "Fair", "score": 50, "summary": "Rough surf."},
        "pier": {"verdict": "Good", "score": 66, "summary": "Moderate wind."},
        "kayak": {"verdict": "Challenging", "score": 40, "summary": "Rough."},
    }
    return envelope


def test_scored_for_the_main_style() -> None:
    from app.domain.preferences import FishingType

    out = personalize(
        _styled_envelope(), PreferencesOut(fishing_types=[FishingType.PIER])
    )
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Good"
    assert out.conditions["score"]["style"] == "pier"
    assert "style_hint" not in out.conditions


def test_another_style_with_a_better_day_is_mentioned() -> None:
    from app.domain.preferences import FishingType

    out = personalize(
        _styled_envelope(),
        PreferencesOut(
            fishing_types=[FishingType.SURF, FishingType.KAYAK, FishingType.PIER]
        ),
    )
    assert out.conditions is not None
    assert out.conditions["score"]["style"] == "surf"
    assert out.conditions["style_hint"] == {
        "style": "pier",
        "verdict": "Good",
        "score": 66,
    }


def test_old_envelopes_without_style_scores_are_unchanged() -> None:
    from app.domain.preferences import FishingType

    envelope = _envelope(wind=[5, 10], waves=[1, 2])
    out = personalize(envelope, PreferencesOut(fishing_types=[FishingType.KAYAK]))
    assert out.conditions == envelope.conditions


def test_no_hint_when_the_better_day_is_still_bad() -> None:
    from app.domain.preferences import FishingType

    envelope = _styled_envelope()
    assert envelope.conditions is not None
    envelope.conditions["score_by_style"]["surf"]["verdict"] = "Poor"
    envelope.conditions["score_by_style"]["pier"]["verdict"] = "Challenging"
    out = personalize(
        envelope, PreferencesOut(fishing_types=[FishingType.SURF, FishingType.PIER])
    )
    assert out.conditions is not None
    assert "style_hint" not in out.conditions


def test_todays_outlook_matches_the_styled_headline() -> None:
    from app.domain.preferences import FishingType

    envelope = _styled_envelope()
    assert envelope.conditions is not None
    envelope.conditions["days"] = [
        {"label": "Today", "score": 50, "verdict": "Fair"},
        {"label": "Tomorrow", "score": 70, "verdict": "Good"},
    ]
    out = personalize(envelope, PreferencesOut(fishing_types=[FishingType.PIER]))
    assert out.conditions is not None
    assert out.conditions["days"][0]["verdict"] == "Good"
    assert out.conditions["days"][0]["score"] == 66
    assert out.conditions["days"][1]["verdict"] == "Good"
    assert envelope.conditions["days"][0]["verdict"] == "Fair"  # not mutated


def test_hint_respects_comfort_limits() -> None:
    from app.domain.preferences import FishingType

    envelope = _styled_envelope()  # wind 5-10, surf 4-6; surf Fair, pier Good
    out = personalize(
        envelope,
        PreferencesOut(
            fishing_types=[FishingType.SURF, FishingType.PIER], surf_threshold_ft=3
        ),
    )
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Challenging"
    assert out.conditions["style_hint"]["verdict"] == "Fair"
    assert out.conditions["style_hint"]["score"] is None

    envelope = _styled_envelope()
    assert envelope.conditions is not None
    envelope.conditions["score_by_style"]["pier"]["verdict"] = "Fair"
    out = personalize(
        envelope,
        PreferencesOut(
            fishing_types=[FishingType.SURF, FishingType.PIER], surf_threshold_ft=3
        ),
    )
    assert out.conditions is not None
    assert "style_hint" not in out.conditions


def test_todays_outlook_carries_the_comfort_downgrade() -> None:
    from app.domain.preferences import FishingType

    envelope = _styled_envelope()
    assert envelope.conditions is not None
    envelope.conditions["days"] = [{"label": "Today", "score": 50, "verdict": "Fair"}]
    out = personalize(
        envelope,
        PreferencesOut(fishing_types=[FishingType.PIER], surf_threshold_ft=3),
    )
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Fair"  # Good, down a level
    assert out.conditions["days"][0]["verdict"] == "Fair"


def test_every_outlook_day_is_rated_for_the_main_style() -> None:
    from app.domain.preferences import FishingType

    envelope = _styled_envelope()
    assert envelope.conditions is not None
    envelope.conditions["days"] = [
        {"label": "Today", "score": 50, "verdict": "Fair"},
        {
            "label": "Tomorrow",
            "score": 30,
            "verdict": "Poor",
            "score_by_style": {
                "surf": {"score": 30, "verdict": "Poor"},
                "pier": {"score": 55, "verdict": "Fair"},
            },
        },
        {"label": "Sun", "score": 70, "verdict": "Good"},  # cached before styles
    ]
    out = personalize(envelope, PreferencesOut(fishing_types=[FishingType.PIER]))
    assert out.conditions is not None
    days = out.conditions["days"]
    assert (days[0]["verdict"], days[1]["verdict"], days[2]["verdict"]) == (
        "Good",
        "Fair",
        "Good",
    )
    assert days[1]["score"] == 55


def test_merged_picks_never_put_a_lower_tier_first() -> None:
    from app.domain.guidance import build_fishing_guidance
    from app.domain.personalize import _tier
    from app.domain.preferences import FishingType

    order = {"prime": 0, "good": 1, "fair": 2}
    for region, temp, month in (("gulf", 67.0, 11), ("atlantic_south", 80.0, 7)):
        guidance = build_fishing_guidance(
            region=region,
            water_temp_f=temp,
            water_temp_is_fallback=False,
            month=month,
            coast="gulf",
            wind_direction="E",
            wind_range_kt=(5.0, 10.0),
            wave_range_ft=(2.0, 3.0),
        ).model_dump(mode="json")
        envelope = _envelope().model_copy(update={"recommendations": guidance})
        for kinds in ([FishingType.KAYAK], [FishingType.SURF, FishingType.INSHORE]):
            out = personalize(envelope, PreferencesOut(fishing_types=kinds))
            tiers = [
                order[_tier(p["score"])] for p in (out.recommendations or {})["species"]
            ]
            assert tiers == sorted(tiers), (region, kinds, tiers)


def test_a_starred_freshwater_fish_does_not_join_saltwater_picks() -> None:
    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region="gulf", water_temp_f=70.0, water_temp_is_fallback=False, month=5
    ).model_dump(mode="json")
    envelope = _envelope().model_copy(update={"recommendations": guidance})
    out = personalize(envelope, PreferencesOut(favorite_species=["largemouth-bass"]))
    ids = [pick["id"] for pick in (out.recommendations or {})["species"]]
    assert "largemouth-bass" not in ids


def test_boat_only_anglers_follow_boat_seasons() -> None:
    """Open from shore but closed from a boat: release-only for someone who
    only fishes from a kayak or boat, still a pick for a shore angler."""
    pick = {
        "id": "cabezon",
        "name": "Cabezon",
        "score": 70,
        "tier": "good",
        "reasons": [],
        "explanation": "",
        "bait": "",
        "rig": "",
        "hook_size": "",
        "lures": "",
        "sinker": "",
        "regulation": {
            "state": "CA",
            "as_of": "2026-11",
            "possibly_outdated": False,
            "season_status": "open",
            "boat_season_status": "closed",
        },
    }
    envelope = _envelope().model_copy(
        update={
            "recommendations": {"species": [pick], "release_species": []},
        }
    )
    kayak = personalize(envelope, PreferencesOut(fishing_types=[FishingType.KAYAK]))
    assert kayak.recommendations is not None
    assert kayak.recommendations["species"] == []
    assert [p["id"] for p in kayak.recommendations["release_species"]] == ["cabezon"]
    shore = personalize(
        envelope, PreferencesOut(fishing_types=[FishingType.PIER, FishingType.KAYAK])
    )
    assert shore.recommendations is not None
    assert [p["id"] for p in shore.recommendations["species"]] == ["cabezon"]


def test_a_cached_forecast_is_rechecked_against_todays_rules() -> None:
    """Built on Oct 31 with Texas flounder open; served on Nov 2 (Texas closes
    all flounder Nov 1 - Dec 14): the pick is gone, not served stale."""
    from datetime import date as _date

    from app.domain.guidance import build_fishing_guidance
    from app.domain.personalize import legal_today
    from app.domain.regulation_areas import regulation_areas

    areas = regulation_areas("TX", 29.3, -94.8)
    guide = build_fishing_guidance(
        region="gulf",
        reg_areas=areas,
        water_temp_f=70.0,
        water_temp_is_fallback=True,
        month=10,
        state="TX",
        today=_date(2026, 10, 31),
        max_picks=10_000,
    )
    assert "southern-flounder" in {p.id for p in guide.species}
    envelope = _envelope().model_copy(
        update={
            "location": _envelope().location.model_copy(
                update={"timezone": "America/Chicago"}
            ),
            "recommendations": guide.model_dump(mode="json"),
        }
    )
    served = legal_today(envelope, now=datetime(2026, 11, 2, 18, tzinfo=UTC))
    assert served.recommendations is not None
    assert "southern-flounder" not in {
        p["id"] for p in served.recommendations["species"]
    }
    assert served.recommendations["legal_now"]["southern-flounder"] == "closed"


def test_release_list_drops_boat_fish_for_shore_anglers() -> None:
    def release(species_id: str) -> dict[str, object]:
        return {
            "id": species_id,
            "name": species_id,
            "score": 60,
            "tier": "fair",
            "reasons": [],
            "explanation": "",
            "bait": "",
            "rig": "",
            "hook_size": "",
            "lures": "",
            "sinker": "",
        }

    envelope = _envelope().model_copy(
        update={
            "recommendations": {
                "species": [],
                "release_species": [
                    release("blueline-tilefish"),
                    release("red-porgy"),
                    release("grass-porgy"),
                ],
            },
        }
    )
    shore = personalize(
        envelope, PreferencesOut(fishing_types=[FishingType.SURF, FishingType.PIER])
    )
    assert shore.recommendations is not None
    assert [p["id"] for p in shore.recommendations["release_species"]] == [
        "grass-porgy"
    ]
    boat = personalize(
        envelope, PreferencesOut(fishing_types=[FishingType.SURF, FishingType.INSHORE])
    )
    assert boat.recommendations is not None
    # Red porgy and tilefish live in federal waters, miles out: not for
    # an inshore boat either.
    assert [p["id"] for p in boat.recommendations["release_species"]] == ["grass-porgy"]
    unset = personalize(envelope, PreferencesOut())
    assert unset.recommendations is not None
    assert [p["id"] for p in unset.recommendations["release_species"]] == [
        "grass-porgy"
    ]


def test_without_boat_release_keeps_shore_fish() -> None:
    from app.domain.personalize import without_boat_release

    recs = {
        "species": [],
        "release_species": [{"id": "golden-tilefish"}, {"id": "grass-porgy"}],
    }
    assert [p["id"] for p in without_boat_release(recs)["release_species"]] == [
        "grass-porgy"
    ]
    assert recs["release_species"][0]["id"] == "golden-tilefish"  # not mutated


def test_tuna_quota_notices_reach_no_one() -> None:
    from app.api.v1.forecasts import personalized_with

    base = _envelope()
    envelope = base.model_copy(
        update={
            "conditions": {
                **(base.conditions or {}),
                "fishery_notices": [
                    {"title": "Angling Category Quota Transfer",
                     "fishery": "Atlantic Highly Migratory Species"},
                    {"title": "Red Snapper Season",
                     "fishery": "Snapper-Grouper Fishery of the South Atlantic Region"},
                ],
            }
        }
    )  # fmt: skip

    def titles(out: ForecastEnvelope) -> list[str]:
        return [n["title"] for n in (out.conditions or {})["fishery_notices"]]

    shore = personalize(envelope, PreferencesOut(fishing_types=[FishingType.SURF]))
    assert titles(shore) == ["Red Snapper Season"]
    # Offshore-only notices: the app is for inshore fishing, boats included.
    boat = personalize(envelope, PreferencesOut(fishing_types=[FishingType.INSHORE]))
    assert titles(boat) == ["Red Snapper Season"]
    assert titles(personalized_with(envelope, None)) == ["Red Snapper Season"]


def test_comfort_limits_lower_every_outlook_day() -> None:
    envelope = _envelope(wind=[5, 10], waves=[1, 2])
    conditions = dict(envelope.conditions or {})
    conditions["days"] = [
        {"label": "Today", "verdict": "Good", "wind_range_kt": [5, 10]},
        {"label": "Tue", "verdict": "Good", "wind_range_kt": [15, 25]},
        {"label": "Wed", "verdict": "Good", "wind_range_kt": [5, 10]},
    ]
    envelope = envelope.model_copy(update={"conditions": conditions})
    out = personalize(envelope, PreferencesOut(wind_threshold_kt=15))
    days = (out.conditions or {})["days"]
    assert days[0]["verdict"] == "Good" and "comfort_reasons" not in days[0]
    # Tuesday blows past the 15 kt limit: a level lower, and says why.
    assert days[1]["verdict"] == "Fair"
    assert days[1]["personalized_from"] == "Good"
    assert "your limit 15 kt" in days[1]["comfort_reasons"][0]
    assert days[2]["verdict"] == "Good"


def test_starred_fish_that_is_closed_stays_release_only() -> None:
    from datetime import date

    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region="atlantic_north",
        water_temp_f=48.0,
        water_temp_is_fallback=False,
        month=12,
        state="NY",
        today=date(2026, 12, 7),
    ).model_dump(mode="json")
    assert "winter-flounder" in {p["id"] for p in guidance["release_species"]}
    envelope = _envelope().model_copy(update={"recommendations": guidance})
    prefs = PreferencesOut(
        fishing_types=[FishingType.SURF], favorite_species=["winter-flounder"]
    )
    out = personalize(envelope, prefs, now=datetime(2026, 12, 7, 15, tzinfo=UTC))
    recs = out.recommendations or {}
    assert "winter-flounder" not in {p["id"] for p in recs["species"]}
    first = recs["release_species"][0]
    assert first["id"] == "winter-flounder"
    assert "One of your fish" in first["reasons"]
    assert first["regulation"]["season_status"] == "closed"


def test_starred_fish_keep_the_spots_rules_without_shore_picks() -> None:
    from datetime import date

    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region="atlantic_north",
        water_temp_f=48.0,
        water_temp_is_fallback=False,
        month=12,
        state="NY",
        today=date(2026, 12, 7),
    ).model_dump(mode="json")
    favorite = guidance["species"][0]["id"]
    # Nothing on the shore list to borrow a state from: the spot's own.
    emptied = {**guidance, "species": [], "release_species": []}
    envelope = _envelope().model_copy(update={"recommendations": emptied})
    out = personalize(
        envelope,
        PreferencesOut(favorite_species=[favorite]),
        now=datetime(2026, 12, 7, 15, tzinfo=UTC),
    )
    pick = (out.recommendations or {})["species"][0]
    assert pick["id"] == favorite and pick["regulation"]["state"] == "NY"


def test_fish_out_of_reach_stay_out_even_starred() -> None:
    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=80.0,
        water_temp_is_fallback=False,
        month=7,
    ).model_dump(mode="json")
    assert "skipjack-tuna" in {p["id"] for p in guidance["boat_species"]}
    envelope = _envelope().model_copy(update={"recommendations": guidance})
    starred = ["skipjack-tuna", "red-snapper"]

    def ids(*kinds: FishingType) -> set[str]:
        prefs = PreferencesOut(fishing_types=list(kinds), favorite_species=starred)
        recs = personalize(envelope, prefs).recommendations or {}
        return {p["id"] for p in recs["species"] + recs.get("release_species", [])}

    # From the surf: no boat fish, starred or not.
    assert not ids(FishingType.SURF) & set(starred)
    # An inshore boat: snapper, but no offshore-only tuna.
    inshore = ids(FishingType.INSHORE)
    assert "red-snapper" in inshore and "skipjack-tuna" not in inshore
    # A profile saved with the old "offshore" choice reads as inshore.
    legacy = PreferencesOut.model_validate({"fishing_types": ["offshore", "inshore"]})
    assert legacy.fishing_types == [FishingType.INSHORE]


def test_hours_and_day_windows_follow_the_main_style() -> None:
    hour = {
        "hour": 7,
        "time": "2026-11-17T07:00:00-05:00",
        "level": 40,
        "tag": "med",
        "peak": False,
        "reasons": ["Dawn"],
    }
    kayak_hour = {"level": 10, "tag": "low", "peak": False, "reasons": ["After dark"]}
    dusk = {"start": "2026-11-17T16:00:00-05:00", "end": "2026-11-17T18:00:00-05:00"}
    envelope = _envelope().model_copy(
        update={
            "hourly_outlook": {
                "hours": [hour],
                "styles": {"surf": [hour], "kayak": [kayak_hour]},
            },
            "conditions": {
                "score": {"verdict": "Good", "score": 70},
                "score_by_style": {"kayak": {"verdict": "Fair", "score": 50}},
                "days": [
                    {
                        "label": "Today",
                        "verdict": "Good",
                        "best_window": None,
                        "best_window_by_style": {"kayak": dusk},
                    }
                ],
            },
        }
    )
    out = personalize(envelope, PreferencesOut(fishing_types=[FishingType.KAYAK]))
    hourly = out.hourly_outlook or {}
    assert hourly["hours"][0]["level"] == 10
    assert hourly["hours"][0]["reasons"] == ["After dark"]
    assert hourly["style"] == "kayak" and "styles" not in hourly
    assert (out.conditions or {})["days"][0]["best_window"] == dusk

    # Signed out: the surf hours, and the per-style copies stay server-side.
    from app.domain.personalize import legal_today

    anonymous = legal_today(envelope, shore_only=True).hourly_outlook or {}
    assert anonymous["hours"][0]["level"] == 40 and "styles" not in anonymous


def test_dawn_and_evening_follow_the_days_sunrise_and_sunset() -> None:
    """A December day (sunrise 7, sunset 5 PM): dawn is 6-8 AM, not a
    pitch-dark 5 AM, and evening runs 3-6 PM."""
    from app.domain.personalize import TIME_HOURS, time_hours

    hours = [
        {"hour": h, "sun_event": {7: "sunrise", 17: "sunset"}.get(h)} for h in range(24)
    ]
    by_time = time_hours({"hours": hours})
    assert by_time["dawn"] == {6, 7, 8}
    assert by_time["evening"] == {15, 16, 17, 18}
    assert by_time["morning"] == {9, 10, 11}
    assert by_time["afternoon"] == {12, 13, 14}
    assert 5 in by_time["night"] and 19 in by_time["night"]
    # Every hour belongs to exactly one answer.
    covered = [h for group in by_time.values() for h in group]
    assert sorted(covered) == list(range(24))
    # No sunrise or sunset (polar day, or an older outlook): fixed hours.
    assert time_hours({"hours": [{"hour": h} for h in range(24)]}) == TIME_HOURS


def test_summer_evening_runs_later() -> None:
    from app.domain.personalize import time_hours

    hours = [
        {"hour": h, "sun_event": {6: "sunrise", 20: "sunset"}.get(h)} for h in range(24)
    ]
    by_time = time_hours({"hours": hours})
    assert by_time["evening"] == {18, 19, 20, 21}
    assert by_time["dawn"] == {5, 6, 7}
    assert by_time["afternoon"] == {12, 13, 14, 15, 16, 17}


def test_rain_and_cold_limits_flag_the_day() -> None:
    """Today's rain chance and high come from its outlook day; a later day
    is judged by its own forecast."""
    envelope = _envelope(wind=[5, 10], waves=[1, 2])
    conditions = dict(envelope.conditions or {})
    conditions["days"] = [
        {"label": "Today", "verdict": "Good", "precip_pct": 70, "high_f": 58},
        {"label": "Tue", "verdict": "Good", "precip_pct": 10, "high_f": 41},
        {"label": "Wed", "verdict": "Good", "precip_pct": 20, "high_f": 60},
    ]
    envelope = envelope.model_copy(update={"conditions": conditions})
    prefs = PreferencesOut(rain_limit_pct=40, min_air_temp_f=45)
    out = personalize(envelope, prefs)
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Fair"
    assert out.conditions["comfort"]["reasons"] == [
        "70% chance of rain (your limit 40%)"
    ]
    days = out.conditions["days"]
    assert days[1]["verdict"] == "Fair"
    assert days[1]["comfort_reasons"] == ["a high of 41°F (your limit 45°F)"]
    assert days[2]["verdict"] == "Good"


def test_no_rain_or_temperature_forecast_is_never_a_breach() -> None:
    prefs = PreferencesOut(rain_limit_pct=0, min_air_temp_f=90)
    assert comfort_breaches({"precip_pct": None, "high_f": None}, prefs) == []


def test_moving_water_skips_slack_around_the_turns() -> None:
    from app.domain.preferences import FishingTime, TidePreference

    prefs = PreferencesOut(
        fishing_times=[FishingTime.MORNING, FishingTime.AFTERNOON],
        tide_preference=TidePreference.MOVING,
    )
    out = personalize(_timed_envelope(), prefs, now=_TIMED_NOW)
    assert out.hourly_outlook is not None
    window = out.hourly_outlook["your_window"]
    # 10-11 AM is prime and the tide is falling hard after the 8 AM high.
    assert (window["start"][11:13], window["end"][11:13]) == ("10", "11")
    assert "moving water (your preference)" in window["reasons"]


def test_west_coast_and_flatfish_groups_tag_the_catalogue() -> None:
    """The salmon, flatfish and rockfish groups cover their fish by name,
    and only theirs: a striped bass (an East Coast "rockfish") isn't one."""
    import json
    from pathlib import Path

    from app.domain import guidance

    path = Path(guidance.__file__).parent.parent / "data" / "guidance_species.json"
    by_id = {s["id"]: s for s in json.loads(path.read_text())["species"]}
    assert "salmon" in by_id["chinook-salmon"]["targets"]
    assert "salmon" in by_id["steelhead-trout-sea-run-rainbow"]["targets"]
    assert "flatfish" in by_id["pacific-halibut"]["targets"]
    assert "flatfish" in by_id["southern-flounder"]["targets"]
    assert "rockfish" in by_id["lingcod"]["targets"]
    assert "rockfish" in by_id["cabezon"]["targets"]
    striped = next(
        s for s in by_id.values() if s["name"].lower().startswith("striped bass")
    )
    assert "rockfish" not in striped["targets"]


def test_flatfish_group_boosts_halibut_with_its_own_label() -> None:
    from app.domain.preferences import TargetGroup

    env = _guided_envelope()
    recs = dict(env.recommendations or {})
    recs["species"] = [
        _pick("lingcod", 70, ["structure", "rockfish"]),
        _pick("pacific-halibut", 64, ["bottom", "flatfish"]),
    ]
    out = personalize(
        env.model_copy(update={"recommendations": recs}),
        PreferencesOut(target_groups=[TargetGroup.FLATFISH]),
    )
    assert out.recommendations is not None
    species = out.recommendations["species"]
    assert species[0]["id"] == "pacific-halibut"
    assert "Matches what you fish for (flatfish)" in species[0]["reasons"]


def test_fly_angler_scores_a_windy_day_lower_and_says_why() -> None:
    from app.domain.preferences import FishingMethod

    out = personalize(
        _envelope(wind=[12, 18], waves=[1, 2]),
        PreferencesOut(fishing_methods=[FishingMethod.FLY]),
    )
    assert out.conditions is not None
    score = out.conditions["score"]
    assert score["score"] == 58
    assert score["verdict"] == "Fair"
    assert score["factors"][0] == {
        "impact": -12,
        "description": "Wind up to 18 kt: hard fly casting",
    }


def _score(envelope: ForecastEnvelope, prefs: PreferencesOut) -> int:
    conditions = personalize(envelope, prefs).conditions
    assert conditions is not None
    return int(conditions["score"]["score"])


def test_method_wind_uses_the_way_of_fishing_the_wind_suits_best() -> None:
    from app.domain.preferences import FishingMethod

    # Fly and bottom fishing: on a windy day they can soak bait instead.
    both = PreferencesOut(fishing_methods=[FishingMethod.FLY, FishingMethod.BOTTOM])
    assert _score(_envelope(wind=[12, 18]), both) == 70
    # Fly and lure casting: the milder casting penalty counts.
    casting = PreferencesOut(fishing_methods=[FishingMethod.FLY, FishingMethod.CASTING])
    assert _score(_envelope(wind=[12, 18]), casting) == 65
    # Light wind costs a fly angler nothing.
    fly = PreferencesOut(fishing_methods=[FishingMethod.FLY])
    assert _score(_envelope(wind=[4, 8]), fly) == 70


def test_drifting_needs_some_wind() -> None:
    from app.domain.preferences import FishingMethod

    out = personalize(
        _envelope(wind=[0, 2]),
        PreferencesOut(fishing_methods=[FishingMethod.DRIFTING]),
    )
    assert out.conditions is not None
    assert out.conditions["score"]["score"] == 66
    assert (
        "too little wind to drift"
        in out.conditions["score"]["factors"][0]["description"]
    )


def test_method_wind_never_raises_a_capped_verdict() -> None:
    from app.domain.preferences import FishingMethod

    env = _envelope(wind=[12, 18])
    conditions = dict(env.conditions or {})
    # A storm cap held a 70 at Fair.
    conditions["score"] = {"verdict": "Fair", "score": 70, "summary": ""}
    out = personalize(
        env.model_copy(update={"conditions": conditions}),
        PreferencesOut(fishing_methods=[FishingMethod.CASTING]),
    )
    assert out.conditions is not None
    assert out.conditions["score"]["verdict"] == "Fair"
    assert out.conditions["score"]["score"] == 65


def test_method_wind_lowers_windy_outlook_days_too() -> None:
    from app.domain.preferences import FishingMethod

    envelope = _envelope(wind=[5, 10])
    conditions = dict(envelope.conditions or {})
    conditions["days"] = [
        {"label": "Today", "score": 70, "verdict": "Good", "wind_range_kt": [5, 10]},
        {"label": "Tue", "score": 70, "verdict": "Good", "wind_range_kt": [15, 25]},
    ]
    out = personalize(
        envelope.model_copy(update={"conditions": conditions}),
        PreferencesOut(fishing_methods=[FishingMethod.FLY]),
    )
    days = (out.conditions or {})["days"]
    assert days[0]["score"] == 70 and days[0]["verdict"] == "Good"
    assert days[1]["score"] == 50 and days[1]["verdict"] == "Fair"
    assert days[1]["method_wind"] == "too windy for most fly casting"
    assert "method_wind" not in days[0]


def test_fly_angler_window_stays_out_of_windy_hours() -> None:
    from app.domain.preferences import FishingMethod, FishingTime

    envelope = _timed_envelope()
    outlook = dict(envelope.hourly_outlook or {})
    # A calm morning, a sea breeze by late morning.
    outlook["hours"] = [
        {**h, "wind_kt": 6 if h["hour"] < 9 else 17} for h in outlook["hours"]
    ]
    envelope = envelope.model_copy(update={"hourly_outlook": outlook})
    morning = [FishingTime.DAWN, FishingTime.MORNING]
    fly = personalize(
        envelope,
        PreferencesOut(fishing_times=morning, fishing_methods=[FishingMethod.FLY]),
        now=_TIMED_NOW,
    ).hourly_outlook
    assert fly is not None
    window = fly["your_window"]
    # 10-11 AM is prime but blowing 17 kt; the calm dawn wins.
    assert (window["start"][11:13], window["end"][11:13]) == ("06", "07")
    assert "wind 10 kt or less for casting" in window["reasons"]
    # A bait angler keeps the prime hours.
    bait = personalize(
        envelope,
        PreferencesOut(fishing_times=morning, fishing_methods=[FishingMethod.BOTTOM]),
        now=_TIMED_NOW,
    ).hourly_outlook
    assert bait is not None
    assert bait["your_window"]["start"][11:13] == "10"


def _bait_fish_envelope() -> ForecastEnvelope:
    envelope = _guided_envelope()
    recs = dict(envelope.recommendations or {})
    recs["species"] = [
        {**_pick("sheepshead", 74, ["structure"]), "lures": "Rarely taken on lures"},
        _pick("bluefish", 70, ["pelagic"]),
        _pick("red-drum", 66, ["bottom"]),
    ]
    return envelope.model_copy(update={"recommendations": recs})


def test_lure_angler_moves_bait_fish_down_with_reason() -> None:
    out = personalize(
        _bait_fish_envelope(),
        PreferencesOut(uses_live_bait=GearUse.NO, uses_cut_bait=GearUse.NO),
    )
    assert out.recommendations is not None
    species = out.recommendations["species"]
    assert [p["id"] for p in species] == ["bluefish", "red-drum", "sheepshead"]
    assert species[2]["score"] == 59
    assert species[2]["bait_mostly"] is True
    assert "Mostly caught on bait, not lures" in species[2]["reasons"]
    assert "bait_mostly" not in species[0]


def test_lure_methods_count_unless_they_say_yes_to_bait() -> None:
    from app.domain.personalize import lure_only
    from app.domain.preferences import FishingMethod

    fly = [FishingMethod.FLY, FishingMethod.CASTING]
    assert lure_only(PreferencesOut(fishing_methods=fly))
    assert not lure_only(PreferencesOut(fishing_methods=fly, uses_cut_bait=GearUse.YES))
    assert not lure_only(
        PreferencesOut(fishing_methods=[FishingMethod.CASTING, FishingMethod.BOTTOM])
    )
    assert not lure_only(PreferencesOut())


def test_bait_angler_keeps_bait_fish_where_they_were() -> None:
    out = personalize(_bait_fish_envelope(), PreferencesOut(uses_cut_bait=GearUse.YES))
    assert out.recommendations is not None
    assert out.recommendations["species"][0]["id"] == "sheepshead"


def test_a_zero_limit_saved_before_counts_as_no_limit() -> None:
    """Rows saved with 0 before 0 meant "no limit" don't flag every day."""
    prefs = PreferencesOut.model_validate(
        {"wind_threshold_kt": 0.0, "surf_threshold_ft": 0.0, "rain_limit_pct": 0}
    )
    assert prefs.wind_threshold_kt is None
    assert prefs.surf_threshold_ft is None
    assert prefs.rain_limit_pct is None
    assert (
        comfort_breaches(
            {"wind_range_kt": [5, 10], "wave_range_ft": [1, 2], "precip_pct": 20}, prefs
        )
        == []
    )


def _eating_envelope() -> ForecastEnvelope:
    envelope = _guided_envelope()
    recs = dict(envelope.recommendations or {})
    recs["species"] = [
        {**_pick("ladyfish", 74, ["gamefish"]), "table_fare": "rarely"},
        {
            **_pick("spot", 70, ["bottom"]),
            "table_fare": "good",
            "regulation": {"state": "NC", "season_status": "open"},
        },
        {**_pick("red-drum", 69, ["inshore_slam"]), "table_fare": "good"},
    ]
    return envelope.model_copy(update={"recommendations": recs})


def test_a_keeper_sees_fish_commonly_kept_to_eat_move_up() -> None:
    from app.domain.preferences import KeepFish

    out = personalize(
        _eating_envelope(), PreferencesOut(keep_fish=KeepFish.KEEP), now=_NO_HOUR_EFFECT
    )
    assert out.recommendations is not None
    species = out.recommendations["species"]
    assert [p["id"] for p in species] == ["spot", "red-drum", "ladyfish"]
    assert species[0]["good_eating"] is True
    assert "Commonly kept to eat (season open here this month)" in species[0]["reasons"]
    # No season known: no claim about it.
    assert "Commonly kept to eat" in species[1]["reasons"]
    assert "good_eating" not in species[2]


def test_catch_and_release_gets_release_tips_and_no_eating_boost() -> None:
    from app.domain.preferences import KeepFish

    out = personalize(_eating_envelope(), PreferencesOut(keep_fish=KeepFish.RELEASE))
    assert out.recommendations is not None
    assert out.recommendations["species"][0]["id"] == "ladyfish"
    assert out.recommendations["pack"]["rows"][-1]["label"] == "Releasing"


def _tackle_envelope() -> ForecastEnvelope:
    envelope = _guided_envelope()
    recs = dict(envelope.recommendations or {})
    recs["species"] = [
        {**_pick("bull-shark", 80, ["shark"]), "tackle": "heavy"},
        {**_pick("red-drum", 75, ["inshore_slam"]), "tackle": "medium"},
        {**_pick("spot", 70, ["bottom"]), "tackle": "light"},
    ]
    recs["pack"] = {
        "headline": "Today",
        "rows": [{"kind": "weight", "label": "Weight", "value": "2-4 oz pyramid"}],
    }
    return envelope.model_copy(update={"recommendations": recs})


def test_fish_for_heavier_tackle_move_down_but_stay() -> None:
    from app.domain.preferences import Tackle

    out = personalize(
        _tackle_envelope(), PreferencesOut(tackle=Tackle.LIGHT), now=_NO_HOUR_EFFECT
    )
    assert out.recommendations is not None
    species = out.recommendations["species"]
    assert [p["id"] for p in species] == ["spot", "bull-shark", "red-drum"]
    assert species[1]["heavy_for_tackle"] is True
    assert (
        "Usually fished with heavy rod and line, heavier than your light gear"
        in species[1]["reasons"]
    )
    assert "heavy_for_tackle" not in species[0]
    weight = next(
        row["value"]
        for row in out.recommendations["pack"]["rows"]
        if row["kind"] == "weight"
    )
    assert "more than most light rods cast well" in weight

    medium = personalize(
        _tackle_envelope(), PreferencesOut(tackle=Tackle.MEDIUM), now=_NO_HOUR_EFFECT
    )
    assert medium.recommendations is not None
    ids = [p["id"] for p in medium.recommendations["species"]]
    assert ids == ["red-drum", "spot", "bull-shark"]
    # Medium gear casts that weight: no note.
    assert not any(
        "cast well" in row["value"] for row in medium.recommendations["pack"]["rows"]
    )

    heavy = personalize(_tackle_envelope(), PreferencesOut(tackle=Tackle.HEAVY))
    assert heavy.recommendations is not None
    assert heavy.recommendations["species"][0]["id"] == "bull-shark"


def test_sinker_weights_read_fractions_and_pounds() -> None:
    from app.domain.personalize import _max_ounces

    assert _max_ounces("2-4 oz pyramid") == 4
    assert _max_ounces("1/4-1/2 oz split shot") == 0.5
    assert _max_ounces("8 oz to 1 lb bank sinker") == 16
    assert _max_ounces("None") is None


def test_deep_and_offshore_boat_fish_are_out_of_an_inshore_boats_reach() -> None:
    from app.domain.personalize import unreachable_ids

    out = unreachable_ids({"inshore"})
    # Deep-drop and offshore-trolling fish, not just federal-waters ones.
    for fish in (
        "sablefish-black-cod",
        "longspine-thornyhead",
        "opakapaka-pink-snapper",
        "striped-marlin",
        "yellowfin-tuna",
    ):
        assert fish in out, fish
    # An inshore boat's reef and nearshore fish stay in reach.
    for fish in ("red-snapper", "gag-grouper", "canary-rockfish", "white-seabass"):
        assert fish not in out, fish
    # Blue-water fish and boat fish fished hundreds of feet down, whose rig
    # text never says "offshore".
    for fish in (
        "mahi-mahi-dolphinfish",
        "wahoo",
        "blackfin-tuna",
        "dover-sole",
        "walleye-pollock",
        "dusky-rockfish",
        "pacific-halibut",
    ):
        assert fish in out, fish


def test_season_line_counts_only_the_fish_you_fish_for() -> None:
    """Three fish in their best water, none of them bottom fish: the
    general "Good season" doesn't hold for a bottom-fish angler."""
    from app.domain.preferences import TargetGroup

    envelope = _guided_envelope()
    conditions = dict(envelope.conditions or {})
    conditions["water_temperature"] = {"value": 65.0, "unit": "degF"}
    conditions["score"] = {
        "verdict": "Good",
        "score": 68,
        "summary": "",
        "factors": [
            {
                "impact": 6,
                "description": "Good season: 3 fish in their best water at 65°F",
            }
        ],
    }
    recommendations = dict(envelope.recommendations or {})
    recommendations["species"] = [
        _pick("bluefish", 80, ["pelagic"]),
        _pick("spanish-mackerel", 75, ["pelagic"]),
        _pick("false-albacore", 72, ["pelagic"]),
    ]
    # Every fish in season here, not just the top picks: the bottom fish
    # rank below them but still count.
    recommendations["season_fish"] = [
        {"id": "bluefish", "score": 80, "targets": ["pelagic"]},
        {"id": "spanish-mackerel", "score": 75, "targets": ["pelagic"]},
        {"id": "false-albacore", "score": 72, "targets": ["pelagic"]},
        {"id": "spot", "score": 40, "targets": ["bottom"]},
        {"id": "golden-tilefish", "score": 90, "targets": ["bottom"], "boat": True},
    ]
    envelope = envelope.model_copy(
        update={"conditions": conditions, "recommendations": recommendations}
    )

    out = personalize(envelope, PreferencesOut(target_groups=[TargetGroup.BOTTOM]))
    assert out.conditions is not None
    score = out.conditions["score"]
    lines = [f["description"] for f in score["factors"]]
    assert lines == [
        "Slow season for what you fish for: few in their best water at 65°F"
    ]
    assert score["score"] == 68 - 6 - 2
    assert score["verdict"] == "Fair"  # 60, under Good's 64

    # An inshore boat counts boat fish in reach; tilefish is offshore.
    from app.domain.preferences import FishingType

    boat = personalize(
        envelope,
        PreferencesOut(
            target_groups=[TargetGroup.BOTTOM], fishing_types=[FishingType.INSHORE]
        ),
    )
    assert boat.conditions is not None
    assert boat.conditions["score"]["factors"][0]["description"].startswith(
        "Slow season for what you fish for"
    )

    # No target groups: the spot's general season line stays.
    plain = personalize(envelope, PreferencesOut())
    assert plain.conditions is not None
    assert plain.conditions["score"]["score"] == 68


def test_closed_season_fish_count_for_a_catch_and_release_angler() -> None:
    """Flounder closed to keeping in December: a keeper is told so, while
    someone who lets them go still has a flounder day."""
    from app.domain.preferences import KeepFish, TargetGroup

    envelope = _guided_envelope()
    conditions = dict(envelope.conditions or {})
    conditions["water_temperature"] = {"value": 60.0, "unit": "degF"}
    conditions["score"] = {
        "verdict": "Good",
        "score": 70,
        "summary": "",
        "factors": [
            {
                "impact": 6,
                "description": "Good season: 4 fish in their best water at 60°F",
            }
        ],
    }
    recommendations = dict(envelope.recommendations or {})
    recommendations["season_fish"] = [
        {"id": "bluefish", "score": 80, "targets": ["pelagic"]},
        {
            "id": "southern-flounder",
            "score": 74,
            "targets": ["flatfish"],
            "release_only": True,
        },
    ]
    envelope = envelope.model_copy(
        update={"conditions": conditions, "recommendations": recommendations}
    )

    def season(keep: KeepFish | None) -> str:
        out = personalize(
            envelope,
            PreferencesOut(target_groups=[TargetGroup.FLATFISH], keep_fish=keep),
        )
        assert out.conditions is not None
        return out.conditions["score"]["factors"][0]["description"]

    assert season(KeepFish.KEEP) == (
        "What you fish for is closed to keeping here now (catch and release only)"
    )
    assert season(KeepFish.RELEASE) == (
        "1 of what you fish for in their best water at 60°F"
    )


def test_storm_cap_lifts_when_storms_miss_usual_hours() -> None:
    """Storms likely at 7-10 PM don't cap a dawn-and-morning angler's day,
    but still do for an evening angler."""
    from datetime import date as _date

    from app.domain.personalize import _apply_storm_hours

    conditions = {
        "score": {
            "score": 47,
            "verdict": "Challenging",
            "factors": [
                {"impact": -15, "description": "Thunderstorms likely 7 PM–10 PM"},
                {"impact": 8, "description": "Dawn bite window"},
            ],
            "summary": "",
            "storm_cap_from": 62,
        },
        "days": [
            {
                "date": "2026-07-01",
                "storms": [
                    {
                        "start": "2026-07-01T19:00:00-04:00",
                        "end": "2026-07-01T22:00:00-04:00",
                        "max_pct": 60,
                    }
                ],
            }
        ],
    }
    today = _date(2026, 7, 1)
    tz = "America/New_York"
    morning = _apply_storm_hours(conditions, {5, 6, 7, 8, 9, 10}, today, tz)
    assert morning["score"]["score"] == 71
    assert morning["score"]["verdict"] == "Good"
    storm = next(
        f for f in morning["score"]["factors"] if f["description"].startswith("Thunder")
    )
    assert storm == {
        "impact": -6,
        "description": "Thunderstorms likely 7 PM\u201310 PM, outside your usual hours",
    }
    evening = _apply_storm_hours(conditions, {18, 19, 20}, today, tz)
    assert evening["score"]["score"] == 47
    assert _apply_storm_hours(conditions, set(), today, tz)["score"]["score"] == 47


def test_storm_cap_is_recorded_only_when_it_lowers_the_score() -> None:
    from app.domain.scoring import score_conditions

    capped = score_conditions(
        (5, 8), (1, 2), storms=True, storm_chance="likely", sky="clear"
    )
    calm = score_conditions((5, 8), (1, 2))
    assert capped.storm_cap_from is None or capped.storm_cap_from > (capped.score or 0)
    assert calm.storm_cap_from is None


def test_beginner_markdown_in_rough_conditions() -> None:
    from app.domain.personalize import _apply_beginner
    from app.domain.preferences import Experience

    conditions = {
        "score": {"score": 60, "verdict": "Fair", "factors": [], "style": "surf"},
        "wind_range_kt": [15, 22],
        "shore_wave_range_ft": [3, 4],
        "wave_range_ft": [6, 9],
    }
    out = _apply_beginner(conditions, PreferencesOut(experience=Experience.BEGINNER))
    assert out["score"]["score"] == 55
    assert out["score"]["factors"][0]["description"] == (
        "Harder going for a newer angler (wind up to 22 kt)"
    )
    # Their own wind limit speaks for them; the others aren't marked down.
    assert (
        _apply_beginner(
            conditions,
            PreferencesOut(experience=Experience.BEGINNER, wind_threshold_kt=25),
        )["score"]["score"]
        == 60
    )
    assert (
        _apply_beginner(conditions, PreferencesOut(experience=Experience.EXPERIENCED))[
            "score"
        ]["score"]
        == 60
    )


def _shortlisted_envelope() -> ForecastEnvelope:
    """Six bluefish-like picks on top, a flounder seventh (in the
    shortlist), as guidance caches them."""
    envelope = _guided_envelope()
    recs = dict(envelope.recommendations or {})
    recs["species"] = [_pick(f"top-{n}", 80 - n, ["pelagic"]) for n in range(6)]
    recs["more_species"] = [_pick("southern-flounder-x", 72, ["flatfish"])]
    return envelope.model_copy(update={"recommendations": recs})


def test_a_profile_reaches_past_the_top_six() -> None:
    from app.domain.preferences import TargetGroup

    out = personalize(
        _shortlisted_envelope(), PreferencesOut(target_groups=[TargetGroup.FLATFISH])
    )
    assert out.recommendations is not None
    ids = [p["id"] for p in out.recommendations["species"]]
    assert len(ids) == 6
    assert ids[0] == "southern-flounder-x"  # 72 + 10 beats 80
    assert "more_species" not in out.recommendations


def test_without_a_profile_only_the_top_six_show() -> None:
    from app.domain.personalize import legal_today

    out = legal_today(_shortlisted_envelope(), shore_only=True)
    assert out.recommendations is not None
    assert [p["id"] for p in out.recommendations["species"]] == [
        f"top-{n}" for n in range(6)
    ]
    assert "more_species" not in out.recommendations
    # A profile that changes nothing about the order shows the same six.
    plain = personalize(_shortlisted_envelope(), PreferencesOut())
    assert plain.recommendations is not None
    assert [p["id"] for p in plain.recommendations["species"]] == [
        f"top-{n}" for n in range(6)
    ]


def test_time_of_day_is_applied_when_served_not_when_built() -> None:
    """Red drum feed best in low light: lifted at dusk, marked down at
    midday, whenever the cached forecast was built."""
    from app.domain.personalize import legal_today

    envelope = _guided_envelope()
    tz = ZoneInfo(envelope.location.timezone)

    def picks_at(hour: int) -> dict[str, dict[str, Any]]:
        now = datetime(2026, 11, 14, hour, 30, tzinfo=tz)
        out = legal_today(envelope, now)
        assert out.recommendations is not None
        return {p["id"]: p for p in out.recommendations["species"]}

    noon, dusk = picks_at(12), picks_at(19)
    assert "Bites slower in midday sun" in noon["red-drum"]["reasons"]
    assert noon["red-drum"]["score"] == 65
    assert "Low light is its prime feeding time" in dusk["red-drum"]["reasons"]
    assert dusk["red-drum"]["score"] == 69
    # No light preference: untouched either way.
    assert noon["bluefish"]["score"] == dusk["bluefish"]["score"] == 70


def _screen_envelope(region: str, water: float, month: int) -> ForecastEnvelope:
    from app.domain.guidance import build_fishing_guidance

    guidance = build_fishing_guidance(
        region=region, water_temp_f=water, water_temp_is_fallback=False, month=month
    ).model_dump(mode="json")
    return _envelope().model_copy(update={"recommendations": guidance})


def test_a_fly_anglers_tackle_list_is_flies_not_sinker_rigs() -> None:
    from app.domain.preferences import FishingMethod

    prefs = PreferencesOut(
        fishing_types=[FishingType.WADE], fishing_methods=[FishingMethod.FLY]
    )
    with_flies = 0
    for region, water, month in (
        ("alaska", 50.0, 7),
        ("atlantic_south", 72.0, 10),
        ("gulf", 70.0, 4),
        ("atlantic_north", 45.0, 1),
    ):
        out = personalize(
            _screen_envelope(region, water, month), prefs, now=_NO_HOUR_EFFECT
        ).recommendations
        assert out is not None
        pack = out.get("pack")
        if pack is None:
            # None of that day's fish is a fly-rod fish: no list, rather
            # than lead and bait hooks.
            continue
        with_flies += 1
        kinds = {row["kind"] for row in pack["rows"]}
        assert not kinds & {"weight", "hook", "bait"}, (region, pack)
        text = " ".join(row["value"] for row in pack["rows"]).lower()
        assert "sinker" not in text and " oz" not in text, (region, text)
        assert pack["headline"].startswith("Flies for ")
        assert any(row["label"] == "Flies" for row in pack["rows"])
        # A fish that takes a fly leads the list.
        assert "Often taken on a fly" in out["species"][0]["reasons"], region
    assert with_flies >= 2


def test_the_tackle_list_only_names_fish_in_the_final_list() -> None:
    from app.domain.preferences import FishingMethod, Tackle, TargetGroup

    for prefs in (
        PreferencesOut(),
        PreferencesOut(fishing_types=[FishingType.DOCK], tackle=Tackle.LIGHT),
        PreferencesOut(fishing_types=[FishingType.INSHORE]),
        PreferencesOut(
            fishing_types=[FishingType.KAYAK], fishing_methods=[FishingMethod.TROLLING]
        ),
        PreferencesOut(target_groups=[TargetGroup.FLATFISH]),
    ):
        for region, water, month in (
            ("atlantic_mid", 52.0, 12),
            ("pacific_south", 62.0, 1),
            ("pacific", 50.0, 1),
        ):
            out = personalize(
                _screen_envelope(region, water, month), prefs, now=_NO_HOUR_EFFECT
            ).recommendations
            assert out is not None and out.get("pack")
            names = [pick["name"] for pick in out["species"]]
            headline = out["pack"]["headline"].removeprefix("Tackle for ")
            named = [
                n.strip() for part in headline.split(" & ") for n in part.split(", ")
            ]
            assert all(name in names for name in named), (headline, names)
