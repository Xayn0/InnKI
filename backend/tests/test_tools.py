"""What each tool proposes for given arguments, and what it refuses."""

import json

import pytest

from app.agent.protocol import CanvasProposal, PlotSeries, ReplaceProposal
from app.agent.regions import RegionIndex
from app.agent.tools.base import ToolInputError
from app.agent.tools.markdown import clean_markdown
from app.agent.tools.math import visible_y_range
from app.agent.tools.registry import create_registries
from app.llm.types import ToolCall
from tests.fakes import FakeMathEngine, document_canvas, region, run_request

TOOLS = create_registries(FakeMathEngine())["agent"]


async def propose(tool: str, canvas: dict | None = None, **arguments) -> CanvasProposal:
    regions = RegionIndex(run_request(canvas=canvas or {}).canvas)
    outcome = await TOOLS.execute(ToolCall("1", tool, json.dumps(arguments)), regions)
    assert outcome.proposal is not None
    return outcome.proposal


# ------------------------------------------ Anchors ----------------------------------------------


async def test_a_result_is_anchored_to_its_region():
    proposal = await propose("write_on_canvas", markdown="42", region="ink-1", side="below")

    assert proposal.anchor.region_id == "ink-1"
    assert proposal.placement == "below"


async def test_a_box_narrows_the_target_to_part_of_the_region():
    box = {"x": 110, "y": 150, "width": 200, "height": 40}

    proposal = await propose("annotate", region="ink-1", box=box, style="circle", note="Sign")

    assert proposal.target.region_id == "ink-1"
    assert proposal.target.rect.model_dump() == box


async def test_a_box_outside_its_region_is_refused_with_the_real_position():
    box = {"x": 700, "y": 700, "width": 50, "height": 20}

    with pytest.raises(ToolInputError, match="spans x 100 to 400 and y 100 to 300"):
        await propose("annotate", region="ink-1", box=box, style="circle")


@pytest.mark.parametrize("others", [0, 2])
async def test_an_unnamed_region_is_taken_from_the_selection(others):
    rect = {"x": 0, "y": 0, "width": 10, "height": 10}
    regions = [
        {"id": f"ink-{i}", "kind": "ink", "rect": rect, "selected": i == 0}
        for i in range(others + 1)
    ]

    proposal = await propose("write_on_canvas", canvas={"regions": regions}, markdown="42")

    assert proposal.anchor.region_id == "ink-0"


async def test_an_empty_canvas_needs_no_region():
    proposal = await propose("write_on_canvas", canvas={"regions": []}, markdown="42")

    assert proposal.anchor.to_wire() == {}


async def test_a_box_is_measured_in_the_image_of_its_region():
    """ink-1 and ink-3 are in different images, at different places."""
    box = {"x": 30, "y": 105, "width": 100, "height": 40}

    proposal = await propose("annotate", document_canvas(), region="ink-3", box=box, style="circle")
    assert proposal.target.region_id == "ink-3"

    with pytest.raises(ToolInputError, match=r"spans x 100 to 300 .* in pixels of image 1"):
        await propose("annotate", document_canvas(), region="ink-1", box=box, style="circle")


async def test_an_unnamed_region_is_the_one_in_view():
    proposal = await propose("write_on_canvas", document_canvas(), markdown="42")

    assert proposal.anchor.region_id == "ink-1"


async def test_with_nothing_in_view_a_result_goes_on_the_screen():
    canvas = {**document_canvas(), "regions": [region("ink-3", image=1, x=0)]}

    proposal = await propose("write_on_canvas", canvas, markdown="42")

    assert proposal.anchor.to_wire() == {}


# ------------------------------------------- Graphs ----------------------------------------------


async def test_graph_nodes_are_labeled_with_their_id_by_default():
    proposal = await propose(
        "draw_graph",
        region="ink-1",
        nodes=[{"id": "a"}, {"id": "b", "label": "f(1)"}],
        edges=[{"from": "a", "to": "b", "label": "7"}],
        directed=True,
    )

    assert proposal.to_wire()["graph"] == {
        "directed": True,
        "nodes": [{"id": "a", "label": "a"}, {"id": "b", "label": "f(1)"}],
        "edges": [{"from": "a", "to": "b", "label": "7"}],
        "layout": "circle",
    }


@pytest.mark.parametrize(
    ("nodes", "edges", "problem"),
    [
        (["a"], [("a", "z")], "'z'"),
        (["a", "a"], [], "unique"),
    ],
)
async def test_inconsistent_graphs_are_refused(nodes, edges, problem):
    with pytest.raises(ToolInputError, match=problem):
        await propose(
            "draw_graph",
            region="ink-1",
            nodes=[{"id": node} for node in nodes],
            edges=[{"from": start, "to": end} for start, end in edges],
            directed=False,
        )


# -------------------------------------------- Plots ----------------------------------------------


async def test_a_plot_carries_sampled_points_with_gaps():
    proposal = await propose(
        "plot_function",
        region="ink-1",
        functions=[{"expression": "1/x", "label": "f"}],
        x_min=-1,
        x_max=1,
    )

    assert proposal.plot.series[0].label == "f"
    # A gap must survive serialization, which drops empty optional fields.
    wire = json.loads(proposal.model_dump_json(by_alias=True, exclude_none=True))
    assert wire["plot"]["series"][0]["points"] == [[-1.0, 0.0], [0.0, None], [1.0, 1.0]]


async def test_an_expression_the_engine_rejects_is_explained():
    with pytest.raises(ToolInputError, match="unknown name 'foo'"):
        await propose(
            "plot_function",
            region="ink-1",
            functions=[{"expression": "foo"}],
            x_min=0,
            x_max=1,
        )


def series(function) -> list[PlotSeries]:
    xs = [i / 100 for i in range(-300, 301) if i]
    return [PlotSeries(label="f", points=[(x, function(x)) for x in xs])]


def test_a_pole_does_not_flatten_the_rest_of_the_plot():
    low, high = visible_y_range(series(lambda x: 1 / x))

    assert -20 < low < -2
    assert 2 < high < 20


def test_an_ordinary_function_is_shown_completely():
    assert visible_y_range(series(lambda x: x**2 - 1)) is None


# --------------------------------------- Edit and erase ------------------------------------------


async def test_only_blocks_can_be_edited():
    proposal = await propose("edit_block", region="block-7", markdown="$x = 3$")
    assert (proposal.block_id, proposal.title) == ("block-7", None)

    with pytest.raises(ToolInputError, match="not a block"):
        await propose("edit_block", region="ink-1", markdown="$x = 3$")


async def test_an_edit_can_rename_the_block():
    proposal = await propose("edit_block", region="block-7", markdown="3", title="Roots")

    assert proposal.title == "Roots"


async def test_erase_names_existing_regions_once():
    proposal = await propose("erase", regions=["ink-1", "ink-1"])

    assert proposal.region_ids == ["ink-1"]


# ---------------------------------------- Whole document -----------------------------------------


async def test_a_clean_version_replaces_handwriting_and_blocks():
    proposal = await propose(
        "replace_regions",
        regions=["ink-1", "block-7", "ink-1"],
        markdown="$x = 2$",
        mistakes=[],
    )

    assert proposal.to_wire() == {
        "id": proposal.id,
        "kind": "replace",
        "regionIds": ["ink-1", "block-7"],
        "markdown": "$x = 2$",
    }


@pytest.mark.parametrize("kind", ["pdf-page", "image"])
async def test_pages_and_pictures_are_never_replaced_by_text(kind):
    canvas = {"regions": [region("ink-1", image=0, x=0), region("p1", image=0, x=0, kind=kind)]}

    with pytest.raises(ToolInputError, match=r"'p1' is a .* has to stay"):
        await propose("replace_regions", canvas, regions=["ink-1", "p1"], markdown="x", mistakes=[])


async def test_two_replacements_cannot_share_a_region():
    """Accepting one and rejecting the other would lose what only the second one carries over."""
    regions = RegionIndex(run_request().canvas)

    async def replace(ids: list[str], markdown: str) -> ReplaceProposal:
        arguments = json.dumps({"regions": ids, "markdown": markdown, "mistakes": []})
        return (await TOOLS.execute(ToolCall("1", "replace_regions", arguments), regions)).proposal

    with pytest.raises(ToolInputError, match="unclosed"):
        await replace(["ink-1"], "$x")
    await replace(["ink-1"], "first")
    with pytest.raises(ToolInputError, match="already replaced ink-1"):
        await replace(["block-7", "ink-1"], "second")
    assert (await replace(["block-7"], "third")).region_ids == ["block-7"]


async def test_a_new_canvas_has_a_title_and_sections():
    proposal = await propose(
        "create_canvas",
        title="Summary",
        sections=[{"title": "Limits", "markdown": r"\(x\)"}, {"markdown": "End"}],
    )

    assert proposal.to_wire() == {
        "id": proposal.id,
        "kind": "document",
        "title": "Summary",
        "sections": [{"title": "Limits", "markdown": "$x$"}, {"markdown": "End"}],
    }


async def test_a_broken_section_is_named():
    sections = [{"markdown": "fine"}, {"markdown": "$x"}]

    with pytest.raises(ToolInputError, match=r"Section 2: .*unclosed"):
        await propose("create_canvas", title="Summary", sections=sections)


# ------------------------------------------ Markdown ---------------------------------------------


@pytest.mark.parametrize(
    ("written", "rendered"),
    [
        (r"\(x\) and \[y\]", "$x$ and $$y$$"),
        ("$\frac{1}{2} \times \beta \rightarrow 1$", r"$\frac{1}{2} \times \beta \rightarrow 1$"),
        ("| a | b |\n|---|---|\n| $|x|$ | $\\|v\\|$ |", None),
        ("$|x|$", "$|x|$"),
        (r"costs \$5", r"costs \$5"),
        ("`$` is a dollar", "`$` is a dollar"),
    ],
)
def test_markdown_is_repaired_where_the_intent_is_clear(written, rendered):
    if rendered is None:
        rendered = "| a | b |\n|---|---|\n| $\\vert x\\vert $ | $\\Vert v\\Vert $ |"

    assert clean_markdown(written) == rendered


@pytest.mark.parametrize("broken", ["", "  \n", "$x + 1"])
def test_markdown_that_cannot_be_rendered_is_refused(broken):
    with pytest.raises(ToolInputError):
        clean_markdown(broken)


# ------------------------------------------- Schemas ---------------------------------------------


def test_schemas_are_self_contained_and_keep_the_title_field():
    schemas = {spec.name: spec.input_schema for spec in TOOLS.specs}

    assert "$ref" not in json.dumps(schemas)
    assert schemas["write_on_canvas"]["required"] == ["markdown"]
    assert "description" in schemas["write_on_canvas"]["properties"]["title"]
    assert "from" in schemas["draw_graph"]["properties"]["edges"]["items"]["properties"]
