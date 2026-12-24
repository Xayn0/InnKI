"""Which models of the catalog the caller can choose. `auto` always works, so it is not listed."""

from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import OwnKeysDep, ServicesDep
from app.llm.catalog import MODELS

router = APIRouter()


@router.get("/models")
async def list_models(services: ServicesDep, own_keys: OwnKeysDep) -> ModelsResponse:
    return ModelsResponse(
        models=[
            ModelInfo(
                id=model.id,
                label=model.label,
                tier=model.tier,
                available=services.gateway.is_available(model, own_keys.by_account),
            )
            for model in MODELS
        ]
    )
