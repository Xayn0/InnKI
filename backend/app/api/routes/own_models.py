"""What the caller's own AI account offers, to choose a model from."""

from fastapi import APIRouter, Depends

from app.agent.failures import describe_own_account
from app.agent.protocol import OwnModel, OwnModelsResponse, ProviderId
from app.api.deps import OwnKeysDep, ServicesDep, limit_lookups
from app.core.errors import InvalidRequest, ProviderFailed
from app.llm.accounts import SERVICES
from app.llm.base import LLMError

router = APIRouter()


@router.get("/own-models/{provider}", dependencies=[Depends(limit_lookups)])
async def list_own_models(
    provider: ProviderId, services: ServicesDep, own_keys: OwnKeysDep
) -> OwnModelsResponse:
    key = own_keys.by_account.get(provider)
    if key is None:
        raise InvalidRequest(f"{SERVICES[provider].label} is not connected.")
    try:
        models = await services.gateway.list_models(provider, key)
    except LLMError as error:
        raise ProviderFailed(describe_own_account(provider, error.reason)) from error
    return OwnModelsResponse(models=[OwnModel(id=model.id, label=model.label) for model in models])
