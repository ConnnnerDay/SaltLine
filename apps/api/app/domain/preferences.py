"""User preferences (sprint 36) -- the `GET`/`PATCH /v1/me/preferences`
pair sprint 25's own docstring already named in the required API surface
and deliberately left unbuilt ("need Better Auth + Postgres, neither
exists yet"). Both now exist (sprint 28, this sprint's own Postgres
wiring), so this is that deferred piece, not new API-surface scope.

Field set is deliberately narrower than `v2/backend/app/models/profile.py`
(gear limitations, accessibility needs, target species, experience level,
theme): `docs/R1_RECONCILIATION_AUDIT.md` names that file as the starting
spec for this sprint but flags it needs re-validation, and
`docs/product-definition.md`'s "V1 capabilities" list is explicit --
"Units, fishing style, wind threshold, surf threshold, default location,
and a small ordered list of saved locations." The list's last item
(saved locations) is sprint 37's own table, not this one's. Anything
broader than this named list would be adding v1 scope indirectly inside
an implementation sprint, which `docs/product-definition.md`'s own
"Explicit non-goals" section says requires a real product decision, not
an agent's guess.

`fishing_style` is a free string, not a fixed enum: the legacy app's own
README only ever gestures at examples ("surf, pier, kayak, etc."), never
a closed vocabulary, and this field isn't consumed by any scoring logic
yet (species/rig scoring is still the deferred "full species experience"
per the roadmap) -- inventing a fixed enum now would be a real, unasked
product decision. `wind_threshold`/`surf_threshold` are always stored in
canonical units (kt/ft, matching `ForecastConditions.wind_range_kt`/
`wave_range_ft`) regardless of the *display* `units` preference, so
threshold comparisons never need a conversion step.
"""

from __future__ import annotations

from enum import Enum
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import JSON, Boolean, CheckConstraint, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.domain.location_refs import open_location, seal_location_only
from app.infra.database import Base
from app.infra.field_crypto import CipherUnavailable, get_field_cipher

PREFS_TABLE = "user_preferences"


class FishingType(str, Enum):
    """How someone fishes -- the original app's profile choices."""

    SURF = "surf"
    PIER = "pier"
    JETTY = "jetty"
    BRIDGE = "bridge"
    # A dock, seawall or bank on sheltered water (sound, marsh, canal, bay).
    DOCK = "dock"
    WADE = "wade"
    KAYAK = "kayak"
    # Inshore boats only: offshore fishing is its own world, not this app's.
    INSHORE = "inshore"


class FishingMethod(str, Enum):
    """How someone fishes once they're there (where is `FishingType`):
    picks the rigs and knots they're shown. A kayak angler who trolls and
    one who drifts bait need different rigs."""

    BOTTOM = "bottom"  # bait on the bottom
    FLOAT = "float"  # bait under a float, or live-lined
    CASTING = "casting"  # casting lures
    FLY = "fly"  # fly rod
    JIGGING = "jigging"  # jigging, vertical or hopped
    TROLLING = "trolling"
    DRIFTING = "drifting"  # drifting bait from a boat or kayak
    BAIT = "bait"  # catching their own bait (sabiki)


class TargetGroup(str, Enum):
    """The original profile's "What are you mostly fishing for?"."""

    BOTTOM = "bottom"
    PELAGIC = "pelagic"
    STRUCTURE = "structure"
    GAMEFISH = "gamefish"
    INSHORE_SLAM = "inshore_slam"
    SALMON = "salmon"  # salmon and steelhead
    FLATFISH = "flatfish"  # flounder, halibut, sole, sanddabs
    ROCKFISH = "rockfish"  # Pacific rockfish, lingcod, greenling, cabezon


class FishingTime(str, Enum):
    """The original profile's "When do you typically go fishing?"."""

    DAWN = "dawn"
    MORNING = "morning"
    AFTERNOON = "afternoon"
    EVENING = "evening"
    NIGHT = "night"


class TidePreference(str, Enum):
    INCOMING = "incoming"
    OUTGOING = "outgoing"
    HIGH = "high"
    LOW = "low"
    # Either way, as long as the tide is running (incoming or outgoing).
    MOVING = "moving"


class Tackle(str, Enum):
    """The heaviest rod and line they usually bring. Fish usually fished
    with heavier tackle move down "What's biting", and Pack for today says
    when the day's sinker is more than that rod casts comfortably."""

    LIGHT = "light"  # about 6-12 lb line, light spinning rod
    MEDIUM = "medium"  # about 12-20 lb line, 7-9 ft rod
    HEAVY = "heavy"  # 20 lb and up: surf, pier or boat rods


class KeepFish(str, Enum):
    """Whether they keep fish to eat: fish commonly kept to eat move up
    "What's biting" for a keeper; a catch-and-release angler gets release
    tips instead. Never a claim about what may be kept: that's the rules'."""

    KEEP = "keep"  # usually keep some to eat
    SOMETIMES = "sometimes"
    RELEASE = "release"  # release almost everything


class GearUse(str, Enum):
    YES = "yes"
    SOMETIMES = "sometimes"
    NO = "no"


class Experience(str, Enum):
    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    EXPERIENCED = "experienced"


class DisplayUnits(str, Enum):
    IMPERIAL = "imperial"
    METRIC = "metric"


class ColorTheme(str, Enum):
    """The app's color theme (apps/web's lib/themes.ts owns the palettes).
    `system` follows the device's light/dark setting. Unset (None) means
    the default dark theme."""

    SYSTEM = "system"
    DARK = "dark"
    LIGHT = "light"
    DEEP_SEA = "deep-sea"
    SUNSET = "sunset"
    KELP = "kelp"
    SEA_FOG = "sea-fog"
    MIDNIGHT = "midnight"
    STORM = "storm"
    DRIFTWOOD = "driftwood"
    CORAL_REEF = "coral-reef"
    SEAGRASS = "seagrass"


_LayoutKey = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]
# A tab name the user typed: short, one line, no markup characters.
_TabLabel = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=20, pattern=r"^[^<>\n\r]+$"
    ),
]


class ForecastLayout(BaseModel):
    """How a user has arranged the forecast page's tabbed sections
    (apps/web's ForecastTabs). `tabs` maps a tab key to the section ids
    placed there, in order -- a section can be moved to another tab, and
    any section not listed stays in its default tab, after the listed
    ones. `hidden` lists sections the user hid. Ids are opaque short
    slugs owned by apps/web; unknown ones are simply ignored there.
    """

    tabs: dict[_LayoutKey, Annotated[list[_LayoutKey], Field(max_length=40)]] = Field(
        default_factory=dict, max_length=8
    )
    hidden: list[_LayoutKey] = Field(default_factory=list, max_length=40)
    # The tab the forecast opens on, and the headline stat tiles (in
    # order); None / empty means apps/web's defaults.
    start: _LayoutKey | None = None
    stats: list[_LayoutKey] = Field(default_factory=list, max_length=6)
    # Sections shown folded: a one-line bar that opens on tap.
    folded: list[_LayoutKey] = Field(default_factory=list, max_length=40)
    # Tabs the user added (keys; apps/web makes them), names they gave
    # any tab, and the compact (tighter spacing) view.
    extra_tabs: list[_LayoutKey] = Field(default_factory=list, max_length=3)
    labels: dict[_LayoutKey, _TabLabel] = Field(default_factory=dict, max_length=8)
    compact: bool = False
    # Display options: how many "What's biting" picks (None = all), their
    # photos, and the headline card's summary and current-weather lines.
    biting_count: int | None = Field(default=None, ge=1, le=20)
    biting_photos: bool = True
    show_summary: bool = True
    show_weather: bool = True


class UserPreferences(Base):
    """One row per Better Auth user id. `user_id` is Better Auth's opaque
    stable id (ADR-005) -- this table never stores an email, password, or
    session token; ADR-006 draws that line at the schema/role level too
    (this connection has no grant on `apps/web`'s `auth` schema at all).
    """

    __tablename__ = "user_preferences"
    __table_args__ = (
        # Sprint 46 (database resilience): `PreferencesUpdate.units` is
        # already a closed `DisplayUnits` enum at the API layer, but
        # that only guards requests that go through this router -- a
        # future script or migration writing this table directly has
        # no such guard. A CHECK constraint is defense-in-depth, not a
        # duplicate of the Pydantic validation it mirrors.
        CheckConstraint(
            "units IN ('imperial', 'metric')", name="ck_user_preferences_units"
        ),
    )

    user_id: Mapped[str] = mapped_column(String, primary_key=True)
    units: Mapped[str] = mapped_column(String, default=DisplayUnits.IMPERIAL.value)
    fishing_style: Mapped[str | None] = mapped_column(String, nullable=True)
    wind_threshold_kt: Mapped[float | None] = mapped_column(Float, nullable=True)
    surf_threshold_ft: Mapped[float | None] = mapped_column(Float, nullable=True)
    default_location_sealed: Mapped[str | None] = mapped_column(String, nullable=True)
    """The home spot, sealed (`app.domain.location_refs`): a dropped pin
    there is often where someone lives. Read and write it through
    `default_location_id`."""

    @property
    def default_location_id(self) -> str | None:
        """The home spot id, opened with the server's key (None without one)."""
        return open_location(
            get_field_cipher(), PREFS_TABLE, self.user_id, self.default_location_sealed
        )

    @default_location_id.setter
    def default_location_id(self, value: str | None) -> None:
        if value is None:
            self.default_location_sealed = None
            return
        cipher = get_field_cipher()
        if cipher is None:
            raise CipherUnavailable("no key to seal the home spot with")
        self.default_location_sealed = seal_location_only(
            cipher, PREFS_TABLE, self.user_id, value
        )

    # Fishing profile (restored from the original app's setup wizard; the
    # product owner asked for it back, which supersedes the narrower field
    # list above). Used to personalize forecasts: app.domain.personalize.
    fishing_types: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    fishing_methods: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    uses_lures: Mapped[str | None] = mapped_column(String, nullable=True)
    uses_live_bait: Mapped[str | None] = mapped_column(String, nullable=True)
    uses_cut_bait: Mapped[str | None] = mapped_column(String, nullable=True)
    experience: Mapped[str | None] = mapped_column(String, nullable=True)
    profile_completed: Mapped[bool] = mapped_column(Boolean, default=False)
    target_groups: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    fishing_times: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    tide_preference: Mapped[str | None] = mapped_column(String, nullable=True)
    # Comfort limits beyond wind and surf: a day whose rain chance is over
    # `rain_limit_pct`, or whose high stays under `min_air_temp_f`, is
    # flagged and rated a step lower, like wind and surf.
    rain_limit_pct: Mapped[int | None] = mapped_column(Integer, nullable=True)
    min_air_temp_f: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Fog: hours the forecast gives visibility under this (nm) are left out
    # of their best window and named. Hour by hour, never the whole day.
    min_visibility_nm: Mapped[float | None] = mapped_column(Float, nullable=True)
    # KeepFish values: whether they keep fish to eat.
    keep_fish: Mapped[str | None] = mapped_column(String, nullable=True)
    tackle: Mapped[str | None] = mapped_column(String, nullable=True)
    # They sight fish (flats, tailing or cruising fish): their window looks
    # for bright hours with light wind and the sun well up.
    sight_fishing: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    forecast_layout: Mapped[dict[str, object] | None] = mapped_column(
        JSON, nullable=True
    )
    # "My fish": catalogue species ids the user starred in the Fish guide.
    favorite_species: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    # Color theme (ColorTheme values); None is the default dark theme.
    theme: Mapped[str | None] = mapped_column(String, nullable=True)


def _zero_is_no_limit(value: float | None) -> float | None:
    """A wind, surf or rain limit of 0 would flag every day as over it: a
    slip (a drag to the bottom, a typed 0), never a real limit. Read and
    saved as no limit."""
    return None if value is not None and value <= 0 else value


def _offshore_is_inshore(value: object) -> object:
    """ "offshore" was a choice once; it now reads as an inshore boat (once)."""
    if not isinstance(value, list):
        return value
    out: list[object] = []
    for item in value:
        kind = "inshore" if item == "offshore" else item
        if kind not in out:
            out.append(kind)
    return out


class PreferencesOut(BaseModel):
    """Response shape. Always returns a full object, even for a user with
    no row yet (sprint 36's endpoint creates one with these same
    defaults on first read) -- a `404` for "no preferences set yet" would
    make every new user's first `GET` an error case for no real reason.
    """

    units: DisplayUnits = DisplayUnits.IMPERIAL
    fishing_style: str | None = None
    wind_threshold_kt: float | None = None
    surf_threshold_ft: float | None = None
    default_location_id: str | None = None
    fishing_types: list[FishingType] | None = None
    fishing_methods: list[FishingMethod] | None = None
    uses_lures: GearUse | None = None
    uses_live_bait: GearUse | None = None
    uses_cut_bait: GearUse | None = None
    experience: Experience | None = None
    profile_completed: bool = False
    target_groups: list[TargetGroup] | None = None
    fishing_times: list[FishingTime] | None = None
    tide_preference: TidePreference | None = None
    rain_limit_pct: int | None = None
    min_air_temp_f: float | None = None
    min_visibility_nm: float | None = None
    keep_fish: KeepFish | None = None
    tackle: Tackle | None = None
    sight_fishing: bool | None = None
    forecast_layout: ForecastLayout | None = None
    favorite_species: list[_LayoutKey] | None = Field(default=None, max_length=60)
    theme: ColorTheme | None = None

    _no_zero_limits = field_validator(
        "wind_threshold_kt", "surf_threshold_ft", "rain_limit_pct", "min_visibility_nm"
    )(_zero_is_no_limit)
    _no_offshore = field_validator("fishing_types", mode="before")(_offshore_is_inshore)


class PreferencesUpdate(BaseModel):
    """`PATCH` body -- every field optional and omitted fields are left
    unchanged (a real partial update, not a `PUT`-style full replace).
    `None` is a meaningful, distinct value from "omitted": it clears a
    previously-set threshold/style/default location, which is why every
    field below is `T | None` rather than plain `T` with an implicit
    can't-unset gap. `exclude_unset=True` at the call site is what
    reads that distinction back out of the request body.
    """

    units: DisplayUnits | None = None
    fishing_style: str | None = None
    wind_threshold_kt: float | None = Field(default=None, ge=0, le=100)
    surf_threshold_ft: float | None = Field(default=None, ge=0, le=60)
    default_location_id: str | None = None
    fishing_types: list[FishingType] | None = Field(default=None, max_length=9)
    fishing_methods: list[FishingMethod] | None = Field(default=None, max_length=8)
    uses_lures: GearUse | None = None
    uses_live_bait: GearUse | None = None
    uses_cut_bait: GearUse | None = None
    experience: Experience | None = None
    profile_completed: bool | None = None
    target_groups: list[TargetGroup] | None = Field(default=None, max_length=8)
    fishing_times: list[FishingTime] | None = Field(default=None, max_length=5)
    tide_preference: TidePreference | None = None
    rain_limit_pct: int | None = Field(default=None, ge=0, le=100)
    min_air_temp_f: float | None = Field(default=None, ge=-40, le=100)
    min_visibility_nm: float | None = Field(default=None, ge=0, le=10)
    keep_fish: KeepFish | None = None
    tackle: Tackle | None = None
    sight_fishing: bool | None = None
    forecast_layout: ForecastLayout | None = None
    favorite_species: list[_LayoutKey] | None = Field(default=None, max_length=60)
    theme: ColorTheme | None = None

    _no_zero_limits = field_validator(
        "wind_threshold_kt", "surf_threshold_ft", "rain_limit_pct", "min_visibility_nm"
    )(_zero_is_no_limit)
    _no_offshore = field_validator("fishing_types", mode="before")(_offshore_is_inshore)
