import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import {
  comparePatternWithDriveReference,
  draftUniversalPattern,
  extractGeminiErrorInfo,
  generateFinishedObjectPreviewImage,
  identifySewableObject,
  nextAdaptiveQuizStep,
  processIntakeTurn,
} from './src/server/agents.ts';
import {
  discoverPatternEngineWorkspace,
  readDriveFileTextPreview,
  saveFileToPatternEngineFolder,
} from './src/server/driveService.ts';
import { getGeminiClient } from './src/server/geminiClient.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function sendAgentError(res: express.Response, error: unknown, fallbackMessage: string) {
  const info = extractGeminiErrorInfo(error);
  res.status(info.statusCode).json({
    error: info.message || fallbackMessage,
    retryable: info.retryable,
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '25mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'pattern-engine' });
  });

  // 1. Vision Identification Endpoint (SIT)
  app.post('/api/agents/identify', async (req, res) => {
    try {
      const { imageBase64, mimeType, userNote } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        userNote?: string;
      };
      if (!imageBase64 || !mimeType) {
        res.status(400).json({ error: 'Image payload and MIME type are required.' });
        return;
      }
      const result = await identifySewableObject(imageBase64, mimeType, userNote);
      res.json(result);
    } catch (error) {
      console.error('Identification error:', error);
      sendAgentError(res, error, 'Failed to identify image.');
    }
  });

  // 2. Multimodal Conversational Intake + Search Grounding (PIS + SIT)
  app.post('/api/agents/intake', async (req, res) => {
    try {
      const result = await processIntakeTurn(req.body);
      res.json(result);
    } catch (error) {
      console.error('Intake turn error:', error);
      sendAgentError(res, error, 'Failed to process intake request.');
    }
  });

  // 3. Adaptive 10-Question Branching Quiz (PIS)
  app.post('/api/agents/quiz', async (req, res) => {
    try {
      const result = await nextAdaptiveQuizStep(req.body);
      res.json(result);
    } catch (error) {
      console.error('Quiz step error:', error);
      sendAgentError(res, error, 'Failed to generate next quiz step.');
    }
  });

  // 4. Universal Pattern Drafting (SOUP + Drive Research + Deterministic Validation + 3D Assembly + Studio Preview)
  app.post('/api/agents/draft', async (req, res) => {
    try {
      const { spec, driveResearchSummary, driveReferencesUsed, includeWebGrounding, proficiencyLevel } = req.body;
      const driveToken = req.headers['x-drive-token'] as string | undefined;

      let resolvedSummary = driveResearchSummary as string | undefined;
      let resolvedRefs = (driveReferencesUsed as string[] | undefined) || [];

      if (!resolvedSummary && driveToken) {
        try {
          const workspace = await discoverPatternEngineWorkspace(driveToken);
          resolvedSummary = workspace.researchContextSummary;
          resolvedRefs = workspace.dataFiles.slice(0, 8).map((f) => f.name);
        } catch (driveErr) {
          console.warn('Drive grounding skipped:', driveErr);
        }
      }

      const resolvedSpec = {
        ...spec,
        proficiencyLevel:
          typeof proficiencyLevel === 'number' ? proficiencyLevel : spec?.proficiencyLevel,
      };

      const bundle = await draftUniversalPattern({
        spec: resolvedSpec,
        driveResearchSummary: resolvedSummary,
        driveReferencesUsed: resolvedRefs,
        includeWebGrounding,
      });
      res.json(bundle);
    } catch (error) {
      console.error('Drafting error:', error);
      sendAgentError(res, error, 'Failed to draft sewing pattern.');
    }
  });

  // 4B. On-demand / Retry Studio Finished Object Preview Photo
  app.post('/api/agents/preview-image', async (req, res) => {
    try {
      const { spec, pieces } = req.body;
      if (!spec?.objectName) {
        res.status(400).json({ error: 'Pattern specification is required to render preview.' });
        return;
      }
      const preview = await generateFinishedObjectPreviewImage(spec, pieces || [], true);
      res.json(preview);
    } catch (error) {
      console.error('Preview image generation error:', error);
      sendAgentError(res, error, 'Failed to generate finished object preview image.');
    }
  });

  // 5. Visual & Geometric QA Comparison against Drive Reference
  app.post('/api/agents/qa-compare', async (req, res) => {
    try {
      const { pattern, referenceFileId, referenceFileName, referenceMimeType } = req.body;
      const driveToken = req.headers['x-drive-token'] as string | undefined;
      let preview = `Reference filename: ${referenceFileName}`;
      if (driveToken && referenceFileId) {
        preview = await readDriveFileTextPreview(
          referenceFileId,
          referenceMimeType || 'application/pdf',
          driveToken
        );
      }
      const comparison = await comparePatternWithDriveReference({
        pattern,
        referenceFileId,
        referenceFileName,
        referencePreview: preview,
      });
      res.json(comparison);
    } catch (error) {
      console.error('QA compare error:', error);
      sendAgentError(res, error, 'Failed to compare pattern.');
    }
  });

  // 6. Uploaded / Recorded Audio Clip Transcription (gemini-3.5-transcribe)
  app.post('/api/transcribe-file', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body as { audioBase64?: string; mimeType?: string };
      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Audio base64 and mimeType are required.' });
        return;
      }
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: 'Transcribe this audio accurately for a sewing pattern project.' },
          ],
        },
      });
      res.json({ transcript: (response.text ?? '').trim() });
    } catch (error) {
      console.error('Audio transcription error:', error);
      sendAgentError(res, error, 'Failed to transcribe audio.');
    }
  });

  // 7. Google Drive Integration Routes (Bearer/Drive Token from client)
  app.post('/api/drive/discover', async (req, res) => {
    try {
      const driveToken =
        (req.headers['x-drive-token'] as string | undefined) ||
        req.headers.authorization?.replace('Bearer ', '');
      if (!driveToken) {
        res.status(401).json({ error: 'Google Drive access token is required.' });
        return;
      }
      const summary = await discoverPatternEngineWorkspace(driveToken);
      res.json(summary);
    } catch (error) {
      console.error('Drive discover error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to read Google Drive workspace.',
      });
    }
  });

  app.post('/api/drive/file-content', async (req, res) => {
    try {
      const driveToken =
        (req.headers['x-drive-token'] as string | undefined) ||
        req.headers.authorization?.replace('Bearer ', '');
      if (!driveToken) {
        res.status(401).json({ error: 'Google Drive access token is required.' });
        return;
      }
      const { fileId, mimeType } = req.body as { fileId: string; mimeType: string };
      const preview = await readDriveFileTextPreview(fileId, mimeType, driveToken);
      res.json({ preview });
    } catch (error) {
      console.error('Drive file read error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to read Drive file.',
      });
    }
  });

  app.post('/api/drive/save', async (req, res) => {
    try {
      const driveToken =
        (req.headers['x-drive-token'] as string | undefined) ||
        req.headers.authorization?.replace('Bearer ', '');
      if (!driveToken) {
        res.status(401).json({ error: 'Google Drive access token is required.' });
        return;
      }
      const { targetRole, fileName, mimeType, content } = req.body as {
        targetRole: 'Build' | 'Tests';
        fileName: string;
        mimeType: string;
        content: string;
      };
      const saved = await saveFileToPatternEngineFolder(
        driveToken,
        targetRole || 'Build',
        fileName,
        mimeType || 'image/svg+xml',
        content
      );
      res.json(saved);
    } catch (error) {
      console.error('Drive save error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save file to Google Drive.',
      });
    }
  });

  // Mount Vite dev middleware in development or serve built dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Live Real-Time Audio Transcription WebSocket (/ws/transcribe)
  const wss = new WebSocketServer({ server, path: '/ws/transcribe' });

  wss.on('connection', async (clientWs) => {
    let session: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;

    try {
      const ai = getGeminiClient();
      session = await ai.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;
            const content = message.serverContent;
            if (content?.interimInputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  interimTranscript: content.interimInputTranscription.text,
                })
              );
            }
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  transcript: content.inputTranscription.text,
                })
              );
            }
          },
          onerror: (err) => {
            console.error('Live transcription session error:', err);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ error: 'Live transcription stream error.' }));
            }
          },
        },
      });

      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ ready: true }));
      }
    } catch (err) {
      console.error('Failed to connect Gemini Live Transcription:', err);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Unable to start live transcription.',
          })
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString()) as { audio?: string };
        if (parsed.audio && session) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pattern Engine server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
