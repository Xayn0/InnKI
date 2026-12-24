"""The tool with which the model asks for other notes of the user.

The server cannot reach documents, because they belong to the browser. So the call ends the run, and
the app asks the same question again with the notes attached.
"""

from pydantic import BaseModel, Field

from app.agent.protocol import MAX_OPENED_NOTES
from app.agent.tools.base import Tool, ToolContext, ToolInputError, ToolOutcome


class OpenNotesInput(BaseModel):
    notes: list[str] = Field(
        min_length=1,
        description=f"Ids from <other_notes>, the most useful first. At most {MAX_OPENED_NOTES}.",
    )


class OpenNotes(Tool[OpenNotesInput]):
    name = "open_notes"
    description = (
        "Read other notes of the user, listed in <other_notes>. Only when the request refers to "
        "them or cannot be answered without them. Call it once, first and alone, without any text: "
        "you start again with the notes in front of you."
    )
    input_type = OpenNotesInput
    running_label = "Looking into your notes"

    async def run(self, args: OpenNotesInput, context: ToolContext) -> ToolOutcome:
        known = [id_ for id_ in dict.fromkeys(args.notes) if id_ in context.library]
        if not known:
            raise ToolInputError(
                f"There is no such note. Valid ids: {', '.join(context.library)}. If none of them "
                "helps, answer without."
            )
        return ToolOutcome(
            reply="The notes follow.",
            label=self.running_label,
            requested_notes=tuple(known[:MAX_OPENED_NOTES]),
        )
