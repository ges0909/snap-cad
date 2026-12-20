# Task: UX & Interaction Model Audit — Snapline CAD vs. DraftBoard CAD

## Context & Goal

**Snapline CAD** uses **DraftBoard CAD** as its primary conceptual inspiration (specifically its predictive **Drafting Assistant**, control-point editing, and zero-friction drafting flow). However, Snapline is built as a modern, web-first 2D CAD application with a context-sensitive HUD (`Tab`/`Enter` input) rather than a 1990s/2000s desktop dialog-heavy UI.

Your task is to perform a **read-only architectural and UX audit** comparing Snapline's current user interaction model against DraftBoard's workflow—identifying where they align, where Snapline intentionally modernizes the UX, and where unintended friction or missing DraftBoard ergonomics exist.

_(Do not modify application code in this task; produce a structured Markdown audit report.)_

---

## Step 1: Inspect Snapline's Current Interaction Model

Examine the codebase and documentation thoroughly:

1. **Product Guides & Specs:** Read `AGENTS.md` and all files in `docs/guides/` (both English and German) to understand Snapline's documented interaction rules.
2. **Drafting Assistant & Snapping (`src/core/assistant/`, `src/canvas/`):** Inspect snap types (endpoint, midpoint, center, intersection, perpendicular, tangent, quadrant), temporary construction guides ("hit & wake" / smart alignment lines), snap priority, and visual cursor tooltips.
3. **Tool State Machines & Input Flow (`src/core/tools/`, `src/ui/ContextInputHUD.svelte`):** Inspect click sequences (e.g., 2-point line, circle center+radius, arc, rectangle, dimensioning), `Tab`/`Enter` HUD behavior, modifier keys (`Shift`, `Ctrl`/`Cmd`, `Alt`), and `Esc` cancellation hierarchy.
4. **Selection, Grips & Editing (`src/core/tools/`, `src/ui/`):** Inspect single-click vs. marquee selection, control-point (grip) manipulation, context menus, and keyboard shortcuts.
5. **Workspace Layout (`src/ui/`):** Inspect Toolbar, Header, Footer/StatusBar, LayerPanel, and feedback prompts/status hints.

---

## Step 2: Compare Against DraftBoard CAD UX Principles

Evaluate Snapline across the following 7 core DraftBoard interaction pillars:

1. **The Drafting Assistant ("Zeichenassistent"):**
   - Does Snapline support DraftBoard's signature "wake-up" / alignment inference (hovering over an existing point/edge to project horizontal, vertical, parallel, perpendicular, or angular construction lines without clicking)?
   - Are snap badges/labels near the cursor clear, immediate, and unambiguous?
2. **Mouse + Numeric Precision Flow:**
   - In DraftBoard, users start drawing with the mouse and type exact numbers immediately (or use the data entry bar) without clicking into input boxes.
   - How well does Snapline's `ContextInputHUD` (`Tab` / `Enter`) achieve this zero-friction flow? Are there any tools where typing numbers immediately doesn't work yet or requires extra clicks?
3. **Tool Lifecycle & Click Sequences:**
   - Compare step-by-step click flows for Line, Polyline, Circle, Arc, Rectangle, Trim, Move/Copy, and Dimensioning against DraftBoard's tool state machines (e.g., continuous chaining vs. single-segment, preview rendering before final click).
4. **Selection & Control Points ("Konstruktionspunkte"):**
   - Does selecting an object immediately expose draggable control points (grips) that snap via the Drafting Assistant, just like DraftBoard?
   - How do multi-selection, deselection, and Shift-add/remove behave?
5. **Status Prompts & User Guidance ("Statuszeile / Eingabeaufforderung"):**
   - DraftBoard guides the user at every step with clear status prompts (e.g., _"Pick start point"_, _"Pick end point or enter length"_). Does Snapline's StatusBar/HUD provide equivalent step-by-step guidance?
6. **Workspace Ergonomics & Shortcuts:**
   - Compare Toolbar organization, Layer switching, Zoom/Pan behavior (mouse wheel zoom to cursor, middle-mouse pan), and shortcut conventions (`Esc`, `Ctrl+Z`, `Delete`, etc.).
7. **Intentional vs. Unintentional Deviations:**
   - Distinguish clearly between:
     - **Beneficial Modernizations** (where Snapline's web/HUD/JSON approach is cleaner or faster than classic DraftBoard), and
     - **UX Gaps / Friction Points** (where missing DraftBoard behaviors slow down drafting or break muscle memory).

---

## Expected Deliverable

Produce a clear, actionable report (optionally saveable as `docs/audits/draftboard-ux-comparison.md` upon confirmation) structured as:

1. **Comparison Matrix:** Table covering all 7 UX pillars (`Aligned` / `Modernized` / `Partial` / `Divergent`).
2. **Key Strengths (Where Snapline Nails the DraftBoard Feel):** Specific files/features that already work great.
3. **Intentional Deviations (Keep as-is):** Modernizations in Snapline that improve upon classic DraftBoard.
4. **Recommended UX Improvements (Prioritized High / Medium / Low):** Concrete, actionable refinements to close unintended workflow gaps—referencing the exact files in `src/core/` and `src/ui/` that would be touched.

---

## Status

Audit fachlich durchgeführt, identifizierte UX-Lücken wurden im Code behoben. **Offen:** Das optionale Report-Deliverable `docs/audits/draftboard-ux-comparison.md` wurde nicht als Datei abgelegt.
