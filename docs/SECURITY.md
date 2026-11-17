# Security and privacy

## Data flow

- Design measurements and selected options are sent to this application's server when a computed draft preview or PDF is requested. They are not sent to an AI provider.
- Saved Studio projects live in browser local storage. They may contain personal measurements and notes. Local storage is not encrypted by this app and is accessible to other users of the same browser profile.
- Reference photos are previewed and classified in the browser session. Silhouette scoring runs locally via `web/vision.js` with no network call. Photos are not submitted to the generation endpoint, an LLM, a cloud vision API, or stored in the project's server-side files.
- Generated PDF workspaces are temporary and deleted after the request finishes or fails. The application does not maintain a pattern database. Downloaded PDFs and exported JSON remain wherever the user saves them.
- The frontend does not require external CDNs, analytics scripts, advertising trackers, or third-party fonts.

Use a private browser profile on shared computers, delete saved projects when appropriate, and keep JSON exports and PDFs private if they contain personal measurements. Clearing site data removes local projects; export anything needed first.

## Implemented boundaries

The service validates an allowlisted request schema, finite numbers, measurement and option bounds, title content, and request size. Titles cannot select server output paths. Preview and PDF generation happen in isolated directories with a process deadline, output limits, tile-count preflight, and shared bounded concurrency. The returned PDF is only released after its required engine checks succeed. A JSON preview is labeled geometry-only and does not perform PDF raster/scale verification.

Static assets and browser input handling are part of the trust boundary: project names, imported notes, and chat text must be rendered as text, not executable HTML. Imported JSON is untrusted, even if it was originally exported by this app. The backend must still reject forged or out-of-range requests.

These controls reduce resource abuse and injection risk. They are not user authentication, tenant separation, or a denial-of-service guarantee.

## Operator responsibilities

Use HTTPS for hosted deployments. Put private instances behind authentication and set proxy-level rate limits. Keep the runtime, Python dependencies, OS, and Poppler patched. Apply CPU, memory, process, and temporary-storage limits. Keep one application worker unless the intended total concurrency has been explicitly budgeted.

Avoid logging request bodies, personal measurements, reference images, generated PDFs, or exported project JSON. No secrets are required for the current feature set. Future service keys belong in deployment secret storage, never the frontend or repository.

The example Docker setup uses a nonroot user and a read-only filesystem with temporary writable storage. It has not been built or deployed in the handoff environment; validate its health check and real PDF generation on the target host.

## Reporting a problem

For a reproducible issue, record the affected draft, app revision, paper size, units, anonymized input values, browser, and error message. Do not attach private photos, measurements, or PDF output to a public issue without the owner's consent. Source distribution should remain private pending licensing review.
