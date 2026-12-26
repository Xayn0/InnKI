import asyncio
import ipaddress
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Annotated

import httpx
from fastapi import Depends, Request

from app.agent.protocol import USER_API_KEY_HEADER, USER_BASE_URL_HEADER, USER_PROVIDER_HEADER
from app.agent.runner import AgentRunner
from app.core.auth import AuthenticatedUser, TokenVerifier
from app.core.config import Settings
from app.core.errors import (
    AuthenticationError,
    InvalidRequest,
    ServiceUnavailable,
    SignInRequired,
)
from app.core.rate_limit import RateLimiter
from app.credentials.vault import CredentialVault
from app.llm.accounts import SERVICES, OwnKeys, account_key
from app.llm.gateway import ModelGateway
from app.sandbox import Sandbox
from app.users.accounts import AccountService
from app.users.run_ledger import RunLedger


@dataclass(frozen=True)
class Services:
    settings: Settings
    gateway: ModelGateway
    runner: AgentRunner
    sandbox: Sandbox
    guest_limiter: RateLimiter
    user_limiter: RateLimiter
    lookup_limiter: RateLimiter
    supabase_http: httpx.AsyncClient
    upload_slots: asyncio.Semaphore
    verifier: TokenVerifier | None
    vault: CredentialVault | None
    accounts: AccountService | None
    run_ledger: RunLedger

    async def aclose(self) -> None:
        await self.run_ledger.aclose()
        await self.sandbox.aclose()
        await self.gateway.aclose()
        await self.supabase_http.aclose()


@dataclass(frozen=True)
class Guest:
    address: str


Caller = AuthenticatedUser | Guest


def get_services(request: Request) -> Services:
    return request.app.state.services


ServicesDep = Annotated[Services, Depends(get_services)]


async def get_caller(request: Request, services: ServicesDep) -> Caller:
    authorization = request.headers.get("Authorization")
    if authorization is None:
        return Guest(_client_address(request, services.settings.client_ip_header))
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise AuthenticationError("Expected an 'Authorization: Bearer <token>' header.")
    if services.verifier is None:
        raise AuthenticationError("This server does not support signing in.")
    return await services.verifier.verify(token)


CallerDep = Annotated[Caller, Depends(get_caller)]


def get_user(caller: CallerDep) -> AuthenticatedUser:
    if isinstance(caller, Guest):
        raise SignInRequired("This needs an account. Sign in first.")
    return caller


UserDep = Annotated[AuthenticatedUser, Depends(get_user)]


def get_vault(services: ServicesDep) -> CredentialVault:
    if services.vault is None:
        raise ServiceUnavailable("This server cannot store keys.")
    return services.vault


VaultDep = Annotated[CredentialVault, Depends(get_vault)]


def get_accounts(services: ServicesDep) -> AccountService:
    if services.accounts is None:
        raise ServiceUnavailable("This server does not support accounts.")
    return services.accounts


AccountsDep = Annotated[AccountService, Depends(get_accounts)]


def limit_runs(caller: CallerDep, services: ServicesDep) -> None:
    match caller:
        case AuthenticatedUser(id=user_id):
            services.user_limiter.check(user_id)
        case Guest(address):
            services.guest_limiter.check(address)


def limit_lookups(caller: CallerDep, services: ServicesDep) -> None:
    services.lookup_limiter.check(caller.address if isinstance(caller, Guest) else caller.id)


async def get_own_keys(request: Request, caller: CallerDep, services: ServicesDep) -> OwnKeys:
    if sent := _key_from_headers(request.headers):
        return sent
    if isinstance(caller, AuthenticatedUser) and services.vault:
        return await services.vault.keys_for_run(caller)
    return OwnKeys()


OwnKeysDep = Annotated[OwnKeys, Depends(get_own_keys)]


def _key_from_headers(headers: Mapping[str, str]) -> OwnKeys | None:
    provider = headers.get(USER_PROVIDER_HEADER)
    api_key = headers.get(USER_API_KEY_HEADER)
    if provider is None and api_key is None:
        return None
    account = next((account for account in SERVICES if account == provider), None)
    if account is None:
        raise InvalidRequest(f"{USER_PROVIDER_HEADER} must be one of: {', '.join(SERVICES)}.")
    key = account_key(account, api_key or "", headers.get(USER_BASE_URL_HEADER))
    return OwnKeys({account: key})


def _client_address(request: Request, trusted_header: str | None) -> str:
    address = request.headers.get(trusted_header) if trusted_header else None
    if address is None:
        address = request.client.host if request.client else "unknown"
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return address
    if parsed.version == 6:
        return str(ipaddress.ip_network((parsed, 64), strict=False))
    return address
