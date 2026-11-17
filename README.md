# Pattern Engine

AI-powered sewing pattern drafting studio built with React, Vite, Express, Gemini 4 Hydrogen, Gemini Live Audio Transcription, Google Search Grounding, Google Drive API, Firebase Auth & Firestore, and Progressive Web App support.

## Features

- **Multimodal Intake & Object Identification**: Snap a photo, upload an image, dictate hands-free via live audio transcription, or describe any sewable object in chat.
- **10-Question Adaptive Branching Quiz**: Accessible from the top-left studio icon or automatically offered after two rejected chat interpretations.
- **Parametric Pattern Drafting & Seam Verification**: Generates true-scale closed vector pieces with seam allowances, grainlines, notches, darts, and automated mating-seam arc-length parity checks.
- **Multi-Size & Single-Size Outputs**: Toggle between multi-size nested grading lines and single-size cut lines, then export true-scale SVGs, tiled US Letter / A4 PDFs (with calibration square and registration marks), A0 plotter PDFs, and full illustrated Tech Packs.
- **Google Drive & Firestore Integration**: Indexes existing research and reference patterns from your `Pattern Engine` Drive folder, saves patterns and QA comparison reports back to Drive with explicit confirmation, and syncs user patterns in Firestore.

## Local Development

```bash
npm install
npm run dev
```

Set `GEMINI_API_KEY` in your environment before starting the server.
