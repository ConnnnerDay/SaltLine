"""Matching fish reported on iNaturalist to fish in the guide's catalogue.

iNaturalist names fish its own way ("Spot Croaker", "Gray Snapper",
"Atlantic Crevalle Jack") and the catalogue uses anglers' names ("Spot",
"Mangrove snapper", "Jack crevalle"). A report matches a catalogue fish by
its scientific name where the two disagree (`_BY_SCIENTIFIC`, checked by
hand against each fish), else by the catalogue's name or its other names.
Where one catalogue entry covers several similar species, only the species
it actually describes is mapped: a "Bigeye Trevally" is not a bigeye, and a
"Calico Rockfish" is not a striped bass (both share words with them).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from functools import lru_cache
from typing import Any

# Words in a catalogue's old "Name (note)" that qualify the name rather
# than being another name for the fish: "Spadefish (Atlantic)".
_NOT_A_NAME = re.compile(
    r"^(atlantic|pacific|gulf|gray|flats|spotted|coastal|shore|sport|recreational|"
    r"sacramento|invasive|anadromous|sea-run|whitefin)$|juvenile|hawaii|florida|/",
    re.IGNORECASE,
)

_BY_SCIENTIFIC = {
    "Abudefduf saxatilis": "sergeant-major-damselfish",
    "Acanthurus coeruleus": "blue-tang-surgeonfish",
    "Acanthurus sandvicensis": "manini",
    "Acanthurus tractus": "ocean-surgeon",
    "Aetobatus narinari": "eagle-ray-spotted",
    "Albula vulpes": "bonefish",
    "Anisotremus davidsonii": "sargo",
    "Atherinops affinis": "topsmelt",
    "Balistes capriscus": "gray-triggerfish",
    "Brachygenys californiensis": "salema",
    "Canthidermis sufflamen": "ocean-triggerfish",
    "Canthigaster rostrata": "sharpnose-puffer",
    "Caranx hippos": "jack-crevalle",
    "Carcharhinus limbatus": "blacktip-shark",
    "Centropomus undecimalis": "snook",
    "Chromis punctipinnis": "blacksmith-pacific",
    "Conger oceanicus": "conger-eel",
    "Coryphaena hippurus": "mahi-mahi-dolphinfish",
    "Cymatogaster aggregata": "shiner-perch",
    "Cynoscion arenarius": "sand-seatrout-white-trout",
    "Diodon holocanthus": "porcupinefish",
    "Diodon hystrix": "porcupinefish",
    "Echeneis neucratoides": "sharksucker-whitefin",
    "Embiotoca jacksoni": "black-perch",
    "Embiotoca lateralis": "striped-seaperch",
    "Fundulus heteroclitus": "mummichog",
    "Fundulus majalis": "striped-killifish",
    "Gadus chalcogrammus": "walleye-pollock",
    "Gymnothorax funebris": "green-moray-eel",
    "Gymnothorax moringa": "spotted-moray-eel",
    "Haemulon parra": "sailors-choice-grunt",
    "Kuhlia xenura": "aholehole",
    "Kyphosus vaigiensis": "nenue",
    "Leiostomus xanthurus": "spot",
    "Lobotes surinamensis": "tripletail",
    "Lutjanus campechanus": "red-snapper",
    "Lutjanus griseus": "mangrove-snapper",
    "Megalops atlanticus": "tarpon",
    "Menticirrhus littoralis": "gulf-kingfish",
    "Menticirrhus undulatus": "corbina",
    "Microgadus tomcod": "tomcod-atlantic",
    "Mola mola": "ocean-sunfish-mola-mola",
    # iNaturalist calls it "Sea Mullet"; anglers' sea mullet is a whiting.
    "Mugil cephalus": "striped-mullet",
    "Mulloidichthys flavolineatus": "weke-goatfish",
    "Mulloidichthys vanicolensis": "weke-ula-goatfish",
    "Myripristis berndti": "menpachi",
    "Myripristis kuntee": "menpachi",
    "Naso unicornis": "kala",
    "Oligoplites saurus": "leatherjacket-atlantic",
    "Parupeneus multifasciatus": "moano-goatfish",
    "Phanerodon vacca": "pile-perch",
    "Prionotus scitulus": "sea-robin",
    "Prionotus tribulus": "sea-robin",
    "Pterois volitans": "red-lionfish-invasive",
    "Rhacochilus toxotes": "rubberlip-seaperch",
    "Sarda chiliensis": "pacific-bonito",
    "Scomber japonicus": "pacific-mackerel",
    "Scomberomorus maculatus": "spanish-mackerel",
    "Sebastes goodei": "chilipepper-rockfish",
    "Selene setapinnis": "moonfish-atlantic",
    "Sphyrna mokarran": "great-hammerhead-shark",
    "Sphyrna tiburo": "bonnethead-shark",
    "Stellifer lanceolatus": "star-drum",
    "Synodus foetens": "lizardfish",
    "Thunnus alalunga": "albacore-tuna",
    "Trachinotus carolinus": "pompano",
    "Trachurus symmetricus": "jack-mackerel",
    "Micrometrus minimus": "dwarf-perch",
}


def also_called(species: dict[str, Any]) -> list[str]:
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


def _key(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower())


@lru_cache(maxsize=1)
def _by_name() -> dict[str, str]:
    from app.domain.guidance import load_catalogue

    names: dict[str, str] = {}
    ambiguous: set[str] = set()
    for species in load_catalogue():
        legacy = re.sub(r"\(.*?\)", "", str(species.get("legacy_name") or ""))
        for name in {species["name"], legacy, *also_called(species)}:
            key = _key(name)
            if not key:
                continue
            if key in names and names[key] != species["id"]:
                ambiguous.add(key)
            names.setdefault(key, species["id"])
    # A name two fish share says nothing about which one was seen.
    return {key: sid for key, sid in names.items() if key not in ambiguous}


def catalogue_id(name: str, scientific_name: str) -> str | None:
    """The catalogue fish an iNaturalist report is of, or None."""
    return _BY_SCIENTIFIC.get(scientific_name) or _by_name().get(_key(name))


def seen_counts(reports: Iterable[tuple[str, str, int]]) -> dict[str, int]:
    """{catalogue id: reports} from (name, scientific name, count) rows."""
    out: dict[str, int] = {}
    for name, scientific, count in reports:
        species_id = catalogue_id(name, scientific)
        if species_id:
            out[species_id] = out.get(species_id, 0) + count
    return out
