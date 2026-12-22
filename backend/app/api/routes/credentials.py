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

router = APIRouter()


@router.get("/credentials", response_model_exclude_none=True)
async def list_credentials(user: UserDep, vault: VaultDep) -> CredentialsResponse:
    updated_at = {row.provider: row.updated_at for row in await vault.find_all(user)}
    return CredentialsResponse(
        credentials=[
            CredentialInfo(
                provider=provider,
                connected=provider in updated_at,
                updated_at=updated_at.get(provider),
            )
            for provider in get_args(ProviderId)
        ]
    )


@router.put("/credentials/{provider}")
async def save_credential(
    provider: ProviderId, body: SaveCredentialRequest, user: UserDep, vault: VaultDep
) -> CredentialInfo:
    saved = await vault.save(user, provider, body.api_key.strip())
    return CredentialInfo(provider=provider, connected=True, updated_at=saved.updated_at)


@router.delete("/credentials/{provider}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_credential(provider: ProviderId, user: UserDep, vault: VaultDep) -> None:
    await vault.delete(user, provider)
