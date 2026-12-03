export type CorpusProvider = 'openai' | 'anthropic';
export type CorpusRequest = { description: string; measurements: string };

export interface CorpusMatch {
  id: string;
  title: string;
  publisher: string;
  designer: string;
  category: string;
  subcategory: string;
  format: 'PDF' | 'SVG';
  source: string | null;
  pdf: string | null;
  svg: boolean;
  relevance: number;
  titleTerms: string[];
  observed: string[];
  confirmed: string[];
  conflicting: string[];
  unconfirmed: string[];
  profile?: {label: string; values: {field: string; requested: number; reference: number}[]};
  sizeConflict: boolean;
  sizes: string[];
  description: string;
  pieceCount: number | null;
  approximate: boolean;
  pieces: string[];
  fabrics: string[];
  notions: string[];
  outlines: {name: string; role: 'cut' | 'base'; width: number; height: number; perimeter: number}[];
  draft?: {profile?: string; overrides?: Record<string, number>; scale?: {min: number; max: number}};
}

export interface CorpusSearchResult {
  version: string;
  total: number;
  runId: string;
  matches: CorpusMatch[];
}

export interface CorpusComparison {
  similarity: number | null;
  coverage: number;
  scores: Record<string, number | null>;
  outlinePairs: number;
}

export interface CorpusDraftResult {
  runId: string;
  referenceId: string;
  title: string;
  svg: string;
  comparison: CorpusComparison;
  pieceCount: number;
  pieces: string[];
  adjustments: string[];
  parameters: {profile?: string; overrides?: Record<string, number>; sizePercent?: number};
}

export interface CorpusAssistance {
  model: string;
  status: 'match' | 'adaptation' | 'low_confidence';
  referenceId: string | null;
  statements: string[];
}
