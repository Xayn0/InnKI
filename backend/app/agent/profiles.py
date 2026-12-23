"""Which system prompt and tools a model gets.

"agent-basic" does without the tools that rework a document. Installed apps can be older than the
server and would not understand those proposals, and some free services do not accept a long prompt.
"""

from typing import Literal

from app.agent.protocol import AgentRunRequest
from app.llm.types import PromptSize

Profile = Literal["ask", "agent", "agent-basic"]

# The first protocol version that sends the whole document and understands `replace` and `document`
# proposals.
WHOLE_DOCUMENT_VERSION = 2


def profile_for(request: AgentRunRequest, prompt_size: PromptSize) -> Profile:
    if request.mode == "ask":
        return "ask"
    if request.version < WHOLE_DOCUMENT_VERSION or prompt_size == "short":
        return "agent-basic"
    return "agent"
