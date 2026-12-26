import logging

from cryptography.fernet import Fernet, InvalidToken

from app.core.auth import AuthenticatedUser
from app.core.errors import InvalidRequest, ServiceUnavailable
from app.credentials.store import CredentialStore, StoredCredential
from app.llm.accounts import SERVICES, Account, AccountKey, OwnKeys, account_key

logger = logging.getLogger(__name__)


class KeyCipher:
    def __init__(self, encryption_key: str) -> None:
        self._fernet = Fernet(encryption_key)

    def encrypt(self, api_key: str) -> str:
        return self._fernet.encrypt(api_key.encode()).decode()

    def decrypt(self, ciphertext: str) -> str | None:
        try:
            return self._fernet.decrypt(ciphertext).decode()
        except InvalidToken:
            return None


class CredentialVault:
    def __init__(self, store: CredentialStore, cipher: KeyCipher) -> None:
        self._store = store
        self._cipher = cipher

    async def find_all(self, user: AuthenticatedUser) -> list[StoredCredential]:
        return await self._store.find_all(user)

    async def save(
        self, user: AuthenticatedUser, account: Account, key: AccountKey
    ) -> StoredCredential:
        return await self._store.save(
            user, account, self._cipher.encrypt(key.api_key), key.base_url
        )

    async def delete(self, user: AuthenticatedUser, provider: str) -> None:
        await self._store.delete(user, provider)

    async def keys_for_run(self, user: AuthenticatedUser) -> OwnKeys:
        try:
            stored = await self._store.find_all(user)
        except ServiceUnavailable:
            logger.warning("Stored keys are unavailable, running without them")
            return OwnKeys(is_incomplete=True)
        rows = {row.provider: row for row in stored}
        keys: dict[Account, AccountKey] = {}
        for account in SERVICES:
            row = rows.get(account)
            if row is None:
                continue
            try:
                api_key = self._cipher.decrypt(row.ciphertext) or ""
                keys[account] = account_key(account, api_key, row.base_url)
            except InvalidRequest:
                logger.warning("A stored key for %s is not usable", account)
        return OwnKeys(keys, is_incomplete=len(keys) < len(rows))
