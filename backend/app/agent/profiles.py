"""Which system prompt and tools a model gets.

"agent-basic" does without the tools that rework a document. Installed apps can be older than the
server and would not understand those proposals. "agent-short" also does without `compute`. It is
for free services that accept neither a long prompt nor a second one right after it. "chat" is for
models that cannot use tools.
"""

from typing import Literal

from app.agent.protocol import AgentRunRequest
from app.llm.types import PromptForm

Profile = Literal["ask", "agent", "agent-v2", "agent-basic", "agent-short", "chat"]

# The first protocol version that sends the whole document and understands `replace` and `document`
# proposals.
WHOLE_DOCUMENT_VERSION = 2
# The first protocol version that understands `move` proposals and `inside` placement.
MOVE_AND_INSIDE_VERSION = 3
# The first protocol version that understands explicit `size` hints and resize-in-place moves.
SIZE_VERSION = 4


def can_open_notes(request: AgentRunRequest, prompt_form: PromptForm) -> bool:
    """Whether the model gets the list of other notes, and the tool that asks for them."""
    return bool(request.library) and prompt_form in ("full", "no-images")


def profile_for(request: AgentRunRequest, prompt_form: PromptForm) -> Profile:
    if prompt_form in ("no-tools", "text-only"):
        return "chat"
    if request.mode == "ask":
        return "ask"
    if prompt_form == "short":
        return "agent-short"
    if request.version < WHOLE_DOCUMENT_VERSION:
        return "agent-basic"
    if request.version < MOVE_AND_INSIDE_VERSION:
        return "agent-v2"
    return "agent"
