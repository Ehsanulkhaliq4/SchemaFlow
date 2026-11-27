# ADR-0001: Diagram rendering library

- Status: Accepted (amended 2026-11-27 after Phase 2 implementation)
- Date: 2026-11-27
- Deciders: Architecture review

## Context

The ER canvas needs draggable table nodes with per-column connection ports, solid
(database FK) and dotted (application join) edges with cardinality labels, zoom/pan,
minimap, selection, snap lines, undo/redo, auto layout, and SVG/PNG/PDF export. The
frontend is Angular 22; React Flow has no official Angular port.

## Decision

Use **AntV X6 3.x** with `@antv/x6-angular-shape` 3.x for Angular-rendered table nodes
and `@antv/layout` 2.x for dagre auto layout.

Original decision included `@antv/x6-plugin-*` for history/selection/snapline/minimap/
scroller/clipboard/keyboard. During Phase 2 this was amended (see Amendment below).

## Consequences

- MIT licensed; no per-developer commercial license required.
- TypeScript-native model maps cleanly onto Angular signal stores; no React island.
- X6 renders the canvas as a view of canonical store state; undo/redo is implemented as
  domain commands in the store rather than with X6's history plugin, so schema semantics
  and node positions share a single timeline.
- PDF export requires `svg2pdf.js` + `jspdf` (Phase 10).
- Alternatives reconsidered: JointJS+ (commercial, excellent ER demos) and GoJS
  (commercial, mature but proprietary model). Switch only if commercial support is
  required.

## Amendment (2026-11-27) — X6 3 plugin incompatibility

Phase 2 verified that `@antv/x6-plugin-*` `3.0.0` packages publish CSS only (no JavaScript),
and the complete `2.x` packages declare a hard `@antv/x6@^2.x` peer and fail to import
against X6 3 (`ModifierKey`, `Platform`, `Angle` are no longer exported). The plugin
dependencies were removed; equivalent behaviour is implemented with X6 3 core APIs and the
canonical NgRx signal store:

- selection → X6 `node:click` / `edge:click` / `blank:click` → `DiagramStore.select()`
- snap lines → 10px snapping in `node:moved` + X6 dot grid
- pan / zoom → `(wheel)` handler → `graph.translateBy()` / `graph.zoom()`
- keyboard → `@HostListener('document:keydown')` → undo / redo / delete commands
- history → `DiagramStore` command bus (deliberately not X6 history)
- minimap → deferred until an X6-3-compatible package is published

This keeps X6 3.1 and `@antv/x6-angular-shape` 3.0 working with zero peer-dependency
overrides. See [`phase-2.md`](phase-2.md) for details.
