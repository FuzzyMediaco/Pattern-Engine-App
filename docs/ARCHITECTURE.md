# Architecture and API

## Generation path

```text
Browser workspace
  -> POST /api/pattern (small JSON request)
  -> strict request and resource validation
  -> per-process concurrency gate
  -> isolated worker subprocess + temporary directory
  -> original parametric draft + instructions
  -> geometry checks + main-fabric layout
  -> PDF generation + rasterized tiled-PDF scale verification
  -> PDF response only after success
  -> temporary-directory cleanup
```

The frontend is plain HTML, CSS, and JavaScript served by FastAPI. The backend wraps the supplied Python drafting engine rather than treating the original static UI as a working server. Each generation has a unique temporary workspace and a deadline; one user's title cannot choose a filesystem path. Failed checks, invalid inputs, subprocess errors, and timeouts do not release a partial pattern as a successful PDF.

The worker runs the drafting/checking code in a separate process group so a timeout can terminate PDF generation and its rasterization subprocesses together. Temporary output and rasterization files are removed on completion or failure. Jobs are not persisted or queued across service restarts.

For tiled patterns, PDF verification rasterizes the output, checks its 4-inch square, reassembles the tiles, and checks each piece's overall width and height. It does not re-measure all curve points or seam paths from the PDF. Seam pairings are checked separately in the mathematical draft where assertions are encoded. Rectangle-only envelope pillows and gathered skirts without pockets have measured cutting lists and no tiled/check page; their rectangles are checked by the drafting/layout code.

## Endpoints

| Endpoint | Behavior |
| --- | --- |
| `GET /` | App shell |
| `GET /api/catalog` | Draft labels, fields, defaults, bounds, options, instruction levels and paper choices |
| `GET /api/health` | Runtime availability check |
| `POST /api/preview` | The same validated request to computed outlines, rectangle cutting list, draft instructions, geometry checks, and main-fabric estimate |
| `POST /api/pattern` | Validated JSON request to checked PDF download |

The catalog is the frontend's source of truth for supported inputs. Length defaults and bounds in the catalog are expressed in inches. The frontend converts display values when centimeters are selected. The API accepts measurements and dimensional options in the selected units; `fabric_width` is **always inches**. Ratios, enums, booleans, and instruction levels are never length-converted.

Example request:

```json
{
  "project": "tote",
  "name": "Everyday tote",
  "level": 3,
  "units": "in",
  "paper": "letter",
  "fabric_width": 44,
  "measurements": {},
  "options": {
    "width": 14,
    "height": 15,
    "depth": 4,
    "strap_len": 24
  }
}
```

A successful `/api/pattern` request returns `application/pdf` with a safe download filename. Error responses have a `detail` message. The frontend must not treat an HTTP error body as a PDF.

`POST /api/preview` accepts the same JSON shape and passes through the same request validation, concurrency gate, isolated worker, timeout, tile/fabric limits, and cleanup. Its JSON response includes `project`, `title`, `level`, `units: "in"`, `pieces` (cutline/seamline vertices, grain direction, cut count and notes), `rectangles` (cutting dimensions and counts), `instructions`, `measurements`, `finished`, `fabric`, `checks`, and `warnings`. Coordinates and dimensions are in inches even when the request used centimeters. Instruction text is stripped to plain text before being returned. Preview output is capped at 2 MiB.

A preview has `validation: "geometry-preview"`. It checks the draft and fabric layout, including outline intersections, but does **not** build or raster-check a PDF. Screen outlines are not to scale and omit technical markings such as notches, darts, and fold marks. They do not replace the complete annotated PDF or its print check. The preview endpoint does not require Poppler; successful PDF generation still does. Editing measurements or draft options must invalidate a previously shown preview so stale geometry is not mistaken for the current request.

| Status | Meaning |
| --- | --- |
| `403` | Browser origin is not permitted |
| `413` | Body exceeds the request-size limit |
| `415` | Request is not `application/json` |
| `422` | Request is invalid or cannot produce a checked draft |
| `429` | Worker capacity is occupied; `Retry-After: 3` provides a retry hint |
| `503` | Required generation dependency is unavailable |
| `504` | Generation exceeded its deadline |

Other unexpected failures are service errors, not successful pattern results. Do not retry resource-heavy generation in a tight loop.

## Trust boundaries

Inputs are allowlisted by draft and bounded before expensive work begins. Unknown keys, non-finite numbers, incorrect types, unsupported options, and unsafe titles are rejected. The server independently validates data imported into the frontend. A client-side constraint alone is not a security boundary.

The application accepts same-origin browser requests and can be configured with additional exact permitted origins. It does not enable a wildcard CORS policy. Origin checks do not authenticate callers or replace a reverse proxy's access controls and rate limits.

## Local project state

My Studio stores request data, design notes, and optional allowlisted `ui.color` metadata in browser local storage. Color is an illustration preference and is never sent as an engine request option. Exported JSON is a backup format, not executable code or a server session. Reference photos are previewed locally; they are not included in generation requests or saved as cloud files. Local storage is scoped to the browser profile and origin, so saved projects do not automatically synchronize across devices or accounts.

## Extending the drafts

A new garment is a new engine capability, not an extra label in the UI. It needs parametric geometry, seam relationships, construction instructions tied to computed measurements, validation bounds, fabric layout, and tests across supported measurements. Add a catalog entry only after those paths exist. Rerun the complete sweep after changing `drafts.py` and add cases for the new design.

If AI services are introduced later, keep interpretation and concept imagery separate from checked drafting. A structured AI response is not evidence that a sewing pattern is constructible, correctly scaled, or fitted to the wearer. Preserve the deterministic checks and explicitly track unvalidated features.
