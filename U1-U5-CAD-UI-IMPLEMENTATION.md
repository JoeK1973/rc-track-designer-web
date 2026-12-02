# U1–U5 CAD-Style Editor UI

This build applies the approved CAD-inspired editor mock-up to the RC Track Designer.

## U1 — Duplicate button styling
- Duplicate uses the same visual button family as the other editing tools.
- Neutral action styling; destructive styling remains reserved for Delete.

## U2 — Collapsed picking list
- Picking list is collapsed by default.
- The existing picking-list calculation and connector detection are unchanged.
- The panel is styled as a compact CAD information panel.

## U3 — Stable validation area
- Validation is now a compact summary bar with separate counts for disconnected ends, overlaps, boundary issues and inventory issues.
- A fixed-height Messages panel is reserved beneath the canvas so validation changes do not make the editor jump vertically.
- Clicking the disconnected-end summary or message still selects the next disconnected issue.

## U4 — Locked-piece visualisation
- Locked pieces are visually subdued rather than looking like ordinary editable pieces.
- The lock indicator is clearer and remains visible.
- Existing locking behaviour is unchanged.

## U5 — Responsive editor layout
- Desktop layout: track-piece library / canvas / selected-piece inspector.
- Tablet layout: library / canvas with inspector below.
- Mobile layout: stacked library / canvas / inspector.
- Editing controls wrap into grouped CAD-style tool palettes.

## Functional behaviour intentionally preserved
- Snapping and manual 45° rotation.
- Collision detection.
- Boundary validation.
- Disconnected-end validation.
- Track-set inventory validation.
- Multi-selection, duplication, movement and rotation.
- Locking.
- Keyboard shortcuts.
- Measurement tool.
- Picking list and connector detection.
- Save/load, public/private tracks and PDF export.

## Validation note
The working container does not contain installed npm dependencies and the environment could not complete `npm install` before timeout, so a full `npm run build` could not be executed here. TypeScript's parser/typechecker was run against the project; its output was limited to the expected missing dependency/type-environment errors, with no syntax error reported for `components/TrackDesigner.tsx`.
