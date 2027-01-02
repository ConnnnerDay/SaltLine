"""Sprint 35: fishing guidance (`app.domain.guidance`).

Characterizes the two parts of legacy `domain/species.py:_score_species`
this module ports (temperature fit 0-50, seasonal fit 0-30, threshold
30), the region gating, and the "every recommendation explains why"
contract.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime
from typing import Any

import pytest

from app.domain.guidance import (
    DISCLAIMER,
    MAX_PICKS,
    SCORE_THRESHOLD,
    GuidanceTier,
    _in_period,
    _season_points,
    _temperature_points,
    build_fishing_guidance,
    load_catalogue,
    local_month,
    regulation_for,
)

_RED_DRUM = next(s for s in load_catalogue() if s["id"] == "red-drum")


# --- catalogue -----------------------------------------------------------


def test_catalogue_is_curated_and_every_species_is_region_gated() -> None:
    catalogue = load_catalogue()
    # Every legacy fish once (variants merged, protected species left out).
    assert 500 <= len(catalogue) <= 700
    assert {species.get("access") for species in catalogue} <= {
        "shore",
        "boat",
        "tidal",
        "incidental",
        "protected",
    }
    assert len({species["id"] for species in catalogue}) == len(catalogue)
    regions = {
        "atlantic_north",
        "atlantic_mid",
        "atlantic_south",
        "gulf",
        "pacific",
        "pacific_south",
        "hawaii_conditions",
        "alaska",
    }
    for species in catalogue:
        assert species["regions"], species["id"]
        assert set(species["regions"]) <= regions, species["id"]
        assert species["temp_min"] <= species["temp_ideal_low"]
        assert species["temp_ideal_low"] <= species["temp_ideal_high"]
        assert species["temp_ideal_high"] <= species["temp_max"]
    # Every region has a real choice of fish, not a handful.
    for region in regions:
        assert sum(region in species["regions"] for species in catalogue) >= 20, region


def test_catalogue_ids_are_unique() -> None:
    ids = [species["id"] for species in load_catalogue()]
    assert len(ids) == len(set(ids))


def test_every_region_has_candidates() -> None:
    for region in (
        "atlantic_north",
        "atlantic_mid",
        "atlantic_south",
        "gulf",
        "pacific",
        "pacific_south",
        "hawaii_conditions",
    ):
        assert any(region in s["regions"] for s in load_catalogue()), region


# --- legacy scoring, ported unchanged --------------------------------------
# Red drum: min 45, ideal 55-85, max 92 (summer-water fix in
# scripts/guidance_corrections.py); peak [3,4,5,9,10,11], good [1,2,6,7,8,12].


@pytest.mark.parametrize(
    ("water_temp", "expected"),
    [
        (44.9, None),  # below survivable min: excluded
        (45.0, 0.0),  # at min: 0 of 50
        (50.0, 25.0),  # halfway from min to ideal low
        (55.0, 50.0),  # ideal low
        (65.0, 50.0),  # inside ideal
        (85.0, 50.0),  # ideal high
        (88.5, 25.0),  # halfway from ideal high to max
        (92.0, 0.0),  # at max
        (92.1, None),  # above max: excluded
    ],
)
def test_temperature_points_match_legacy(
    water_temp: float, expected: float | None
) -> None:
    assert _temperature_points(_RED_DRUM, water_temp) == expected


@pytest.mark.parametrize(("month", "expected"), [(10, 30.0), (7, 15.0)])
def test_season_points_match_legacy(month: int, expected: float) -> None:
    assert _season_points(_RED_DRUM, month) == expected


def test_off_season_costs_season_points() -> None:
    tautog = next(s for s in load_catalogue() if s["id"] == "tautog")
    off_month = next(
        m
        for m in range(1, 13)
        if m not in tautog["peak_months"] + tautog["good_months"]
    )
    # Below an in-season fish in the same water, not just level with it.
    assert _season_points(tautog, off_month) < 0


# --- build_fishing_guidance ----------------------------------------------


def _guidance(**overrides: object):  # type: ignore[no-untyped-def]
    kwargs: dict[str, object] = {
        "region": "atlantic_mid",
        "water_temp_f": 65.0,
        "water_temp_is_fallback": False,
        "month": 10,
    }
    kwargs.update(overrides)
    return build_fishing_guidance(**kwargs)  # type: ignore[arg-type]


def test_picks_are_sorted_capped_and_above_threshold() -> None:
    guidance = _guidance()
    scores = [pick.score for pick in guidance.species]
    assert scores == sorted(scores, reverse=True)
    assert 0 < len(scores) <= MAX_PICKS
    assert all(score >= SCORE_THRESHOLD for score in scores)


def test_red_drum_in_october_at_65f_is_a_good_pick_with_reasons() -> None:
    guidance = _guidance()
    red_drum = next(pick for pick in guidance.species if pick.id == "red-drum")
    assert red_drum.score == 83  # 50 temperature + 30 peak month + 3 fall run
    # In season at an ideal temperature is "good"; "prime" also needs
    # today's conditions in its favor.
    assert red_drum.tier is GuidanceTier.GOOD
    assert red_drum.reasons == [
        "Water 65°F is in its ideal 55–85°F range",
        "October is a peak month",
        # Aug-Nov spawners, but 65°F is below their 70-82°F spawning water.
        "Spawning season",
        "Fall red drum run: on now",
    ]
    assert red_drum.rig and red_drum.bait and red_drum.hook_size and red_drum.sinker


def test_only_species_offered_in_the_region_are_picked() -> None:
    pacific_ids = {s["id"] for s in load_catalogue() if "pacific" in s["regions"]}
    guidance = _guidance(region="pacific", water_temp_f=55.0, month=12)
    assert guidance.species
    assert {pick.id for pick in guidance.species} <= pacific_ids


def test_unknown_region_yields_no_picks_rather_than_guessing() -> None:
    assert _guidance(region="nowhere").species == []


def test_species_outside_survivable_range_are_excluded() -> None:
    # 90°F is above every Atlantic catalogue species' max except the
    # warm-water ones; red drum (max 85) must be absent.
    guidance = _guidance(region="atlantic_south", water_temp_f=90.0, month=8)
    assert "red-drum" not in {pick.id for pick in guidance.species}


def test_fallback_water_temperature_is_named_in_basis_and_reasons() -> None:
    guidance = _guidance(water_temp_is_fallback=True)
    assert guidance.basis.water_temp_is_fallback is True
    assert all("monthly average" in pick.reasons[0] for pick in guidance.species)


def test_cold_and_warm_explanations_split_at_65f() -> None:
    cold = next(p for p in _guidance(water_temp_f=60.0).species if p.id == "red-drum")
    warm = next(p for p in _guidance(water_temp_f=70.0).species if p.id == "red-drum")
    assert cold.explanation == _RED_DRUM["explanation_cold"]
    assert warm.explanation == _RED_DRUM["explanation_warm"]


@pytest.mark.parametrize(
    ("wave_range", "has_note"),
    [(None, False), ((1.0, 3.0), False), ((3.0, 4.0), True), ((4.0, 7.0), True)],
)
def test_tackle_note_only_for_rough_surf(
    wave_range: tuple[float, float] | None, has_note: bool
) -> None:
    guidance = _guidance(wave_range_ft=wave_range)
    assert (guidance.tackle_note is not None) is has_note


def test_disclaimer_always_present() -> None:
    assert _guidance().disclaimer == DISCLAIMER
    assert "regulations" in DISCLAIMER


def test_local_month_uses_location_timezone() -> None:
    # 2024-11-01 04:00 UTC is still Oct 31 in Los Angeles.
    now = datetime(2024, 11, 1, 4, 0, tzinfo=UTC)
    assert local_month(now, "America/Los_Angeles") == 10
    assert local_month(now, "America/New_York") == 11


# --- species calendar (legacy build_species_calendar) ----------------------


def test_calendar_lists_every_region_species_with_12_months() -> None:
    from app.domain.guidance import build_species_calendar, lives_in

    rows = build_species_calendar("atlantic_mid")
    region_ids = [
        s["id"]
        for s in load_catalogue()
        if lives_in(s, "atlantic_mid")
        and s.get("access", "shore") in ("shore", "tidal")
    ]
    assert [row.id for row in rows] == region_ids
    assert all(len(row.months) == 12 for row in rows)


def test_calendar_marks_peak_and_good_months_from_catalogue() -> None:
    from app.domain.guidance import CalendarLevel, build_species_calendar

    red_drum = next(
        r for r in build_species_calendar("atlantic_mid") if r.id == "red-drum"
    )
    assert red_drum.months[9] is CalendarLevel.PEAK  # October
    assert red_drum.months[6] is CalendarLevel.GOOD  # July


def test_calendar_blanks_months_too_far_outside_survivable_range() -> None:
    from app.domain.guidance import CalendarLevel, build_species_calendar

    # Red drum min is 45°F; legacy allows 5°F slack, so 39°F blanks the month.
    temps = {month: 65.0 for month in range(1, 13)} | {10: 39.0}
    red_drum = next(
        r for r in build_species_calendar("atlantic_mid", temps) if r.id == "red-drum"
    )
    assert red_drum.months[9] is CalendarLevel.NONE
    assert red_drum.months[3] is CalendarLevel.PEAK  # April unaffected


def test_guidance_includes_calendar() -> None:
    guidance = _guidance()
    assert guidance.calendar
    assert all(len(row.months) == 12 for row in guidance.calendar)


# --- regulations (legacy snapshot, provisional) ----------------------------


def test_regulation_for_known_species_and_state() -> None:
    from datetime import date

    from app.domain.guidance import regulation_for

    reg = regulation_for("red-drum", "NC", date(2026, 5, 1))
    assert reg is not None
    assert reg.state == "NC"
    assert reg.min_size and reg.bag_limit
    assert reg.source_url and reg.source_url.startswith("https://")
    assert reg.possibly_outdated is False  # one month after the snapshot


def test_regulation_is_flagged_outdated_after_six_months() -> None:
    from datetime import date

    from app.domain.guidance import load_regulations, regulation_for

    year, month = (int(p) for p in load_regulations()["as_of"].split("-"))
    later = date(year + 1, month, 1)
    # A fish still from the older snapshot: Kodiak isn't one of the Alaska
    # areas checked so far.
    reg = regulation_for("lingcod", "AK", later, frozenset({"AK:other"}))
    assert reg is not None and not reg.verified and reg.possibly_outdated is True
    # Verified rules age too: a check from November 2026 is due again by
    # mid-2027.
    fresh = regulation_for("red-drum", "NC", date(2026, 12, 1))
    stale = regulation_for("red-drum", "NC", date(2027, 7, 1))
    assert fresh is not None and fresh.verified and not fresh.possibly_outdated
    assert stale is not None and stale.possibly_outdated


def test_no_regulation_is_invented_for_a_missing_state() -> None:
    from datetime import date

    from app.domain.guidance import regulation_for

    assert regulation_for("red-drum", "ZZ", date(2026, 5, 1)) is None
    assert regulation_for("ulua-giant-trevally", "NC", date(2026, 5, 1)) is None


def test_picks_carry_their_state_regulation() -> None:
    from datetime import date

    guidance = _guidance(state="NC", today=date(2026, 5, 1))
    red_drum = next(pick for pick in guidance.species if pick.id == "red-drum")
    assert red_drum.regulation is not None
    assert red_drum.regulation.state == "NC"


def test_picks_have_no_regulation_without_a_state() -> None:
    assert all(pick.regulation is None for pick in _guidance().species)


def test_disclaimer_uses_roadmap_wording() -> None:
    assert DISCLAIMER.startswith("Informational only — verify with official sources")


# --- conditions modifier (legacy _conditions_modifier) ---------------------


def test_onshore_wind_species_gain_on_onshore_and_lose_on_offshore() -> None:
    from app.domain.guidance import _conditions_modifier

    on, on_reasons = _conditions_modifier(
        ["onshore_wind"],
        coast="east",
        wind_direction="NE",
        wind_range_kt=None,
        wave_range_ft=None,
        hour=None,
    )
    off, _ = _conditions_modifier(
        ["onshore_wind"],
        coast="east",
        wind_direction="W",
        wind_range_kt=None,
        wave_range_ft=None,
        hour=None,
    )
    assert (on, off) == (5, -3)
    assert "Onshore NE wind" in on_reasons[0]


def test_calm_water_species_prefer_offshore_light_wind_and_flat_surf() -> None:
    from app.domain.guidance import _conditions_modifier

    points, reasons = _conditions_modifier(
        ["calm_water"],
        coast="east",
        wind_direction="W",
        wind_range_kt=(3, 6),
        wave_range_ft=(0.5, 1.5),
        hour=None,
    )
    assert points == 5 + 3 + 4
    assert len(reasons) == 3


def test_rough_surf_species_like_moderate_wind_and_surf() -> None:
    from app.domain.guidance import _conditions_modifier

    points, _ = _conditions_modifier(
        ["rough_surf"],
        coast="east",
        wind_direction=None,
        wind_range_kt=(10, 15),
        wave_range_ft=(2, 4),
        hour=None,
    )
    assert points == 3 + 4


def test_time_of_day_modifier() -> None:
    from app.domain.guidance import _conditions_modifier

    def at(tags: list[str], hour: int) -> float:
        return _conditions_modifier(
            tags,
            coast=None,
            wind_direction=None,
            wind_range_kt=None,
            wave_range_ft=None,
            hour=hour,
        )[0]

    assert (at(["low_light"], 6), at(["low_light"], 12), at(["low_light"], 8)) == (
        3,
        -1,
        0,
    )
    assert (at(["daytime"], 12), at(["daytime"], 20)) == (3, -1)


def test_hawaii_has_no_wind_direction_effect() -> None:
    from app.domain.guidance import _conditions_modifier

    points, reasons = _conditions_modifier(
        ["onshore_wind"],
        coast="hawaii",
        wind_direction="NE",
        wind_range_kt=None,
        wave_range_ft=None,
        hour=None,
    )
    assert (points, reasons) == (0, [])


def test_conditions_reasons_appear_on_picks() -> None:
    guidance = _guidance(coast="east", wind_direction="NE", wind_range_kt=(10.0, 15.0))
    red_drum = next(pick for pick in guidance.species if pick.id == "red-drum")
    # temp + peak month + fall run + onshore + wind
    assert red_drum.score == 50 + 30 + 3 + 5 + 3
    assert any("Onshore NE wind" in reason for reason in red_drum.reasons)
    assert "Moderate wind stirs up bait" in red_drum.reasons


# --- pack for today (legacy build_trip_setup) --------------------------------


def _pack(**overrides: object):  # type: ignore[no-untyped-def]
    kwargs: dict[str, object] = {
        "region": "atlantic_mid",
        "water_temp_f": 64.0,
        "water_temp_is_fallback": False,
        "month": 11,
    }
    kwargs.update(overrides)
    guidance = build_fishing_guidance(**kwargs)  # type: ignore[arg-type]
    assert guidance.pack is not None
    return guidance.pack


def test_pack_lists_tackle_for_up_to_three_working_species() -> None:
    pack = _pack()
    assert pack.headline.startswith("Tackle for ")
    assert pack.headline.count(",") + pack.headline.count("&") <= 2
    kinds = [row.kind for row in pack.rows]
    for kind in ("lure", "bait", "rig", "hook", "weight"):
        assert kind in kinds


def test_pack_murky_water_adjusts_color_and_weight() -> None:
    pack = _pack(wave_range_ft=(3.0, 5.0))
    rows = {row.kind: row.value for row in pack.rows}
    assert rows["color"].startswith("Chartreuse")
    # A pyramid already holds in rough surf; anything else says go heavier.
    assert "pyramid" in rows["weight"].lower() or rows["weight"].endswith(
        "go heavier in rough surf"
    )


def test_pack_cold_water_tip() -> None:
    pack = _pack(region="atlantic_north", water_temp_f=52.0, month=12)
    rows = {row.kind: row.value for row in pack.rows}
    assert "cold water" in rows.get("color", "")


def test_pack_skips_non_lure_phrases() -> None:
    from app.domain.guidance import _NOT_A_LURE

    pack = _pack()
    lures = next(row.value for row in pack.rows if row.kind == "lure")
    assert not any(_NOT_A_LURE.search(entry) for entry in lures.split(" · "))


def test_not_a_lure_phrases_cover_the_catalogue_wording() -> None:
    from app.domain.guidance import _NOT_A_LURE

    for phrase in (
        "Not a strong lure target",
        "not usually targeted on lures",
        "Primarily caught on bait",
        "small jigs occasionally work",
        "Not applicable",
    ):
        assert _NOT_A_LURE.search(phrase), phrase
    for lure in (
        "Tiny metal jigs (1/4-1/2 oz)",
        "Small spoons",
        "Sabiki rigs",
        "Bucktail jigs",
    ):
        assert not _NOT_A_LURE.search(lure), lure


def test_no_pack_without_picks() -> None:
    assert (
        build_fishing_guidance(
            region="nowhere", water_temp_f=64.0, water_temp_is_fallback=False, month=11
        ).pack
        is None
    )


def test_every_region_month_and_temperature_builds() -> None:
    """Every catalogue entry must survive being picked: no region, month or
    water temperature may hit a species with a missing field."""
    regions = {region for species in load_catalogue() for region in species["regions"]}
    for region in sorted(regions):
        for month in range(1, 13):
            for temp in range(40, 92, 4):
                result = build_fishing_guidance(
                    region=region,
                    water_temp_f=float(temp),
                    water_temp_is_fallback=False,
                    month=month,
                    max_picks=200,
                )
                for pick in result.species:
                    assert pick.bait and pick.rig, pick.id


def test_picks_keep_boat_tidal_and_bait_fish_in_their_place() -> None:
    access = {
        species["id"]: species.get("access", "shore") for species in load_catalogue()
    }
    for region, temp, month in (
        ("atlantic_south", 78.0, 6),
        ("gulf", 82.0, 8),
        ("pacific", 56.0, 7),
    ):
        result = build_fishing_guidance(
            region=region, water_temp_f=temp, water_temp_is_fallback=False, month=month
        )
        assert result.species
        assert {access[pick.id] for pick in result.species} == {"shore"}
        assert {access[pick.id] for pick in result.boat_species} <= {"boat"}
        assert {access[pick.id] for pick in result.tidal_species} <= {"tidal"}
    # Florida in summer has plenty of offshore fish to offer boat anglers.
    summer = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=80.0,
        water_temp_is_fallback=False,
        month=7,
    )
    assert summer.boat_species


def test_every_regulation_entry_builds() -> None:
    """Every state x species limit in the snapshot must load (a bare number
    where text belongs once crashed "What's biting" for NJ sheepshead)."""
    from datetime import date

    from app.domain.guidance import load_regulations, regulation_for

    today = date(2026, 6, 1)
    for state, entries in load_regulations()["states"].items():
        for species_id in entries:
            assert regulation_for(species_id, state, today) is not None


def test_spawning_fish_say_so() -> None:
    # Red drum spawn Aug-Nov in 70-82F water.
    in_range = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=75.0,
        water_temp_is_fallback=False,
        month=9,
        max_picks=200,
    )
    red = next(pick for pick in in_range.species if pick.id == "red-drum")
    assert any(reason.startswith("Spawning now (") for reason in red.reasons)
    cooler = build_fishing_guidance(
        region="atlantic_mid",
        water_temp_f=62.0,
        water_temp_is_fallback=False,
        month=11,
        max_picks=200,
    )
    red = next(pick for pick in cooler.species if pick.id == "red-drum")
    assert "Spawning season" in red.reasons
    spring = build_fishing_guidance(
        region="atlantic_mid",
        water_temp_f=62.0,
        water_temp_is_fallback=False,
        month=4,
        max_picks=200,
    )
    red = next(pick for pick in spring.species if pick.id == "red-drum")
    assert not any("pawning" in reason for reason in red.reasons)


def test_temperature_just_off_the_ideal_edge_shows_the_decimal() -> None:
    from app.domain.guidance import _temperature_reason

    species = {"temp_ideal_low": 58, "temp_ideal_high": 74}
    assert (
        _temperature_reason(species, 57.7, False)
        == "Water 57.7°F is just below its ideal 58–74°F range"
    )
    assert (
        _temperature_reason(species, 50.0, False)
        == "Water 50°F is below its ideal 58–74°F, but within range"
    )


def test_pack_lists_are_clean() -> None:
    """Entries come from several species' free text: no lures under Bait,
    no rig named twice, and every entry starts with a capital."""
    pack = _pack()
    rows = {row.kind: row.value for row in pack.rows}
    bait = rows["bait"].lower()
    assert not any(word in bait for word in ("plug", "lure", "spoon", "swimbait"))
    rigs = [rig.lower() for rig in rows["rig"].split(" · ")]
    assert not any(a != b and a in b for a in rigs for b in rigs)
    for kind in ("lure", "bait", "rig"):
        assert all(
            entry[:1].isupper() or not entry[:1].isalpha()
            for entry in rows[kind].split(" · ")
        )


def test_regional_seasons_replace_the_catalogue_months_for_that_region() -> None:
    from app.domain.guidance import CalendarLevel, build_species_calendar, for_region

    striper = next(s for s in load_catalogue() if s["id"] == "striped-bass")
    north = for_region(striper, "atlantic_north")
    # New England stripers are a late-spring and fall fish, not a winter one.
    assert 1 not in north["peak_months"] and 5 in north["peak_months"]
    # A region without an override keeps the catalogue's months.
    assert for_region(striper, "gulf")["peak_months"] == striper["peak_months"]

    calendar = {row.id: row.months for row in build_species_calendar("atlantic_north")}
    assert calendar["striped-bass"][0] is CalendarLevel.NONE  # January
    assert calendar["striped-bass"][4] is CalendarLevel.PEAK  # May


def test_regional_seasons_only_name_real_species_and_regions() -> None:
    import json
    from pathlib import Path

    data = json.loads(
        (Path(__file__).parent.parent / "app/data/regional_seasons.json").read_text()
    )
    from app.domain.guidance import load_season_zones

    zones = load_season_zones()
    catalogue = {s["id"]: s for s in load_catalogue()}
    for species_id, areas in data["seasons"].items():
        assert species_id in catalogue, species_id
        home = catalogue[species_id]["home_regions"]
        for area, months in areas.items():
            if area in zones:
                if months.get("absent"):
                    # Only meaningful where the fish would otherwise be found.
                    assert set(months) == {"absent"}, (species_id, area)
                    continue
            else:
                # A broad region: the catalogue must list the fish there.
                assert area in home, (species_id, area)
            assert months["peak"] or months["good"], (species_id, area)
            assert not set(months["peak"]) & set(months["good"]), species_id
            assert all(1 <= m <= 12 for m in months["peak"] + months["good"])


def test_every_spot_has_a_known_fishing_area_in_its_coast() -> None:
    from app.domain.guidance import load_season_zones
    from app.providers.locations import load_curated_locations

    zones = load_season_zones()
    coast = {
        "atlantic_north": "atlantic",
        "atlantic_mid": "atlantic",
        "atlantic_south": "atlantic",
        "gulf": "gulf",
        "pacific": "pacific",
        "pacific_south": "pacific",
        "alaska": "alaska",
        "hawaii_conditions": "hawaii",
    }
    for spot in load_curated_locations():
        assert spot.season_zone in zones, spot.id
        parent = zones[spot.season_zone]["region"]
        assert coast[parent] == coast[spot.conditions_region], spot.id


def test_local_areas_split_the_broad_regions() -> None:
    from app.domain.guidance import build_fishing_guidance, for_region, lives_in

    catalogue = {s["id"]: s for s in load_catalogue()}
    snook, striper = catalogue["snook"], catalogue["striped-bass"]
    # Snook: a summer fish in Naples, missing on the Panhandle, and a fall
    # mullet-run fish at Sebastian Inlet.
    assert lives_in(snook, "gulf", "southwest_florida")
    assert not lives_in(snook, "gulf", "panhandle_alabama")
    assert (
        10 in for_region(snook, "atlantic_south", "space_treasure_coast")["peak_months"]
    )
    # Striped bass: Maine in summer, Jersey spring and fall, San Francisco
    # Bay (a region the catalogue doesn't list) but not Oregon.
    assert 7 in for_region(striper, "atlantic_north", "gulf_of_maine")["peak_months"]
    assert 7 not in for_region(striper, "atlantic_north", "new_jersey")["peak_months"]
    assert lives_in(striper, "pacific", "bay_area")
    assert not lives_in(striper, "pacific", "oregon")
    assert "pacific" in striper["regions"]  # listed in the Fish guide
    # An area without its own entry keeps the region's months.
    assert (
        for_region(striper, "atlantic_north", "southern_new_england")["peak_months"]
        == for_region(striper, "atlantic_north")["peak_months"]
    )
    # Picks follow the area: no snook in a Pensacola summer.
    pensacola = build_fishing_guidance(
        region="gulf",
        zone="panhandle_alabama",
        water_temp_f=84.0,
        water_temp_is_fallback=False,
        month=7,
    )
    assert "snook" not in {p.id for p in pensacola.species}
    assert pensacola.basis.season_zone == "panhandle_alabama"


def _rated(score: int, verdict: str | None) -> dict[str, Any]:
    from app.domain.guidance import rate_picks_for_day

    pick = {"id": "x", "score": score, "tier": "prime", "reasons": ["Water 70°F"]}
    return rate_picks_for_day([pick], verdict)[0]


def test_poor_day_holds_every_pick_to_fair() -> None:
    rated = _rated(95, "Poor")
    assert rated["tier"] == "fair"
    assert rated["reasons"][0] == "Held to Fair: today is rated Poor here"


def test_challenging_day_drops_a_step() -> None:
    assert _rated(95, "Challenging")["tier"] == "good"
    assert _rated(75, "Challenging")["tier"] == "fair"


def test_good_day_leaves_tiers_alone_and_rating_is_idempotent() -> None:
    from app.domain.guidance import rate_picks_for_day

    assert _rated(95, "Good")["tier"] == "prime"
    once = _rated(95, "Poor")
    twice = rate_picks_for_day([once], "Poor")[0]
    assert twice["reasons"].count("Held to Fair: today is rated Poor here") == 1
    # Back to a good day (e.g. re-rated after personalizing): note removed.
    again = rate_picks_for_day([once], "Good")[0]
    assert again["tier"] == "prime" and again["reasons"] == ["Water 70°F"]


def test_strong_offshore_wind_is_not_called_clear_water() -> None:
    from app.domain.guidance import _conditions_modifier

    _, light = _conditions_modifier(
        ["calm_water"],
        coast="east",
        wind_direction="W",
        wind_range_kt=(5, 10),
        wave_range_ft=None,
        hour=None,
    )
    _, strong = _conditions_modifier(
        ["calm_water"],
        coast="east",
        wind_direction="W",
        wind_range_kt=(20, 25),
        wave_range_ft=None,
        hour=None,
    )
    assert any("keeps the water clear" in reason for reason in light)
    assert not any("keeps the water clear" in reason for reason in strong)


def test_spawning_scores_only_when_it_brings_fish_within_reach() -> None:
    from app.domain.guidance import _spawn_points

    red = {
        "spawn": {
            "months": [9],
            "temp_low": 70,
            "temp_high": 82,
            "note": "Red drum spawn near inlets and the surf zone.",
        }
    }
    wahoo = {
        "spawn": {
            "months": [9],
            "temp_low": 70,
            "temp_high": 82,
            "note": "Wahoo spawn in open water offshore.",
        }
    }
    assert _spawn_points(red, 9, 75.0) > 0
    assert _spawn_points(red, 9, 60.0) == 0  # water out of the spawning range
    assert _spawn_points(red, 4, 75.0) == 0  # out of season
    assert _spawn_points(wahoo, 9, 75.0) == 0


def test_runs_match_the_web_copy() -> None:
    """app/data/runs.json is copied from apps/web/lib/runs.ts; each run's
    id, months and fish must agree."""
    import re
    from pathlib import Path

    from app.domain.guidance import load_runs

    source = Path(__file__).resolve().parents[2] / "web" / "lib" / "runs.ts"
    if not source.exists():  # api checked out on its own
        pytest.skip("apps/web not present")
    text = source.read_text()
    web = {
        match.group(1): (
            [int(m) for m in re.findall(r"\d+", match.group(2))],
            re.findall(r"'([^']+)'", match.group(3)),
        )
        for match in re.finditer(
            r"id: '([^']+)',.*?months: \[([^\]]*)\],\s*fish: \[([^\]]*)\]",
            text,
            re.DOTALL,
        )
    }
    api = {run["id"]: (run["months"], run["fish"]) for run in load_runs()}
    assert web == api


def test_fish_in_an_active_run_get_the_bonus() -> None:
    from app.domain.guidance import _active_run

    assert _active_run("red-drum", "atlantic_south", 10) is not None
    assert _active_run("red-drum", "atlantic_south", 4) is None
    assert _active_run("red-drum", "pacific_north", 10) is None
    fall = build_fishing_guidance(
        region="atlantic_south",
        water_temp_f=72.0,
        water_temp_is_fallback=False,
        month=10,
        max_picks=200,
    )
    red = next(pick for pick in fall.species if pick.id == "red-drum")
    assert any(reason.endswith(": on now") for reason in red.reasons)


def test_a_fish_in_its_run_is_never_called_off_season() -> None:
    """December is outside summer flounder's usual months but inside the
    fall flounder run here: the run says why it's listed, never beside
    "Off-season in December"."""
    late = build_fishing_guidance(
        region="atlantic_mid",
        water_temp_f=60.0,
        water_temp_is_fallback=False,
        month=12,
        max_picks=400,
    )
    picks = [*late.species, *late.release_species, *late.boat_species]
    flounder = next(pick for pick in picks if pick.id == "flounder")
    assert "Fall flounder run: on now" in flounder.reasons
    assert not any(reason.startswith("Off-season") for reason in flounder.reasons)


# --- real-world corrections (scripts/guidance_corrections.py) --------------


def _ids(guidance: object) -> set[str]:
    return {
        pick.id
        for pool in ("species", "boat_species", "tidal_species")
        for pick in getattr(guidance, pool)
    }


def test_gulf_summer_water_keeps_red_drum_and_trout() -> None:
    # Galveston in July: water around 86F, prime time for both.
    top = build_fishing_guidance(
        region="gulf", water_temp_f=86.0, water_temp_is_fallback=True, month=7
    )
    assert "speckled-trout" in {p.id for p in top.species}
    every = build_fishing_guidance(
        region="gulf",
        water_temp_f=86.0,
        water_temp_is_fallback=True,
        month=7,
        max_picks=1000,
    )
    assert "red-drum" in {p.id for p in every.species}


def test_protected_and_incidental_fish_are_never_picked() -> None:
    catalogue = {s["id"]: s for s in load_catalogue()}
    assert catalogue["sandbar-shark"]["access"] == "protected"
    assert catalogue["queen-angelfish"]["access"] == "incidental"
    for region, temp, month in (
        ("atlantic_south", 80.0, 7),
        ("atlantic_north", 40.0, 1),
        ("gulf", 75.0, 5),
    ):
        picked = _ids(
            build_fishing_guidance(
                region=region,
                water_temp_f=temp,
                water_temp_is_fallback=True,
                month=month,
                max_picks=1000,
            )
        )
        assert not any(
            catalogue[i]["access"] in ("protected", "incidental") for i in picked
        )


def test_hawaii_closed_seasons_are_never_picked() -> None:
    for month, closed in ((7, "moi"), (1, "amaama-mullet")):
        guidance = build_fishing_guidance(
            region="hawaii_conditions",
            water_temp_f=78.0,
            water_temp_is_fallback=True,
            month=month,
            max_picks=1000,
        )
        assert closed not in _ids(guidance)


def test_offshore_fish_offered_where_their_fisheries_are() -> None:
    catalogue = {s["id"]: s for s in load_catalogue()}
    assert "atlantic_mid" in catalogue["white-marlin"]["regions"]  # Ocean City
    assert "atlantic_north" in catalogue["atlantic-bluefin-tuna"]["regions"]
    assert catalogue["black-marlin"]["regions"] == ["hawaii_conditions"]
    assert "atlantic_north" not in catalogue["snowy-grouper"]["regions"]
    assert "longtail-tuna" not in catalogue


def test_spawn_notes_belong_to_their_own_fish() -> None:
    catalogue = {s["id"]: s for s in load_catalogue()}
    assert catalogue["king-mackerel"]["spawn"]["note"].startswith("King mackerel")
    assert catalogue["whiting-sea-mullet"]["spawn"]["note"].startswith("Whiting")
    assert catalogue["winter-flounder"]["spawn"]["note"].startswith("Winter flounder")


@pytest.mark.parametrize(
    ("today", "start", "end", "expected"),
    [
        (date(2026, 11, 25), "10-15", "11-30", True),
        (date(2026, 10, 14), "10-15", "11-30", False),
        (date(2026, 12, 1), "10-15", "11-30", False),
        (date(2026, 1, 10), "12-01", "03-31", True),  # wraps the new year
        (date(2026, 4, 1), "12-01", "03-31", False),
    ],
)
def test_in_period(today: date, start: str, end: str, expected: bool) -> None:
    assert _in_period(today, start, end) is expected


def test_exact_closure_dates_set_the_season_status() -> None:
    def status(species: str, state: str, day: date) -> str | None:
        reg = regulation_for(species, state, day)
        assert reg is not None
        return reg.season_status

    # TX flounder closes Nov 1 - Dec 14 (TPWD 2026-27; the old snapshot's
    # Oct 15 - Nov 30 was out of date).
    assert status("southern-flounder", "TX", date(2026, 6, 1)) == "open"
    assert status("southern-flounder", "TX", date(2026, 11, 25)) == "closed"
    assert status("southern-flounder", "TX", date(2026, 10, 20)) == "open"
    assert status("southern-flounder", "TX", date(2026, 12, 14)) == "closed"
    assert status("southern-flounder", "TX", date(2026, 12, 15)) == "open"
    fl = regulation_for("gulf-flounder", "FL", date(2026, 11, 1))
    assert (
        fl is not None
        and fl.season_status == "closed"
        and fl.bag_limit == "5 per person"
        and fl.verified
    )
    tx = regulation_for("southern-flounder", "TX", date(2026, 11, 25))
    assert tx is not None and tx.min_size == "15 in" and tx.verified


_LOBSTER = (
    "From 6 p.m. on the Friday before the first Wednesday in October to the "
    "first Wednesday after March 15"
)

# --- season status (this month, read from the snapshot's season text) -------


@pytest.mark.parametrize(
    ("season", "month", "status", "note"),
    [
        ("Open year-round", 1, "open", None),
        ("Open year-round; peak April–September", 1, "open", None),
        ("Prohibited from retention", 6, "prohibited", "No harvest: release it"),
        ("Closed year-round", 6, "prohibited", "No harvest: release it"),
        ("Protected — no take", 6, "prohibited", "No harvest: release it"),
        ("Catch and release only", 6, "release_only", "Catch-and-release only"),
        ("Open year-round (C&R only)", 6, "release_only", "Catch-and-release only"),
        ("Apr 1 – Jun 30", 5, "open", None),
        ("Apr 1 – Jun 30", 11, "closed", "Closed season now: opens in April"),
        ("Seasonal (July–October)", 3, "closed", "Closed season now: opens in July"),
        ("Aug-Oct", 9, "open", None),
        # Wraps the new year.
        ("Jun 1 – Feb 28", 1, "open", None),
        ("Jun 1 – Feb 28", 4, "closed", "Closed season now: opens in June"),
        # Dates after "closed" are the closure, not the open season.
        ("Closed Jan 1–May 31 in federal waters", 11, "open", None),
        (
            "Closed Jan 1–May 31 in federal waters",
            3,
            "closed",
            "Closed season now in federal waters: check before keeping",
        ),
        ("Seasonal — closed Dec 1–Jan 31 and Jun 1–Aug 31", 11, "open", None),
        ("Seasonal — closed Dec 1–Jan 31 and Jun 1–Aug 31", 7, "closed", None),
        ("Seasonal — Gulf closed Jan–May; check FWC", 11, "open", None),
        ("March 1 through May 31 CLOSED in Gulf; verify", 4, "closed", None),
        # A season that varies never gets a firm "closed".
        ("Dec 1 – Aug 14 (varies)", 11, "check", None),
        ("Varies by area; coastal Dec–Sep; Puget Sound varies", 11, "check", None),
        (
            "Varies; many areas prohibit retention due to rebuilding plan",
            3,
            "check",
            None,
        ),
        ("Seasonal — check NY DEC for open dates", 6, "check", None),
        ("Federal season (varies yearly; typically Jun-Oct)", 1, "check", None),
        # Bans worded as possession or fishing rules.
        ("Unlawful to possess", 6, "prohibited", "No harvest: release it"),
        ("River herring moratorium: illegal to possess", 6, "prohibited", None),
        ("Zero possession allowed", 6, "prohibited", None),
        ("No coho (silver) salmon may be kept", 6, "prohibited", None),
        ("May not be kept: release it in the water", 6, "prohibited", None),
        ("Release: only black rockfish may be kept here", 6, "prohibited", None),
        (
            "Unlawful to possess (the only 2026 opening was Oct 9-11)",
            10,
            "prohibited",
            None,
        ),
        ("Unlawful to fish for or keep green sturgeon", 6, "no_fishing", None),
        # Days within one month, and "the rest of the year".
        ("2026: open Sept 1-30 only", 9, "open", None),
        (
            "2026: open Sept 1-30 only",
            12,
            "closed",
            "Closed season now: opens in September",
        ),
        (
            "2026: open Sept 1-14 only; unlawful to possess the rest of the year",
            9,
            "check",
            "Open only part of this month: check the dates",
        ),
        (
            "2026: open Sept 1-14 only; unlawful to possess the rest of the year",
            12,
            "closed",
            None,
        ),
        ("Open except March 1 - 31 (no possession)", 3, "closed", None),
        ("Open except March 1 - 31 (no possession)", 4, "open", None),
        # Closed in part of the state, by gear, from a boat or for visitors:
        # never a blanket open or closed.
        (
            "Unlawful to possess Jan 1 - 31 north of the bridge and March 1 - 15 south of it",
            1,
            "check",
            "Closed in part of this state now: check where before keeping",
        ),
        (
            "Unlawful to possess Jan 1 - 31 north of the bridge and March 1 - 15 south of it",
            6,
            "open",
            None,
        ),
        ("Pots: March 1 - Nov 30; other gear year-round", 6, "open", None),
        ("Pots: March 1 - Nov 30; other gear year-round", 12, "check", None),
        ("Open Jan 1 - Aug 31 (year-round with baited pots)", 10, "check", None),
        ("Open Jan 1 - Aug 31 (year-round with baited pots)", 5, "open", None),
        (
            "Shore anglers and divers: open year-round. Boat anglers: March 1 - Dec 31",
            1,
            "check",
            "Open from shore; closed from a boat now (opens in March)",
        ),
        (
            "Residents: open year-round. Nonresidents: July 1 - Aug 25 only",
            1,
            "check",
            "Open to residents; closed to nonresidents now (opens in July)",
        ),
        ("Open only north of Turner Creek, shallower than 120 ft", 6, "check", None),
        ("Delaware River only", 6, "check", None),
        ("Open in Texas state waters", 6, "check", None),
        ("Federal HMS rules apply", 6, "check", None),
        (
            "No closed season in state waters; federal waters closed Jan 1 - Apr 30",
            2,
            "check",
            "Closed in federal waters now; state waters stay open: check before keeping",
        ),
        (
            "No closed season in state waters; federal waters open May 1 - June 30 only",
            5,
            "open",
            None,
        ),
        (
            "No closed season in state waters; federal waters open May 1 - June 30 only",
            8,
            "check",
            None,
        ),
        (
            _LOBSTER,
            12,
            "open",
            None,
        ),
        (
            _LOBSTER,
            7,
            "closed",
            None,
        ),
        # A state's catch-all line is no season.
        (
            "Not on SCDNR's list; federal rules can apply in federal waters",
            6,
            None,
            None,
        ),
        # Descriptive dates (when the fish is around) are not a season.
        ("Rare stray — Jun–Sep", 1, None, None),
        ("Apr – Oct (rare)", 1, None, None),
        ("Not present", 1, None, None),
        (None, 1, None, None),
    ],
)
def test_season_status(
    season: str | None, month: int, status: str | None, note: str | None
) -> None:
    from app.domain.guidance import season_status

    got_status, got_note = season_status(season, month)
    assert got_status == status
    if note is not None:
        assert got_note == note
    if status not in (None, "open"):
        assert got_note  # every status that matters says why


def test_every_snapshot_season_parses_without_error() -> None:
    from app.domain.guidance import load_regulations, season_status

    for rules in load_regulations()["states"].values():
        for entry in rules.values():
            for month in range(1, 13):
                status, _ = season_status(entry.get("season"), month)
                assert status in (
                    None,
                    "open",
                    "closed",
                    "release_only",
                    "prohibited",
                    "no_fishing",
                    "check",
                )


def test_regulation_carries_this_months_season_status() -> None:
    from datetime import date

    from app.domain.guidance import regulation_for

    reg = regulation_for("red-drum", "NC", date(2026, 5, 1))
    assert reg is not None
    assert reg.season_status in ("open", "check", None)


def test_alaska_picks_are_alaska_fish_in_alaska_seasons() -> None:
    from app.domain.guidance import for_region

    catalogue = {s["id"]: s for s in load_catalogue()}
    alaska_ids = {i for i, s in catalogue.items() if "alaska" in s["regions"]}
    assert {"chinook-salmon", "pacific-halibut", "lingcod"} <= alaska_ids
    # No Gulf or Atlantic fish sneak into Alaska.
    assert "red-drum" not in alaska_ids and "striped-bass" not in alaska_ids

    # July in Southcentral (54F): salmon season, picks are Alaska fish.
    july = _guidance(region="alaska", water_temp_f=54.0, month=7)
    assert july.species
    assert {pick.id for pick in july.species} <= alaska_ids
    # January (37F): winter feeder kings and cod still count, nothing
    # warm-water does.
    january = _guidance(region="alaska", water_temp_f=38.0, month=1)
    assert january.species
    assert {pick.id for pick in january.species} <= alaska_ids

    # Alaska months replace the California ones: lingcod opens July 1 in
    # Southcentral, not a winter fish there.
    lingcod = for_region(catalogue["lingcod"], "alaska")
    assert 1 not in lingcod["peak_months"] and 7 in lingcod["peak_months"]


def test_area_labels_match_the_web_copy() -> None:
    """apps/web/lib/fish.ts's ZONE_LABEL copies app/data/season_zones.json."""
    import re
    from pathlib import Path

    from app.domain.guidance import load_season_zones

    source = Path(__file__).resolve().parents[2] / "web" / "lib" / "fish.ts"
    if not source.exists():  # api checked out on its own
        pytest.skip("apps/web not present")
    block = source.read_text().split("export const ZONE_LABEL", 1)[1].split("}", 1)[0]
    web = dict(re.findall(r"^\s*(\w+): '([^']+)',", block, re.MULTILINE))
    assert web == {key: zone["label"] for key, zone in load_season_zones().items()}


def test_closed_and_release_only_fish_are_never_keeper_picks() -> None:
    # Florida closes flounder Oct 15 - Nov 30, and bonefish are
    # catch-and-release only year round.
    guidance = build_fishing_guidance(
        region="atlantic_south",
        zone="southeast_florida",
        water_temp_f=74.0,
        water_temp_is_fallback=False,
        month=11,
        state="FL",
        today=date(2026, 11, 29),
        max_picks=10_000,
    )
    keepers = {p.id for p in [*guidance.species, *guidance.boat_species]}
    release = {p.id: p for p in guidance.release_species}
    for fish in ("southern-flounder", "gulf-flounder", "bonefish"):
        assert fish not in keepers, fish
    assert {"gulf-flounder", "bonefish"} <= set(release)
    assert release["bonefish"].regulation is not None
    assert release["bonefish"].regulation.season_status == "release_only"
    # The pack is built from keepers only.
    pack_text = str(guidance.pack.model_dump() if guidance.pack else "")
    assert "Bonefish" not in pack_text and "flounder" not in pack_text.lower()

    # December 1 the flounder season reopens.
    december = build_fishing_guidance(
        region="atlantic_south",
        zone="southeast_florida",
        water_temp_f=74.0,
        water_temp_is_fallback=False,
        month=12,
        state="FL",
        today=date(2026, 12, 1),
        max_picks=10_000,
    )
    assert "gulf-flounder" in {p.id for p in december.species}


def test_fish_a_state_forbids_keeping_are_not_suggested_at_all() -> None:
    guidance = build_fishing_guidance(
        region="atlantic_south",
        zone="southeast_florida",
        water_temp_f=80.0,
        water_temp_is_fallback=False,
        month=7,
        state="FL",
        today=date(2026, 7, 15),
        max_picks=10_000,
    )
    every = {
        p.id
        for p in [
            *guidance.species,
            *guidance.boat_species,
            *guidance.release_species,
        ]
    }
    assert "great-hammerhead-shark" not in every
    assert "scalloped-hammerhead-shark" not in every


def _fl(species: str, day: date, *areas: str):  # type: ignore[no-untyped-def]
    reg = regulation_for(species, "FL", day, frozenset(f"FL:{a}" for a in areas))
    assert reg is not None
    return reg


def test_florida_rules_follow_fwc_regions() -> None:
    nov = date(2026, 11, 29)
    # Indian River Lagoon redfish are catch-and-release only; Tampa Bay's
    # are 1 per person, 2 per vessel.
    irl = _fl("red-drum", nov, "atlantic_coast", "indian_river_lagoon")
    assert irl.season_status == "release_only" and irl.verified
    assert irl.area == "Indian River Lagoon region"
    tampa = _fl("red-drum", nov, "gulf_coast", "tampa_bay")
    assert tampa.season_status == "open"
    assert tampa.bag_limit == "1 per person per day; 2 per vessel"
    # IRL seatrout close Nov 1 - Dec 31; Panhandle seatrout close in February.
    assert _fl("speckled-trout", nov, "indian_river_lagoon").season_status == "closed"
    assert (
        _fl("speckled-trout", date(2027, 1, 5), "indian_river_lagoon").season_status
        == "open"
    )
    assert (
        _fl("speckled-trout", date(2027, 2, 10), "panhandle").season_status == "closed"
    )
    # Snook: Gulf closes Dec 1; the Atlantic side not until Dec 15.
    assert _fl("snook", date(2026, 12, 5), "charlotte_harbor").season_status == "closed"
    assert _fl("snook", date(2026, 12, 5), "southeast").season_status == "open"
    # Bluefish: 3 on the Atlantic coast, 10 on the Gulf and in the Keys.
    assert _fl("bluefish", nov, "atlantic_coast").bag_limit == "3 per person"
    assert _fl("bluefish", nov, "monroe").bag_limit == "10 per person"


def test_seasons_set_for_one_year_dont_carry_over() -> None:
    # Gulf gag was open only Sept 1-30, 2026.
    assert _fl("gag-grouper", date(2026, 9, 15), "gulf_coast").season_status == "open"
    assert (
        _fl("gag-grouper", date(2026, 11, 29), "gulf_coast").season_status == "closed"
    )
    next_year = _fl("gag-grouper", date(2027, 9, 15), "gulf_coast")
    assert next_year.season_status == "check"
    assert "2026" in (next_year.season_note or "")


def test_without_a_spot_every_area_is_listed() -> None:
    reg = regulation_for("red-drum", "FL", date(2026, 11, 29))
    assert reg is not None and reg.season_status == "check"
    assert {v.label for v in reg.variants} >= {"Indian River Lagoon region"}


def test_gear_rules_come_with_the_limits() -> None:
    gulf = _fl("gag-grouper", date(2026, 9, 15), "gulf_coast")
    assert any("non-offset circle hooks" in g for g in gulf.gear)
    assert any("descending device" in g for g in gulf.gear)
    shark = _fl("blacktip-shark", date(2026, 11, 29), "southeast")
    assert any("Shore-based Shark Fishing permit" in g for g in shark.gear)
    assert _fl("lemon-shark", date(2026, 11, 29)).season_status == "prohibited"
    snook = _fl("snook", date(2026, 10, 15), "southeast")
    assert any("Snook permit" in g for g in snook.gear)


def test_verified_files_name_real_species_areas_and_dates() -> None:
    from app.domain.guidance import _verified_entry, load_verified_regulations

    catalogue = {s["id"] for s in load_catalogue()}
    for state, data in load_verified_regulations().items():
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", data["checked"]), state
        for species_id in data["species"]:
            assert species_id in catalogue, (state, species_id)
            resolved = _verified_entry(data, species_id)
            assert resolved is not None, (state, species_id)
            assert resolved.get("source_url") or data.get("source_url")
            if "gear_group" in resolved:
                assert resolved["gear_group"] in data["gear_groups"]
            for variant in resolved.get("variants", []):
                assert variant["label"] and variant["areas"], (state, species_id)
                assert all(a.startswith(f"{state}:") for a in variant["areas"])
            for key in ("closed_periods", "open_periods"):
                for start, end in resolved.get(key) or []:
                    for value in (start, end):
                        assert re.fullmatch(r"\d{2}-\d{2}", value), (state, species_id)
            froms = [c["from"] for c in resolved.get("changes", [])]
            assert froms == sorted(froms), (state, species_id)
            for value in froms:
                date.fromisoformat(value)


def test_announced_rule_changes_switch_over_on_their_date() -> None:
    # Georgia red drum: 5 a day, 14-23 in, until Jan 1, 2027; then 3, 15-24.
    before = regulation_for("red-drum", "GA", date(2026, 12, 31))
    after = regulation_for("red-drum", "GA", date(2027, 1, 1))
    assert before is not None and after is not None
    assert before.bag_limit is not None and "5" in before.bag_limit
    assert after.bag_limit is not None and "3" in after.bag_limit
    assert after.min_size is not None and "15-24" in after.min_size


def test_south_florida_snooks_arent_suggested_on_the_northern_gulf() -> None:
    from app.domain.guidance import lives_in

    catalogue = {s["id"]: s for s in load_catalogue()}
    for species_id in ("fat-snook", "swordspine-snook"):
        fish = catalogue[species_id]
        for zone in ("panhandle_alabama", "louisiana_mississippi", "upper_texas"):
            assert not lives_in(fish, "gulf", zone), (species_id, zone)
        assert lives_in(fish, "gulf", "southwest_florida")
        assert lives_in(fish, "atlantic_south", "southeast_florida")


def test_virginia_striped_bass_splits_bay_and_coast() -> None:
    from app.domain.regulation_areas import regulation_areas

    bay = regulation_areas("VA", 37.033, -76.0836)  # CBBT
    coast = regulation_areas("VA", 36.8529, -75.978)  # Virginia Beach
    assert bay == {"VA:chesapeake_bay"} and coast == {"VA:coastal"}
    # Mid-April: the coast is closed (Apr 1 - May 15), the bay too.
    april = date(2026, 4, 20)
    reg = regulation_for("striped-bass", "VA", april, coast)
    assert reg is not None and reg.season_status == "closed"
    # Late October: the bay's fall season is open with its 19-24 in slot.
    reg = regulation_for("striped-bass", "VA", date(2026, 10, 20), bay)
    assert reg is not None and reg.season_status == "open"
    assert reg.min_size == "Slot 19-24 in"
    assert any("circle hooks" in g for g in reg.gear)


def test_rules_checked_for_one_coast_dont_apply_on_the_other() -> None:
    from app.domain.regulation_areas import regulation_areas

    ocean_city = regulation_areas("MD", 38.3365, -75.0849)
    annapolis = regulation_areas("MD", 38.98, -76.49)
    today = date(2026, 11, 29)
    ocean = regulation_for("red-drum", "MD", today, ocean_city)
    assert ocean is not None and ocean.verified
    assert ocean.area == "Atlantic Ocean, coastal bays and their tributaries"
    bay = regulation_for("red-drum", "MD", today, annapolis)
    assert bay is None or not bay.verified


def test_california_shore_gear_and_areas() -> None:
    from app.domain.regulation_areas import regulation_areas

    today = date(2026, 11, 30)
    san_diego = regulation_areas("CA", 32.75, -117.25)
    eureka = regulation_areas("CA", 40.8, -124.2)
    halibut = regulation_for("california-halibut", "CA", today, san_diego)
    assert halibut is not None and halibut.bag_limit == "5 per person"
    # South of Pigeon Point: no wire leaders from shore or piers.
    assert any("no wire or metal" in g for g in halibut.gear)
    north = regulation_for("california-halibut", "CA", today, eureka)
    assert north is not None and north.bag_limit == "2 per person"
    assert not any("no wire or metal" in g for g in north.gear)
    # Salmon need barbless hooks north of Point Conception.
    salmon = regulation_for("chinook-salmon", "CA", today, eureka)
    assert salmon is not None and any("barbless" in g for g in salmon.gear)
    # White sturgeon is catch-and-release only; quillback can't be kept.
    sturgeon = regulation_for("white-sturgeon-sport", "CA", today, san_diego)
    assert sturgeon is not None and sturgeon.season_status == "release_only"
    quillback = regulation_for("quillback-rockfish", "CA", today, eureka)
    assert quillback is not None and quillback.season_status == "prohibited"


def test_florida_default_and_marine_life_rules() -> None:
    from app.domain.regulation_areas import regulation_areas

    today = date(2026, 11, 30)
    cocoa = regulation_areas(
        "FL", 28.32, -80.6, "atlantic_south", "space_treasure_coast"
    )
    naples = regulation_areas("FL", 26.14, -81.8, "gulf", "southwest_florida")
    # An unlisted fish gets FWC's statutory default, not "no limit".
    kingfish = regulation_for("gulf-kingfish", "FL", today, naples)
    assert kingfish is not None and kingfish.verified
    assert kingfish.bag_limit is not None and "100 lb" in kingfish.bag_limit
    # Puffers can't be taken in Volusia - Martin; elsewhere only kept alive.
    puffer = regulation_for("southern-puffer", "FL", today, cocoa)
    assert puffer is not None and puffer.season_status == "prohibited"
    elsewhere = regulation_for("southern-puffer", "FL", today, naples)
    assert elsewhere is not None and elsewhere.season_status == "release_only"
    # Atlantic hogfish closes Nov 1; Gulf stays open.
    assert regulation_for("hogfish", "FL", today, cocoa).season_status == "closed"  # type: ignore[union-attr]
    assert regulation_for("hogfish", "FL", today, naples).season_status == "open"  # type: ignore[union-attr]
    # The catch-all never reaches crabs, or a fish page for a Pacific fish.
    assert regulation_for("market-squid-pacific", "FL", today) is None
    assert regulation_for("black-rockfish", "FL", today, catch_all=False) is None


def test_state_catch_alls_follow_the_agency() -> None:
    from app.domain.regulation_areas import regulation_areas

    today = date(2026, 11, 30)
    seattle = regulation_areas("WA", 47.6023, -122.3391)
    # Washington closes "unclassified marine fish" outright...
    croaker = regulation_for("white-croaker", "WA", today, seattle)
    assert croaker is not None and croaker.season_status == "prohibited"
    # ...but greenlings are bottomfish, within the 15-fish limit in the Sound.
    greenling = regulation_for("kelp-greenling", "WA", today, seattle)
    assert greenling is not None and greenling.season_status == "open"
    # Texas sets no limit on fish its guide doesn't list.
    jack = regulation_for("jack-crevalle", "TX", today)
    assert jack is not None and jack.verified and jack.bag_limit == "None"
    # A freshwater fish in brackish water is left to the freshwater rules.
    assert regulation_for("largemouth-bass", "FL", today) is None or not (
        regulation_for("largemouth-bass", "FL", today).verified  # type: ignore[union-attr]
    )


def test_each_verified_size_says_how_it_is_measured() -> None:
    import re

    from app.domain.guidance import load_verified_regulations

    today = date(2026, 11, 30)
    # Hawaii measures fish by fork length; Oregon by total length with the
    # tail in its natural position.
    ulua = regulation_for("ulua-giant-trevally", "HI", today)
    assert ulua is not None and ulua.measure == "FL"
    lingcod = regulation_for("lingcod", "OR", today)
    assert lingcod is not None and lingcod.measure == "TL"
    assert (
        lingcod.measure_how is not None
        and "not pinch" in lingcod.measure_how.replace("don't pinch", "not pinch")
    )
    # Every verified rule with a length names a measure (claws aside).
    for state, data in load_verified_regulations().items():
        for species_id in data["species"]:
            reg = regulation_for(species_id, state, today)
            if reg and reg.min_size and re.search(r"\d+\s*in\b", reg.min_size):
                assert reg.measure or "claw" in reg.min_size.lower(), (
                    state,
                    species_id,
                )


def test_tackle_advice_follows_local_gear_rules() -> None:
    from app.domain.guidance import fit_tackle
    from app.domain.regulation_areas import regulation_areas

    catalogue = {s["id"]: s for s in load_catalogue()}
    today = date(2026, 11, 30)
    san_diego = regulation_areas("CA", 32.75, -117.25)
    sf = regulation_areas("CA", 37.76, -122.51)
    shark = catalogue["leopard-shark"]
    south = fit_tackle(shark, regulation_for("leopard-shark", "CA", today, san_diego))
    assert "wire" not in south["rig"].lower() and south["tackle_notes"]
    north = fit_tackle(shark, regulation_for("leopard-shark", "CA", today, sf))
    assert north["rig"] == shark["rig"] and not north["tackle_notes"]
    seattle = regulation_areas("WA", 47.6023, -122.3391)
    sculpin = fit_tackle(
        catalogue["pacific-staghorn-sculpin"],
        regulation_for("pacific-staghorn-sculpin", "WA", today, seattle),
    )
    assert "barbless" in sculpin["hook_size"]


def test_rigs_follow_hook_limits() -> None:
    from app.domain.guidance import _fit_hooks, fit_tackle, hook_limit
    from app.domain.regulation_areas import regulation_areas

    # Florida: one hook with natural bait, but lures and sabikis are fine;
    # a "two treble hooks per lure" rule isn't a line limit.
    assert hook_limit(
        ["No multiple hooks with live or dead natural bait; no snatching"]
    ) == (1, True)
    assert hook_limit(
        ["One closely attended line with no more than two hooks, or one plug"]
    ) == (2, False)
    assert hook_limit(["No more than two treble hooks per lure"]) == (None, False)
    assert hook_limit(["Only one line with no more than three hooks"]) == (3, False)
    assert _fit_hooks("Hi-lo rig or fish finder rig", 1, True) == (
        "Fish finder rig",
        True,
    )
    assert "jig" in _fit_hooks("Hi-lo rig or jig", 1, True)[0]
    assert "dropper loop (one hook)" in _fit_hooks("Hi-lo rig or jig", 1, True)[0]
    assert _fit_hooks("Sabiki rig or cast net", 1, True) == (
        "Sabiki rig or cast net",
        False,
    )
    assert _fit_hooks("Multi-hook Sabiki rig", 2, False)[0].endswith(
        "(cut down to 2 hooks)"
    )
    assert _fit_hooks("Hi-lo rig with small hooks", 2, False) == (
        "Hi-lo rig with small hooks",
        False,
    )

    catalogue = {s["id"]: s for s in load_catalogue()}
    today = date(2026, 12, 6)
    cocoa = regulation_areas("FL", 28.32, -80.61)
    pompano = fit_tackle(
        catalogue["pompano"], regulation_for("pompano", "FL", today, cocoa)
    )
    assert "pompano rig" not in pompano["rig"].lower() and pompano["tackle_notes"]
    assert pompano["max_hooks"] == 1 and pompano["max_hooks_bait_only"]
    # Descriptions stay; only rig choices are dropped or cut down.
    assert _fit_hooks(
        "Deep-drop rig with multiple dropper loops; heavy leaders; electric reels",
        2,
        False,
    )[0] == (
        "Deep-drop rig with multiple dropper loops (cut down to 2 hooks); "
        "heavy leaders; electric reels"
    )
    assert _fit_hooks("Sabiki rig at 5-30 ft from pier or boat", 3, False)[0] == (
        "Sabiki rig at 5-30 ft from pier or boat (cut down to 3 hooks)"
    )
    assert _fit_hooks("Small jig or shrimp fly under a bobber", 2, False)[1] is False
    assert _fit_hooks("Multi-hook Sabiki rig", 2, False, sabiki_ok=True)[1] is False
    # Oregon's "once a salmon is aboard" limit isn't a bottomfish rule.
    assert hook_limit(
        ["Once a salmon is aboard: no more than 2 single-point barbless hooks"]
    ) == (None, False)
    assert hook_limit(["One line with up to 2 hooks unless noted"]) == (2, False)
    newport = regulation_areas("OR", 44.6, -124.06)
    rockfish = fit_tackle(
        catalogue["blue-rockfish"],
        regulation_for("blue-rockfish", "OR", today, newport),
    )
    assert "barbless" not in rockfish["hook_size"].lower()
    assert rockfish["max_hooks"] == 3
    # North Carolina has no such rule: the pompano rig stays.
    nc = fit_tackle(catalogue["pompano"], regulation_for("pompano", "NC", today))
    assert nc["rig"] == catalogue["pompano"]["rig"] and nc["max_hooks"] is None


def test_residents_and_nonresidents_get_their_own_limits() -> None:
    from app.domain.guidance import apply_residency, has_residency_rules

    juneau = frozenset({"AK:se_north"})
    july = date(2027, 7, 10)
    both = regulation_for("lingcod", "AK", july, juneau)
    assert both is not None and both.residency is None
    assert "Nonresidents" in (both.bag_limit or "")
    local = regulation_for("lingcod", "AK", july, juneau, resident=True)
    visitor = regulation_for("lingcod", "AK", july, juneau, resident=False)
    assert local is not None and visitor is not None
    assert (local.residency, local.season_status) == ("resident", "open")
    assert (visitor.residency, visitor.season_status) == ("nonresident", "closed")
    # States whose rules are the same for everyone are left alone.
    assert has_residency_rules("AK")
    assert not has_residency_rules("HI")

    pick = {
        "id": "lingcod",
        "name": "Lingcod",
        "score": 70,
        "regulation": local.model_dump(mode="json"),
    }
    recs = {
        "basis": {"region": "pacific_alaska", "reg_areas": sorted(juneau)},
        "species": [],
        "boat_species": [pick],
        "release_species": [],
    }
    as_visitor = apply_residency(recs, home_state="NC", today=july)
    assert as_visitor["boat_species"] == []
    assert as_visitor["release_species"][0]["regulation"]["residency"] == (
        "nonresident"
    )
    back = apply_residency(as_visitor, home_state="AK", today=july)
    assert back["release_species"] == []
    # Back to its own list (lingcod is a shore pick in the catalogue).
    assert back["species"][0]["regulation"]["residency"] == "resident"
    hawaii = {"species": [{**pick, "regulation": {"state": "HI"}}]}
    assert apply_residency(hawaii, home_state="NC", today=july) is hawaii


def test_maine_striped_bass_follows_the_kennebec_line() -> None:
    from app.domain.regulation_areas import regulation_areas

    december = date(2026, 12, 1)
    portland = regulation_areas("ME", 43.6591, -70.2568)
    bath = regulation_areas("ME", 43.91, -69.82)
    popham = regulation_areas("ME", 43.736, -69.80)
    assert portland == {"ME:coastal"} and bath == popham == {"ME:kennebec"}
    coast = regulation_for("striped-bass", "ME", december, portland)
    river = regulation_for("striped-bass", "ME", december, bath)
    assert coast is not None and coast.verified and coast.season_status == "open"
    assert river is not None and river.season_status == "no_fishing"
    assert coast.measure == "TL" and "lower jaw" in (coast.measure_how or "")
    assert any("circle hook" in g for g in coast.gear)


def test_maine_groundfish_follow_dmr_chapter_34() -> None:
    coast = frozenset({"ME:coastal"})
    december = date(2026, 12, 1)
    haddock = regulation_for("haddock", "ME", december, coast)
    cod = regulation_for("atlantic-cod", "ME", december, coast)
    window = regulation_for("windowpane-flounder", "ME", december, coast)
    raven = regulation_for("sea-raven", "ME", december, coast)
    assert haddock is not None and haddock.min_size == "17 in"
    assert cod is not None and cod.season_status == "closed"
    assert window is not None and window.season_status == "prohibited"
    assert (
        raven is not None and raven.verified and "personal use" in (raven.season or "")
    )


def test_summer_flounder_rules_are_filed_under_summer_flounder() -> None:
    """Northern states' fluke rules belong to summer flounder, not to
    southern flounder (a different fish, rare north of Virginia)."""
    today = date(2026, 12, 1)
    for state in ("NJ", "NY", "CT", "RI", "MA", "NH", "ME", "DE", "MD", "VA"):
        fluke = regulation_for("flounder", state, today)
        assert fluke is not None and fluke.verified, state
        assert "summer flounder" in (fluke.notes or "").lower(), state
    for state in ("NJ", "NY", "MA"):
        assert regulation_for("southern-flounder", state, today) is None


def test_rules_are_not_borrowed_by_a_same_name_fish_from_another_coast() -> None:
    today = date(2026, 12, 1)
    # Atlantic states' sevengill ban is for sharpnose sevengill, not the
    # Pacific broadnose sevengill in the catalogue; NH's sturgeon ban isn't
    # about Pacific sturgeon; WA has no Arctic char.
    for state in ("NC", "NJ", "NY", "TX"):
        assert regulation_for("sevengill-shark", state, today, catch_all=False) is None
    assert regulation_for("white-sturgeon-sport", "NH", today, catch_all=False) is None
    assert regulation_for("arctic-char-sea-run", "WA", today, catch_all=False) is None


def test_never_suggests_a_fish_whose_season_cannot_be_confirmed_open() -> None:
    """Every pick has a rule that says it's open today; a "check"/unknown
    season (salmon set by emergency rule, fish no rule covers) is never a
    pick."""
    from app.domain.regulation_areas import regulation_areas
    from app.providers.locations import load_curated_locations

    today = date(2026, 12, 2)
    for loc in load_curated_locations():
        areas = regulation_areas(loc.state, loc.lat, loc.lng, loc.conditions_region)
        guide = build_fishing_guidance(
            region=loc.conditions_region,
            reg_areas=areas,
            water_temp_f=60.0,
            water_temp_is_fallback=True,
            month=today.month,
            state=loc.state,
            today=today,
            max_picks=10_000,
        )
        for pick in [*guide.species, *guide.boat_species, *guide.tidal_species]:
            assert pick.regulation is not None, (loc.id, pick.id)
            assert pick.regulation.season_status == "open", (loc.id, pick.id)
            if pick in guide.boat_species:
                assert pick.regulation.boat_season_status in (None, "open"), (
                    loc.id,
                    pick.id,
                )


def test_california_boat_seasons_close_rockfish_from_a_boat() -> None:
    from app.domain.regulation_areas import regulation_areas

    san_diego = regulation_areas("CA", 32.7, -117.25)
    december = date(2026, 12, 2)
    kelp = regulation_for("kelp-rockfish", "CA", december, san_diego)
    vermilion = regulation_for("vermilion-rockfish", "CA", december, san_diego)
    assert kelp is not None and vermilion is not None
    # Nearshore rockfish: open from shore, closed from a boat Oct - Dec.
    assert (kelp.season_status, kelp.boat_season_status) == ("open", "closed")
    assert vermilion.boat_season_status == "open"
    winter = regulation_for("vermilion-rockfish", "CA", date(2027, 2, 15), san_diego)
    assert winter is not None and winter.boat_season_status == "closed"
    guide = build_fishing_guidance(
        region="pacific_south",
        reg_areas=san_diego,
        water_temp_f=58.0,
        water_temp_is_fallback=True,
        month=12,
        state="CA",
        today=december,
        max_picks=10_000,
    )
    boat = {pick.id for pick in guide.boat_species}
    released = {pick.id for pick in guide.release_species}
    assert "kelp-rockfish" not in boat | released


def test_closed_to_fishing_is_not_catch_and_release() -> None:
    """Some closures ban fishing for the fish, not just keeping it: those
    are never shown as catch-and-release."""
    from app.domain.regulation_areas import regulation_areas

    december = date(2026, 12, 2)
    kennebec = regulation_areas("ME", 43.91, -69.82)
    winter = regulation_for("striped-bass", "ME", december, kennebec)
    spring = regulation_for("striped-bass", "ME", date(2027, 5, 15), kennebec)
    assert winter is not None and winter.season_status == "no_fishing"
    assert spring is not None and spring.season_status == "closed"
    coast = regulation_areas("WA", 46.9, -124.1)
    lingcod = regulation_for("lingcod", "WA", december, coast)
    assert lingcod is not None and lingcod.season_status == "no_fishing"
    guide = build_fishing_guidance(
        region="pacific",
        reg_areas=coast,
        water_temp_f=50.0,
        water_temp_is_fallback=True,
        month=12,
        state="WA",
        today=december,
        max_picks=10_000,
    )
    assert "lingcod" not in {pick.id for pick in guide.release_species}
    assert guide.legal_now["lingcod"] == "no_fishing"


def test_runs_and_calendar_know_what_can_be_kept() -> None:
    """Virginia's spring cobia run is on in May, but cobia can't be kept
    there until June 15: the forecast says so for runs and the calendar."""
    from app.domain.regulation_areas import regulation_areas

    va = regulation_areas("VA", 36.85, -75.98)
    guide = build_fishing_guidance(
        region="atlantic_mid",
        reg_areas=va,
        water_temp_f=65.0,
        water_temp_is_fallback=True,
        month=5,
        state="VA",
        today=date(2027, 5, 10),
    )
    assert guide.legal_now["cobia"] == "closed"
    rows = {row.id: row for row in guide.calendar}
    if "cobia" in rows:
        assert rows["cobia"].legal[4] == "closed"
        assert rows["cobia"].legal[6] == "open"


def test_a_group_ban_covers_fish_the_state_does_not_name() -> None:
    """Texas closes all flounder Nov 1 - Dec 14; fringed flounder isn't named
    on its own but follows that rule, never the "no limit" catch-all."""
    from app.domain.regulation_areas import regulation_areas

    december = date(2026, 12, 3)
    galveston = regulation_areas("TX", 29.3, -94.8)
    fringed = regulation_for("fringed-flounder", "TX", december, galveston)
    assert fringed is not None and fringed.season_status == "closed"
    # A state whose summer flounder rule is closed and doesn't name fourspot:
    # "check", never "open".
    nj = regulation_for(
        "fourspot-flounder", "NJ", december, regulation_areas("NJ", 39.75, -74.1)
    )
    assert nj is not None and nj.season_status == "check"


def test_federal_waters_fish_need_a_federal_season() -> None:
    """Wreckfish live far offshore: SC's "no closed season in state waters"
    doesn't make them open."""
    wreck = regulation_for("wreckfish", "SC", date(2026, 12, 3))
    assert wreck is not None and wreck.season_status == "check"


def test_southern_california_fish_are_not_suggested_up_north() -> None:
    from app.domain.guidance import lives_in, load_catalogue

    catalogue = {s["id"]: s for s in load_catalogue()}
    for fish in ("blacksmith-pacific", "horn-shark", "salema", "white-seabass"):
        assert not lives_in(catalogue[fish], "pacific", "oregon"), fish
        assert not lives_in(catalogue[fish], "pacific", "puget_sound"), fish
    assert lives_in(catalogue["blacksmith-pacific"], "pacific_south", "san_diego")


def test_gear_rules_follow_place_and_date() -> None:
    from app.domain.regulation_areas import regulation_areas

    winter, summer = date(2026, 12, 6), date(2026, 7, 6)
    # Boca Grande Pass's tarpon rule only at the pass.
    boca = regulation_areas("FL", 26.72, -82.26, "gulf")
    naples = regulation_areas("FL", 26.14, -81.8, "gulf")
    at_pass = regulation_for("tarpon", "FL", winter, boca)
    elsewhere = regulation_for("tarpon", "FL", winter, naples)
    assert at_pass is not None and elsewhere is not None
    assert any("Boca Grande" in rule for rule in at_pass.gear)
    assert not any("Boca Grande" in rule for rule in elsewhere.gear)
    # South Carolina's winter gigging ban only in winter.
    sc = regulation_areas("SC", 32.75, -79.9)
    gig = "No gigging Dec 1 - Feb 28"
    in_winter = regulation_for("red-drum", "SC", winter, sc)
    in_summer = regulation_for("red-drum", "SC", summer, sc)
    assert in_winter is not None and in_summer is not None
    assert gig in in_winter.gear and gig not in in_summer.gear
    # Oregon's Columbia River salmon rule only at the river mouth.
    astoria = regulation_areas("OR", 46.2, -123.95)
    newport = regulation_areas("OR", 44.6, -124.06)
    zone = "Columbia River Control Zone"
    for areas, expected in ((astoria, True), (newport, False)):
        rule = regulation_for("chinook-salmon", "OR", summer, areas)
        assert rule is not None
        assert any(zone in g for g in rule.gear) is expected


def test_seasons_follow_the_water_body() -> None:
    """A fish open in one water and closed in the next shows the rule for
    the angler's spot, not a blanket one."""
    from app.domain.regulation_areas import regulation_areas

    today = date(2026, 12, 6)

    def status(fish: str, state: str, lat: float, lng: float) -> str | None:
        reg = regulation_for(fish, state, today, regulation_areas(state, lat, lng))
        assert reg is not None, (fish, state)
        return reg.season_status

    # North Carolina striped bass: open on the ocean, not in the sounds.
    assert status("striped-bass", "NC", 34.2, -77.79) == "open"
    assert status("striped-bass", "NC", 35.3, -76.6) == "prohibited"
    # Washington shiner perch: closed only in Hood Canal.
    assert status("shiner-perch", "WA", 47.6, -122.34) == "open"
    assert status("shiner-perch", "WA", 47.65, -122.95) in ("closed", "no_fishing")
    # Delaware shad: closed only in the Nanticoke.
    assert status("american-shad", "DE", 38.77, -75.14) == "open"
    assert status("american-shad", "DE", 38.6, -75.6) in ("closed", "no_fishing")
    # Alabama's cast-net rule for mullet only in the west Mobile Bay rivers.
    river = regulation_for(
        "striped-mullet", "AL", today, regulation_areas("AL", 30.52, -88.1)
    )
    beach = regulation_for(
        "striped-mullet", "AL", today, regulation_areas("AL", 30.23, -87.9)
    )
    assert river is not None and beach is not None
    assert any("Dog River" in rule for rule in river.gear)
    assert not any("Dog River" in rule for rule in beach.gear)


def test_a_residency_split_season_answers_for_the_angler_when_known() -> None:
    from app.domain.guidance import season_status

    line = "Residents: open year-round. Nonresidents: July 1 - Aug 25 only"
    assert season_status(line, 1, resident=True) == ("open", None)
    assert season_status(line, 1, resident=False) == (
        "closed",
        "Closed to nonresidents now: opens in July",
    )
    assert season_status(line, 7, resident=False) == ("open", None)
    assert season_status(line, 1)[0] == "check"


@pytest.mark.parametrize(
    ("season", "month", "status"),
    [
        # A closure in a side note is for part of the water only.
        (
            "Open year-round in state waters (federal: closed Feb 1 - Mar 31)",
            2,
            "check",
        ),
        ("Open year-round in state waters (federal: closed Feb 1 - Mar 31)", 6, "open"),
        ("Open year-round (west-side Kodiak closed May 1 - June 30)", 6, "check"),
    ],
)
def test_a_side_note_closure_is_never_a_blanket_closure(
    season: str, month: int, status: str
) -> None:
    from app.domain.guidance import season_status

    assert season_status(season, month)[0] == status


@pytest.mark.parametrize(
    ("season", "status_2027"),
    [
        ("2026: open Sept 1-30 only", "check"),
        ("Jun 15 – Sep 20 (2026)", "check"),
        ("Unlawful to fish for, keep or possess in all Marine Areas in 2026", "check"),
        # A start date, a proclamation number or another year still holding:
        # the rule stands.
        ("Prohibited species since 2026: must be released", "prohibited"),
        ("Open year-round (Proclamation FF-45-2026)", "open"),
        ("2026-27 season: Nov 7, 2026 - June 30, 2027", "open"),
    ],
)
def test_one_years_season_says_nothing_about_the_next(
    season: str, status_2027: str
) -> None:
    from app.domain.guidance import season_status

    status, note = season_status(season, 1, year=2027)
    assert status == status_2027
    if "2026: open" in season:
        assert note == "The 2026 season is over: check this year's dates"


@pytest.mark.parametrize(
    ("tags", "wind", "waves", "reason", "present"),
    [
        (["rough_surf"], (10.0, 15.0), None, "Moderate wind stirs up bait", True),
        # "5 to 30 kt" is a near-gale by afternoon, not a moderate 17 kt.
        (["rough_surf"], (5.0, 30.0), None, "Moderate wind stirs up bait", False),
        (["calm_water"], (0.0, 15.0), None, "Light wind suits it", False),
        (["calm_water"], (5.0, 25.0), None, "Windier than it likes", True),
        (
            ["rough_surf"],
            None,
            (2.0, 7.0),
            "Surf is concentrating bait in the troughs",
            False,
        ),
        (["calm_water"], None, (1.0, 7.0), "Rougher surf than it likes", True),
    ],
)
def test_condition_reasons_read_the_whole_day(
    tags: list[str],
    wind: tuple[float, float] | None,
    waves: tuple[float, float] | None,
    reason: str,
    present: bool,
) -> None:
    from app.domain.guidance import _conditions_modifier

    _, reasons = _conditions_modifier(
        tags,
        coast=None,
        wind_direction=None,
        wind_range_kt=wind,
        wave_range_ft=waves,
        hour=None,
    )
    assert (reason in reasons) is present


def test_pack_leaves_out_remarks_that_are_not_tackle() -> None:
    for region, water, month in (
        ("pacific_south", 62.0, 1),
        ("atlantic_north", 45.0, 1),
        ("atlantic_south", 68.0, 1),
        ("pacific", 50.0, 6),
    ):
        pack = _guidance(region=region, water_temp_f=water, month=month).pack
        assert pack is not None
        text = " · ".join(row.value for row in pack.rows)
        for remark in (
            "Very aggressive",
            "Incidental",
            "Notorious",
            "Rarely caught",
            "Match the hatch",
            "Light to medium spinning",
        ):
            assert remark not in text, (region, remark, text)
        assert not any(row.value.startswith("None") for row in pack.rows), text


def test_boat_tackle_is_not_offered_as_a_shore_pick() -> None:
    """Fish whose only rig is a boat's (hundreds of feet down, pounds of
    lead) aren't shore picks."""
    from app.domain.guidance import load_catalogue

    by_id = {s["id"]: s for s in load_catalogue()}
    for fish in (
        "walleye-pollock",
        "sea-raven",
        "silver-hake-whiting",
        "dusky-rockfish",
    ):
        assert by_id[fish]["access"] == "boat", fish
