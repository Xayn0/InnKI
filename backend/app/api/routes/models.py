"""Which models the client can offer."""

from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import ServicesDep
from app.llm.catalog import AUTO_MODEL_ID, MODELS

router = APIRouter()


@router.get("/models")
async def list_models(services: ServicesDep) -> ModelsResponse:
    return ModelsResponse(
        models=[
            ModelInfo(
                id=model.id,
                label=model.label,
                provider=model.provider,
                tier=model.tier,
                vision=model.vision,
                available=services.gateway.is_available(model),
            )
            for model in MODELS
        ],
        default_model=AUTO_MODEL_ID,
    )
