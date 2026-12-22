---
name: impeccable-operate
description: Design guidance for product and app UI where the user is inside a task (tools, dashboards, editors, settings, tablet apps). Use when building or reviewing app chrome, panels, tabs, sidebars, toolbars, forms, empty and loading states, or when UI looks over-decorated, generic, or inconsistent. Not for marketing pages.
---
<!--
Attribution: "Operate mode" and "Craft floor" references from "impeccable" by Paul Bakaus.
License: Apache-2.0 (see LICENSE in this folder). Source: https://github.com/pbakaus/impeccable
(.agent/skills/impeccable/reference/operate.md and craft-floor.md, commit e5dff61ece40, fetched 2026-12-22).
Modified for InnKI (Apache-2.0 section 4b): two references to the upstream `impeccable` CLI (screenshot and font-fetch commands) were replaced
with plain-language equivalents in craft-floor.md. The upstream SKILL.md, CLI, scripts, hooks and `npx impeccable` calls were NOT imported.
Vetted: markdown only; no scripts, no network or install instructions.
-->

# Operate-mode UI (apps, tools, authenticated surfaces)

InnKI is a study tool: the user is doing a task, so design serves the task. Familiar patterns win over novelty, and the tool should disappear into the work.

1. Read [operate.md](operate.md) before shaping any app screen. It covers the "product slop test", typography, restrained color, component states, motion and what to refuse.
2. Read [craft-floor.md](craft-floor.md) immediately before any UI edit, then verify against its checklist (contrast, spacing, type, states, copy) in a rendered view.
3. Where this skill and the `frontend-design` skill disagree on boldness, this skill wins for in-app screens; `frontend-design` still applies to any landing or marketing page.
4. The brief wins: if the user pins a look (for example Notion or Linear style, calm and dense), follow it exactly.
