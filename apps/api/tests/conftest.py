"""Shared test setup."""

from __future__ import annotations

import base64
import os
from collections.abc import Iterator

import pytest

from app.infra import field_crypto


@pytest.fixture(autouse=True)
def field_encryption_key(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """A throwaway key for the fields sealed at rest (field_crypto), as a
    real deployment has. Tests of the no-key case override
    `get_field_cipher` or clear these themselves."""
    monkeypatch.setenv("FIELD_ENCRYPTION_KEY_ID", "test-env")
    monkeypatch.setenv(
        "FIELD_ENCRYPTION_KEY", base64.b64encode(os.urandom(32)).decode()
    )
    field_crypto._env_cipher.cache_clear()
    yield
    field_crypto._env_cipher.cache_clear()
