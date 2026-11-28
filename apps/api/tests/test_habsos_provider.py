"""Red tide from NOAA HABSOS (app.providers.habsos)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from app.infra.http_client import ProviderParseError
from app.providers.habsos import parse_red_tide, red_tide_alert

# Sarasota.
_LAT, _LNG = 27.3364, -82.5307


def _ms(day: int) -> int:
    return int(datetime(2026, 11, day, 15, tzinfo=UTC).timestamp() * 1000)


def _row(
    site: str, lat: float, lng: float, day: int, category: str
) -> dict[str, object]:
    return {
        "attributes": {
            "DESCRIPTION": site,
            "LATITUDE": lat,
            "LONGITUDE": lng,
            "SAMPLE_DATE": _ms(day),
            "CATEGORY": category,
            "CELLCOUNT": 0.0,
        }
    }


def test_the_latest_visit_per_site_counts_worst_first() -> None:
    report = parse_red_tide(
        {
            "features": [
                # Siesta: high last week, clear on the latest visit.
                _row("Siesta Key", 27.27, -82.55, 16, "high"),
                _row("Siesta Key", 27.27, -82.55, 23, "not observed"),
                # Point of Rocks: low, at two depths the same day (worst counts).
                _row("Point of Rocks", 27.23, -82.52, 23, "very low"),
                _row("Point of Rocks", 27.23, -82.52, 23, "low"),
                # Too far away to describe this spot's water.
                _row("Boca Grande", 26.72, -82.26, 23, "high"),
            ]
        },
        _LAT,
        _LNG,
    )
    assert [(s.site, s.category) for s in report.samples] == [
        ("Point of Rocks", "low"),
        ("Siesta Key", "not observed"),
    ]
    alert = red_tide_alert(report)
    assert alert is not None
    assert alert.event == "Red tide (low)"
    assert alert.severity == "Moderate"
    assert "Point of Rocks" in alert.headline and "Nov 23" in alert.headline


def test_nothing_to_report_is_no_alert() -> None:
    clear = parse_red_tide(
        {"features": [_row("Siesta Key", 27.27, -82.55, 23, "not observed")]},
        _LAT,
        _LNG,
    )
    assert red_tide_alert(clear) is None
    # Nobody sampled nearby lately: also no alert (not "all clear" either).
    assert red_tide_alert(parse_red_tide({"features": []}, _LAT, _LNG)) is None


def test_unknown_categories_and_bad_rows_are_skipped() -> None:
    report = parse_red_tide(
        {
            "features": [
                _row("Siesta Key", 27.27, -82.55, 23, "present"),
                {"attributes": {"CATEGORY": "high"}},
            ]
        },
        _LAT,
        _LNG,
    )
    assert report.samples == []


def test_an_arcgis_error_is_a_provider_error() -> None:
    with pytest.raises(ProviderParseError):
        parse_red_tide({"error": {"code": 400}}, _LAT, _LNG)


def test_site_names_read_naturally() -> None:
    from app.providers.habsos import _site_name

    assert _site_name("Hathaway Bridge; SW of (St Andrew Bay)") == (
        "Hathaway Bridge (St Andrew Bay)"
    )
    assert _site_name("Philippe Park; NE of (Safety Harbor)") == (
        "Philippe Park (Safety Harbor)"
    )
    assert _site_name("Venice Pier") == "Venice Pier"
    assert _site_name("") == "a sampling site"
