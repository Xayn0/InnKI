"""AI keys a signed-in user stores for their own runs. Keys go in; they never come out."""

from typing import get_args

from fastapi import APIRouter, status

from app.agent.protocol import (
    CredentialInfo,
    CredentialsResponse,
    ProviderId,
    SaveCredentialRequest,
)
from app.api.deps import UserDep, VaultDep
from app.credentials.store import StoredCredential
from app.llm.accounts import account_key

router = APIRouter()


@router.get("/credentials", response_model_exclude_none=True)
async def list_credentials(user: UserDep, vault: VaultDep) -> CredentialsResponse:
    saved = {row.provider: row for row in await vault.find_all(user)}
    return CredentialsResponse(
        credentials=[_describe(provider, saved.get(provider)) for provider in get_args(ProviderId)]
    )


@router.put("/credentials/{provider}", response_model_exclude_none=True)
async def save_credential(
    provider: ProviderId, body: SaveCredentialRequest, user: UserDep, vault: VaultDep
) -> CredentialInfo:
    key = account_key(provider, body.api_key, body.base_url)
    return _describe(provider, await vault.save(user, provider, key))


@router.delete("/credentials/{provider}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_credential(provider: ProviderId, user: UserDep, vault: VaultDep) -> None:
    await vault.delete(user, provider)


def _describe(provider: ProviderId, row: StoredCredential | None) -> CredentialInfo:
    return CredentialInfo(
        provider=provider,
        connected=row is not None,
        base_url=row and row.base_url,
        updated_at=row and row.updated_at,
    )
