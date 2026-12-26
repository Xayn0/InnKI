from typing import Literal

from app.agent.protocol import AgentRunRequest
from app.llm.types import PromptForm

Profile = Literal["ask", "agent", "chat"]


def can_open_notes(request: AgentRunRequest, prompt_form: PromptForm) -> bool:
    return bool(request.library) and prompt_form in ("full", "no-images")


def profile_for(request: AgentRunRequest, prompt_form: PromptForm) -> Profile:
    if prompt_form in ("no-tools", "text-only"):
        return "chat"
    return "ask" if request.mode == "ask" else "agent"
