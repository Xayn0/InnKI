"""Which models of the catalog the caller can choose. `auto` always works, so it is not listed."""

from fastapi import APIRouter

from app.agent.protocol import ModelInfo, ModelsResponse
from app.api.deps import CallerDep, Guest, OwnKeysDep, ServicesDep
from app.llm.catalog import MODELS

router = APIRouter()


@router.get("/models")
async def list_models(
    caller: CallerDep, services: ServicesDep, own_keys: OwnKeysDep
) -> ModelsResponse:
    is_guest = isinstance(caller, Guest)
    return ModelsResponse(
        models=[
            ModelInfo(
                id=model.id,
                label=model.label,
                tier=model.tier,
                available=services.gateway.is_available(
                    model, own_keys.by_account, is_guest=is_guest
                ),
            )
            for model in MODELS
        ]
    )
