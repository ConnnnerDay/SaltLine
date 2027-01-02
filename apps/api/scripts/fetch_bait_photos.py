"""Download one photo per bait for the Bait pages (apps/web), replacing
the drawings: each bait's species is looked up on iNaturalist by
scientific name, and its first photo under a Creative Commons license
that allows resized copies (no "NoDerivatives", none all-rights-reserved)
is saved as a 640px-wide JPEG in apps/web/public/bait/, with the credit,
license and source page the site must show beside it in
apps/web/lib/bait-photos.json.

Photos are committed and served by the site itself, like the hand-picked
species photos (scripts/fetch_species_photos.py).

Run from apps/api with a Python that has Pillow (needs network access to
api.inaturalist.org and inaturalist-open-data.s3.amazonaws.com):

    python3 -m scripts.fetch_bait_photos            # only what's missing
    python3 -m scripts.fetch_bait_photos sand-flea  # redo these keys
"""

from __future__ import annotations

import io
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

# Pillow resizes locally; it's a one-off dev dependency, not in requirements.
from PIL import Image  # type: ignore[import-not-found,unused-ignore]

_WEB_ROOT = Path(__file__).resolve().parent.parent.parent / "web"
_PHOTO_DIR = _WEB_ROOT / "public" / "bait"
_MANIFEST = _WEB_ROOT / "lib" / "bait-photos.json"
_WIDTH = 640
_USER_AGENT = "bait-photo-fetch/1.0 (one-off)"

# Key -> (scientific name, iNaturalist photo id to use instead of the
# first licensed one, or None). Keys are the drawings' ids (BaitArtId in
# apps/web/lib/bait-info.ts) and, where one bait needs its own fish, the
# bait-catching method's id (apps/web/lib/bait-catching.ts).
TAXA: dict[str, tuple[str, int | None]] = {
    "shrimp": ("Penaeus setiferus", None),
    "ghost-shrimp": ("Neotrypaea californiensis", None),
    "sand-flea": ("Emerita talpoida", None),
    "fiddler": ("Leptuca pugilator", None),
    "blue-crab": ("Callinectes sapidus", None),
    "rock-crab": ("Carcinus maenas", None),
    "ghost-crab": ("Ocypode quadrata", None),
    "eel": ("Anguilla rostrata", None),
    "worm": ("Alitta virens", 163360045),
    "clam": ("Mytilus edulis", None),
    "squid": ("Doryteuthis pealeii", None),
    "octopus": ("Octopus cyanea", None),
    "limu": ("Ulva lactuca", None),
    "baitfish": ("Mugil cephalus", None),
    "mud_minnows": ("Fundulus heteroclitus", None),
    "sabiki": ("Decapterus punctatus", None),
    "grass_shrimp": ("Palaemon pugio", None),
    "pinfish_trap": ("Lagodon rhomboides", None),
    "sand_eels": ("Ammodytes americanus", None),
    "silversides": ("Menidia menidia", None),
    "grunion": ("Leuresthes tenuis", None),
    "oama": ("Mulloidichthys flavolineatus", None),
    "opae": ("Palaemon debilis", None),
    "ohiki": ("Ocypode pallidula", None),
    "shiner_perch": ("Cymatogaster aggregata", None),
}

_LICENSES = {
    "cc0": ("CC0", "https://creativecommons.org/publicdomain/zero/1.0/"),
    "cc-by": ("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
    "cc-by-nc": ("CC BY-NC 4.0", "https://creativecommons.org/licenses/by-nc/4.0/"),
    "cc-by-sa": ("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"),
    "cc-by-nc-sa": (
        "CC BY-NC-SA 4.0",
        "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    ),
}


def _get(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return bytes(response.read())


def _photos(name: str) -> list[dict[str, Any]]:
    """The taxon's photos, its chosen lead photo first."""
    query = urllib.parse.urlencode({"q": name, "rank": "species,genus", "per_page": 5})
    results = json.loads(_get(f"https://api.inaturalist.org/v1/taxa?{query}"))[
        "results"
    ]
    match = next((t for t in results if t["name"].lower() == name.lower()), None)
    if match is None:
        return []
    time.sleep(1)
    taxon = json.loads(_get(f"https://api.inaturalist.org/v1/taxa/{match['id']}"))[
        "results"
    ][0]
    return [entry["photo"] for entry in taxon.get("taxon_photos", [])]


def _credit(attribution: str) -> str:
    """'(c) Jane Doe, some rights reserved (CC BY)' -> 'Jane Doe via iNaturalist'."""
    text = attribution.replace("(c)", "").replace("©", "").strip()
    for cut in (", some rights reserved", ", no rights reserved", " (CC"):
        text = text.split(cut)[0]
    return f"{text.strip() or 'iNaturalist user'} via iNaturalist"


def main(only: list[str]) -> None:
    _PHOTO_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, Any] = (
        json.loads(_MANIFEST.read_text()) if _MANIFEST.exists() else {}
    )
    for key, (name, photo_id) in TAXA.items():
        if only and key not in only:
            continue
        if not only and key in manifest:
            continue
        photos = [p for p in _photos(name) if p.get("license_code") in _LICENSES]
        if photo_id is not None:
            photos = [p for p in photos if p["id"] == photo_id]
        if not photos:
            print(f"{key}: no licensed photo for {name}")
            continue
        photo = photos[0]
        image = Image.open(
            io.BytesIO(_get(photo["medium_url"].replace("/medium.", "/large.")))
        ).convert("RGB")
        image.thumbnail((_WIDTH, _WIDTH * 2))
        image.save(_PHOTO_DIR / f"{key}.jpg", "JPEG", quality=82, optimize=True)
        license_name, license_url = _LICENSES[photo["license_code"]]
        manifest[key] = {
            "src": f"/bait/{key}.jpg",
            "width": image.width,
            "height": image.height,
            "species": name,
            "credit": _credit(photo.get("attribution") or ""),
            "license": license_name,
            "license_url": license_url,
            "source_url": f"https://www.inaturalist.org/photos/{photo['id']}",
        }
        print(f"{key}: {name} photo {photo['id']} {license_name} {image.size}")
        time.sleep(1)
    _MANIFEST.write_text(
        json.dumps(dict(sorted(manifest.items())), indent=2, ensure_ascii=False) + "\n"
    )


if __name__ == "__main__":
    main(sys.argv[1:])
