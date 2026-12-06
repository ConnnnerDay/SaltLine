"""A user's reference to a spot, stored sealed (`app.infra.field_crypto`).

Saved spots, alert rules and the home spot each hold a location id, and a
dropped pin (``pt_<lat>_<lng>``) is an exact position: where someone
fishes, or lives. These are stored as

- ``location_sealed``: the id, AES-256-GCM, bound to the table and owner,
  so a value copied to another account's row won't open; and, where the
  table needs "one per spot",
- ``location_index``: a keyed fingerprint (blind index) the database can
  hold a unique constraint on, without being able to read or compare it
  across users.
"""

from __future__ import annotations

import logging

from app.infra.field_crypto import CipherError, CipherUnavailable, FieldCipher

_logger = logging.getLogger(__name__)


def _context(table: str, user_id: str) -> str:
    return f"{table}:{user_id}:location"


def seal_location_only(
    cipher: FieldCipher, table: str, user_id: str, location_id: str
) -> str:
    """The sealed id, for a column with no uniqueness to enforce."""
    return cipher.seal(location_id, context=_context(table, user_id))


def seal_location(
    cipher: FieldCipher, table: str, user_id: str, location_id: str
) -> tuple[str, str]:
    """(sealed id, fingerprint) for a new row."""
    context = _context(table, user_id)
    return (
        cipher.seal(location_id, context=context),
        cipher.index(location_id, context=context),
    )


def location_indexes(
    cipher: FieldCipher, table: str, user_id: str, location_id: str
) -> list[str]:
    """Every fingerprint *location_id* may be stored under (one per key)."""
    return cipher.index_candidates(location_id, context=_context(table, user_id))


def open_location(
    cipher: FieldCipher | None, table: str, user_id: str, sealed: str | None
) -> str | None:
    """The location id, or None when empty or it can't be opened here.
    Never logs the value."""
    if sealed is None or cipher is None:
        return None
    try:
        return cipher.open(sealed, context=_context(table, user_id))
    except (CipherError, CipherUnavailable):
        _logger.warning("could not open a sealed %s location", table)
        return None
