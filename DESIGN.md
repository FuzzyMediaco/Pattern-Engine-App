# Pattern Engine interface

Show the pattern, the assembly, or the current sewing operation at the largest comfortable size. Use the approved brand mark from `brand/pattern-engine` and the existing Outfit, Plus Jakarta Sans, and JetBrains Mono fonts. Reserve the monospace face for dimensions and technical data.

The light and dark themes in `src/index.css` use the existing `--mauve-*` roles for canvas, paper, text, selection, and status. `--studio-*` defines spacing, icon sizes, focus, surface radii, and motion. Use actual pattern geometry and the approximate assembly for working illustrations. Keep the PDF and SVG printable in either theme.

- Put icon commands in compact groups with a 44 px target. Use one Lucide icon per action, a programmatic name, and the same wording for the tooltip. Use text for project options, field labels, measurements, sewing steps, and messages that convey a consequence.
- Use a reserved edge for 3D controls and zoom. Keep the canvas scroll independent of the inspector. The phone opens settings, piece details, and export in sheets. Desktop keeps chat and the inspector independently collapsible. The mobile composer stays above the available viewport edge as the keyboard opens.
- Use `IconButton`, `StudioSheet`, and the approved `PatternMark` across working surfaces. Sheets return focus when dismissed and retain project inputs outside the sheet. Put errors next to the action that can resolve them.
- Use 140 ms feedback and 220 ms transitions. Drafting progress comes from the current operation. The octopus is drawn in three strokes through masks on the source art. It rests at the filled mark after the initial greeting and loops throughout a running operation. The assembly reveals the generated geometry when available. Reduced motion keeps the mark static and retains the status and controls.

## ATELIER II studio

- Share the light and dark gradient palette in `src/silk.css`. Keep the white studio field brightest at the task, with rose, violet and peach light around the edges. Dark mode uses the same tonal relationships against ink. Reserve the high-contrast action gradient for the next operation.
- Group controls with spacing, soft light and typographic weight. Omit decorative borders, grids and section rules. Keep keyboard focus, cut marks, seam lines, and material colours distinct from the interface. Print output is theme-independent.
- On larger screens, keep the project name, view switcher and editing controls in one row. Reflow the controls under 1,250 pixels. On phones use the conversation and fit sheets for detailed controls. Keep expand and restore available in every view without obscuring the project.
