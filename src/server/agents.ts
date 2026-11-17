import { ThinkingLevel, Type, type GenerateContentConfig, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';
import type {
  ConfirmedDraftSpec,
  IdentifiedObjectSpec,
  IntakeMessage,
  PatternPiece,
  QaComparisonResult,
  QuizHistoryEntry,
  QuizQuestionPayload,
  SearchCitation,
  UniversalPatternBundle,
} from '../types/pattern.ts';
import { getGeminiClient } from './geminiClient.ts';
import {
  buildCuttingLayoutSvg,
  buildPieceAccurateStepDiagramSvg,
  ensurePiece3DDefaults,
  finalizeAndValidatePatternPieces,
  type RawPieceInput,
} from './geometryTools.ts';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const IMAGE_MODEL = 'gemini-3.1-flash-lite-image';

export function clampProficiencyLevel(level?: number): number {
  if (typeof level !== 'number' || !Number.isFinite(level)) return 4;
  return Math.max(1, Math.min(10, Math.round(level)));
}

export function getProficiencyGuidance(levelInput?: number): {
  level: number;
  label: string;
  directive: string;
} {
  const level = clampProficiencyLevel(levelInput);
  if (level <= 2) {
    return {
      level,
      label: 'Brand-New Beginner',
      directive:
        `USER SKILL LEVEL: ${level}/10 (Brand-New First-Time Maker). ` +
        'Assume the reader has NEVER used a paper pattern or threaded a sewing machine before. ' +
        'Translate EVERY sewing term into plain everyday English on the spot (e.g., write "pin the pretty/printed sides facing each other (right sides together)", "stay inside the dotted stitch line—the extra strip to the outer edge is your seam allowance so stitches do not fray", "backstitch 3 stitches at the start and end so thread locks", "press flat with a warm iron"). Break every instruction into small, reassuring micro-steps.',
    };
  }
  if (level <= 4) {
    return {
      level,
      label: 'Confident Beginner',
      directive:
        `USER SKILL LEVEL: ${level}/10 (Confident Beginner). ` +
        'Use friendly, plain English with short reminders for markings like notches, fold edges, grainline arrows, and darts. Explain why a pressing or pinning step helps fit and neatness.',
    };
  }
  if (level <= 6) {
    return {
      level,
      label: 'Intermediate Maker',
      directive:
        `USER SKILL LEVEL: ${level}/10 (Intermediate Maker). ` +
        'Use standard home-sewing pattern terminology clearly and concisely (e.g., ease curves, clip seam allowances, understitch facing, baste darts, align balance notches). Include practical quality checkpoints.',
    };
  }
  if (level <= 8) {
    return {
      level,
      label: 'Advanced Tailor',
      directive:
        `USER SKILL LEVEL: ${level}/10 (Advanced Dressmaker / Bagmaker). ` +
        'Write brisk, structured construction notes covering seam finishes, grading seam allowances, pressing over a tailor’s ham, hardware reinforcement, and precise ease distribution.',
    };
  }
  return {
    level,
    label: 'Master Industrial Patternmaker',
    directive:
      `USER SKILL LEVEL: ${level}/10 (Expert / Industrial CAD & Couture Atelier). ` +
      'Use crisp technical atelier/factory specification language: exact notch matching codes, bias/grainline tolerances, SPI recommendations, flat-felled / French / Hong Kong finish specs, staytape stabilization, and concise sequence notation without basic explanations.',
  };
}

export class GeminiServiceError extends Error {
  statusCode: number;
  retryable: boolean;

  constructor(message: string, statusCode = 500, retryable = false) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export function extractGeminiErrorInfo(err: unknown): {
  statusCode: number;
  message: string;
  retryable: boolean;
} {
  if (err instanceof GeminiServiceError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      retryable: err.retryable,
    };
  }

  let rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown AI error');
  let statusCode =
    typeof (err as { status?: unknown })?.status === 'number'
      ? ((err as { status: number }).status)
      : 500;
  let statusText = '';

  try {
    const jsonStart = rawMessage.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') statusCode = inner.code;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        rawMessage = inner.message.trim();
      }
      if (typeof inner.status === 'string') {
        statusText = inner.status;
      }
    }
  } catch {
    // Keep rawMessage if not JSON
  }

  const lower = `${rawMessage} ${statusText}`.toLowerCase();
  const isTransient =
    statusCode === 503 ||
    statusCode === 429 ||
    statusCode === 502 ||
    statusCode === 504 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('try again') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed');

  if (statusCode === 403 || lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('api key')) {
    return {
      statusCode: statusCode === 403 ? 403 : 400,
      message: 'Please check your Gemini API key configuration.',
      retryable: false,
    };
  }

  if (statusCode === 503 || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return {
      statusCode: 503,
      message: 'The AI pattern service is experiencing temporary high demand. Please tap Retry in a moment.',
      retryable: true,
    };
  }

  if (statusCode === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      statusCode: 429,
      message: 'AI request rate limit reached temporarily. Please wait a few seconds and tap Retry.',
      retryable: true,
    };
  }

  return {
    statusCode: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    message: rawMessage || 'Temporary error while communicating with the pattern engine.',
    retryable: isTransient,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeParseJson<T>(rawText: string | undefined, fallbackValue: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallbackValue;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new GeminiServiceError(`${label} timed out. Retrying with fast fallback...`, 504, true));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateContentWithResilience(params: {
  contents: GenerateContentParameters['contents'];
  config?: GenerateContentConfig;
  allowFallbackModel?: boolean;
  primaryRetries?: number;
  timeoutMs?: number;
}): Promise<GenerateContentResponse> {
  const ai = getGeminiClient();
  const maxPrimaryAttempts = params.primaryRetries ?? 2;
  const timeoutMs = params.timeoutMs ?? 22000;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxPrimaryAttempts; attempt++) {
    try {
      return await withTimeout(
        ai.models.generateContent({
          model: PRIMARY_MODEL,
          contents: params.contents,
          config: params.config,
        }),
        timeoutMs,
        'AI request'
      );
    } catch (err) {
      lastError = err;
      const info = extractGeminiErrorInfo(err);
      if (!info.retryable) {
        throw new GeminiServiceError(info.message, info.statusCode, false);
      }
      if (attempt < maxPrimaryAttempts) {
        const delayMs = 500 * attempt + Math.floor(Math.random() * 200);
        await sleep(delayMs);
      }
    }
  }

  if (params.allowFallbackModel !== false) {
    const fallbackConfig: GenerateContentConfig | undefined = params.config
      ? { ...params.config }
      : undefined;
    if (fallbackConfig && 'thinkingConfig' in fallbackConfig) {
      delete fallbackConfig.thinkingConfig;
    }

    for (let fbAttempt = 1; fbAttempt <= 2; fbAttempt++) {
      try {
        return await withTimeout(
          ai.models.generateContent({
            model: FALLBACK_MODEL,
            contents: params.contents,
            config: fallbackConfig,
          }),
          timeoutMs,
          'AI fallback request'
        );
      } catch (fbErr) {
        lastError = fbErr;
        const info = extractGeminiErrorInfo(fbErr);
        if (!info.retryable || fbAttempt === 2) {
          throw new GeminiServiceError(info.message, info.statusCode, info.retryable);
        }
        await sleep(600 + Math.floor(Math.random() * 200));
      }
    }
  }

  const finalInfo = extractGeminiErrorInfo(lastError);
  throw new GeminiServiceError(finalInfo.message, finalInfo.statusCode, finalInfo.retryable);
}

function extractCitations(response: unknown): SearchCitation[] {
  const resObj = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = resObj.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const citations: SearchCitation[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    const uri = c.web?.uri;
    const title = c.web?.title || uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      citations.push({ title: title || uri, uri });
    }
  }
  return citations;
}

/**
 * Vision Identification of any sewable object from photo or camera capture.
 */
export async function identifySewableObject(
  imageBase64: string,
  mimeType: string,
  userNote?: string
): Promise<IdentifiedObjectSpec> {
  const response = await generateContentWithResilience({
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        },
        {
          text:
            `Identify the sewable object (anything fabricatable from fabric and a sewing pattern) in this image. ` +
            `Distinguish exact sub-silhouette (for instance pencil skirt vs A-line skirt, plush octopus vs teddy bear, boxy tote vs gusseted backpack), ` +
            `primary and secondary colors, visible structural panels/pieces, closures, and fabric behavior. ` +
            `Do NOT invent precise body measurements solely from the photo. ` +
            (userNote ? `Additional user note: "${userNote}".` : ''),
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      systemInstruction:
        'You are a master patternmaker and garment/soft-goods computer vision specialist. Analyze images accurately without relying on presets.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          objectName: { type: Type.STRING, description: 'Specific concise name including color/style if clear, e.g., Red Pencil Skirt or Blue Stuffed Octopus.' },
          category: { type: Type.STRING, description: 'General category such as Garment, Plush & Toy, Bag & Accessory, Home Textile, Costume & Prop, or Other.' },
          subSilhouette: { type: Type.STRING, description: 'Exact structural silhouette or construction type.' },
          primaryColor: { type: Type.STRING, description: 'Dominant color observed.' },
          secondaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
          constructionPanels: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Visible fabric panels/components needed to sew this object.',
          },
          closures: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Visible closures or hardware (e.g., invisible back zipper, button placket, drawstring, none / sewn closed).',
          },
          estimatedFabricBehavior: { type: Type.STRING, description: 'Likely woven, knit, fleece/minky, canvas, etc.' },
          complexity: { type: Type.STRING, enum: ['Beginner', 'Intermediate', 'Advanced'] },
          visualSummary: { type: Type.STRING, description: '1-2 sentence plain-English description confirming what was seen.' },
        },
        required: [
          'objectName',
          'category',
          'subSilhouette',
          'primaryColor',
          'secondaryColors',
          'constructionPanels',
          'closures',
          'estimatedFabricBehavior',
          'complexity',
          'visualSummary',
        ],
      },
    },
  });

  return safeParseJson<IdentifiedObjectSpec>(response.text, {} as IdentifiedObjectSpec);
}

/**
 * Helper to fetch live Google Search grounding context for sewing standards, yardage, or trends.
 */
async function fetchSearchGroundedContext(query: string): Promise<{
  summaryText: string;
  citations: SearchCitation[];
}> {
  try {
    const res = await generateContentWithResilience({
      contents: `Look up accurate, practical sewing pattern, fabric width, construction technique, or sizing standards relevant to: ${query}. Summarize concisely in 3-5 factual bullet points.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
      primaryRetries: 1,
      allowFallbackModel: false,
      timeoutMs: 6000,
    });
    return {
      summaryText: (res.text ?? '').trim(),
      citations: extractCitations(res),
    };
  } catch {
    return { summaryText: '', citations: [] };
  }
}

/**
 * Multimodal Conversational Intake + Search Grounding + 2-strike Quiz Fail-safe.
 */
export async function processIntakeTurn(params: {
  userText: string;
  history: IntakeMessage[];
  rejectionCount: number;
  imageBase64?: string;
  imageMimeType?: string;
  enableSearch?: boolean;
  unitSystem: 'in' | 'mm';
  proficiencyLevel?: number;
  includeQuickOptions?: boolean;
}): Promise<{
  assistantReply: string;
  identifiedObject?: IdentifiedObjectSpec;
  confirmedSpec?: ConfirmedDraftSpec;
  quickOptions: string[];
  readyToDraft: boolean;
  isRejection: boolean;
  triggerQuizFailsafe: boolean;
  searchCitations: SearchCitation[];
}> {
  let identifiedFromImage: IdentifiedObjectSpec | undefined;
  if (params.imageBase64 && params.imageMimeType) {
    identifiedFromImage = await identifySewableObject(
      params.imageBase64,
      params.imageMimeType,
      params.userText
    );
  }

  let searchContext = '';
  let searchCitations: SearchCitation[] = [];
  if (params.enableSearch && params.userText.trim().length > 3) {
    const searchRes = await fetchSearchGroundedContext(
      identifiedFromImage
        ? `${identifiedFromImage.objectName} ${params.userText}`
        : params.userText
    );
    searchContext = searchRes.summaryText;
    searchCitations = searchRes.citations;
  }

  const prof = getProficiencyGuidance(params.proficiencyLevel);
  const wantQuickOptions = params.includeQuickOptions !== false;

  const transcriptHistory = params.history
    .slice(-10)
    .map((m) => `${m.role.toUpperCase()}: ${m.text}`)
    .join('\n');

  const prompt = [
    `Recent conversation:\n${transcriptHistory || '(new session)'}`,
    identifiedFromImage
      ? `Vision identification from attached photo:\n${JSON.stringify(identifiedFromImage)}`
      : '',
    searchContext ? `Live Google Search sewing context:\n${searchContext}` : '',
    `Current rejection count so far: ${params.rejectionCount}`,
    `Preferred unit system: ${params.unitSystem}`,
    `User proficiency: Level ${prof.level}/10 (${prof.label})`,
    `Suggested quick-reply chips enabled: ${wantQuickOptions ? 'YES' : 'NO (return quickOptions as [] and do NOT list suggested input buttons in your reply)'}`,
    `Latest user message: "${params.userText || (identifiedFromImage ? 'Please identify and draft a pattern for this photo.' : '')}"`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await generateContentWithResilience({
    contents: prompt,
    primaryRetries: 1,
    timeoutMs: 12000,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are the conversational pattern intake guide for Pattern Engine. Never mention internal tool names (SIT, SOUP, PIS) and never rely on canned templates. ' +
        prof.directive +
        ' Determine what sewable object the user wants and confirm key details (object type, silhouette, target size/dimensions, fabric type, closures, grading preference). ' +
        (wantQuickOptions
          ? 'Include 2-4 crisp clickable follow-up strings in quickOptions.'
          : 'Do NOT offer clickable suggestions: always return quickOptions as [] and phrase your reply cleanly without bulleted option menus.') +
        ' Detect if the user is rejecting/disagreeing/frustrated with your previous guess (set isRejection=true). If isRejection is true and (rejectionCount + 1) >= 2, set triggerQuizFailsafe=true and gently invite them to use the 10-question adaptive quiz so we nail it accurately. ' +
        'Set readyToDraft=true and populate confirmedSpec as soon as you have enough concrete intent to draft a complete, accurate pattern (e.g. object + rough scale/size or photo + confirmation). Always set confirmedSpec.proficiencyLevel=' +
        prof.level +
        '.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          assistantReply: { type: Type.STRING },
          isRejection: { type: Type.BOOLEAN },
          triggerQuizFailsafe: { type: Type.BOOLEAN },
          readyToDraft: { type: Type.BOOLEAN },
          quickOptions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 4 short clickable follow-up options when enabled, or empty array [] when disabled.',
          },
          confirmedSpec: {
            type: Type.OBJECT,
            properties: {
              objectName: { type: Type.STRING },
              category: { type: Type.STRING },
              subSilhouette: { type: Type.STRING },
              primaryColor: { type: Type.STRING },
              targetDimensionsSummary: { type: Type.STRING },
              scaleMm: {
                type: Type.OBJECT,
                properties: {
                  height: { type: Type.NUMBER },
                  width: { type: Type.NUMBER },
                  depth: { type: Type.NUMBER },
                },
                required: ['height', 'width'],
              },
              unitSystem: { type: Type.STRING, enum: ['in', 'mm'] },
              baseSize: { type: Type.STRING },
              seamAllowanceMm: { type: Type.NUMBER },
              fabricType: { type: Type.STRING },
              closures: { type: Type.ARRAY, items: { type: Type.STRING } },
              gradingStyle: { type: Type.STRING, enum: ['multi-size', 'single-size'] },
              sourceType: { type: Type.STRING, enum: ['image', 'prompt', 'quiz', 'voice'] },
              proficiencyLevel: { type: Type.INTEGER },
              additionalNotes: { type: Type.STRING },
            },
            required: [
              'objectName',
              'category',
              'subSilhouette',
              'primaryColor',
              'targetDimensionsSummary',
              'scaleMm',
              'unitSystem',
              'baseSize',
              'seamAllowanceMm',
              'fabricType',
              'closures',
              'gradingStyle',
              'sourceType',
              'additionalNotes',
            ],
          },
        },
        required: [
          'assistantReply',
          'isRejection',
          'triggerQuizFailsafe',
          'readyToDraft',
          'quickOptions',
        ],
      },
    },
  });

  const parsed = safeParseJson<{
    assistantReply: string;
    isRejection: boolean;
    triggerQuizFailsafe: boolean;
    readyToDraft: boolean;
    quickOptions: string[];
    confirmedSpec?: ConfirmedDraftSpec;
  }>(response.text, {
    assistantReply: '',
    isRejection: false,
    triggerQuizFailsafe: false,
    readyToDraft: false,
    quickOptions: [],
  });

  const nextRejections = params.rejectionCount + (parsed.isRejection ? 1 : 0);
  const triggerQuizFailsafe = parsed.triggerQuizFailsafe || nextRejections >= 2;
  const confirmedSpec = parsed.confirmedSpec
    ? {
        ...parsed.confirmedSpec,
        proficiencyLevel: prof.level,
      }
    : undefined;

  return {
    assistantReply: parsed.assistantReply,
    identifiedObject: identifiedFromImage,
    confirmedSpec,
    quickOptions: wantQuickOptions ? parsed.quickOptions || [] : [],
    readyToDraft: Boolean(parsed.readyToDraft && confirmedSpec),
    isRejection: Boolean(parsed.isRejection),
    triggerQuizFailsafe,
    searchCitations,
  };
}

/**
 * 10-Question Adaptive Branching Quiz adapting language to Proficiency Level 1-10.
 */
export async function nextAdaptiveQuizStep(params: {
  history: QuizHistoryEntry[];
  unitSystem: 'in' | 'mm';
  proficiencyLevel?: number;
}): Promise<QuizQuestionPayload> {
  const currentStep = params.history.length;
  const isFinalSynthesis = currentStep >= 10;
  const prof = getProficiencyGuidance(params.proficiencyLevel);

  const historyText = params.history
    .map((h) => `Q${h.step}: ${h.question}\nA${h.step}: ${h.answer}`)
    .join('\n\n');

  const instruction = isFinalSynthesis
    ? `All 10 adaptive questions have been answered. Set isComplete=true, step=10, provide a warm concise confirmation question/summary, and synthesize the complete confirmedSpec with proficiencyLevel=${prof.level}.`
    : `Generate adaptive question #${currentStep + 1} of 10. Each question MUST adapt and narrow down the exact sewable object based strictly on prior answers. Set isComplete=false and provide 4 distinct, helpful clickable choices written cleanly for skill level ${prof.level}/10 (${prof.label}).`;

  const response = await generateContentWithResilience({
    contents: `Preferred unit system: ${params.unitSystem}\n${prof.directive}\n\nPrior Quiz History:\n${historyText || '(Start of quiz — ask Question 1)'}\n\n${instruction}`,
    primaryRetries: 1,
    timeoutMs: 12000,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are the adaptive branching sewing-pattern interviewer for Pattern Engine. ' +
        prof.directive +
        ' Adapt every question intelligently to the user’s exact answers so by question 10 any sewable object is unambiguously specified.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          step: { type: Type.INTEGER },
          question: { type: Type.STRING },
          rationale: { type: Type.STRING },
          isComplete: { type: Type.BOOLEAN },
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                detail: { type: Type.STRING },
              },
              required: ['label', 'detail'],
            },
          },
          synthesizedSpec: {
            type: Type.OBJECT,
            properties: {
              objectName: { type: Type.STRING },
              category: { type: Type.STRING },
              subSilhouette: { type: Type.STRING },
              primaryColor: { type: Type.STRING },
              targetDimensionsSummary: { type: Type.STRING },
              scaleMm: {
                type: Type.OBJECT,
                properties: {
                  height: { type: Type.NUMBER },
                  width: { type: Type.NUMBER },
                  depth: { type: Type.NUMBER },
                },
                required: ['height', 'width'],
              },
              unitSystem: { type: Type.STRING, enum: ['in', 'mm'] },
              baseSize: { type: Type.STRING },
              seamAllowanceMm: { type: Type.NUMBER },
              fabricType: { type: Type.STRING },
              closures: { type: Type.ARRAY, items: { type: Type.STRING } },
              gradingStyle: { type: Type.STRING, enum: ['multi-size', 'single-size'] },
              sourceType: { type: Type.STRING, enum: ['image', 'prompt', 'quiz', 'voice'] },
              proficiencyLevel: { type: Type.INTEGER },
              additionalNotes: { type: Type.STRING },
            },
          },
        },
        required: ['step', 'question', 'rationale', 'isComplete', 'options'],
      },
    },
  });

  const parsed = safeParseJson<QuizQuestionPayload>(response.text, {} as QuizQuestionPayload);
  return {
    ...parsed,
    step: isFinalSynthesis ? 10 : currentStep + 1,
    isComplete: isFinalSynthesis || parsed.isComplete,
    synthesizedSpec: parsed.synthesizedSpec
      ? {
          ...parsed.synthesizedSpec,
          proficiencyLevel: prof.level,
        }
      : undefined,
  };
}

/**
 * Generates a realistic studio preview image of the completed sewable object
 * using gemini-3.1-flash-lite-image whenever the pattern did not originate from an uploaded photo.
 */
export async function generateFinishedObjectPreviewImage(
  spec: ConfirmedDraftSpec,
  pieces: Array<Pick<PatternPiece, 'name' | 'fabricZone'>>,
  throwOnError = false
): Promise<{ imageUrl?: string; caption?: string }> {
  try {
    const ai = getGeminiClient();
    const pieceNames = pieces
      .slice(0, 8)
      .map((p) => p.name)
      .join(', ');
    const closuresText = spec.closures?.length ? spec.closures.join(', ') : 'clean stitched seams';

    const prompt =
      `Clean editorial product photography on a soft warm off-white atelier backdrop showing a finished, handmade sewn ${spec.primaryColor} ${spec.objectName} (${spec.subSilhouette}). ` +
      `Made from ${spec.fabricType} featuring accurate stitched construction of these visible components: ${pieceNames || spec.subSilhouette}, with ${closuresText}. ` +
      `Natural soft studio daylight, realistic textile weave and topstitching detail, crisp shadow grounding the object, zero text labels, zero watermarks, single centered hero subject.`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: IMAGE_MODEL,
        contents: prompt,
        config: {
          imageConfig: {
            aspectRatio: '4:3',
          },
        },
      }),
      25000,
      'Preview image generation'
    );

    const parts = response.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        const mimeType = part.inlineData.mimeType || 'image/png';
        return {
          imageUrl: `data:${mimeType};base64,${part.inlineData.data}`,
          caption: `${spec.primaryColor} ${spec.objectName} · Estimated finished look`,
        };
      }
    }

    if (throwOnError) {
      throw new GeminiServiceError('No preview image data returned by image generator.', 502, true);
    }
    return {};
  } catch (err) {
    if (throwOnError) {
      const info = extractGeminiErrorInfo(err);
      throw new GeminiServiceError(info.message, info.statusCode, info.retryable);
    }
    console.warn('Finished object preview generation skipped:', err);
    return {};
  }
}

/**
 * Universal Pattern Generator:
 * Drafts true-scale pieces, 3D assembly coordinates/forms for every piece, validates seam parity,
 * renders pattern-piece-accurate SVG assembly diagrams, adapts all text to Proficiency Level 1-10,
 * and generates a finished-object studio preview photo when idea did not come from an uploaded photo.
 */
export async function draftUniversalPattern(params: {
  spec: ConfirmedDraftSpec;
  driveResearchSummary?: string;
  driveReferencesUsed?: string[];
  includeWebGrounding?: boolean;
}): Promise<UniversalPatternBundle> {
  const prof = getProficiencyGuidance(params.spec.proficiencyLevel);

  let searchSummary = '';
  let searchCitations: SearchCitation[] = [];
  if (params.includeWebGrounding !== false) {
    const searchRes = await fetchSearchGroundedContext(
      `sewing pattern construction pieces seam allowance ${params.spec.objectName} ${params.spec.subSilhouette} ${params.spec.fabricType}`
    );
    searchSummary = searchRes.summaryText;
    searchCitations = searchRes.citations;
  }

  const draftingPrompt = [
    `Draft a complete, physically constructible, true-scale sewing pattern, 3D assembly spatial layout, and Tech Pack for:`,
    JSON.stringify({ ...params.spec, proficiencyLevel: prof.level }, null, 2),
    prof.directive,
    params.driveResearchSummary
      ? `Google Drive 'Pattern Engine/Data' Research & Reference Context:\n${params.driveResearchSummary.slice(0, 3500)}`
      : '',
    searchSummary ? `Real-World Sewing Standard Context:\n${searchSummary}` : '',
    `CRITICAL ENGINEERING REQUIREMENTS:
1. Generate ALL distinct sewing pattern pieces actually required to construct a real, 3D usable ${params.spec.objectName} (e.g. for an octopus plush: Dome Head Gore x6, Oral Underside Base, Upper Tentacle, Lower Tentacle, Eye Applique; for a pencil skirt: Front Panel, Back Panel w/ vent, Contoured Waistband).
2. All piece coordinates (verticesMm) MUST be in TRUE MILLIMETERS starting near (0,0) with realistic physical proportions matching target scale (${params.spec.scaleMm.height}mm tall x ${params.spec.scaleMm.width}mm wide). Use 8 to 20 ordered perimeter vertices per piece so curves trace smooth tailored/organic contours.
3. For EVERY piece, populate assembly3D describing how that 2D piece bends and sits in a unified 3D assembly centered around X=0, Z=0, standing on Y=0..1.4 normalized meters:
   - Choose the best formType ('curved-panel', 'dome-gore', 'cylinder-tube', 'tapered-limb', 'gusset-strip', 'folded-collar', 'pleated-skirt-panel', 'strap-band', 'applique-badge', 'stuffed-cushion').
   - Set position {x,y,z} in meters inside a ~1.4m-tall bounding volume sitting cleanly above y=0, rotationDeg {x,y,z}, bendAngleDeg (-360..360 to curve flat shapes into sleeves, domes, skirts, bags, limbs), thicknessMm (3-5mm for cloth, 22-45mm for stuffed plush/pillows), mirrorDuplicate (true for left/right paired pieces like sleeves/ears/eyes), radialInstances (1 usually, or 6-8 for octopus tentacles/hat gores), radialRadius, radialTiltDeg, colorHex (6-digit hex matching ${params.spec.primaryColor} or contrast trim), materialFinish, and outward explodeOffset {x,y,z}.
4. Define explicit seamEdges linking mating edges (matingPieceKey + matingEdgeName) so our deterministic parity checker verifies edges match cleanly.
5. Include realistic grainlineStart/End, cutOnFold + foldEdgeStart/End where symmetric halves apply, alignment notches, darts if shaped, and sewingNotes written strictly at Proficiency Level ${prof.level}/10.
6. For techPack (fabricSummary, materials, notions, cuttingInstructions, and 5-8 assemblySteps), tailor ALL vocabulary and explanations strictly to Proficiency Level ${prof.level}/10! On each assembly step, specify pieceKeysUsed (exact matching pieceKey values from your pieces array), stitchEdgeHint ('top'|'bottom'|'left'|'right'|'center'|'perimeter'), and a short actionCaption—our geometric engine will render the exact drafted pieces into each diagramSvg.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await generateContentWithResilience({
    contents: draftingPrompt,
    primaryRetries: 1,
    timeoutMs: 30000,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      systemInstruction:
        'You are a master technical patternmaker and 3D soft-goods CAD engineer. ' +
        prof.directive +
        ' Every pattern piece you draft must be mathematically proportional, genuinely sewable, include standard patternmaking markings, and include cohesive assembly3D transforms so all pieces assemble into a recognizable 3D model.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          pieces: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pieceKey: { type: Type.STRING },
                name: { type: Type.STRING },
                cutQty: { type: Type.INTEGER },
                cutOnFold: { type: Type.BOOLEAN },
                mirror: { type: Type.BOOLEAN },
                fabricZone: { type: Type.STRING, enum: ['Main', 'Lining', 'Interfacing', 'Contrast'] },
                verticesMm: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['x', 'y'],
                  },
                },
                grainlineStart: {
                  type: Type.OBJECT,
                  properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                  required: ['x', 'y'],
                },
                grainlineEnd: {
                  type: Type.OBJECT,
                  properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                  required: ['x', 'y'],
                },
                foldEdgeStart: {
                  type: Type.OBJECT,
                  properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                  required: ['x', 'y'],
                },
                foldEdgeEnd: {
                  type: Type.OBJECT,
                  properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                  required: ['x', 'y'],
                },
                notches: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      angleDeg: { type: Type.NUMBER },
                      type: { type: Type.STRING, enum: ['single', 'double', 'center'] },
                    },
                    required: ['x', 'y', 'angleDeg', 'type'],
                  },
                },
                darts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      tip: {
                        type: Type.OBJECT,
                        properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                        required: ['x', 'y'],
                      },
                      leg1: {
                        type: Type.OBJECT,
                        properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                        required: ['x', 'y'],
                      },
                      leg2: {
                        type: Type.OBJECT,
                        properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
                        required: ['x', 'y'],
                      },
                    },
                    required: ['tip', 'leg1', 'leg2'],
                  },
                },
                seamEdges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      edgeName: { type: Type.STRING },
                      startVertexIdx: { type: Type.INTEGER },
                      endVertexIdx: { type: Type.INTEGER },
                      matingPieceKey: { type: Type.STRING },
                      matingEdgeName: { type: Type.STRING },
                    },
                    required: ['edgeName', 'startVertexIdx', 'endVertexIdx'],
                  },
                },
                sewingNotes: { type: Type.STRING },
                assembly3D: {
                  type: Type.OBJECT,
                  properties: {
                    formType: {
                      type: Type.STRING,
                      enum: [
                        'curved-panel',
                        'dome-gore',
                        'cylinder-tube',
                        'tapered-limb',
                        'gusset-strip',
                        'folded-collar',
                        'pleated-skirt-panel',
                        'strap-band',
                        'applique-badge',
                        'stuffed-cushion',
                      ],
                    },
                    position: {
                      type: Type.OBJECT,
                      properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER }, z: { type: Type.NUMBER } },
                      required: ['x', 'y', 'z'],
                    },
                    rotationDeg: {
                      type: Type.OBJECT,
                      properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER }, z: { type: Type.NUMBER } },
                      required: ['x', 'y', 'z'],
                    },
                    scale: {
                      type: Type.OBJECT,
                      properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER }, z: { type: Type.NUMBER } },
                      required: ['x', 'y', 'z'],
                    },
                    bendAngleDeg: { type: Type.NUMBER },
                    thicknessMm: { type: Type.NUMBER },
                    mirrorDuplicate: { type: Type.BOOLEAN },
                    radialInstances: { type: Type.INTEGER },
                    radialRadius: { type: Type.NUMBER },
                    radialTiltDeg: { type: Type.NUMBER },
                    colorHex: { type: Type.STRING },
                    materialFinish: {
                      type: Type.STRING,
                      enum: [
                        'minky-plush',
                        'woven-cotton',
                        'denim-twill',
                        'satin-silk',
                        'canvas-waxed',
                        'rib-knit',
                        'felt-matte',
                        'leather-trim',
                      ],
                    },
                    explodeOffset: {
                      type: Type.OBJECT,
                      properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER }, z: { type: Type.NUMBER } },
                      required: ['x', 'y', 'z'],
                    },
                    partSummary: { type: Type.STRING },
                  },
                  required: ['formType', 'position', 'rotationDeg', 'bendAngleDeg', 'thicknessMm', 'colorHex'],
                },
              },
              required: [
                'pieceKey',
                'name',
                'cutQty',
                'cutOnFold',
                'mirror',
                'fabricZone',
                'verticesMm',
                'grainlineStart',
                'grainlineEnd',
                'notches',
                'darts',
                'seamEdges',
                'sewingNotes',
                'assembly3D',
              ],
            },
          },
          techPack: {
            type: Type.OBJECT,
            properties: {
              fabricSummary: { type: Type.STRING },
              estimatedYardage: { type: Type.STRING },
              materials: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    item: { type: Type.STRING },
                    spec: { type: Type.STRING },
                    quantity: { type: Type.STRING },
                  },
                  required: ['item', 'spec', 'quantity'],
                },
              },
              notions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    item: { type: Type.STRING },
                    spec: { type: Type.STRING },
                    quantity: { type: Type.STRING },
                  },
                  required: ['item', 'spec', 'quantity'],
                },
              },
              cuttingInstructions: { type: Type.ARRAY, items: { type: Type.STRING } },
              assemblySteps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stepNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    instruction: { type: Type.STRING },
                    piecesUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
                    pieceKeysUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
                    stitchEdgeHint: {
                      type: Type.STRING,
                      enum: ['top', 'bottom', 'left', 'right', 'center', 'perimeter'],
                    },
                    actionCaption: { type: Type.STRING },
                  },
                  required: ['stepNumber', 'title', 'instruction', 'piecesUsed', 'pieceKeysUsed'],
                },
              },
            },
            required: [
              'fabricSummary',
              'estimatedYardage',
              'materials',
              'notions',
              'cuttingInstructions',
              'assemblySteps',
            ],
          },
        },
        required: ['title', 'pieces', 'techPack'],
      },
    },
  });

  const rawDraft = safeParseJson<{
    title: string;
    pieces: RawPieceInput[];
    techPack: {
      fabricSummary: string;
      estimatedYardage: string;
      materials: Array<{ item: string; spec: string; quantity: string }>;
      notions: Array<{ item: string; spec: string; quantity: string }>;
      cuttingInstructions: string[];
      assemblySteps: Array<{
        stepNumber: number;
        title: string;
        instruction: string;
        piecesUsed: string[];
        pieceKeysUsed?: string[];
        stitchEdgeHint?: 'top' | 'bottom' | 'left' | 'right' | 'center' | 'perimeter';
        actionCaption?: string;
      }>;
    };
  }>(response.text, {
    title: params.spec.objectName,
    pieces: [],
    techPack: {
      fabricSummary: '',
      estimatedYardage: '',
      materials: [],
      notions: [],
      cuttingInstructions: [],
      assemblySteps: [],
    },
  });

  const seamAllowanceMm = Math.max(3, Math.min(25, params.spec.seamAllowanceMm || 10));
  const { pieces: basePieces, validation } = finalizeAndValidatePatternPieces(rawDraft.pieces || [], seamAllowanceMm);
  const pieces = ensurePiece3DDefaults(basePieces, params.spec);
  const cuttingLayoutSvg = buildCuttingLayoutSvg(pieces);

  const enrichedSteps = (rawDraft.techPack.assemblySteps || []).map((step) => ({
    ...step,
    diagramSvg: buildPieceAccurateStepDiagramSvg(step, pieces, prof.level),
  }));

  // Automatically generate a finished-object studio preview photo if the idea did NOT come from an uploaded picture
  const previewResult =
    params.spec.sourceType !== 'image'
      ? await generateFinishedObjectPreviewImage(params.spec, pieces, false)
      : {};

  return {
    id: `pat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: rawDraft.title || params.spec.objectName,
    category: params.spec.category,
    subSilhouette: params.spec.subSilhouette,
    primaryColor: params.spec.primaryColor,
    sourceType: params.spec.sourceType,
    proficiencyLevel: prof.level,
    finishedPreviewImageUrl: previewResult.imageUrl,
    finishedPreviewCaption: previewResult.caption,
    unitSystem: params.spec.unitSystem,
    baseSize: params.spec.baseSize || 'M',
    seamAllowanceMm,
    availableSizes: ['XS', 'S', 'M', 'L', 'XL', '2XL'],
    driveReferencesUsed: params.driveReferencesUsed || [],
    searchCitations,
    pieces,
    techPack: {
      ...rawDraft.techPack,
      cuttingLayoutSvg,
      assemblySteps: enrichedSteps,
    },
    validation,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Compares a newly drafted pattern against a Drive reference pattern file for the Visual QA Lab.
 */
export async function comparePatternWithDriveReference(params: {
  pattern: UniversalPatternBundle;
  referenceFileId: string;
  referenceFileName: string;
  referencePreview: string;
}): Promise<QaComparisonResult> {
  const pieceSummary = params.pattern.pieces.map((p) => ({
    name: p.name,
    widthMm: p.widthMm,
    heightMm: p.heightMm,
    cutQty: p.cutQty,
    cutOnFold: p.cutOnFold,
    notches: p.notches.length,
    darts: p.darts.length,
  }));

  const response = await generateContentWithResilience({
    contents: `Compare our newly generated pattern against the Google Drive reference pattern file.
Generated Pattern: ${params.pattern.title} (${params.pattern.category} / ${params.pattern.subSilhouette})
Generated Pieces: ${JSON.stringify(pieceSummary)}
Automated Seam Parity Report: ${JSON.stringify(params.pattern.validation)}

Google Drive Reference File (${params.referenceFileName}):
${params.referencePreview.slice(0, 3500)}

Evaluate piece completeness, structural alignment, standard sewing markings (grainlines, notches, seam allowances, cut counts), and give actionable visual comparison notes.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          seamParityScore: { type: Type.NUMBER, description: '0 to 100 score reflecting mating seam alignment.' },
          symbolCoverageScore: { type: Type.NUMBER, description: '0 to 100 score reflecting industry pattern symbol completeness.' },
          visualNotes: { type: Type.STRING },
          structuralAlignmentSummary: { type: Type.STRING },
          recommendedRefinements: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'seamParityScore',
          'symbolCoverageScore',
          'visualNotes',
          'structuralAlignmentSummary',
          'recommendedRefinements',
        ],
      },
    },
  });

  const evalData = safeParseJson<{
    seamParityScore: number;
    symbolCoverageScore: number;
    visualNotes: string;
    structuralAlignmentSummary: string;
    recommendedRefinements: string[];
  }>(response.text, {
    seamParityScore: 0,
    symbolCoverageScore: 0,
    visualNotes: '',
    structuralAlignmentSummary: '',
    recommendedRefinements: [],
  });

  return {
    id: `qa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    patternId: params.pattern.id,
    patternTitle: params.pattern.title,
    referenceDriveFileId: params.referenceFileId,
    referenceFileName: params.referenceFileName,
    seamParityScore: Math.round(evalData.seamParityScore),
    symbolCoverageScore: Math.round(evalData.symbolCoverageScore),
    visualNotes: evalData.visualNotes,
    structuralAlignmentSummary: evalData.structuralAlignmentSummary,
    recommendedRefinements: evalData.recommendedRefinements || [],
    createdAt: new Date().toISOString(),
  };
}
