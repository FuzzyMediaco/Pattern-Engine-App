import type { SavedDesign } from "../ai/protocol";
import type { DesignIntent } from '../local/developable/compose';
import type { ComponentSizes, Design } from '../local/developable/design';
import type { Geometry } from '../local/developable/geometry';

export type UnitSystem = 'in' | 'cm' | 'mm';
export type PaperFormat = 'letter' | 'a4' | 'a0';
export type SourceType = 'image' | 'prompt' | 'quiz' | 'voice';

export type Piece3DFormType =
  | 'curved-panel'
  | 'dome-gore'
  | 'cylinder-tube'
  | 'tapered-limb'
  | 'gusset-strip'
  | 'folded-collar'
  | 'pleated-skirt-panel'
  | 'strap-band'
  | 'applique-badge'
  | 'stuffed-cushion';

export type Piece3DMaterialFinish =
  | 'minky-plush'
  | 'woven-cotton'
  | 'denim-twill'
  | 'satin-silk'
  | 'canvas-waxed'
  | 'rib-knit'
  | 'felt-matte'
  | 'leather-trim';

export interface Piece3DAssemblySpec {
  formType: Piece3DFormType;
  position: { x: number; y: number; z: number };
  rotationDeg: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
  bendAngleDeg: number;
  thicknessMm: number;
  mirrorDuplicate?: boolean;
  radialInstances?: number;
  radialRadius?: number;
  radialTiltDeg?: number;
  colorHex?: string;
  materialFinish?: Piece3DMaterialFinish;
  explodeOffset?: { x: number; y: number; z: number };
  partSummary?: string;
}

export interface IdentifiedObjectSpec {
  objectName: string;
  category: string;
  subSilhouette: string;
  primaryColor: string;
  secondaryColors: string[];
  constructionPanels: string[];
  closures: string[];
  estimatedFabricBehavior: string;
  complexity: 'Beginner' | 'Intermediate' | 'Advanced';
  visualSummary: string;
}

export interface SearchCitation {
  title: string;
  uri: string;
}

export interface IntakeMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreviewUrl?: string;
  imagePreviewUrls?: string[];
  photoHint?: {color?: string; suggestions: string[]};
  identifiedObject?: IdentifiedObjectSpec;
  quickOptions?: string[];
  searchCitations?: SearchCitation[];
  isError?: boolean;
  retryable?: boolean;
  designDetails?: string[];
  timestamp: string;
}

export interface ConfirmedDraftSpec {
  constructionId?: string;
  componentDesign?: Design;
  cloudDesign?: SavedDesign;
  intent?: DesignIntent;
  componentSizes?: ComponentSizes;
  measurements?: Record<string, number>;
  options?: Record<string, number | boolean | string>;
  features?: string[];
  panelJoins?: Array<{ a: number; edgeA: number; b: number; edgeB: number }>;
  customPieces?: Array<{
    name: string;
    shape: 'rectangle' | 'ellipse' | 'polygon';
    width: number;
    height: number;
    count: number;
    fold?: boolean;
    edgeTreatments?: Record<string, 'hem' | 'finish' | 'opening'>;
    note?: string;
    points?: [number, number][];
  }>;
  objectName: string;
  category: string;
  subSilhouette: string;
  primaryColor: string;
  targetDimensionsSummary: string;
  scaleMm: {
    height: number;
    width: number;
    depth?: number;
  };
  unitSystem: UnitSystem;
  baseSize: string;
  seamAllowanceMm: number;
  fabricType: string;
  closures: string[];
  gradingStyle: 'multi-size' | 'single-size';
  sourceType: SourceType;
  proficiencyLevel?: number;
  additionalNotes: string;
}

export interface QuizHistoryEntry {
  step: number;
  question: string;
  answer: string;
}

export interface QuizQuestionPayload {
  step: number;
  question: string;
  rationale: string;
  options: Array<{ label: string; detail: string }>;
  isComplete: boolean;
  synthesizedSpec?: ConfirmedDraftSpec;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface SeamEdgeDef {
  edgeName: string;
  startVertexIdx: number;
  endVertexIdx: number;
  matingPieceKey?: string;
  matingEdgeName?: string;
  computedLengthMm?: number;
}

export interface NotchMark {
  x: number;
  y: number;
  angleDeg: number;
  type: 'single' | 'double' | 'center';
}

export interface DartDef {
  tip: Point2D;
  leg1: Point2D;
  leg2: Point2D;
}

export interface GradedContour {
  geometry?: Geometry;
  darts?: DartDef[];
  grainlineStart?: Point2D;
  grainlineEnd?: Point2D;
  foldEdgeStart?: Point2D;
  foldEdgeEnd?: Point2D;
  constructionMarks?: ConstructionMark[];
  sizeLabel: string;
  dashArray: string;
  strokeColor: string;
  points: Point2D[];
  pathD: string;
  cutPoints?: Point2D[];
  cutPathD?: string;
  marksPathD?: string;
}

export interface PatternPiece {
  geometry?: Geometry;
  materialGroup?: string;
  materialSpec?: string;
  stockWidthMm?: number;
  directionalNap?: boolean;
  materialColor?: string;
  constructionMarks?: ConstructionMark[];
  catalogDrawing?: { svg: string; cutInstructions: string };
  pieceKey: string;
  name: string;
  cutQty: number;
  cutOnFold: boolean;
  mirror: boolean;
  fabricZone: 'Main' | 'Lining' | 'Interfacing' | 'Contrast';
  widthMm: number;
  heightMm: number;
  verticesMm: Point2D[];
  seamAllowanceVerticesMm?: Point2D[];
  pathD: string;
  seamAllowancePathD: string;
  gradedContours: GradedContour[];
  grainlineStart: Point2D;
  grainlineEnd: Point2D;
  foldEdgeStart?: Point2D;
  foldEdgeEnd?: Point2D;
  notches: NotchMark[];
  darts: DartDef[];
  seamEdges: SeamEdgeDef[];
  sewingNotes: string;
  assembly3D?: Piece3DAssemblySpec;
}

export interface AssemblyStepPieceLayout {
  pieceKey: string;
  role: 'base' | 'joining' | 'folded';
  rotateDeg?: number;
  mirror?: boolean;
}

export interface AssemblyStep {
  sourceInstruction?: string;
  joinIds?: string[];
  stepNumber: number;
  title: string;
  instruction: string;
  piecesUsed: string[];
  pieceKeysUsed?: string[];
  stitchEdgeHint?: 'top' | 'bottom' | 'left' | 'right' | 'center' | 'perimeter';
  actionCaption?: string;
  diagramSvg: string;
}

export interface TechPack {
  fabricSummary: string;
  estimatedYardage: string;
  materials: Array<{ item: string; spec: string; quantity: string }>;
  notions: Array<{ item: string; spec: string; quantity: string }>;
  cuttingInstructions: string[];
  cuttingLayoutSvg: string;
  assemblySteps: AssemblyStep[];
}

export interface SeamParityCheck {
  pieceA: string;
  edgeA: string;
  lengthAMm: number;
  pieceB: string;
  edgeB: string;
  lengthBMm: number;
  deltaMm: number;
  status: 'pass' | 'adjusted' | 'warn';
}

export interface ValidationReport {
  blockers?: string[];
  passed: boolean;
  maxDeltaMm: number;
  symbolCompletenessScore: number;
  seamParityChecks: SeamParityCheck[];
  summaryNotes: string[];
}

export interface UniversalPatternBundle {
  constructionGraph?: ConstructionGraph;
  draftSpec?: ConfirmedDraftSpec;
  id: string;
  title: string;
  category: string;
  subSilhouette: string;
  primaryColor: string;
  sourceType: SourceType;
  proficiencyLevel: number;
  finishedPreviewImageUrl?: string;
  finishedPreviewCaption?: string;
  unitSystem: UnitSystem;
  baseSize: string;
  seamAllowanceMm: number;
  availableSizes: string[];
  driveReferencesUsed: string[];
  searchCitations: SearchCitation[];
  pieces: PatternPiece[];
  techPack: TechPack;
  validation: ValidationReport;
  createdAt: string;
}

export interface DriveFileNode {
  id: string;
  name: string;
  mimeType: string;
  folderRole: 'root' | 'Data' | 'Build' | 'Tools' | 'Tests';
  category?: string;
  subCategory?: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export interface DriveWorkspaceSummary {
  connected: boolean;
  rootFolderId?: string;
  folders: Record<string, string>;
  dataFiles: DriveFileNode[];
  buildFiles: DriveFileNode[];
  testFiles: DriveFileNode[];
  toolFiles: DriveFileNode[];
  researchContextSummary: string;
}

export interface QaComparisonResult {
  id: string;
  patternId: string;
  patternTitle: string;
  referenceDriveFileId: string;
  referenceFileName: string;
  seamParityScore: number;
  symbolCoverageScore: number;
  visualNotes: string;
  structuralAlignmentSummary: string;
  recommendedRefinements: string[];
  driveTestFileId?: string;
  createdAt: string;
}


export type ConstructionRef =
  | { kind: 'rim'; piece: string; copy: number; start: number; end: number }
  | { kind: 'line'; piece: string; copy: number; points: Point2D[] };
export interface ConstructionJoin {
  id: string;
  a: ConstructionRef;
  b: ConstructionRef;
  step: string;
  orientation: 'same' | 'opposite';
  easeRatio: number;
  toleranceMm?: number;
  registerEnds?: boolean;
  correspondence?: { a: number; b: number }[];
  connection?: 'hardware' | 'removable' | 'overlay';
  mechanics?: 'match' | 'gather' | 'ease' | 'stretch';
  insertion?: string;
  overlay?: 'b' | 'both';
  lane?: string;
}
export interface ConstructionFinish {
  ref: ConstructionRef;
  kind: 'finish' | 'hem' | 'fold' | 'opening';
  label: string;
  step: string;
  allowanceMm?: number;
}
export interface ConstructionMeasure {
  label: string;
  /** Optional transfer line from the exact measurement references. */
  markLabel?: string;
  toleranceMm?: number;
  takeUpMm?: number;
  targetMm: number;
  comparison: 'exact' | 'minimum';
  terms: {ref: ConstructionRef; factor?:number}[];
  span?: {piece:string; axis:'width'|'height'};
  cutSpan?: {piece:string; axis:'width'|'height'};
}
export interface ConstructionMark {
  kind: 'notch' | 'opening' | 'nap' | 'stretch' | 'placement' | 'slit' | 'hem-fold';
  label: string;
  points: Point2D[];
  copy?: number;
}
export interface ConstructionSize {
  size: string;
  brief: {constructionId?:string;componentDesign?: Design;options?:ConfirmedDraftSpec['options'];features?:string[];closures?:string[];dimensions:ConfirmedDraftSpec['scaleMm']; measurements:Record<string,number>; fabric:string; fabricWidthMm:number; seamAllowanceMm:number};
  joins: ConstructionJoin[];
  finishes: ConstructionFinish[];
  measures: ConstructionMeasure[];
  allowances?: { ref: ConstructionRef; mm: number }[];
  guideMarks?: { ref: Extract<ConstructionRef, {kind:'line'}>; kind: ConstructionMark['kind']; label: string }[];
  finishedItems?: { piece: string; copy: number }[][];
  separateItems?: {piece:string;copy:number}[];
  openings: {label:string; refs:ConstructionRef[]; minimumMm:number; step:string}[];
  blockers: string[];
}
export interface ConstructionGraph { version: 1; sizes: ConstructionSize[] }
