---
name: ui-ux-pro-max-rules
description: UI/UX rule checklist for web and tablet interfaces, ordered by priority (accessibility, touch, performance, style, layout, typography and color, animation, forms, navigation, charts). Use when designing, building, reviewing or fixing any interface, including components, layout, interaction, responsive behavior, accessibility and dark mode.
---
<!--
Attribution: rules distilled from "ui-ux-pro-max" by Next Level Builder.
License: MIT, Copyright (c) 2024 Next Level Builder (see LICENSE in this folder).
Source: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (.claude/skills/ui-ux-pro-max/SKILL.md and references/, commit 9e49c6c9fe95, fetched 2026-12-22).
Adapted for InnKI: ONLY the markdown rule files are included (quick-reference.md, pro-rules.md). The upstream skill drives a local Python
search script over CSV data (scripts/search.py); scripts and data were deliberately NOT imported, and this SKILL.md is a shortened rewrite
that points at the rules instead. Vetted: markdown only; no scripts, no network or install instructions.
-->

# UI/UX rules (priority ordered)

Work through the categories in order and spend your attention on the top ones first. Full rule text for every category is in
[quick-reference.md](quick-reference.md): read it on demand, not every time. Read [pro-rules.md](pro-rules.md) and run its
pre-delivery checklist before declaring UI work done (it is written for native and mobile app UI, which maps well onto a tablet-first PWA).

| Priority | Category | Impact | Key checks (must have) | Anti-patterns (avoid) |
|----------|----------|--------|------------------------|------------------------|
| 1 | Accessibility | CRITICAL | Contrast 4.5:1, alt text, keyboard nav, aria-labels | Removing focus rings, icon-only buttons without labels |
| 2 | Touch and interaction | CRITICAL | Min target 44x44px, 8px+ spacing, loading feedback | Hover-only interactions, instant 0ms state changes |
| 3 | Performance | HIGH | WebP/AVIF, lazy loading, reserved space (CLS < 0.1) | Layout thrashing, layout shift |
| 4 | Style selection | HIGH | Match product type, consistency, SVG icons (no emoji) | Mixing flat and skeuomorphic randomly, emoji as icons |
| 5 | Layout and responsive | HIGH | Mobile-first breakpoints, viewport meta, no horizontal scroll | Horizontal scroll, fixed px container widths, disabled zoom |
| 6 | Typography and color | MEDIUM | Base 16px, line-height 1.5, semantic color tokens | Body text under 12px, gray on gray, raw hex in components |
| 7 | Animation | MEDIUM | Context-aware timing, motion conveys meaning, spatial continuity | One duration for every transition, animating width/height, no reduced-motion |
| 8 | Forms and feedback | MEDIUM | Visible labels, error near field, helper text, progressive disclosure | Placeholder-only label, errors only at top |
| 9 | Navigation patterns | HIGH | Predictable back, deep linking, bottom nav of 5 or fewer | Overloaded nav, broken back behavior, no deep links |
| 10 | Charts and data | LOW | Legends, tooltips, accessible colors | Relying on color alone to convey meaning |

## Quick fixes

| Problem | Where to look |
|---------|---------------|
| Dark mode contrast issues | quick-reference.md section 6: `color-dark-mode`, `color-accessible-pairs` |
| Animations feel unnatural | section 7: `spring-physics`, `easing`, `exit-faster-than-enter` |
| Form UX is poor | section 8: `inline-validation`, `error-clarity`, `focus-management` |
| Navigation feels confusing | section 9: `nav-hierarchy`, `bottom-nav-limit`, `back-behavior` |
| Layout breaks on small screens | section 5: `mobile-first`, `breakpoint-consistency` |
| Performance or jank | section 3: `virtualize-lists`, `main-thread-budget`, `debounce-throttle` |
