import { z } from 'zod';
export const stages = ['marked', 'sewn', 'cut'] as const;
export type Stage = (typeof stages)[number];
export const pocketStates = ['panel', 'marked', 'boxed', 'slit'] as const;
export type PocketState = (typeof pocketStates)[number];
// A panel cut from cloth is different from a slit through the lining. Keep
// version 1 entries without this detail readable, treating them conservatively.
export const record = z
  .object({
    piece: z.string().min(1).max(512),
    copy: z.number().int().min(0).max(511),
    stage: z.enum(stages),
    issue: z.string().max(40),
    name: z.string().max(512),
    fingerprint: z.string().max(30),
    outline: z.string().max(30).optional(),
    operations: z.string().max(30).optional(),
    opening: z.enum(pocketStates).optional(),
    windowWidthMm: z.number().min(60).max(260).optional(),
  })
  .strict()
  .refine(
    (row) =>
      !row.opening ||
      (row.piece === 'bomber-lining-front' &&
        row.copy === 0 &&
        row.stage === (row.opening === 'boxed' ? 'sewn' : row.opening === 'marked' ? 'marked' : 'cut')),
    'Pocket status must match the left lining',
  );
export const pieceRecords = z
  .array(record)
  .max(2048)
  .refine(
    (rows) => new Set(rows.map((r) => JSON.stringify([r.piece, r.copy]))).size === rows.length,
    'Duplicate physical copy',
  );
// A playback bookmark is not evidence of a completed operation.
export const watchSchema = z
  .object({
    id: z.string().min(1).max(1024),
    offset: z.number().nonnegative().max(1e9),
    stitchMm: z.number().min(0.5).max(12),
    camera: z
      .object({
        eye: z.tuple([z.number(), z.number(), z.number()]),
        at: z.tuple([z.number(), z.number(), z.number()]),
        zoom: z.number().min(0.4).max(10),
        shot: z.enum(['work', 'over', 'under', 'assembly', 'lines']).optional(),
        under: z.boolean(),
        peel: z.boolean(),
      })
      .strict()
      .optional(),
    paper: z.enum(['letter', 'a4', 'a0']),
  })
  .strict();
export type WatchBookmark = z.infer<typeof watchSchema>;
export const journeySchema = z
  .object({
    version: z.literal(1),
    pieces: pieceRecords,
    checked: z.array(z.string().max(1024)).max(1024),
    inspected: z.array(z.string().max(1024)).max(1024),
    cursor: z.string().max(1024),
    watch: watchSchema.optional(),
  })
  .strict();
export type PortableWork = z.infer<typeof journeySchema>;
