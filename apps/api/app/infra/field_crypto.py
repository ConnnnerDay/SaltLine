"""Encryption at rest for sensitive fields (today: permit numbers).

A permit or license number identifies a person, so it's never stored in
plain text: a leaked database dump or backup must not hand anyone a list
of license numbers. Each value is sealed with AES-256-GCM under a key that
lives only in the API's environment, never in the database.

Stored format: ``enc1:<key id>:<base64url(nonce || ciphertext+tag)>``.

- A fresh random 96-bit nonce per value.
- Associated data binds the ciphertext to its row (``user_permit:<user
  id>:<permit id>``), so copying one angler's sealed number onto another
  row, or another user, fails to decrypt instead of revealing it.
- The key id in the value lets keys rotate: the active key seals, and the
  active or previous key opens (``FIELD_ENCRYPTION_KEY_ID`` /
  ``FIELD_ENCRYPTION_KEY`` and the ``*_PREVIOUS`` pair, mirroring the
  internal signing keys). Keys are 32 random bytes, base64-encoded:
  ``python -c "import base64,os; print(base64.b64encode(os.urandom(32)).decode())"``.

Fails closed: with no key configured, sealing raises ``CipherUnavailable``
and callers refuse to save rather than fall back to plain text.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import os
from dataclasses import dataclass
from functools import lru_cache

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_PREFIX = "enc1"
_NONCE_BYTES = 12


class CipherUnavailable(RuntimeError):
    """No encryption key is configured, or none matches a stored value."""


class CipherError(ValueError):
    """A stored value is malformed or fails authentication."""


@dataclass(frozen=True)
class FieldKey:
    key_id: str
    key: bytes

    def __post_init__(self) -> None:
        if len(self.key) != 32:
            raise ValueError("field encryption keys must be 32 bytes")
        if not self.key_id or ":" in self.key_id:
            raise ValueError("field encryption key ids must be non-empty, without ':'")


class FieldCipher:
    """Seals and opens field values. The first key seals; any key opens."""

    def __init__(self, keys: tuple[FieldKey, ...]) -> None:
        if not keys:
            raise CipherUnavailable("no field encryption key configured")
        self._active = keys[0]
        self._by_id = {key.key_id: key for key in keys}

    def seal(self, plaintext: str, *, context: str) -> str:
        nonce = os.urandom(_NONCE_BYTES)
        sealed = AESGCM(self._active.key).encrypt(
            nonce, plaintext.encode(), context.encode()
        )
        body = base64.urlsafe_b64encode(nonce + sealed).decode()
        return f"{_PREFIX}:{self._active.key_id}:{body}"

    def open(self, stored: str, *, context: str) -> str:
        prefix, _, rest = stored.partition(":")
        key_id, _, body = rest.partition(":")
        if prefix != _PREFIX or not key_id or not body:
            raise CipherError("not a sealed value")
        key = self._by_id.get(key_id)
        if key is None:
            raise CipherUnavailable(f"no key for key id {key_id!r}")
        try:
            raw = base64.urlsafe_b64decode(body.encode())
        except (binascii.Error, ValueError) as exc:
            raise CipherError("malformed sealed value") from exc
        if len(raw) <= _NONCE_BYTES:
            raise CipherError("malformed sealed value")
        try:
            plain = AESGCM(key.key).decrypt(
                raw[:_NONCE_BYTES], raw[_NONCE_BYTES:], context.encode()
            )
        except InvalidTag as exc:
            raise CipherError("sealed value failed authentication") from exc
        return plain.decode()

    def index(self, value: str, *, context: str) -> str:
        """A deterministic, keyed fingerprint of *value* (a "blind index"),
        so the database can enforce uniqueness or look a value up without
        holding it readable. Under the active key; ``index_candidates``
        lists it under every configured key, for lookups across a key
        rotation. Include the owner in *context*: the same value then
        fingerprints differently per user, so a dump can't even show two
        people share it."""
        return _index_with(self._active, value, context)

    def index_candidates(self, value: str, *, context: str) -> list[str]:
        return [_index_with(key, value, context) for key in self._by_id.values()]

    def needs_reseal(self, stored: str) -> bool:
        """True when *stored* was sealed with a key other than the active one."""
        return not stored.startswith(f"{_PREFIX}:{self._active.key_id}:")


def _index_with(key: FieldKey, value: str, context: str) -> str:
    # A subkey just for fingerprints, so they never reuse the AES key.
    subkey = hmac.new(key.key, b"saltline/blind-index/v1", hashlib.sha256).digest()
    mac = hmac.new(subkey, f"{context}\0{value}".encode(), hashlib.sha256).digest()
    return f"{key.key_id}:{base64.urlsafe_b64encode(mac).decode().rstrip('=')}"


def is_sealed(value: str) -> bool:
    return value.startswith(f"{_PREFIX}:")


def _key_from_env(id_var: str, key_var: str) -> FieldKey | None:
    key_id = os.environ.get(id_var)
    encoded = os.environ.get(key_var)
    if not key_id or not encoded:
        return None
    try:
        key = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"{key_var} is not valid base64") from exc
    return FieldKey(key_id=key_id, key=key)


def keys_from_env() -> tuple[FieldKey, ...]:
    keys = [
        _key_from_env("FIELD_ENCRYPTION_KEY_ID", "FIELD_ENCRYPTION_KEY"),
        _key_from_env(
            "FIELD_ENCRYPTION_KEY_ID_PREVIOUS", "FIELD_ENCRYPTION_KEY_PREVIOUS"
        ),
    ]
    return tuple(key for key in keys if key is not None)


@lru_cache(maxsize=1)
def _env_cipher() -> FieldCipher | None:
    keys = keys_from_env()
    return FieldCipher(keys) if keys else None


def get_field_cipher() -> FieldCipher | None:
    """FastAPI dependency: the permit-number cipher, or None when no key is
    configured (routes then refuse to store or show numbers)."""
    return _env_cipher()


def permit_context(user_id: str, permit_id: str) -> str:
    """Associated data tying a sealed permit number to its owner and permit."""
    return f"user_permit:{user_id}:{permit_id}"
