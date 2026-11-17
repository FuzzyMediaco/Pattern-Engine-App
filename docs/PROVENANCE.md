# Source provenance and recovery

## Pattern Engine

The owner supplied `/workspace/shared/pattern_source/pattern-engine.zip` and an extracted source tree. The exact archive is preserved at `archive/pattern-engine-original.zip`. ZIP integrity passed; all 41 archived files matched the supplied extraction. Its SHA-256 is:

```text
a606203f80df172760f533dccdde3cd114b590a798d642e15af0d27e53937591
```

The original bundle contains seven Python parametric drafts, 1–10 instruction levels, tiled PDF printing, cutting-layout planning, measurement guidance, a static form UI, packaged sewing skills, and sample PDFs. The original UI's “Send to Claude” integration depended on its original host environment and did not provide an independent web backend.

The combined application uses the engine as working source and adds a web server and a newly implemented interface. The unchanged ZIP preserves the originals separately from the current working implementation. Any fixes to working engine code must be documented and tested without modifying the archived ZIP.

### Working-engine change in this build

The working `engine/scripts/patternkit.py` limits the repeated title in tiled-page headers to the available text width. Long titles (up to the API's 80-character limit) are shortened there with an ellipsis so they do not overlap tile labels or page metadata. The full title remains in the instruction booklet. This is a display-only change: draft geometry, seam calculations, scale, and tile positions are unchanged. The original ZIP is untouched.

## Miette

Product context initially came from the recovered specification in `archive/MIETTE_RECOVERED_SPEC.md`. The source conversation is <https://chatgpt.com/c/6ad2d2b0-6508-83e8-a0cc-64463708b77a>. This link is provenance, not a public source-code download.

The owner subsequently supplied the actual `Miette_Mobile_Preview.html` through a new authorized Library attachment. The verified original is now preserved unchanged at `archive/Miette_Mobile_Preview.html`:

```text
Size: 96885 bytes
SHA-256: e18744188553d3c8501645d43c8e0c0c94fb5752070ca7920fab6a3069868829
```

The original was generated October 18, 2026; this attached copy was verified on November 16, 2026. The previously blocked Library item was not accessed and its restriction was not bypassed. The earlier recovered specification is retained as historical evidence, including its then-current missing-file statements. Those availability statements are superseded by this receipt record, not silently rewritten.

The original HTML was inspected directly. It implements local image preview, a four-step garment/vibe/color/experience quiz with three scripted concepts, visual garment tiles, keyword-based chat, five instruction-style levels, sample measurement notes, illustrative pieces and print choices, and concepts stored only in the live tab's JavaScript state. It explicitly disclaims connected AI and usable cutting patterns. Its UI is interactive; its sample outputs are not measured drafts or real exports.

The combined app uses the Pattern Engine name per the current owner direction. It retains the soft glass studio direction while connecting supported choices to seven actual parametric drafts. It is a new integration, not a byte-identical copy of Miette. The original-to-combined behavior and known limits are documented in [MIETTE-COMPARISON.md](MIETTE-COMPARISON.md). Exact visual parity should be assessed against the archived original and recorded browser QA, rather than inferred merely from the presence of the source file.

## Continuing comparison and integration

1. Keep the archived original unchanged and verify its SHA-256 when repackaging.
2. Compare desired layout, palette, typography, navigation, motion, and state transitions with the original HTML. Record intentional differences and remaining gaps.
3. Port interface behavior into `web/` while preserving the real backend contract, supported-draft boundaries, safe text rendering, and local-photo privacy.
4. Treat original sample diagrams, simulated loading, print-format mockups, and scripted replies as prototype behavior. Do not represent them as new drafting capabilities.
5. Rerun browser, accessibility/responsive, and generation checks after UI changes. Computational pattern validation remains independent of visual fidelity.
6. Update the comparison and QA evidence only for changes actually implemented and inspected or tested.

## Licensing

No open-source license was established by the supplied materials. This project adds no license assertion for those originals. The owner should confirm rights before public distribution. Dependency licenses remain with their respective packages; installing or packaging them does not alter their terms.

## Delivery status

The build is prepared as source and a downloadable ZIP. Run `python scripts/package.py` from the repository root to reproduce `../Pattern-Engine-Miette-source.zip`. The ZIP contains a top-level `Pattern-Engine/` folder and `SOURCE-MANIFEST.json` with the SHA-256 of each packaged source file. It includes the unchanged Pattern Engine archive with its original Pattern Studio UI and three sewing skills, plus the byte-identical Miette HTML. See [deployment](DEPLOYMENT.md#source-bundle) for packaging details. No live deployment was requested or performed. The private GitHub repository `FuzzyMediaco/Pattern-Engine` now exists and its initial remote content was verified. The initial authentication/repository-creation blocker is resolved. See `qa/DELIVERY-STATUS.md` for delivery contents and evidence. The final verified remote commit and Library file identifier are recorded in the delivery reply; they are not embedded in files whose own hashes would then change.
