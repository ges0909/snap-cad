# Task: UI Icons Architecture & Guidelines

## Overview

All UI icons in Snapline CAD are rendered via a single, centralized Svelte 5 component (`Icon.svelte`) using inline SVGs.

### Key Design Properties

- **Unified Canvas & Stroke Style:** All icons share a `24x24` `viewBox`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.8"`, `stroke-linecap="round"`, and `stroke-linejoin="round"`.
- **Theme-Ready by Default:** Because `stroke="currentColor"` is set on the root `<svg>` element, every icon automatically inherits the active CSS `color` from its parent button or container—requiring zero icon changes across Light, Dark, Monokai, or custom themes.
- **Zero-Latency & Offline-Safe:** Inline SVGs are compiled directly into the JS bundle without extra HTTP requests, making them ideal for both offline PWA usage and VS Code Webviews.

## Architectural Decision: Single Component vs. Separate `.svg` Files

We intentionally keep all icons in a **single centralized file** rather than splitting them into individual `.svg` files:

| Aspect                    | Single `Icon.svelte` (Current)                                                                        | Separate `.svg` Files                                                         |
| :------------------------ | :---------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| **Global Styling**        | Stroke width, caps, and `currentColor` are controlled in one place.                                   | `<svg>` wrapper attributes are duplicated across every file.                  |
| **AI / Agent Ergonomics** | Coding agents can inspect all existing icons in a single read and match the visual style immediately. | Requires listing directories and reading multiple files to infer conventions. |
| **Codebase Noise**        | ~70 lines total for 20+ icons; full TypeScript union (`IconName`) enforced at compile time.           | Clutters the file tree with dozens of 3-line files.                           |

### Scaling Rule

- **< 40 icons:** Keep everything inline inside `Icon.svelte`.
- **40+ icons:** Extract only the inner SVG path strings into a single `icons.ts` map (`Record<IconName, string>`) while keeping the shared `<svg>` wrapper inside `Icon.svelte`.
- **Adding New Icons:** When adding a new tool or UI action (e.g., a `palette` icon for the theme switcher), extend `IconName` and add a matching `{:else if}` branch using the exact same `24x24` grid and `1.8` stroke weight.

---

## Status

Richtlinie aktiv: Icons bleiben zentral in `ToolIcon.svelte` (34 Icons < 40). Eine Auslagerung in `icons.ts` ist erst ab 40 Icons vorgesehen. Keine offene Aktion.
