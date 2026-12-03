# Pattern Engine interface

Show the pattern, the assembly, or the current sewing operation at the largest comfortable size. Use the approved brand mark from `brand/pattern-engine` and the existing Outfit, Plus Jakarta Sans, and JetBrains Mono fonts. Reserve the monospace face for dimensions and technical data.

The light and dark themes in `src/index.css` use the existing `--mauve-*` roles for canvas, paper, text, selection, and status. `--studio-*` defines spacing, icon sizes, focus, surface radii, and motion. Use actual pattern geometry and the approximate assembly for working illustrations. Keep the PDF and SVG printable in either theme.

- Put icon commands in compact groups with a 44 px target. Use one Lucide icon per action, a programmatic name, and the same wording for the tooltip. Use text for project options, field labels, measurements, sewing steps, and messages that convey a consequence.
- Use a reserved edge for 3D controls and zoom. Keep the canvas scroll independent of the inspector. The phone opens settings, piece details, and export in sheets. Desktop keeps chat and the inspector independently collapsible. The mobile composer stays above the available viewport edge as the keyboard opens.
- Use `IconButton`, `StudioSheet`, and the approved `PatternMark` across working surfaces. Sheets return focus when dismissed and retain project inputs outside the sheet. Put errors next to the action that can resolve them.
- Use 140 ms feedback and 220 ms transitions. Drafting progress comes from the current operation. The logo gathers inward while that operation runs. The assembly reveals the generated geometry when available. Reduced motion keeps the mark static and retains the status and controls.
