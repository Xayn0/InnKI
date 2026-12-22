"""Keys that signed-in users stored for their own AI accounts."""

import logging

from app.core.auth import AuthenticatedUser
from app.core.errors import ServiceUnavailable
from app.credentials.cipher import KeyCipher
from app.credentials.store import CredentialStore, StoredCredential

logger = logging.getLogger(__name__)


class CredentialVault:
    def __init__(self, store: CredentialStore, cipher: KeyCipher) -> None:
        self._store = store
        self._cipher = cipher

    async def find_all(self, user: AuthenticatedUser) -> list[StoredCredential]:
        return await self._store.find_all(user)

    async def save(self, user: AuthenticatedUser, provider: str, api_key: str) -> StoredCredential:
        return await self._store.save(user, provider, self._cipher.encrypt(api_key))

    async def delete(self, user: AuthenticatedUser, provider: str) -> None:
        await self._store.delete(user, provider)

    async def keys_for_run(self, user: AuthenticatedUser) -> dict[str, str]:
        """The user's usable keys by provider.

        A run can go on without them, so trouble here is logged rather than raised.
        """
        try:
            stored = await self._store.find_all(user)
        except ServiceUnavailable:
            logger.warning("Stored keys are unavailable, running without them")
            return {}
        keys = {row.provider: self._cipher.decrypt(row.ciphertext) for row in stored}
        return {provider: key for provider, key in keys.items() if key}
