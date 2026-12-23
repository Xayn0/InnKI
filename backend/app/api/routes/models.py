"""Which models the caller can choose. `auto` always works, so it is not in the list."""

from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import CallerDep, Guest, ServicesDep, UserKeysDep
from app.llm.catalog import MODELS

router = APIRouter()


@router.get("/models")
async def list_models(
    caller: CallerDep, services: ServicesDep, user_keys: UserKeysDep
) -> ModelsResponse:
    is_guest = isinstance(caller, Guest)
    return ModelsResponse(
        models=[
            ModelInfo(
                id=model.id,
                label=model.label,
                tier=model.tier,
                available=services.gateway.is_available(model, user_keys, is_guest=is_guest),
            )
            for model in MODELS
        ]
    )
