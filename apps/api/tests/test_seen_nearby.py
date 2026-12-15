"""Fish reported near a spot lately lift them in "What's biting"."""

from datetime import date
from typing import Any

from app.domain.guidance import SCORE_THRESHOLD, build_fishing_guidance, seen_points
from app.domain.seen_nearby import catalogue_id, seen_counts
from app.providers.inaturalist import parse_seen_counts


def test_reports_match_catalogue_fish() -> None:
    # By scientific name where iNaturalist's name differs from anglers'.
    assert catalogue_id("Spot Croaker", "Leiostomus xanthurus") == "spot"
    assert catalogue_id("Gray Snapper", "Lutjanus griseus") == "mangrove-snapper"
    # iNaturalist's "Sea Mullet" is striped mullet, not the whiting.
    assert catalogue_id("Sea Mullet", "Mugil cephalus") == "striped-mullet"
    # By the catalogue's name or its other names.
    assert catalogue_id("Spotted Seatrout", "Cynoscion nebulosus") == "speckled-trout"
    assert catalogue_id("Red Drum", "Sciaenops ocellatus") == "red-drum"
    # Not in the catalogue: no guess.
    assert catalogue_id("Woolly Sculpin", "Clinocottus analis") is None
    assert seen_counts(
        [("Red Drum", "Sciaenops ocellatus", 2), ("Woolly Sculpin", "x", 9)]
    ) == {"red-drum": 2}


def test_parse_seen_counts_skips_empty_rows() -> None:
    rows = parse_seen_counts(
        {
            "results": [
                {
                    "count": 3,
                    "taxon": {
                        "name": "Sciaenops ocellatus",
                        "preferred_common_name": "Red Drum",
                    },
                },
                {"count": 0, "taxon": {"name": "Pogonias cromis"}},
            ]
        }
    )
    assert [(r.name, r.count) for r in rows] == [("Red Drum", 3)]


def _guidance(seen: dict[str, int] | None = None, max_picks: int = 6):  # type: ignore[no-untyped-def]
    return build_fishing_guidance(
        max_picks=max_picks,
        region="atlantic_mid",
        zone="southern_nc",
        water_temp_f=60.0,
        water_temp_is_fallback=False,
        month=12,
        state="NC",
        today=date(2026, 12, 14),
        seen_nearby=seen,
    )


def test_fish_reported_nearby_rank_higher_with_the_reason() -> None:
    before = [p.id for p in _guidance().species]
    assert "red-drum" not in before
    after = _guidance({"red-drum": 3, "black-drum": 1})
    picks = {p.id: p for p in after.species}
    assert "red-drum" in picks and "black-drum" in picks
    assert picks["red-drum"].reasons[0] == (
        "Reported near here lately (3 iNaturalist reports in 45 days)"
    )
    assert picks["black-drum"].reasons[0].startswith("Reported near here lately (1 ")
    assert seen_points(1) < seen_points(3) == seen_points(10)


def test_reports_override_the_calendar_but_not_the_in_season_count() -> None:
    # Pinfish in December at 60°F: off-season, below the cut on its own.
    plain = _guidance(max_picks=100)
    assert "pinfish" not in {f.id for f in plain.season_fish}
    seen = _guidance({"pinfish": 2}, max_picks=100)
    lifted = next(p for p in seen.species if p.id == "pinfish")
    assert lifted.reasons[0].startswith("Reported near here lately (2 ")
    assert not any(r.startswith("Off-season") for r in lifted.reasons)
    # "N fish in their best water" stays about the water, not the reports.
    assert {f.id for f in seen.season_fish} == {f.id for f in plain.season_fish}
    assert all(f.score >= SCORE_THRESHOLD for f in seen.season_fish)


def test_a_reported_fish_with_unconfirmed_rules_is_listed_to_release() -> None:
    # NC has no rule on file for oyster toadfish: never a keeper pick, but
    # people reporting one here still see it, as one to release or check.
    plain = _guidance(max_picks=100)
    assert "oyster-toadfish" not in {
        p.id for p in [*plain.species, *plain.release_species]
    }
    seen = _guidance({"oyster-toadfish": 2}, max_picks=100)
    assert "oyster-toadfish" not in {p.id for p in seen.species}
    released = next(p for p in seen.release_species if p.id == "oyster-toadfish")
    assert released.seen_nearby == 2


def test_shore_fish_read_the_surf_at_the_beach_not_the_seas() -> None:
    # 8-12 ft seas offshore, 2-3 ft at the beach: red drum's "rough surf"
    # is the beach's, and no heavy-surf tackle note.
    common: dict[str, Any] = {
        "region": "atlantic_mid",
        "zone": "southern_nc",
        "water_temp_f": 60.0,
        "water_temp_is_fallback": False,
        "month": 12,
        "state": "NC",
        "today": date(2026, 12, 14),
        "wind_range_kt": (12.0, 15.0),
        "max_picks": 100,
    }
    seas_only = build_fishing_guidance(**common, wave_range_ft=(8.0, 12.0))
    both = build_fishing_guidance(
        **common, wave_range_ft=(8.0, 12.0), shore_wave_range_ft=(2.0, 3.0)
    )
    drum = next(p for p in both.species if p.id == "red-drum")
    assert "Surf is concentrating bait in the troughs" in drum.reasons
    assert seas_only.tackle_note is not None and both.tackle_note is None
