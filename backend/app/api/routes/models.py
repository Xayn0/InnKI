from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import OwnKeysDep, ServicesDep
from app.llm.catalog import MODELS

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
                service=services.gateway.service_for(model, own_keys.by_account),
                allowance=model.allowance,
                price_in=model.price.input if model.price else None,
                price_out=model.price.output if model.price else None,
            )
            for model in MODELS
        ]
    )
