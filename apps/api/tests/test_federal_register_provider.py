"""NOAA Fisheries rules from the Federal Register
(app.providers.federal_register)."""

from __future__ import annotations

from datetime import date

import pytest

from app.infra.http_client import ProviderParseError
from app.providers.federal_register import closure_alert, notices_for, parse_notices


def _doc(
    title: str, action: str, parts: list[str], published: str, effective: str | None
) -> dict[str, object]:
    return {
        "title": title,
        "action": action,
        "publication_date": published,
        "effective_on": effective,
        "cfr_references": [{"title": 50, "part": part} for part in parts],
        "html_url": "https://www.federalregister.gov/d/2026-12345",
    }


_PAYLOAD = {
    "count": 6,
    "results": [
        _doc(
            "Reef Fish Fishery in the Gulf of America; 2026 Recreational Private "
            "Angling Component Closure for Red Snapper in Federal Waters off Texas",
            "Temporary rule; closure.",
            ["622"],
            "2026-11-20",
            "2026-11-21",
        ),
        _doc(
            "Fisheries of the South Atlantic; 2026 South Atlantic Red Snapper "
            "Recreational Fishing Season",
            "Temporary rule; recreational fishing season.",
            ["622"],
            "2026-09-23",
            None,
        ),
        # Commercial-only: not an angler's business.
        _doc(
            "Fisheries of the South Atlantic; Commercial Closure for Blueline "
            "Tilefish in the South Atlantic",
            "Temporary rule; closure.",
            ["622"],
            "2026-08-21",
            "2026-08-24",
        ),
        _doc(
            "Fisheries of the Caribbean, Gulf of America, and South Atlantic; "
            "Puerto Rico Fishery Management Plan; Amendment 4",
            "Final rule.",
            ["622"],
            "2026-10-05",
            "2026-10-05",
        ),
        _doc(
            "Atlantic Highly Migratory Species; Atlantic Bluefin Tuna Fisheries; "
            "Angling Category Quota Transfer",
            "Temporary rule; quota transfer.",
            ["635"],
            "2026-10-15",
            "2026-10-13",
        ),
        _doc(
            "Fisheries Off West Coast States; Modification of the West Coast "
            "Salmon Fisheries; Inseason Action #1-#11",
            "Inseason modification of 2026-2027 management measures.",
            ["660"],
            "2026-10-22",
            None,
        ),
    ],
}


def test_rules_map_to_their_regions_and_skip_commercial_and_caribbean() -> None:
    notices = parse_notices(_PAYLOAD)
    titles = {n.title: n.regions for n in notices}
    snapper = next(n for n in notices if "Red Snapper in Federal" in n.title)
    assert snapper.regions == ["gulf"] and snapper.states == ["TX"]
    assert titles["2026 South Atlantic Red Snapper Recreational Fishing Season"] == [
        "atlantic_mid",
        "atlantic_south",
    ]
    assert "gulf" in titles["Angling Category Quota Transfer"]
    assert titles["Inseason Action #1-#11"] == ["pacific", "pacific_south"]
    assert not any("Tilefish" in t or "Puerto Rico" in t for t in titles)
    gulf = notices_for(notices, "gulf")
    assert gulf[0].fishery == "Reef Fish Fishery in the Gulf of America"
    assert notices_for(notices, "alaska") == []


def test_a_recreational_closure_around_today_is_an_alert() -> None:
    gulf = notices_for(parse_notices(_PAYLOAD), "gulf", "TX")
    alert = closure_alert(gulf, date(2026, 11, 28))
    assert alert is not None
    assert alert.event == "Federal fishing rule change"
    assert alert.headline == (
        "2026 Recreational Private Angling Component Closure for Red Snapper in "
        "Federal Waters off Texas (from Nov 21)."
    )
    # Texas's closure is not Florida's.
    florida = notices_for(parse_notices(_PAYLOAD), "gulf", "FL")
    assert all("off Texas" not in n.title for n in florida)
    assert closure_alert(florida, date(2026, 11, 28)) is None
    assert "federal waters" in alert.description.lower()
    assert "federalregister.gov" in alert.description
    # A month later it's history: listed, not alerted.
    assert closure_alert(gulf, date(2026, 12, 28)) is None
    # A quota transfer isn't a closure or a season.
    atlantic = notices_for(parse_notices(_PAYLOAD), "atlantic_north")
    assert closure_alert(atlantic, date(2026, 10, 14)) is None


def test_empty_and_broken_responses() -> None:
    assert parse_notices({"count": 0}) == []
    with pytest.raises(ProviderParseError):
        parse_notices({"errors": ["bad"]})


def test_state_names_in_titles() -> None:
    from app.providers.federal_register import _named_states

    assert _named_states("Closure for Red Snapper in Federal Waters off Texas") == [
        "TX"
    ]
    assert sorted(_named_states("Gag Season off Alabama and Florida")) == ["AL", "FL"]
    assert _named_states("Amendment 62") == []


def test_south_atlantic_rules_stop_at_north_carolina() -> None:
    notices = parse_notices(_PAYLOAD)
    season = "2026 South Atlantic Red Snapper Recreational Fishing Season"
    for state, expected in (("VA", False), ("MD", False), ("NC", True), ("FL", True)):
        region = "atlantic_south" if state == "FL" else "atlantic_mid"
        titles = {n.title for n in notices_for(notices, region, state)}
        assert (season in titles) is expected, state
