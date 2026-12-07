"""Which of a state's regulation areas a spot is in.

Most states set one rule per fish statewide, but some split it: Florida
sets red drum, spotted seatrout and snook rules by nine management
regions, mackerel and bluefish limits by coast, reef fish gear north and
south of 28°N, permit inside and outside the Special Permit Zone. A
verified regulation (`app/data/regulations_verified/`) names the areas a
variant applies to; this works out a spot's areas from its position, so
it works for curated spots and "my location" points alike.

Florida's boundaries are FWC's published ones (myfwc.com, the species
pages' region descriptions), reduced to the coastal lines that matter for
a shore or nearshore spot:

- Panhandle | Big Bend: 84°20.800' W (near Alligator Point)
- Big Bend | Tampa Bay: 28°09.350' N (Fred Howard Park)
- Tampa Bay | Sarasota Bay: State Road 64, Manatee County (~27°29.8' N)
- Sarasota Bay | Charlotte Harbor: 27°04.727' N (near Venice airport)
- Charlotte Harbor | Southwest: 26°15.227' N (Vanderbilt Beach Rd)
- Southwest: south of that, through the Keys (Monroe County)
- Southeast: Martin-Palm Beach county line (~26°58' N) to Monroe County
- Indian River Lagoon: New Smyrna Beach (29°01.755' N) to Martin-Palm Beach
- Northeast: north of New Smyrna Beach to Georgia
"""

from __future__ import annotations

_PANHANDLE_EAST_LNG = -(84 + 20.8 / 60)
_FRED_HOWARD_LAT = 28 + 9.35 / 60
_SR64_LAT = 27 + 29.8 / 60
_VENICE_LAT = 27 + 4.727 / 60
_VANDERBILT_LAT = 26 + 15.227 / 60
_MARTIN_PALM_BEACH_LAT = 26 + 58.0 / 60
_NEW_SMYRNA_LAT = 29 + 1.755 / 60
_CAPE_FLORIDA_LAT = 25 + 40.0 / 60  # Special Permit Zone's Atlantic edge
_AMELIA_SOUTH_LAT = 30.5  # south tip of Amelia Island (Weakfish Zone)
_COLLIER_NORTH_LAT = 26.32  # Lee-Collier county line on the Gulf
_MARTIN_NORTH_LAT = 27.26  # St. Lucie-Martin county line on the Atlantic
_MARTIN_SOUTH_LAT = 26.97  # Martin-Palm Beach county line
_VOLUSIA_NORTH_LAT = 29.43  # Flagler-Volusia county line
_CAPE_HATTERAS_LAT = 35.25
_JEREMY_INLET_LAT = 32 + 31.0 / 60
_CAPE_HENRY = (36.93, -76.0)
_CAPE_HENLOPEN_LAT = 38.78
_CAPE_MAY_LNG = -74.95
# The Keys and Florida Bay: Monroe County below the mainland.
_KEYS_NORTH_LAT = 25.35


def _florida(lat: float, lng: float, region: str, zone: str) -> set[str]:
    keys = zone == "florida_keys" or (lat < _KEYS_NORTH_LAT and lng < -80.25)
    if keys:
        coast = "monroe"
    elif region == "gulf":
        coast = "gulf_coast"
    else:
        coast = "atlantic_coast"
    areas = {coast}

    if coast == "gulf_coast":
        if lng < _PANHANDLE_EAST_LNG:
            areas.add("panhandle")
        elif lat >= _FRED_HOWARD_LAT:
            areas.add("big_bend")
        elif lat >= _SR64_LAT:
            areas.add("tampa_bay")
        elif lat >= _VENICE_LAT:
            areas.add("sarasota_bay")
        elif lat >= _VANDERBILT_LAT:
            areas.add("charlotte_harbor")
        else:
            areas.add("southwest")
    elif coast == "monroe":
        areas.add("southwest")
    elif lat < _MARTIN_PALM_BEACH_LAT:
        areas.add("southeast")
    elif lat < _NEW_SMYRNA_LAT:
        areas.add("indian_river_lagoon")
    else:
        areas.add("northeast")

    spz = coast == "monroe" or (coast == "atlantic_coast" and lat < _CAPE_FLORIDA_LAT)
    areas.add("spz" if spz else "not_spz")
    weakfish = coast == "atlantic_coast" and lat >= _AMELIA_SOUTH_LAT
    areas.add("weakfish_zone" if weakfish else "not_weakfish_zone")
    barracuda = (
        coast == "monroe"
        or (coast == "gulf_coast" and lat < _COLLIER_NORTH_LAT)
        or (coast == "atlantic_coast" and lat < _MARTIN_NORTH_LAT)
    )
    areas.add("barracuda_south" if barracuda else "not_barracuda_south")
    areas.add("north_of_28" if lat >= 28.0 else "south_of_28")
    # Puffers (Sphoeroides) can't be taken in Volusia through Martin counties.
    if coast == "atlantic_coast" and _MARTIN_SOUTH_LAT <= lat <= _VOLUSIA_NORTH_LAT:
        areas.add("puffer_ban")
    return {f"FL:{area}" for area in areas}


def regulation_areas(
    state: str, lat: float, lng: float, region: str = "", zone: str = ""
) -> frozenset[str]:
    """The regulation areas of *state* the point is in ("FL:southwest",
    "FL:gulf_coast"...); empty for a state that sets every rule statewide."""
    if state == "FL":
        areas = _florida(lat, lng, region, zone)
        # Boca Grande Pass has its own tarpon gear rules.
        if 26.69 <= lat <= 26.74 and -82.29 <= lng <= -82.23:
            areas.add("FL:boca_grande_pass")
        return frozenset(areas)
    if state == "NC":
        # Cape Hatteras (35°13' N): black sea bass and scup rules split here;
        # the Outer Banks north of the cape are "north", Hatteras village,
        # Ocracoke and everything south and west of it "south".
        north = lat >= _CAPE_HATTERAS_LAT and lng > -76.0
        areas = {"NC:north_of_hatteras" if north else "NC:south_of_hatteras"}
        # Striped bass: open in the ocean, unlawful to possess in the sounds
        # and rivers. A spot on an ocean beach or clearly in a sound says
        # which; anything between keeps the rule that names both.
        if _nc_inside(lat, lng):
            areas.add("NC:inside")
        elif _nc_ocean(lat, lng):
            areas.add("NC:ocean")
        return frozenset(areas)
    if state == "SC":
        # Jeremy Inlet, Edisto Island (32°31.0' N): cobia rules split here.
        south = lat < _JEREMY_INLET_LAT
        return frozenset({"SC:south_of_jeremy" if south else "SC:north_of_jeremy"})
    if state == "AK":
        area = _alaska(lat, lng)
        # "other": not a verified area, so Alaska's checked rules don't apply.
        return frozenset({f"AK:{area or 'other'}"})
    if state == "HI":
        # Maui has its own rules (HAR 13-95.1) for goatfish and large uhu.
        maui = 20.5 < lat < 21.05 and -156.72 < lng < -155.95
        return frozenset({"HI:maui" if maui else "HI:statewide"})
    if state == "WA":
        return frozenset({f"WA:{_washington(lat, lng)}"})
    if state == "CA":
        return frozenset(_california(lat, lng))
    if state == "MA":
        return frozenset(
            {
                "MA:gulf_of_maine"
                if _ma_gulf_of_maine(lat, lng)
                else "MA:southern_new_england"
            }
        )
    if state == "RI":
        # Winter flounder can't be kept in Narragansett Bay north of the
        # COLREGS line, or in Potter Pond, Point Judith Pond and the
        # Harbor of Refuge.
        upper_bay = lat > 41.47 and -71.45 < lng < -71.17
        galilee = 41.35 <= lat <= 41.42 and -71.56 <= lng <= -71.46
        return frozenset(
            {"RI:no_winter_flounder" if upper_bay or galilee else "RI:open_waters"}
        )
    if state == "NY":
        # The Hudson above the George Washington Bridge; Long Island Sound
        # (Throgs Neck Bridge east to the Orient Point - Watch Hill line);
        # everything else is the New York Bight region (tautog rules).
        if lat > 40.85 and lng < -73.88:
            return frozenset({"NY:hudson"})
        if lat >= 40.82 and -73.8 < lng < -72.25:
            return frozenset({"NY:long_island_sound", "NY:marine"})
        return frozenset({"NY:ny_bight", "NY:marine"})
    if state == "NJ":
        # Summer flounder sizes differ in Delaware Bay (west of Cape May)
        # and for shore anglers at Island Beach State Park.
        if lng < _CAPE_MAY_LNG and lat < 39.6:
            return frozenset({"NJ:delaware_bay"})
        if 39.74 <= lat <= 39.95 and -74.12 <= lng <= -74.05:
            return frozenset({"NJ:island_beach", "NJ:ocean"})
        return frozenset({"NJ:ocean"})
    if state == "DE":
        # Cape Henlopen (38.78 N) divides the ocean beaches from Delaware Bay.
        areas = {"DE:ocean" if lat < _CAPE_HENLOPEN_LAT else "DE:delaware_bay"}
        # The Delaware River above the C&D Canal and the Nanticoke basin
        # inland: striper spawning grounds, and the Nanticoke's closed shad.
        if lat >= 39.55 and lng < -75.45:
            areas.add("DE:upper_delaware")
        if lat < 38.78 and lng < -75.45:
            areas.add("DE:nanticoke")
        return frozenset(areas)
    if state == "MD":
        # Ocean City and the coastal bays versus the Chesapeake side: the
        # Eastern Shore's spine runs well west of -75.4 in Maryland.
        return frozenset({"MD:atlantic" if lng > -75.4 else "MD:chesapeake_bay"})
    if state == "VA":
        areas = {"VA:chesapeake_bay" if _in_chesapeake(lat, lng) else "VA:coastal"}
        # Virginia's Potomac shore, above Smith Point: PRFC waters.
        if lat >= 37.88 and lng < -76.25:
            areas.add("VA:potomac")
        return frozenset(areas)
    if state == "ME":
        areas = {"ME:kennebec" if _in_kennebec(lat, lng) else "ME:coastal"}
        # The Saco River from Camp Ellis up to the Cataract Dam.
        if 43.455 <= lat <= 43.51 and -70.46 <= lng <= -70.37:
            areas.add("ME:saco_river")
        return frozenset(areas)
    if state == "AL":
        # Mobile Bay's west shore rivers (Dog River, Fowl River, the
        # Theodore Industrial Canal): no cast netting or snagging mullet.
        west_rivers = 30.40 <= lat <= 30.62 and -88.20 <= lng <= -88.05
        return frozenset({"AL:west_mobile_bay_rivers" if west_rivers else "AL:coast"})
    if state == "OR":
        # The Columbia River mouth (Buoy 10 to Tongue Point): its own
        # salmon rules.
        mouth = 46.15 <= lat <= 46.30 and -124.12 <= lng <= -123.75
        return frozenset({"OR:columbia_control_zone" if mouth else "OR:coast"})
    return frozenset()


def _in_kennebec(lat: float, lng: float) -> bool:
    """Maine DMR's Kennebec watershed for striped bass: inside the line from
    Cape Small (Phippsburg) to Salter Island to Cape Newagen (Southport), and
    the Kennebec, Sheepscot and Androscoggin rivers with their bays and
    tributaries up to head of tide (Augusta; Brunswick falls). Boothbay
    Harbor, east of Cape Newagen, is outside it."""
    if 43.71 <= lat < 43.88:  # the mouths: Popham, Reid State Park, Georgetown
        return -69.87 <= lng <= -69.655
    if 43.88 <= lat <= 44.33:  # Merrymeeting Bay and the rivers upstream
        return -70.0 <= lng <= -69.6
    return False


def _alaska(lat: float, lng: float) -> str | None:
    """ADF&G sport-fishing areas for the salt waters the app covers:
    Southeast (east of Cape Suckling, split into the lingcod sections),
    Prince William Sound (Cape Fairfield to Cape Suckling, Whittier and
    Valdez), the North Gulf Coast (Gore Point to Cape Fairfield: Seward)
    Cook Inlet salt waters (west of Gore Point and north of Cape Douglas,
    Anchorage included) and Kodiak Island. None elsewhere (the Alaska
    Peninsula, Aleutians, Bering Sea): those rules aren't verified yet."""
    if lng > -143.9 and lat < 60.5:
        if lat >= 57.5:
            return "se_north"
        if lat >= 56.0:
            return "se_central_outside" if lng < -134.6 else "se_central_inside"
        return "se_south_outside" if lng < -133.6 else "se_south_inside"
    if lat > 60.35 and -149.0 < lng <= -143.9:
        return "pws"
    if lat <= 60.35 and -150.95 < lng <= -148.15:
        return "north_gulf"
    # Upper Cook Inlet (Anchorage, Turnagain and Knik arms) follows the
    # Cook Inlet salt water rules too.
    if 58.85 < lat < 61.6 and -154.5 < lng <= -149.0:
        return "cook_inlet"
    if 56.5 < lat < 58.75 and -155.0 < lng < -151.5:
        return "kodiak"
    return None


def _washington(lat: float, lng: float) -> str:
    """WDFW marine areas grouped by shared bottomfish rules: the outer
    coast (Areas 1-3 and Area 4 west of the Bonilla-Tatoosh line), Area 4
    east of that line (Neah Bay to the Sekiu River), Area 5 (Sekiu to Low
    Point), Areas 6-7 (east Strait and San Juans), Hood Canal (Area 12) and
    the rest of Puget Sound (Areas 8-11 and 13)."""
    if (
        lng < -124.72
        or (lat < 48.15 and lng < -123.9)
        or (lat < 48.3 and lng < -124.55)
    ):
        return "coast"
    if lng < -124.30:
        return "area4_east"
    if lng < -123.83:
        return "area5"
    if (lat >= 48.05 and lng < -122.75) or lat >= 48.45:
        return "area6_7"
    hood_canal = (47.35 < lat < 47.87 and -123.2 < lng < -122.85) or (
        47.7 < lat < 47.87 and -122.85 <= lng < -122.62
    )
    return "hood_canal" if hood_canal else "puget_sound"


def _california(lat: float, lng: float) -> set[str]:
    """CDFW's lines: the five groundfish management areas (40 10' Cape
    Mendocino, 38 57.5' Point Arena, 37 11' Pigeon Point, 34 27' Point
    Conception), Point Sur (36 18' N, California halibut), and San
    Francisco / San Pablo bays (surfperch)."""
    if lat >= 40 + 10 / 60:
        gf = "northern"
    elif lat >= 38 + 57.5 / 60:
        gf = "mendocino"
    elif lat >= 37 + 11 / 60:
        gf = "san_francisco"
    elif lat >= 34 + 27 / 60:
        gf = "central"
    else:
        gf = "southern"
    areas = {f"CA:{gf}"}
    areas.add("CA:north_of_pt_sur" if lat >= 36 + 18.4 / 60 else "CA:south_of_pt_sur")
    conception = lat >= 34 + 27 / 60
    areas.add("CA:north_of_conception" if conception else "CA:south_of_conception")
    areas.add("CA:north_of_pigeon" if lat >= 37 + 11 / 60 else "CA:south_of_pigeon")
    if _in_sf_bay(lat, lng):
        areas.add("CA:sf_bay")
    else:
        areas.add("CA:ocean")
    return areas


def _in_sf_bay(lat: float, lng: float) -> bool:
    """San Francisco and San Pablo bays: inside the Golden Gate (122 29' W)
    north of it, and east of the Peninsula's bay shore south of it."""
    if not (37.4 < lat < 38.2 and lng < -121.9):
        return False
    if lat >= 37.79:
        return lng > -122.49
    return lng > -122.40 + (37.79 - lat) * 0.5


def _ma_gulf_of_maine(lat: float, lng: float) -> bool:
    """Massachusetts DMF's Gulf of Maine: everything north of Cape Cod
    including Cape Cod Bay, and east of the Cape north of 42 N. Southern
    New England is the rest: Buzzards Bay, the Sounds, the islands, and the
    outer Cape south of 42 N."""
    if lat >= 42.0:
        return True
    if lat >= 41.9:  # Plymouth to Duxbury, above Buzzards Bay
        return lng > -70.75
    # Cape Cod Bay's south shore, Sandwich to Orleans.
    return lat >= 41.74 and -70.55 < lng < -69.98


def _in_chesapeake(lat: float, lng: float) -> bool:
    """Virginia's Chesapeake Bay side versus its coastal waters (ocean,
    Virginia Beach and the Eastern Shore's seaside), as VMRC splits striped
    bass rules. The bay mouth runs Cape Henry to Cape Charles; above it the
    line is the Eastern Shore's spine, about (37.12, -75.97) to
    (37.9, -75.6)."""
    if lat < _CAPE_HENRY[0]:
        return False
    if lat < 37.12:
        return lng < _CAPE_HENRY[1]
    spine = -75.97 + (lat - 37.12) / (37.9 - 37.12) * (75.97 - 75.6)
    return lng < spine


# North Carolina's ocean beaches the app's spots sit on (Outer Banks to Oak
# Island): within about 2 km of one, a spot is on the ocean side.
_NC_OCEAN_BEACHES = (
    (35.958, -75.625),
    (35.223, -75.635),
    (34.698, -76.740),
    (34.210, -77.796),
    (34.035, -77.894),
    (34.397, -77.636),
    (33.911, -78.113),
)


def _nc_ocean(lat: float, lng: float) -> bool:
    return any(
        abs(lat - b_lat) < 0.018 and abs(lng - b_lng) < 0.022
        for b_lat, b_lng in _NC_OCEAN_BEACHES
    )


def _nc_inside(lat: float, lng: float) -> bool:
    """North Carolina's sounds and coastal rivers, the waters that are
    clearly inside the barrier islands: Currituck, Albemarle, Pamlico and
    Core sounds, the Pamlico and Neuse rivers, and the lower Cape Fear."""
    currituck = 36.2 <= lat <= 36.55 and -76.05 <= lng <= -75.82
    albemarle = 35.85 <= lat < 36.2 and -76.9 <= lng <= -75.73
    pamlico = 35.15 <= lat < 35.85 and -76.5 <= lng <= -75.73
    rivers = 34.9 <= lat < 35.6 and -77.1 <= lng < -76.5
    core = 34.72 <= lat < 35.0 and -76.55 <= lng <= -76.3
    cape_fear = 33.88 <= lat <= 34.3 and -78.05 <= lng <= -77.93
    return currituck or albemarle or pamlico or rivers or core or cape_fear
