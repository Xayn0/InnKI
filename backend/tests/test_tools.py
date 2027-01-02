import json
import time

import pytest

from app.agent.protocol import AnswerStyle, CanvasProposal, PlotSeries, ReplaceProposal
from app.agent.regions import RegionIndex
from app.agent.tools.base import ToolContext, ToolInputError
from app.agent.tools.markdown import clean_markdown
from app.agent.tools.math import visible_y_range
from app.agent.tools.registry import create_registries
from app.llm.types import ToolCall
from tests.fakes import (
    FakeMathEngine,
    divided_canvas,
    document_canvas,
    region,
    run_request,
)

TOOLS = create_registries(FakeMathEngine())["agent"]


def context_of(
    answer_style: AnswerStyle = "typed",
    *,
    canvas: dict | None = None,
) -> ToolContext:
    return ToolContext(
        RegionIndex(run_request(canvas=canvas or {}).canvas),
        answer_style,
    )


async def propose(
    tool: str, canvas: dict | None = None, *, context: ToolContext | None = None, **arguments
) -> CanvasProposal:
    call = ToolCall("1", tool, json.dumps(arguments))
    outcome = await TOOLS.execute(call, context or context_of(canvas=canvas))
    assert outcome.proposal is not None
    return outcome.proposal


OUTSIDE = {"x": 750, "y": 700, "width": 50, "height": 20}
ON_INK_1 = {"x": 110, "y": 150, "width": 200, "height": 40}


@pytest.mark.parametrize(
    ("place", "expected_region", "expected_rect", "expected_side"),
    [
        ({"box": ON_INK_1}, "ink-1", ON_INK_1, "auto"),
        ({"box": OUTSIDE}, None, OUTSIDE, "inside"),
        ({"region": "ink-1", "side": "bottom right", "width": "full"}, "ink-1", None, "auto"),
        ({"region": "ink-1", "title": "T" * 500, "style": "typed"}, "ink-1", None, "auto"),
        ({}, None, None, "auto"),
    ],
)
async def test_valid_write_placements_keep_targets_or_free_boxes(
    place, expected_region, expected_rect, expected_side
):
    proposal = await propose("write_on_canvas", markdown="42", **place)

    assert proposal.anchor.region_id == expected_region
    assert (proposal.anchor.rect.model_dump() if proposal.anchor.rect else None) == expected_rect
    assert proposal.placement == expected_side


@pytest.mark.parametrize(
    ("place", "match"),
    [
        ({"region": "ink-1", "box": OUTSIDE}, "not inside region 'ink-1'"),
        ({"region": "ink-1", "box": [1, 2]}, "box"),
        ({"region": "ink 1", "box": OUTSIDE}, "There is no region 'ink 1'"),
        ({"region": "ink-9"}, "There is no region 'ink-9'"),
    ],
)
async def test_invalid_write_placements_raise_tool_input_error(place, match):
    with pytest.raises(ToolInputError, match=match):
        await propose("write_on_canvas", markdown="42", **place)


@pytest.mark.parametrize(
    ("place", "expected"),
    [
        ({"region": "ink-2"}, "ink-2"),
        ({"region": "section-2"}, "section-2"),
        ({"region": "new-section"}, "new-section"),
        ({}, None),
    ],
)
async def test_a_result_can_go_to_a_section(place, expected):
    proposal = await propose("write_on_canvas", divided_canvas(), markdown="42", **place)

    assert proposal.anchor.region_id == expected


async def test_unknown_section_is_rejected_and_section_box_is_preserved():
    with pytest.raises(ToolInputError, match="Sections: section-1, section-2, new-section"):
        await propose("write_on_canvas", divided_canvas(), markdown="42", region="section-9")

    proposal = await propose(
        "write_on_canvas",
        divided_canvas(),
        markdown="42",
        region="section-2",
        box=OUTSIDE,
        side="inside",
    )
    assert proposal.anchor.region_id == "section-2"
    assert proposal.anchor.rect.model_dump() == OUTSIDE


async def test_apps_without_sections_never_hear_of_them():
    proposal = await propose("write_on_canvas", markdown="42", region="new-section")
    assert proposal.anchor.region_id is None
    with pytest.raises(ToolInputError, match="There is no region 'section-1'"):
        await propose("write_on_canvas", markdown="42", region="section-1")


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


async def test_a_plot_carries_sampled_points_with_gaps():
    proposal = await propose(
        "plot_function",
        region="ink-1",
        functions=[{"expression": "1/x", "label": "f"}],
        x_min=-1,
        x_max=1,
    )

    assert proposal.plot.series[0].label == "f"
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


async def test_replace_regions_auto_dispatches_edit_for_single_typed_block():
    proposal = await propose("replace_regions", regions=["block-7"], markdown="$x = 3$")
    assert proposal.kind == "edit"
    assert (proposal.block_id, proposal.title) == ("block-7", None)

    renamed = await propose("replace_regions", regions=["block-7"], markdown="3", title="Roots")
    assert renamed.kind == "edit"
    assert renamed.title == "Roots"

    as_handwriting = await propose(
        "replace_regions", regions=["block-7"], markdown="3", style="handwriting"
    )
    assert as_handwriting.kind == "replace"
    assert as_handwriting.region_ids == ["block-7"]

    resized = await propose("replace_regions", regions=["block-7"], markdown="3", size="larger")
    assert resized.kind == "replace"
    assert resized.size == "larger"


async def test_removed_edit_block_and_redo_results_tools_are_unregistered():
    names = {spec.name for spec in TOOLS.specs}
    assert "edit_block" not in names
    assert "redo_results" not in names
    assert len(names) == 10


async def test_erase_names_existing_regions_once():
    proposal = await propose("erase", regions=["ink-1", "ink-1"])

    assert proposal.region_ids == ["ink-1"]


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("write_on_canvas", {"region": "ink-1", "markdown": "4"}),
        ("replace_regions", {"regions": ["ink-1"], "markdown": "4", "mistakes": []}),
        ("create_canvas", {"title": "Sums", "sections": [{"markdown": "4"}]}),
        (
            "draw_graph",
            {"region": "ink-1", "nodes": [{"id": "a"}], "edges": [], "directed": False},
        ),
        (
            "draw_sketch",
            {"region": "ink-1", "items": [{"kind": "grid", "rows": 3, "cols": 3}]},
        ),
    ],
)
async def test_results_have_the_style_of_the_request_unless_the_model_chooses(tool, arguments):
    async def style(**choice) -> str:
        return (
            await propose(tool, context=context_of(style_of_request), **arguments, **choice)
        ).style

    for style_of_request in ("handwriting", "typed"):
        assert await style() == style_of_request
        assert await style(style="handwriting") == "handwriting"
        assert await style(style="typed") == "typed"


async def test_only_typed_results_have_a_caption():
    result = {"region": "ink-1", "markdown": "4", "title": "Sum"}

    assert (await propose("write_on_canvas", **result)).title == "Sum"
    assert (await propose("write_on_canvas", **result, style="handwriting")).title is None


async def test_lines_written_by_hand_stay_separate_lines():
    markdown = "f_1 = 2\nf_2 = 4\n\n| a |\n|---|\n| 1 |\n- x\n- y"

    by_hand = await propose(
        "write_on_canvas", region="ink-1", markdown=markdown, style="handwriting"
    )
    typed = await propose("write_on_canvas", region="ink-1", markdown=markdown)

    assert by_hand.markdown == markdown.replace("= 2\n", "= 2  \n")
    assert typed.markdown == markdown


WAITING = {
    "regions": [
        region("ink-1", image=0, x=0),
        region("p-1", image=0, x=300, kind="block", content="8 subsets", pending=True),
        region("p-2", image=0, x=600, kind="block", pending=True),
    ]
}


async def test_a_pending_result_is_done_again_in_its_place():
    call = ToolCall(
        "1",
        "replace_regions",
        json.dumps({"regions": ["p-1"], "markdown": "8", "style": "handwriting"}),
    )
    outcome = await TOOLS.execute(call, context_of(canvas=WAITING))
    assert outcome.label == "Wrote it again"
    assert outcome.proposal is not None
    assert outcome.proposal.to_wire() == {
        "id": outcome.proposal.id,
        "kind": "replace",
        "style": "handwriting",
        "regionIds": ["p-1"],
        "markdown": "8",
    }


async def test_pending_block_emits_replace_not_edit():
    proposal = await propose("replace_regions", WAITING, regions=["p-1"], markdown="8")
    assert proposal.kind == "replace"
    assert proposal.region_ids == ["p-1"]


async def test_replace_regions_allows_omitting_mistakes():
    proposal = await propose("replace_regions", regions=["ink-1"], markdown="$x = 2$")

    assert proposal.to_wire() == {
        "id": proposal.id,
        "kind": "replace",
        "style": "typed",
        "regionIds": ["ink-1"],
        "markdown": "$x = 2$",
    }


async def test_replace_and_erase_expand_sections_and_skip_frames_dividers_and_media():
    canvas = {
        "regions": [
            region("frame-1", image=0, x=0, kind="frame"),
            region("ink-1", image=0, x=50),
            region("ink-2", image=0, x=300),
            region("div-1", image=0, x=0, kind="divider"),
            region("pdf-1", image=0, x=0, kind="pdf-page"),
            region("img-1", image=0, x=0, kind="image"),
            region("p-1", image=0, x=100, pending=True),
        ],
        "sections": [
            {
                "id": "section-1",
                "rect": {"x": 0, "y": 0, "width": 500, "height": 200},
                "regionIds": ["frame-1", "ink-1", "ink-2", "div-1", "pdf-1", "img-1", "p-1"],
            }
        ],
    }

    replaced = await propose("replace_regions", canvas, regions=["section-1"], markdown="Clean")
    assert replaced.region_ids == ["ink-1", "ink-2"]

    erased = await propose("erase", canvas, regions=["section-1"])
    assert erased.region_ids == ["ink-1", "ink-2"]


async def test_erasing_user_work_keeps_anchor_id_while_pending_takeback_redirects():
    context = context_of(canvas=WAITING)

    erased_user = await propose("erase", context=context, regions=["ink-1"])
    assert erased_user.region_ids == ["ink-1"]
    after_user_erase = await propose(
        "write_on_canvas", context=context, region="ink-1", markdown="8"
    )
    assert after_user_erase.anchor.region_id == "ink-1"

    erased_pending = await propose("erase", context=context, regions=["p-1"])
    assert erased_pending.region_ids == ["p-1"]
    after_pending_erase = await propose(
        "write_on_canvas", context=context, region="p-1", markdown="8"
    )
    assert after_pending_erase.anchor.region_id == "ink-1"


async def test_a_result_goes_next_to_the_users_work_and_not_to_one_that_was_taken_back():
    context = context_of(canvas=WAITING)

    erased = await propose("erase", context=context, regions=["p-1"])
    assert erased.region_ids == ["p-1"]
    for place in ({"region": "p-1"}, {}):
        proposal = await propose("write_on_canvas", context=context, markdown="8", **place)
        assert proposal.anchor.region_id == "ink-1", "the only region that is not pending"


@pytest.mark.parametrize(
    ("regions", "label"),
    [
        (["p-1"], "Took back 1 result"),
        (["p-1", "p-2"], "Took back 2 results"),
        (["p-1", "ink-1"], "Suggested erasing 2 items"),
    ],
)
async def test_taking_back_a_result_is_not_called_erasing(regions, label):
    call = ToolCall("1", "erase", json.dumps({"regions": regions}))

    assert (await TOOLS.execute(call, context_of(canvas=WAITING))).label == label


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
        "style": "typed",
        "regionIds": ["ink-1", "block-7"],
        "markdown": "$x = 2$",
    }


@pytest.mark.parametrize("kind", ["pdf-page", "image", "frame", "divider"])
async def test_pages_pictures_frames_and_dividers_are_never_replaced(kind):
    canvas = {"regions": [region("ink-1", image=0, x=0), region("p1", image=0, x=0, kind=kind)]}

    with pytest.raises(ToolInputError, match=r"'p1' is a .* has to stay"):
        await propose("replace_regions", canvas, regions=["ink-1", "p1"], markdown="x", mistakes=[])


async def test_two_replacements_cannot_share_a_region():
    context = context_of()

    async def replace(ids: list[str], markdown: str) -> ReplaceProposal:
        return await propose(
            "replace_regions", context=context, regions=ids, markdown=markdown, mistakes=[]
        )

    with pytest.raises(ToolInputError, match="empty"):
        await replace(["ink-1"], " ")
    await replace(["ink-1"], "first")
    with pytest.raises(ToolInputError, match="already replaced ink-1"):
        await replace(["block-7", "ink-1"], "second")
    edited = await replace(["block-7"], "third")
    assert edited.kind == "edit"
    assert edited.block_id == "block-7"


async def test_a_new_canvas_has_a_title_and_sections():
    proposal = await propose(
        "create_canvas",
        title="Summary",
        sections=[{"title": "Limits", "markdown": r"\(x\)"}, {"markdown": "End"}],
    )

    assert proposal.to_wire() == {
        "id": proposal.id,
        "kind": "document",
        "style": "typed",
        "title": "Summary",
        "sections": [{"title": "Limits", "markdown": "$x$"}, {"markdown": "End"}],
    }


async def test_a_broken_section_is_named():
    sections = [{"markdown": "fine"}, {"markdown": " "}]

    with pytest.raises(ToolInputError, match=r"Section 2: .*empty"):
        await propose("create_canvas", title="Summary", sections=sections)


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


@pytest.mark.parametrize(
    ("written", "rendered"),
    [
        ("$x + 1", "$x + 1$"),
        (r"from $R_3$: $2z = 0 \implies z = 0", r"from $R_3$: $2z = 0 \implies z = 0$"),
        ("- x^2$\n- $y$", "- $x^2$\n- $y$"),
        ("$$a = b\n\nso $c$", "$$\na = b\n$$\n\nso $c$"),
        ("it costs $5 today", r"it costs \$5 today"),
        ("`$` and $a", "`$` and $a$"),
        ("Let $n$ be\n$$\na\n$$\nand $b = 2", "Let $n$ be\n$$\na\n$$\nand $b = 2$"),
    ],
)
def test_a_formula_that_was_left_open_is_closed(written, rendered):
    assert clean_markdown(written) == rendered


@pytest.mark.parametrize(
    "arguments",
    [
        r'{"markdown": "$\\pi \le \underline{x}$", "region": "ink-1"}',
        '{"markdown": "$\\\\pi \\\\le \\\\underline{x}$", "region": "ink-1"}',
    ],
)
async def test_latex_that_is_not_valid_json_is_read_anyway(arguments):
    outcome = await TOOLS.execute(ToolCall("1", "write_on_canvas", arguments), context_of())

    assert outcome.proposal is not None
    assert outcome.proposal.markdown == r"$\pi \le \underline{x}$"


@pytest.mark.parametrize("broken", ["", "  \n"])
def test_markdown_that_cannot_be_rendered_is_refused(broken):
    with pytest.raises(ToolInputError):
        clean_markdown(broken)


def test_markdown_normalizes_html_textcolor_and_strips_stray_backslashes():
    assert clean_markdown(r"\textcolor[HTML]{E6194B}{The}") == r"\textcolor{#E6194B}{The}"
    assert (
        clean_markdown(r"`\textcolor[HTML]{E6194B}{code}`") == r"`\textcolor[HTML]{E6194B}{code}`"
    )
    assert (
        clean_markdown(r"\textcolor{red}{The}\ \textcolor{blue}{box}")
        == r"\textcolor{red}{The} \textcolor{blue}{box}"
    )
    assert clean_markdown("line 1\\\nline 2\\", style="handwriting") == "line 1  \nline 2"


def test_a_program_by_hand_keeps_its_indentation():
    program = "```python\nfor x in a:\n    s += x\n```"
    text = f"Add `a` to `s`\nlike this:\n{program}\nand print it"
    cleaned = clean_markdown(text, style="handwriting")
    assert cleaned == f"Add `a` to `s`  \nlike this:\n{program}\nand print it"

    without_fence = "The sum:\n\nfor x in a:\n    s += x"
    cleaned = clean_markdown(without_fence, style="handwriting")
    assert cleaned == "The sum:\n\n```\nfor x in a:\n    s += x\n```"
    for no_program in ("$x = 1$\n  $y = 2$", "- one\n  more\n- two"):
        assert "```" not in clean_markdown(no_program, style="handwriting")


def test_clean_markdown_is_linear_and_keeps_latex_line_breaks():
    for opening in (r"\[", r"\("):
        started = time.perf_counter()
        clean_markdown(opening * 10_000)
        assert time.perf_counter() - started < 1.0

    aligned = r"\[ \begin{aligned} a &= b \\[4pt] c &= d \end{aligned} \]"
    assert clean_markdown(aligned) == r"$$ \begin{aligned} a &= b \\[4pt] c &= d \end{aligned} $$"
    assert clean_markdown("\\[\nx = 1\n+ 2\n\\]") == "$$\nx = 1\n+ 2\n$$"


async def test_erase_with_huge_invalid_list_returns_short_error():
    call = ToolCall("1", "erase", json.dumps({"regions": [0] * 100_000}))
    with pytest.raises(ToolInputError) as caught:
        await TOOLS.execute(call, context_of())
    assert len(str(caught.value)) < 500


async def test_graph_with_many_bad_edges_lists_only_first_twenty():
    args = {
        "region": "ink-1",
        "nodes": [{"id": "a"}],
        "edges": [{"from": "a"} for _ in range(100)],
        "directed": False,
    }
    call = ToolCall("1", "draw_graph", json.dumps(args))
    with pytest.raises(ToolInputError) as caught:
        await TOOLS.execute(call, context_of())
    message = str(caught.value)
    assert message.count("\n- ") == 20
    assert "... and 80 more of the same kind." in message


async def test_inside_placement_accepts_region_region_box_and_free_box():
    on_region = await propose("write_on_canvas", markdown="hi", region="ink-1", side="inside")
    assert on_region.placement == "inside"
    assert on_region.anchor.region_id == "ink-1"

    box = {"x": 120, "y": 140, "width": 100, "height": 80}
    on_part = await propose(
        "write_on_canvas", markdown="hi", region="ink-1", box=box, side="inside"
    )
    assert on_part.anchor.region_id == "ink-1"
    assert on_part.anchor.rect.model_dump() == box

    free_box = {"x": 500, "y": 400, "width": 200, "height": 120}
    on_free = await propose("write_on_canvas", markdown="hi", box=free_box, side="inside")
    assert on_free.anchor.region_id is None
    assert on_free.anchor.rect.model_dump() == free_box


async def test_move_regions_supports_accepted_pending_and_free_box():
    accepted = await propose("move_regions", regions=["ink-1"], to_region="block-7", side="inside")
    assert accepted.to_wire() == {
        "id": accepted.id,
        "kind": "move",
        "regionIds": ["ink-1"],
        "anchor": {"regionId": "block-7"},
        "placement": "inside",
    }

    call = ToolCall(
        "1",
        "move_regions",
        json.dumps({"regions": ["p-1"], "to_region": "ink-1", "side": "inside"}),
    )
    outcome = await TOOLS.execute(call, context_of(canvas=WAITING))
    assert outcome.label == "Moved 1 result"
    assert outcome.proposal.region_ids == ["p-1"]

    free_box = {"x": 500, "y": 400, "width": 200, "height": 120}
    moved_free = await propose("move_regions", regions=["ink-1"], box=free_box, side="inside")
    assert moved_free.anchor.region_id is None
    assert moved_free.anchor.rect.model_dump() == free_box


async def test_move_regions_rejects_invalid_moves():
    pdf_canvas = {
        "regions": [region("ink-1", image=0, x=0), region("page-1", image=0, x=0, kind="pdf-page")]
    }
    with pytest.raises(ToolInputError, match="PDF page"):
        await propose("move_regions", pdf_canvas, regions=["page-1"], to_region="ink-1")

    with pytest.raises(ToolInputError, match="relative to itself"):
        await propose("move_regions", regions=["ink-1"], to_region="ink-1")

    with pytest.raises(ToolInputError, match="Give `to_region`"):
        await propose("move_regions", regions=["ink-1"])

    context = context_of()
    await propose("move_regions", context=context, regions=["ink-1"], to_region="block-7")
    with pytest.raises(ToolInputError, match="already replaced ink-1"):
        await propose("move_regions", context=context, regions=["ink-1"], to_region="block-7")

    for mixed in (["p-1", "ink-1"], ["p-1", "p-2"]):
        with pytest.raises(ToolInputError, match="one call at a time"):
            await propose("move_regions", WAITING, regions=mixed, to_region="ink-1")


async def test_size_hint_reaches_proposals():
    write = await propose("write_on_canvas", markdown="hi", region="ink-1", size="fill")
    assert write.size == "fill"

    graph = await propose(
        "draw_graph",
        region="ink-1",
        nodes=[{"id": "a"}],
        edges=[],
        directed=False,
        size="larger",
    )
    assert graph.size == "larger"

    plot = await propose(
        "plot_function",
        region="ink-1",
        functions=[{"expression": "x"}],
        x_min=0,
        x_max=1,
        size="smaller",
    )
    assert plot.size == "smaller"

    redo = await propose("replace_regions", WAITING, regions=["p-1"], markdown="hi", size="larger")
    assert redo.size == "larger"

    replaced = await propose(
        "replace_regions", regions=["ink-1"], markdown="hi", mistakes=[], size="fill"
    )
    assert replaced.size == "fill"

    unknown = await propose("write_on_canvas", markdown="hi", region="ink-1", size="huge")
    assert unknown.size is None


async def test_move_regions_can_resize_in_place_without_destination():
    call = ToolCall("1", "move_regions", json.dumps({"regions": ["p-1"], "size": "larger"}))
    outcome = await TOOLS.execute(call, context_of(canvas=WAITING))
    assert outcome.label == "Resized 1 result"
    assert outcome.proposal is not None
    assert outcome.proposal.to_wire() == {
        "id": outcome.proposal.id,
        "kind": "move",
        "regionIds": ["p-1"],
        "anchor": {},
        "placement": "auto",
        "size": "larger",
    }

    accepted = await propose("move_regions", regions=["ink-1"], size="fill")
    assert accepted.size == "fill"
    assert accepted.anchor.to_wire() == {}
    assert accepted.placement == "auto"


async def test_move_regions_allows_erased_user_region_but_rejects_erased_pending_region():
    canvas = {
        "regions": [
            region("ink-1", image=0, x=20),
            {**region("ai-1", image=0, x=400), "author": "ai"},
            {**region("ai-2", image=0, x=550), "author": "ai"},
            {**region("p-1", image=0, x=700), "pending": True},
        ]
    }
    context = context_of(canvas=canvas)
    await TOOLS.execute(ToolCall("1", "erase", json.dumps({"regions": ["ink-1"]})), context)
    await TOOLS.execute(ToolCall("2", "erase", json.dumps({"regions": ["p-1"]})), context)

    moved = await TOOLS.execute(
        ToolCall(
            "3",
            "move_regions",
            json.dumps({"regions": ["ai-1"], "to_region": "ink-1", "side": "inside"}),
        ),
        context,
    )
    assert moved.proposal.anchor.region_id == "ink-1"

    with pytest.raises(ToolInputError, match="erased or replaced 'p-1'"):
        await TOOLS.execute(
            ToolCall(
                "4",
                "move_regions",
                json.dumps({"regions": ["ai-2"], "to_region": "p-1", "side": "inside"}),
            ),
            context,
        )


def test_schemas_are_self_contained_and_keep_the_title_field():
    schemas = {spec.name: spec.input_schema for spec in TOOLS.specs}

    assert "$ref" not in json.dumps(schemas)
    assert schemas["write_on_canvas"]["required"] == ["markdown"]
    assert "description" in schemas["write_on_canvas"]["properties"]["title"]
    assert "from" in schemas["draw_graph"]["properties"]["edges"]["items"]["properties"]


def test_clean_markdown_puts_multiline_display_math_delimiters_on_own_lines():
    pmatrix = "$$\n\\begin{pmatrix}\na & b \\\\ c & d\n\\end{pmatrix}\n$$"
    assert clean_markdown("$$\\begin{pmatrix}\na & b \\\\ c & d\n\\end{pmatrix}$$") == pmatrix

    bracket = "\\[\\begin{aligned}\nr &= 5 \\\\ x &= 1\n\\end{aligned}\\]"
    assert clean_markdown(bracket) == "$$\n\\begin{aligned}\nr &= 5 \\\\ x &= 1\n\\end{aligned}\n$$"

    punct = "$$\\begin{aligned}\na &= b\n\\end{aligned}$$."
    assert clean_markdown(punct) == "$$\n\\begin{aligned}\na &= b\n\\end{aligned}.\n$$"

    listed = "- $$\\begin{aligned}\n  a &= b\n  \\end{aligned}$$"
    assert clean_markdown(listed) == "- $$\n  \\begin{aligned}\n  a &= b\n  \\end{aligned}\n  $$"

    unchanged = (
        "$$x^2$$\n\n"
        "inline $$x$$\n\n"
        "escaped \\$$\\begin{aligned}\nfoo\n\\end{aligned}$$\n\n"
        "```\n$$\\begin{aligned}\nx\n\\end{aligned}$$\n```\n\n"
        "~~~\n$$\\begin{aligned}\ny\n\\end{aligned}$$\n~~~\n\n"
        "    $$\\begin{aligned}\n    z\n    \\end{aligned}$$\n\n"
        "> $$\\begin{aligned}\n> q\n> \\end{aligned}$$\n\n"
        "| col |\n| $$\\begin{aligned} |"
    )
    cleaned = clean_markdown(unchanged)
    assert "```\n$$\\begin{aligned}\nx\n\\end{aligned}$$\n```" in cleaned
    assert "~~~\n$$\\begin{aligned}\ny\n\\end{aligned}$$\n~~~" in cleaned
    assert "    $$\\begin{aligned}\n    z\n    \\end{aligned}$$" in cleaned
    assert "> $$\\begin{aligned}\n> q\n> \\end{aligned}$$" in cleaned
    assert "| $$\\begin{aligned} |" in cleaned
    assert "$$x^2$$" in cleaned
    assert "inline $$x$$" in cleaned
    assert "\\$$\\begin{aligned}" in cleaned


def test_clean_markdown_restores_lost_newline_latex_commands_without_breaking_multiline():
    assert clean_markdown("$\nabla x$") == r"$\nabla x$"
    assert clean_markdown("$\neq 0$") == r"$\neq 0$"
    assert clean_markdown("$\neg p$") == r"$\neg p$"
    assert clean_markdown("$\notin S$") == r"$\notin S$"
    assert clean_markdown("$\not x$") == r"$\not x$"
    assert clean_markdown("$$\n\\begin{aligned}\nx &= 1 \\\\\nu &= 2\n\\end{aligned}\n$$") == (
        "$$\n\\begin{aligned}\nx &= 1 \\\\\nu &= 2\n\\end{aligned}\n$$"
    )
    assert clean_markdown("$x + y\nnext$") == "$x + y\nnext$"
    assert clean_markdown("$x = 1\nu = 2$") == "$x = 1\nu = 2$"
    assert clean_markdown("```python\n\treturn 1\n```") == "```python\n\treturn 1\n```"


async def test_move_regions_supports_numeric_scale_and_section_expansion():
    scaled = await propose("move_regions", regions=["ink-1"], scale=3)
    assert scaled.scale == 3.0
    assert scaled.anchor.to_wire() == {}
    assert scaled.placement == "auto"

    with pytest.raises(ToolInputError, match="scale"):
        await propose("move_regions", regions=["ink-1"], scale=10)

    section_move = await propose(
        "move_regions",
        divided_canvas(),
        regions=["section-1"],
        size="smaller",
    )
    assert section_move.region_ids == ["ink-1", "ink-2"]


async def test_replace_and_plot_strip_titles_in_handwriting_and_plot_honors_style():
    replaced = await propose(
        "replace_regions",
        regions=["ink-1"],
        style="handwriting",
        title="Heading",
        markdown="x = 1",
    )
    assert replaced.title is None

    plotted = await propose(
        "plot_function",
        region="ink-1",
        style="handwriting",
        title="Parabola",
        functions=[{"expression": "x**2"}],
        x_min=-2,
        x_max=2,
    )
    assert plotted.style == "handwriting"
    assert plotted.title is None


async def test_erase_rejects_already_replaced_region():
    ctx = context_of()
    await propose("replace_regions", context=ctx, regions=["ink-1"], markdown="x = 1")
    with pytest.raises(ToolInputError, match="already erased or replaced"):
        await propose("erase", context=ctx, regions=["ink-1"])


async def test_draw_sketch_emits_grid_and_shapes_with_camel_case_wire():
    call = ToolCall(
        "1",
        "draw_sketch",
        json.dumps(
            {
                "items": [
                    {
                        "kind": "grid",
                        "rows": 3,
                        "cols": 3,
                        "outer_border": False,
                        "cells": [{"row": 1, "col": 1, "text": "X", "color": "blue"}],
                    }
                ],
                "done": True,
            }
        ),
    )
    outcome = await TOOLS.execute(call, context_of(canvas={"regions": []}))
    assert outcome.label == "Drew a 3x3 grid"
    assert outcome.completes_request is True
    assert outcome.proposal is not None
    assert outcome.proposal.to_wire() == {
        "id": outcome.proposal.id,
        "kind": "sketch",
        "style": "typed",
        "anchor": {},
        "placement": "auto",
        "sketch": {
            "width": 100.0,
            "height": 100.0,
            "items": [
                {
                    "kind": "grid",
                    "rows": 3,
                    "cols": 3,
                    "outerBorder": False,
                    "cells": [{"row": 1, "col": 1, "text": "X", "color": "blue"}],
                }
            ],
        },
    }

    shapes_call = ToolCall(
        "2",
        "draw_sketch",
        json.dumps(
            {
                "width": 200,
                "height": 150,
                "box": OUTSIDE,
                "title": "Venn",
                "items": [
                    {"kind": "line", "x1": 0, "y1": 0, "x2": 100, "y2": 100},
                    {"kind": "arrow", "x1": 10, "y1": 20, "x2": 80, "y2": 20, "label": "f"},
                    {"kind": "rect", "x": 5, "y": 5, "width": 40, "height": 30, "label": "A"},
                    {"kind": "circle", "cx": 60, "cy": 60, "rx": 25, "ry": 20, "label": "B"},
                    {"kind": "polygon", "points": [[0, 0], [50, 0], [25, 40]], "closed": True},
                    {"kind": "text", "x": 100, "y": 100, "text": "Note"},
                ],
            }
        ),
    )
    shapes_outcome = await TOOLS.execute(shapes_call, context_of())
    assert shapes_outcome.label == "Drew a sketch"
    assert shapes_outcome.proposal is not None
    assert shapes_outcome.proposal.placement == "inside"
    assert shapes_outcome.proposal.anchor.region_id is None
    assert shapes_outcome.proposal.anchor.rect.model_dump() == OUTSIDE
    assert shapes_outcome.proposal.title == "Venn"
    assert len(shapes_outcome.proposal.sketch.items) == 6


@pytest.mark.parametrize(
    ("item", "match"),
    [
        (
            {"kind": "grid", "rows": 3, "cols": 3, "cells": [{"row": 3, "col": 0, "text": "X"}]},
            "outside 3x3 bounds",
        ),
        (
            {"kind": "grid", "rows": 3, "cols": 3, "cells": [{"row": 0, "col": 3, "text": "O"}]},
            "outside 3x3 bounds",
        ),
        (
            {"kind": "grid", "rows": 3, "cols": 3, "width": 0},
            "`width` must be positive",
        ),
        (
            {"kind": "grid", "rows": 3, "cols": 3, "height": -5},
            "`height` must be positive",
        ),
    ],
)
async def test_draw_sketch_rejects_invalid_grid_cells_and_dimensions(item, match):
    with pytest.raises(ToolInputError, match=match):
        await propose("draw_sketch", items=[item])


@pytest.mark.parametrize(
    ("markdown", "style"),
    [
        (" | | \n-+-+-\n | X |\n-+-+-\n | | O", "typed"),
        (" | | \n-----\n | | \n-----\n | | ", "handwriting"),
        ("```\n | | \n-+-+-\n | | \n```", "typed"),
        (" _ | _ | _ \n _ | X | _ \n   |   |   ", "typed"),
    ],
)
async def test_write_on_canvas_rejects_ascii_grids(markdown, style):
    with pytest.raises(ToolInputError, match="draw_sketch"):
        await propose("write_on_canvas", region="ink-1", markdown=markdown, style=style)


@pytest.mark.parametrize(
    ("markdown", "style"),
    [
        ("|   | A | B |\n|---|---|---|\n| A | 0 | 1 |\n| B | 1 | 0 |", "typed"),
        ("|   | A | B |\n|---|---|---|\n| A | 0 | 1 |\n| B | 1 | 0 |", "handwriting"),
        ("|   | X | O |\n|---|---|---|\n| Score | 3 | 2 |", "typed"),
        ("$|x|$", "typed"),
        ("|x| = 3\n|y| = 4", "handwriting"),
    ],
)
async def test_write_on_canvas_allows_math_tables_and_absolute_values(markdown, style):
    proposal = await propose("write_on_canvas", region="ink-1", markdown=markdown, style=style)
    assert proposal.kind == "write"


def test_clean_markdown_keeps_line_breaks_on_non_table_pipe_lines_but_not_gfm_tables():
    assert clean_markdown("|H|\n|O|", style="handwriting") == "|H|  \n|O|"
    assert clean_markdown("|x| = 2\n|y| = 3", style="handwriting") == "|x| = 2  \n|y| = 3"

    gfm = "| Name | Value |\n| :--- | ---: |\n| x | 1 |\n| y | 2 |"
    assert clean_markdown(gfm, style="handwriting") == gfm

    preceded = "Summary:\n| a | b |\n|---|---|\n| 1 | 2 |"
    assert clean_markdown(preceded, style="handwriting") == preceded


async def test_draw_sketch_rejects_out_of_bounds_coordinates_for_all_item_kinds():
    bad_items = [
        {"kind": "circle", "cx": 758, "cy": 824, "rx": 35, "ry": 35},
        {"kind": "text", "x": 180, "y": 50, "text": "O"},
        {"kind": "line", "x1": 0, "y1": 0, "x2": 150, "y2": 50},
        {"kind": "arrow", "x1": -5, "y1": 10, "x2": 50, "y2": 50},
        {"kind": "rect", "x": 80, "y": 10, "width": 40, "height": 20},
        {"kind": "arc", "cx": 120, "cy": 50, "r": 20, "startDeg": 0, "endDeg": 90},
        {"kind": "polygon", "points": [[10, 10], [150, 20], [20, 30]]},
        {"kind": "grid", "rows": 2, "cols": 2, "x": 80, "y": 80, "width": 50, "height": 50},
    ]
    for item in bad_items:
        with pytest.raises(ToolInputError, match="space='image'"):
            await propose("draw_sketch", width=100, height=100, items=[item])


async def test_draw_sketch_image_overlay_arc_and_stroke_styling():
    proposal = await propose(
        "draw_sketch",
        space="image",
        image=1,
        items=[
            {
                "kind": "line",
                "x1": 100,
                "y1": 100,
                "x2": 400,
                "y2": 400,
                "color": "red",
                "dashed": True,
                "strokeWidth": 3,
                "opacity": 0.8,
                "tool": "pen",
            },
            {
                "kind": "arc",
                "cx": 250,
                "cy": 250,
                "r": 40,
                "startDeg": 0,
                "endDeg": 90,
                "color": "blue",
                "tool": "highlighter",
            },
            {
                "kind": "text",
                "x": 1210,
                "y": 790,
                "text": "Edge ok",
                "fontSize": 18,
                "align": "center",
            },
        ],
    )
    wire = proposal.to_wire()
    assert wire["placement"] == "overlay"
    assert wire["sketch"]["coordinateSpace"] == "image"
    assert wire["sketch"]["image"] == 0
    assert wire["sketch"]["width"] == 1200.0
    assert wire["sketch"]["height"] == 800.0
    assert wire["sketch"]["items"][0]["dashed"] is True
    assert wire["sketch"]["items"][0]["strokeWidth"] == 3.0
    assert wire["sketch"]["items"][1]["kind"] == "arc"
    assert wire["sketch"]["items"][1]["startDeg"] == 0.0
    assert wire["sketch"]["items"][2]["fontSize"] == 18.0
    assert wire["sketch"]["items"][2]["align"] == "center"

    with pytest.raises(ToolInputError, match="Image 1"):
        await propose(
            "draw_sketch",
            space="image",
            image=1,
            items=[{"kind": "line", "x1": 0, "y1": 0, "x2": 1300, "y2": 100}],
        )


async def test_annotate_color_edge_from_and_frame_guards():
    marked = await propose("annotate", region="ink-1", style="check", color="green", note="Great")
    assert marked.to_wire()["color"] == "green"

    graph = await propose(
        "draw_graph",
        region="ink-1",
        nodes=[{"id": "a"}, {"id": "b"}],
        edges=[{"from_": "a", "to": "b"}],
        directed=True,
    )
    assert graph.graph.edges[0].from_ == "a"

    moved = await propose("move_regions", regions=["ink-1"], to_region="block-7", side="middle")
    assert moved.placement == "inside"

    framed_canvas = {
        "regions": [
            {
                "id": "frame-1",
                "kind": "frame",
                "rect": {"x": 50, "y": 50, "width": 400, "height": 300},
            },
            {
                "id": "ink-2",
                "kind": "ink",
                "rect": {"x": 100, "y": 100, "width": 120, "height": 80},
            },
        ]
    }
    with pytest.raises(ToolInputError, match="ink-2"):
        await propose("move_regions", framed_canvas, regions=["frame-1"], scale=2)
    with pytest.raises(ToolInputError, match="ink-2"):
        await propose("erase", framed_canvas, regions=["frame-1"])

    erased_frame = await propose("erase", framed_canvas, regions=["frame-1"], erase_frame=True)
    assert erased_frame.region_ids == ["frame-1"]

    annotated_canvas = {
        "regions": [
            {
                "id": "ann-1",
                "kind": "annotation",
                "rect": {"x": 80, "y": 80, "width": 40, "height": 40},
            }
        ]
    }
    with pytest.raises(ToolInputError, match="existing annotation"):
        await propose("annotate", annotated_canvas, region="ann-1", style="check", note="ok")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            r"\textcolor{red}{\text{Def: Eigenvalue } Av = \lambda v}",
            r"\textcolor{red}{Def: Eigenvalue $Av = \lambda v$}",
        ),
        (
            r"\textcolor{blue}{\text{Non-trivial } v \neq 0 \implies}",
            r"\textcolor{blue}{Non-trivial $v \neq 0 \implies$}",
        ),
        (
            r"\textcolor{red}{\text{det}(A - \lambda I) = 0}\underline{\quad}",
            r"\textcolor{red}{$\text{det}(A - \lambda I) = 0$}$\underline{\quad}$",
        ),
        (
            r"\textcolor{blue}{\text{Characteristic poly!}}",
            r"\textcolor{blue}{Characteristic poly!}",
        ),
        (
            r"\begin{pmatrix} 1 & 2 \ 0 & 3 \end{pmatrix}",
            r"$$\begin{pmatrix} 1 & 2 \\ 0 & 3 \end{pmatrix}$$",
        ),
        (r"\checkmark \text{All correct!}", r"$\checkmark \text{All correct!}$"),
        (r"\ker = \text{span}\{(1, 0, 1)\}", r"$\ker = \text{span}\{(1, 0, 1)\}$"),
        (r"\ker = \text{span}{(-1, 0, 0, 1)}", r"$\ker = \text{span}{(-1, 0, 0, 1)}$"),
        ("x_1 = -x_4", "$x_1 = -x_4$"),
        (
            r"Step 1: \frac{1}{2} + \frac{1}{3} = \frac{5}{6}",
            r"Step 1: $\frac{1}{2} + \frac{1}{3} = \frac{5}{6}$",
        ),
        (
            r"The eigenvalue is \lambda = 3 and v \neq 0.",
            r"The eigenvalue is $\lambda = 3$ and $v \neq 0$.",
        ),
    ],
)
def test_bare_latex_healer_handles_phase1_payloads(raw, expected):
    assert clean_markdown(raw) == expected


def test_fence_programs_requires_actual_code_syntax():
    prose = "Summary:\n  indented continuation"
    assert "```" not in clean_markdown(prose, style="handwriting")
    code = "def solve(x):\n    return x + 1"
    assert clean_markdown(code, style="handwriting").startswith("```\n")
    with_block = 'with open("file") as f:\n    x = f.read()'
    assert clean_markdown(with_block, style="handwriting").startswith("```\n")
    try_block = "try:\n    x = int(s)\nexcept ValueError:\n    x = 0"
    assert clean_markdown(try_block, style="handwriting").startswith("```\n")


def test_clean_markdown_handles_many_commas_and_cross_paragraph_display_math():
    raw_commas = r"\alpha " + "," * 2000
    assert clean_markdown(raw_commas).startswith("$\\alpha$")

    cross_para = "$$\n\\alpha\n\n\\beta\n$$\n\n`code`"
    assert clean_markdown(cross_para) == cross_para


def test_clean_markdown_preserves_list_quote_markers_and_urls_during_math_healing():
    assert clean_markdown(r"- x = \sqrt{2}") == r"- $x = \sqrt{2}$"
    assert clean_markdown(r"* \frac{1}{2}") == r"* $\frac{1}{2}$"
    assert clean_markdown(r"+ x = \sqrt{2}") == r"+ $x = \sqrt{2}$"
    assert clean_markdown(r"> x = \sqrt{2}") == r"> $x = \sqrt{2}$"
    assert clean_markdown(r"-x = \sqrt{2}") == r"$-x = \sqrt{2}$"

    url = "Visit https://example.com/x_1/y_2"
    assert clean_markdown(url) == url
    mixed = "See https://example.com/x_1/y_2 where x_1 = -x_4"
    assert clean_markdown(mixed) == "See https://example.com/x_1/y_2 where $x_1 = -x_4$"
    assert (
        clean_markdown(r"\alpha + \text{https://example.com}")
        == r"$\alpha + \text{https://example.com}$"
    )


def test_clean_markdown_preserves_tilde_and_longer_fences_and_control_space():
    tilde = "~~~latex\n\\frac{1}{2}\n~~~"
    assert clean_markdown(tilde) == tilde

    nested = "````markdown\n```\n\\frac{1}{2}\n```\n````"
    assert clean_markdown(nested) == nested

    matrix = r"$\begin{pmatrix}a\ b & c\\ d & e\end{pmatrix}$"
    assert clean_markdown(matrix) == matrix


def test_clean_markdown_handles_many_unmatched_parens_quickly():
    import time

    raw = r"\alpha " + "(" * 3000
    started = time.monotonic()
    clean_markdown(raw)
    assert time.monotonic() - started < 0.5


def test_clean_markdown_preserves_multibacktick_and_newline_inline_code_and_fenced_dollars():
    import time

    multi_bt = "``\\frac{1}{2} ` code``"
    assert clean_markdown(multi_bt) == multi_bt

    multiline_code = "`\\frac{1}{2}\nx`"
    assert clean_markdown(multiline_code) == multiline_code

    fenced_dollar = "```\n$price\n```\n\n$x"
    assert clean_markdown(fenced_dollar) == "```\n$price\n```\n\n$x$"

    many_textcolor = r"\textcolor{" * 1600
    started = time.monotonic()
    clean_markdown(many_textcolor)
    assert time.monotonic() - started < 0.5


async def test_draw_sketch_rejects_more_than_144_grid_cells():
    cells = [{"row": i // 12, "col": i % 12, "text": "x"} for i in range(144)]
    cells.append({"row": 0, "col": 0, "text": "dup"})
    call = ToolCall(
        "1",
        "draw_sketch",
        json.dumps(
            {
                "width": 1200,
                "height": 1200,
                "items": [{"kind": "grid", "rows": 12, "cols": 12, "cells": cells}],
            }
        ),
    )
    with pytest.raises(ToolInputError):
        await TOOLS.execute(call, context_of())


async def test_draw_sketch_blocks_redundant_grid_and_allows_marks_new_grid_or_replacement():
    board_canvas = {
        "regions": [
            {
                "id": "ai-1",
                "kind": "ai",
                "author": "ai",
                "rect": {"x": 100, "y": 100, "width": 300, "height": 300},
                "grid": {"rows": 3, "cols": 3},
            }
        ]
    }
    with pytest.raises(ToolInputError, match="already exists \\(ai-1\\)") as image_clash:
        await propose(
            "draw_sketch",
            board_canvas,
            space="image",
            image=1,
            items=[
                {
                    "kind": "grid",
                    "rows": 3,
                    "cols": 3,
                    "x": 120,
                    "y": 120,
                    "width": 260,
                    "height": 260,
                }
            ],
        )
    assert image_clash.value.retryable is True

    with pytest.raises(ToolInputError, match="already exists \\(ai-1\\)") as full_clash:
        await propose(
            "draw_sketch",
            board_canvas,
            space="image",
            image=1,
            items=[{"kind": "grid", "rows": 3, "cols": 3}],
        )
    assert full_clash.value.retryable is True

    with pytest.raises(ToolInputError, match="already exists \\(ai-1\\)") as local_clash:
        await propose(
            "draw_sketch",
            board_canvas,
            space="local",
            items=[{"kind": "grid", "rows": 3, "cols": 3}],
        )
    assert local_clash.value.retryable is True

    allowed_new = await propose(
        "draw_sketch",
        board_canvas,
        space="local",
        new_grid=True,
        items=[{"kind": "grid", "rows": 3, "cols": 3}],
    )
    assert allowed_new.kind == "sketch"

    circle = await propose(
        "draw_sketch",
        board_canvas,
        space="image",
        image=1,
        items=[{"kind": "circle", "cx": 250, "cy": 250, "rx": 33}],
    )
    assert circle.kind == "sketch"

    ctx = context_of(canvas=board_canvas)
    await propose("erase", context=ctx, regions=["ai-1"])
    replacement = await propose(
        "draw_sketch",
        context=ctx,
        space="local",
        items=[{"kind": "grid", "rows": 3, "cols": 3}],
    )
    assert replacement.kind == "sketch"
