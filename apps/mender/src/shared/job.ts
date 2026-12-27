import { defineContract, liveModel, liveState, procedure } from '@emdash/wire/rpc';
import { z } from 'zod';

/**
 * A job: something big one session has taken on, with whoever it pulled in.
 *
 * A session that is told something small just does it. One told something big
 * opens a job, and from then on the village holds what has to outlive any one
 * turn: what it is after, the pieces and what done means for each, what the
 * team has said to each other, the ideas nobody asked for, and how much of
 * the five hours it may spend. The session that opened it owns it.
 */

export const pieceStateSchema = z.enum(['todo', 'doing', 'checking', 'passed', 'dropped']);
export type PieceState = z.infer<typeof pieceStateSchema>;

export const pieceSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** What somebody else could look at to say it is done. */
  done: z.string(),
  state: pieceStateSchema,
  /** Who last had their hands on it, who may not be the one to pass it. */
  by: z.string().optional(),
  passedBy: z.string().optional(),
  sentBack: z.number(),
  /** What the checker last found, passed or not. */
  found: z.string().optional(),
});
export type Piece = z.infer<typeof pieceSchema>;

export const wordSchema = z.object({
  id: z.number(),
  who: z.string(),
  text: z.string(),
  at: z.number(),
});
export type Word = z.infer<typeof wordSchema>;

export const extraSchema = z.object({
  id: z.string(),
  title: z.string(),
  about: z.string(),
  /** How to see it: a page, a workspace, a file. */
  where: z.string().optional(),
  by: z.string().optional(),
  state: z.enum(['offered', 'kept', 'refused']),
});
export type Extra = z.infer<typeof extraSchema>;

export const jobStateSchema = z.enum(['going', 'paused', 'capped', 'stalled', 'done']);
export type JobState = z.infer<typeof jobStateSchema>;

export const jobSchema = z.object({
  /** The session that owns it. */
  task: z.string(),
  goal: z.string(),
  state: jobStateSchema,
  pieces: z.array(pieceSchema),
  words: z.array(wordSchema),
  extras: z.array(extraSchema),
  /** The most of one five-hour window it may spend; over one runs into the next. */
  cap: z.number(),
  spent: z.number(),
  /** The meter has been read at least once, so `spent` means something. */
  metered: z.boolean(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  /** What it said when it finished. */
  summary: z.string().optional(),
});
export type Job = z.infer<typeof jobSchema>;

export const DEFAULT_CAP = 0.4;

/** What a job has left to do, dropped pieces aside. */
export const leftIn = (job: Job): Piece[] =>
  job.pieces.filter((one) => one.state !== 'passed' && one.state !== 'dropped');

export type CapWord = 'fine' | 'landing' | 'over' | 'far-over';

/**
 * Where a job stands against its cap. It is told to land while there is still
 * room to land in, and stopped outright only if it runs well past anyway.
 */
export function capWord(spent: number, cap: number): CapWord {
  if (spent >= cap * 1.15) return 'far-over';
  if (spent >= cap) return 'over';
  if (spent >= cap * 0.85) return 'landing';
  return 'fine';
}

/** Whether `who` may pass a piece: never whoever built it. */
export function mayPass(piece: Piece, who: string): boolean {
  return !piece.by || piece.by.trim().toLowerCase() !== who.trim().toLowerCase();
}

export const jobContract = defineContract({
  /** Every job, by the session that owns it, as it changes. */
  jobs: liveModel({
    key: z.void().optional(),
    states: { all: liveState({ data: z.record(z.string(), jobSchema) }) },
  }),
  /** What he said about an idea nobody asked for. */
  ruleOnExtra: procedure({
    input: z.object({
      task: z.string(),
      extra: z.string(),
      rule: z.enum(['try', 'keep', 'refuse']),
    }),
    output: z.object({ ok: z.boolean(), text: z.string() }),
  }),
});
