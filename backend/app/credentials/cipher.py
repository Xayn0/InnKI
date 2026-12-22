"""Encrypts user API keys at rest. Only this server holds the encryption key."""

from cryptography.fernet import Fernet, InvalidToken


class KeyCipher:
    def __init__(self, encryption_key: str) -> None:
        self._fernet = Fernet(encryption_key)

    def encrypt(self, api_key: str) -> str:
        return self._fernet.encrypt(api_key.encode()).decode()

    def decrypt(self, ciphertext: str) -> str | None:
        """None when the text was not encrypted with our key, e.g. after the key was replaced."""
        try:
            return self._fernet.decrypt(ciphertext).decode()
        except InvalidToken:
            return None
