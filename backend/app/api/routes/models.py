"""The models of the catalog, and which of them can answer the caller now. `auto` always works, so
it is not listed.
"""

from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import OwnKeysDep, ServicesDep
from app.llm.accounts import ALL_SERVICES
from app.llm.catalog import FREE_MODELS, MODELS

router = APIRouter()


@router.get("/models", response_model_exclude_none=True)
async def list_models(services: ServicesDep, own_keys: OwnKeysDep) -> ModelsResponse:
    return ModelsResponse(
        models=[
            ModelInfo(
                id=model.id,
                label=model.label,
                tier=model.tier,
                available=services.gateway.is_available(model, own_keys.by_account),
                is_free=model.price is None,
                service=(
                    ALL_SERVICES[model.routes[0].account].label if model in FREE_MODELS else None
                ),
                allowance=model.allowance,
            )
            for model in MODELS
        ]
    )
