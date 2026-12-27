import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createJsonFileKeyValueStore } from '@emdash/core/primitives/kv/node';
import type { Scope } from '@emdash/shared/concurrency';
import { log } from '@emdash/shared/logger';
import { cell, peek, type Cell } from '@emdash/wire/state';
import { app, BrowserWindow, Notification } from 'electron';
import { MENDER_ATTEND_CHANNEL } from '@shared/channels';
import { FIVE_HOURS_MS } from '@shared/five-hours';
import { capWord, DEFAULT_CAP, leftIn, mayPass, type Job, type Piece } from '@shared/job';
import type { WorkingState } from '../shared/agents';
import type { Agents } from './agents';
import type { ClaudeUsage } from './claude-usage';
import type { Crew } from './crew';
import type { FiveHoursReader } from './five-hours';
import type { Tasks } from './tasks';

/**
 * The jobs going on in the village, and what keeps them going.
 *
 * A session on its own does one turn and stops, which is why a big thing used
 * to need him saying "go on" every few minutes. Here the village says it: when
 * a job's owner comes to rest with pieces left, nobody of its own still out
 * and nothing it is waiting to be told, it is sent back in. It is not sent
 * back in for ever. A job that has hit its cap is told to land and then
 * stopped, one that is told to carry on and moves nothing three times running
 * is put to him, and one he stopped by hand stays stopped.
 */

const KEY = 'jobs';
const TASTE_KEY = 'taste';
const SWEEP_MS = 5_000;
const METER_MS = 45_000;
/** How long an owner has to have been still before it is sent back in. */
const STILL_MS = 6_000;
/** A command left running (a dev server, say) holds a job up only this long. */
const BACKGROUND_MS = 10 * 60_000;
/** Whatever was cut off by the app closing picks itself up first. */
const BOOT_MS = 60_000;
const STALLS = 3;
const WORDS_KEPT = 400;

type Answer = { ok: boolean; text: string };

interface Ruling {
  title: string;
  about: string;
  rule: 'kept' | 'refused';
  at: number;
}

/** What is remembered about a job that is nobody's business but the village's. */
interface Pulse {
  quietSince: number | null;
  stalls: number;
  mark: string;
  meteredAt: number;
  landing: boolean;
  carrying: boolean;
}

export interface Jobs {
  all(): Cell<Record<string, Job>>;
  /** The job a session is on, whether it owns it or was pulled into it. */
  of(task: string): Job | undefined;
  owns(task: string): boolean;
  /** Still going, so its owner coming to rest is not news. */
  going(task: string): boolean;
  begin(
    task: string,
    goal: string,
    pieces: { title: string; done: string }[],
    cap?: number
  ): Answer;
  read(task: string, who?: string): Answer;
  say(task: string, who: string, text: string): Answer;
  change(task: string, add: { title: string; done: string }[], drop: string[]): Answer;
  take(task: string, piece: string, who: string): Answer;
  handOver(task: string, piece: string, who: string, what: string): Answer;
  judge(task: string, piece: string, who: string, pass: boolean, found: string): Answer;
  offer(
    task: string,
    extra: { title: string; about: string; where?: string; who?: string }
  ): Answer;
  finish(task: string, summary: string, short: boolean): Answer;
  pause(task: string): Answer;
  resume(task: string, cap?: number): Answer;
  rule(task: string, extra: string, rule: 'try' | 'keep' | 'refuse'): Promise<Answer>;
}

export function createJobs(options: {
  scope: Scope;
  agents: Agents;
  tasks: Tasks;
  crew: Crew;
  usage: ClaudeUsage;
  fiveHours: FiveHoursReader;
}): Jobs {
  const { scope, agents, tasks, crew, usage, fiveHours } = options;
  const store = createJsonFileKeyValueStore({
    path: join(process.env.MENDER_DATA_DIR ?? app.getPath('userData'), 'jobs.json'),
  });
  const state = cell<Record<string, Job>>({}, { name: 'jobs' });
  const pulses = new Map<string, Pulse>();
  const heard = new Map<string, number>();
  let taste: Ruling[] = [];
  let unit: number | null = null;
  const born = Date.now();

  const loaded = Promise.all([store.get(KEY), store.get(TASTE_KEY)]).then(([jobs, rulings]) => {
    if (jobs.success && jobs.data && typeof jobs.data === 'object') {
      const held = jobs.data as unknown as Record<string, Job>;
      state.update((now) => ({ ...held, ...now }));
    }
    if (rulings.success && Array.isArray(rulings.data)) {
      taste = [...(rulings.data as unknown as Ruling[]), ...taste];
    }
  });

  let saving: ReturnType<typeof setTimeout> | undefined;
  const writeOut = (): void => {
    saving = undefined;
    void store.set(KEY, peek(state) as unknown as never).then((done) => {
      if (!done.success) log.error('jobs: could not be written down', { area: 'jobs' });
    });
  };
  const save = (): void => {
    saving ??= setTimeout(() => void loaded.then(writeOut), 300);
  };

  const put = (job: Job): void => {
    state.update((all) => ({ ...all, [job.task]: job }));
    save();
  };

  const pulseOf = (task: string): Pulse => {
    let have = pulses.get(task);
    if (!have) {
      have = {
        quietSince: null,
        stalls: 0,
        mark: '',
        meteredAt: Date.now(),
        landing: false,
        carrying: false,
      };
      pulses.set(task, have);
    }
    return have;
  };

  const taskOf = (id: string) => peek(tasks.watch()).find((one) => one.id === id);
  const ownerOf = (task: string): string | undefined => {
    if (peek(state)[task]) return task;
    const under = taskOf(task)?.under;
    return under && peek(state)[under] ? under : undefined;
  };
  const of = (task: string): Job | undefined => {
    const owner = ownerOf(task);
    return owner ? peek(state)[owner] : undefined;
  };

  /* ---- saying it ------------------------------------------------------------ */

  const percent = (share: number): string => `${Math.round(share * 100)}%`;
  const spentSaid = (job: Job): string =>
    job.metered
      ? `Used ${percent(job.spent)} of a five-hour window so far, out of a cap of ${percent(job.cap)}.`
      : `The cap is ${percent(job.cap)} of a five-hour window; the meter has not been read yet.`;

  const pieceSaid = (one: Piece): string =>
    `${one.id} [${one.state}${one.by ? `, ${one.by}` : ''}${one.sentBack ? `, sent back ${one.sentBack}x` : ''}] ${one.title}. Done means: ${one.done}${one.found ? ` Last found: ${one.found}` : ''}`;

  /** What the others have said that this one has not been handed yet. */
  const newWords = (job: Job, who: string): string => {
    const key = `${job.task}:${who.trim().toLowerCase()}`;
    const from = heard.get(key);
    const fresh = job.words.filter(
      (one) => one.id > (from ?? -1) && one.who.toLowerCase() !== who.trim().toLowerCase()
    );
    const last = job.words.at(-1);
    if (last) heard.set(key, last.id);
    const shown = fresh.slice(from === undefined ? -12 : -30);
    if (!shown.length) return '';
    return `\n\nSaid by the team since you last looked:\n${shown.map((one) => `- ${one.who}: ${one.text}`).join('\n')}`;
  };

  const none: Answer = {
    ok: false,
    text: 'there is no job on here. start_job opens one, and only a session taking on something big does that.',
  };

  const change_ = (
    task: string,
    who: string | undefined,
    make: (job: Job) => { job: Job; text: string } | string
  ): Answer => {
    const job = of(task);
    if (!job) return none;
    const made = make(job);
    if (typeof made === 'string') return { ok: false, text: made };
    put(made.job);
    return { ok: true, text: made.text + (who ? newWords(made.job, who) : '') };
  };

  const pieceIn = (job: Job, which: string): Piece | undefined => {
    const want = which.trim().toLowerCase();
    return (
      job.pieces.find((one) => one.id === want || one.title.toLowerCase() === want) ??
      job.pieces.find((one) => want.length > 2 && one.title.toLowerCase().includes(want))
    );
  };
  const noPiece = (job: Job, which: string): string =>
    `no piece like "${which}". The pieces are: ${job.pieces.map((one) => `${one.id} ${one.title}`).join('; ') || 'none yet'}.`;
  const withPiece = (job: Job, piece: Piece): Job => ({
    ...job,
    pieces: job.pieces.map((one) => (one.id === piece.id ? piece : one)),
  });
  const withWord = (job: Job, who: string, text: string): Job => ({
    ...job,
    words: [
      ...job.words,
      { id: (job.words.at(-1)?.id ?? 0) + 1, who, text: text.slice(0, 2000), at: Date.now() },
    ].slice(-WORDS_KEPT),
  });
  const freshPieces = (
    job: Pick<Job, 'pieces'>,
    add: { title: string; done: string }[]
  ): Piece[] => {
    let n = job.pieces.reduce((most, one) => Math.max(most, Number(one.id.slice(1)) || 0), 0);
    return add
      .filter((one) => one.title?.trim())
      .map((one) => ({
        id: `p${(n += 1)}`,
        title: one.title.trim(),
        done: one.done?.trim() || 'somebody who did not build it has used it and it holds up.',
        state: 'todo' as const,
        sentBack: 0,
      }));
  };

  /* ---- keeping it going ----------------------------------------------------- */

  const note = async (task: string, text: string): Promise<boolean> => {
    const told = await agents.tell(task, '', undefined, `[mender, for the agent only: ${text}]`);
    if (!told.success)
      log.warn('jobs: its owner would not take a note', {
        area: 'jobs',
        task,
        error: told.error,
      });
    return told.success;
  };

  const tellHim = (job: Job, what: string): void => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window && !window.isDestroyed() && window.isFocused()) return;
    if (!Notification.isSupported()) return;
    const notice = new Notification({ title: taskOf(job.task)?.title ?? 'a job', body: what });
    notice.on('click', () => {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win || win.isDestroyed()) return;
      win.show();
      win.focus();
      win.webContents.send(MENDER_ATTEND_CHANNEL, job.task);
    });
    notice.show();
  };

  const settle = (job: Job, to: Job['state'], why: string): Job => {
    const next: Job = {
      ...job,
      state: to,
      ...(to === 'done' ? { endedAt: Date.now() } : {}),
    };
    put(next);
    log.info('jobs: state', {
      area: 'jobs',
      task: job.task,
      from: job.state,
      to,
      why,
      spent: job.spent,
      cap: job.cap,
    });
    return next;
  };

  const markOf = (job: Job, working: WorkingState): string =>
    [
      ...job.pieces.map((one) => `${one.id}${one.state}${one.sentBack}`),
      job.words.length ? job.words.at(-1)!.id : 0,
      job.extras.length,
      working.told.wrote.length,
      working.told.wrote.at(-1)?.at ?? 0,
      working.told.errands.length,
    ].join('|');

  const carry = async (job: Job, working: WorkingState, pulse: Pulse): Promise<void> => {
    const mark = markOf(job, working);
    pulse.stalls = mark === pulse.mark ? pulse.stalls + 1 : 0;
    pulse.mark = mark;
    if (pulse.stalls >= STALLS) {
      settle(job, 'stalled', 'told to carry on and nothing moved');
      tellHim(job, 'It stopped getting anywhere, so I stopped sending it back in.');
      return;
    }
    const left = leftIn(job);
    const wondered = working.mood === 'asking';
    const text = [
      `The job is still going, so carry on without waiting for the person. It is after: ${job.goal}`,
      job.pieces.length === 0
        ? 'It has no pieces yet: work out what they are and add them with change_pieces.'
        : left.length
          ? `Left to do:\n${left.map(pieceSaid).join('\n')}`
          : 'Every piece has passed. Look at the whole thing once the way the person will, fix what you find, then close it with finish_job.',
      wondered
        ? 'Your last answer ended on a question. If only the person can answer it, put it with AskUserQuestion; otherwise decide it yourself and say what you chose in the summary.'
        : '',
      spentSaid(job),
    ]
      .filter(Boolean)
      .join('\n');
    pulse.quietSince = null;
    const sent = await note(job.task, text);
    log.info('jobs: sent back in', {
      area: 'jobs',
      task: job.task,
      sent,
      left: left.length,
      stalls: pulse.stalls,
    });
  };

  const sweepOne = async (job: Job, now: number): Promise<void> => {
    const pulse = pulseOf(job.task);
    if (pulse.carrying) return;
    if (!taskOf(job.task)) {
      settle(job, 'paused', 'its session is gone');
      return;
    }
    const working = peek(agents.working(job.task));
    const still =
      (working.mood === 'resting' || working.mood === 'empty' || working.mood === 'asking') &&
      !working.asking &&
      !working.failure &&
      !working.queued.length;
    if (!still) {
      pulse.quietSince = null;
      return;
    }
    if (working.mood === 'resting' && working.told.ended === 'stopped') {
      settle(job, 'paused', 'he stopped it');
      return;
    }
    if (working.told.errands.some((one) => one.running)) return;
    const moods = peek(agents.moods());
    if (crew.crewOf(job.task).some((one) => ['working', 'arriving'].includes(moods[one.id] ?? '')))
      return;
    pulse.quietSince ??= now;
    const wait = working.told.deeds.some((one) => one.background && one.running)
      ? BACKGROUND_MS
      : STILL_MS;
    if (now - pulse.quietSince < wait) return;
    pulse.carrying = true;
    try {
      await carry(peek(state)[job.task] ?? job, working, pulse);
    } finally {
      pulse.carrying = false;
    }
  };

  /* ---- the cap --------------------------------------------------------------- */

  const members = (job: Job): string[] => [job.task, ...crew.crewOf(job.task).map((one) => one.id)];

  /** How much of a window one unit of spend is worth, as the meter last had it. */
  const readUnit = async (now: number): Promise<number | null> => {
    /* A dev instance can say what a unit is worth, so the cap can be driven
       without burning a real window. */
    const forced = Number(process.env.MENDER_JOB_UNIT);
    if (forced > 0) return forced;
    const window = (await fiveHours.reading())?.fiveHour;
    if (!window) return unit;
    const whole = await usage.since(window.resetsAt - FIVE_HOURS_MS, now);
    const total = whole.reduce((sum, one) => sum + one.weighted, 0);
    /* Just after a reset the meter reads nearly nothing and says nothing
       about what a unit is worth, so what it said before stands. */
    if (total <= 0 || window.utilization < 0.02) return unit;
    return window.utilization / total;
  };

  const meter = async (): Promise<void> => {
    const live = Object.values(peek(state)).filter(
      (one) => one.state === 'going' || one.state === 'capped'
    );
    if (!live.length) return;
    const now = Date.now();
    unit = await readUnit(now);
    if (unit === null) {
      log.warn('jobs: no meter to hold a cap against', { area: 'jobs', jobs: live.length });
      return;
    }
    const sessions = new Map(agents.claudeSessions().map((one) => [one.task, one.session]));
    for (const { task } of live) {
      const pulse = pulseOf(task);
      const who = members(peek(state)[task]!).flatMap((one) => sessions.get(one) ?? []);
      const until = now - 2_000;
      const spends = await usage.since(pulse.meteredAt, until);
      const took = spends
        .filter((one) => who.includes(one.session))
        .reduce((sum, one) => sum + one.weighted, 0);
      pulse.meteredAt = until + 1;
      let job = peek(state)[task];
      if (!job) continue;
      if (took > 0 || !job.metered) {
        job = { ...job, spent: job.spent + took * unit, metered: true };
        put(job);
      }
      await holdTo(job, pulse);
    }
  };

  const holdTo = async (job: Job, pulse: Pulse): Promise<void> => {
    const word = capWord(job.spent, job.cap);
    if (word === 'fine') return;
    if (word === 'landing') {
      if (pulse.landing || job.state !== 'going') return;
      pulse.landing = true;
      await note(
        job.task,
        `This job is close to its cap. ${spentSaid(job)} Start nothing new. Finish and check what is half done, drop the rest with change_pieces, and get ready to close it.`
      );
      return;
    }
    if (job.state === 'going') {
      settle(job, 'capped', 'the cap was reached');
      tellHim(job, `It has used the ${percent(job.cap)} you gave it, so it is wrapping up.`);
      await note(
        job.task,
        `This job has reached its cap. ${spentSaid(job)} Send nobody else out. Leave what is there working, commit what is good, and close it now with finish_job, with short set if pieces are left. It is stopped by force if it runs much further. Only the person can raise the cap.`
      );
      return;
    }
    if (word !== 'far-over') return;
    const moods = peek(agents.moods());
    for (const one of members(job)) {
      if (moods[one] !== 'working' && moods[one] !== 'arriving') continue;
      crew.stopping(one);
      const done = await agents.hush(one, false, true);
      log.warn('jobs: stopped past its cap', {
        area: 'jobs',
        task: one,
        job: job.task,
        stopped: done.success,
        spent: job.spent,
        cap: job.cap,
      });
    }
    settle(job, 'paused', 'ran well past its cap');
  };

  let sweeping = false;
  const sweep = setInterval(() => {
    const now = Date.now();
    if (sweeping || (now - born < BOOT_MS && !process.env.MENDER_JOB_UNIT)) return;
    sweeping = true;
    void (async () => {
      for (const job of Object.values(peek(state))) {
        if (job.state === 'going') await sweepOne(job, now);
      }
    })()
      .catch((error: unknown) =>
        log.error('jobs: sweep failed', { area: 'jobs', error: String(error) })
      )
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_MS);

  let metering = false;
  const meters = setInterval(
    () => {
      if (metering) return;
      metering = true;
      void meter()
        .catch((error: unknown) =>
          log.error('jobs: meter failed', { area: 'jobs', error: String(error) })
        )
        .finally(() => {
          metering = false;
        });
    },
    process.env.MENDER_JOB_UNIT ? 5_000 : METER_MS
  );
  scope.add(() => {
    clearInterval(sweep);
    clearInterval(meters);
    if (saving) {
      clearTimeout(saving);
      writeOut();
    }
  });

  /* ---- what the team can do with it ----------------------------------------- */

  const wake = (job: Job): void => {
    const pulse = pulseOf(job.task);
    pulse.stalls = 0;
    pulse.mark = '';
    pulse.quietSince = null;
    pulse.landing = false;
    if (job.state !== 'going') pulse.meteredAt = Date.now();
  };

  const tasteSaid = (): string => {
    if (!taste.length) return '';
    const lately = taste.slice(-40);
    const said = (rule: Ruling['rule']) =>
      lately
        .filter((one) => one.rule === rule)
        .map((one) => `${one.title} (${one.about})`)
        .join('; ');
    const kept = said('kept');
    const refused = said('refused');
    return `\n\nWhat the person has said about ideas nobody asked for, in any project.${kept ? ` Kept: ${kept}.` : ''}${refused ? ` Turned down: ${refused}.` : ''}`;
  };

  const jobs: Jobs = {
    all: () => state,
    of,
    owns: (task) => Boolean(peek(state)[task]),
    going: (task) => peek(state)[task]?.state === 'going',

    begin(task, goal, pieces, cap) {
      const have = peek(state)[task];
      if (have && have.state !== 'done') {
        return {
          ok: false,
          text: `this session already has a job on ("${have.goal}", ${have.state}). change_pieces alters it, carry_on_job picks it back up, finish_job closes it.`,
        };
      }
      if (taskOf(task)?.under && of(task)) {
        return {
          ok: false,
          text: 'you are part of a job already; its owner decides what is in it.',
        };
      }
      if (!goal.trim()) return { ok: false, text: 'say what the job is after.' };
      const job: Job = {
        task,
        goal: goal.trim(),
        state: 'going',
        pieces: freshPieces({ pieces: [] }, pieces),
        words: [],
        extras: [],
        cap: cap && cap > 0 ? Math.min(cap, 10) : DEFAULT_CAP,
        spent: 0,
        metered: false,
        startedAt: Date.now(),
      };
      pulses.delete(task);
      for (const key of heard.keys()) if (key.startsWith(`${task}:`)) heard.delete(key);
      pulseOf(task);
      put(job);
      log.info('jobs: begun', {
        area: 'jobs',
        task,
        pieces: job.pieces.length,
        cap: job.cap,
      });
      return {
        ok: true,
        text: `the job is open, with ${job.pieces.length} pieces and a cap of ${percent(job.cap)} of a five-hour window.\n${job.pieces.map(pieceSaid).join('\n')}\nThe village sends you back in whenever you stop with pieces left, until finish_job or the cap.${tasteSaid()}`,
      };
    },

    read(task, who) {
      const job = of(task);
      if (!job) return none;
      return {
        ok: true,
        text: [
          `After: ${job.goal}`,
          `It is ${job.state}. ${spentSaid(job)}`,
          `Pieces:\n${job.pieces.map(pieceSaid).join('\n') || 'none yet'}`,
          job.extras.length
            ? `Extras:\n${job.extras.map((one) => `- ${one.title} [${one.state}]: ${one.about}${one.where ? ` (${one.where})` : ''}`).join('\n')}`
            : '',
          job.words.length
            ? `The last things said:\n${job.words
                .slice(-15)
                .map((one) => `- ${one.who}: ${one.text}`)
                .join('\n')}`
            : 'Nobody has said anything yet.',
        ]
          .filter(Boolean)
          .join('\n\n')
          .concat(who ? (newWords(job, who), '') : ''),
      };
    },

    say(task, who, text) {
      if (!text.trim()) return { ok: false, text: 'say something.' };
      return change_(task, who, (job) => ({
        job: withWord(job, who, text.trim()),
        text: 'said.',
      }));
    },

    change(task, add, drop) {
      return change_(task, undefined, (job) => {
        const missing = drop.filter((one) => !pieceIn(job, one));
        if (missing.length) return noPiece(job, missing.join(', '));
        const gone = new Set(drop.map((one) => pieceIn(job, one)!.id));
        const fresh = freshPieces(job, add);
        const next: Job = {
          ...job,
          pieces: [
            ...job.pieces.map((one) =>
              gone.has(one.id) ? { ...one, state: 'dropped' as const } : one
            ),
            ...fresh,
          ],
        };
        return { job: next, text: `now:\n${next.pieces.map(pieceSaid).join('\n')}` };
      });
    },

    take(task, which, who) {
      return change_(task, who, (job) => {
        const piece = pieceIn(job, which);
        if (!piece) return noPiece(job, which);
        if (job.state !== 'going')
          return `the job is ${job.state}, so nothing new is being taken on.`;
        if (piece.state === 'doing' && piece.by && piece.by !== who)
          return `${piece.by} already has ${piece.id}.`;
        if (piece.state === 'dropped') return `${piece.id} was dropped.`;
        const { passedBy: _was, ...rest } = piece;
        return {
          job: withPiece(job, { ...rest, state: 'doing', by: who }),
          text: `${piece.id} is yours. Done means: ${piece.done}${piece.found ? ` It was sent back for: ${piece.found}` : ''}`,
        };
      });
    },

    handOver(task, which, who, what) {
      return change_(task, who, (job) => {
        const piece = pieceIn(job, which);
        if (!piece) return noPiece(job, which);
        return {
          job: withWord(
            withPiece(job, { ...piece, state: 'checking', by: who }),
            who,
            `${piece.title} is ready to be tried. ${what}`.trim()
          ),
          text: `${piece.id} is waiting on somebody who did not build it to try it.`,
        };
      });
    },

    judge(task, which, who, pass, found) {
      return change_(task, who, (job) => {
        const piece = pieceIn(job, which);
        if (!piece) return noPiece(job, which);
        if (!found.trim()) return 'say what you did to try it and what you found.';
        if (piece.state !== 'checking')
          return `${piece.id} is ${piece.state}, not waiting to be checked. Whoever built it calls hand_over_piece first.`;
        if (pass && !mayPass(piece, who))
          return `${who} built ${piece.id}, so ${who} cannot pass it. Send a fresh helper that has not seen how it was built.`;
        const next: Piece = pass
          ? { ...piece, state: 'passed', passedBy: who, found: found.trim() }
          : { ...piece, state: 'todo', sentBack: piece.sentBack + 1, found: found.trim() };
        log.info('jobs: judged', {
          area: 'jobs',
          task: job.task,
          piece: piece.id,
          pass,
          sentBack: next.sentBack,
        });
        return {
          job: withWord(
            withPiece(job, next),
            who,
            `${piece.title}: ${pass ? 'passed' : 'sent back'}. ${found.trim()}`
          ),
          text: pass
            ? `${piece.id} passed.`
            : `${piece.id} is back on the list.${next.sentBack >= 3 ? ' It has come back three times: try it a different way, or with a stronger model, rather than the same fix again.' : ''}`,
        };
      });
    },

    offer(task, { title, about, where, who }) {
      if (!title.trim()) return { ok: false, text: 'say what it is.' };
      return change_(task, who, (job) => ({
        job: {
          ...job,
          extras: [
            ...job.extras,
            {
              id: randomUUID().slice(0, 8),
              title: title.trim(),
              about: about.trim(),
              ...(where?.trim() ? { where: where.trim() } : {}),
              ...(who ? { by: who } : {}),
              state: 'offered' as const,
            },
          ],
        },
        text: 'it is laid out for the person to try, keep or turn down. It stays out of the real thing until they keep it.',
      }));
    },

    finish(task, summary, short) {
      const job = peek(state)[task];
      if (!job) return of(task) ? { ok: false, text: 'only its owner closes a job.' } : none;
      const left = leftIn(job);
      if (left.length && !short) {
        return {
          ok: false,
          text: `not closed, these have not passed:\n${left.map(pieceSaid).join('\n')}\nFinish them, drop them with change_pieces, or close it with short set and say plainly in the summary what is missing.`,
        };
      }
      settle(
        { ...job, summary: summary.trim() },
        'done',
        short ? 'closed short' : 'every piece passed'
      );
      return {
        ok: true,
        text: `closed. ${spentSaid(job)} Now tell the person, briefly: what they have, how it was checked, anything missing${job.extras.length ? ', and that there are extras to look at' : ''}.`,
      };
    },

    pause(task) {
      const job = of(task);
      if (!job) return none;
      if (job.state === 'done') return { ok: false, text: 'it is already closed.' };
      settle(job, 'paused', 'asked to');
      return { ok: true, text: 'paused. carry_on_job picks it back up.' };
    },

    resume(task, cap) {
      const job = of(task);
      if (!job) return none;
      if (job.state === 'done')
        return { ok: false, text: 'that one is closed; start_job opens another.' };
      const next = { ...job, cap: cap && cap > 0 ? Math.min(cap, 10) : job.cap };
      if (capWord(next.spent, next.cap) === 'over' || capWord(next.spent, next.cap) === 'far-over')
        return {
          ok: false,
          text: `it has used its cap. ${spentSaid(next)} It needs a higher one, and only the person can say so.`,
        };
      wake(next);
      settle(next, 'going', 'picked back up');
      return { ok: true, text: `it is going again. ${spentSaid(next)}` };
    },

    async rule(task, extra, rule) {
      const job = peek(state)[task];
      const one = job?.extras.find((each) => each.id === extra);
      if (!job || !one) return { ok: false, text: 'that one is gone.' };
      if (rule === 'try') {
        const sent = await note(
          task,
          `The person wants to try the extra "${one.title}" (${one.about}${one.where ? `, ${one.where}` : ''}). Get it up in front of them running, still apart from the real thing, and say in a line what to look at.`
        );
        return { ok: sent, text: sent ? 'getting it up for you' : 'nobody in there took that' };
      }
      const kept = rule === 'keep';
      taste = [
        ...taste,
        {
          title: one.title,
          about: one.about,
          rule: kept ? ('kept' as const) : ('refused' as const),
          at: Date.now(),
        },
      ].slice(-200);
      void store.set(TASTE_KEY, taste as unknown as never);
      const ruled: Job = {
        ...job,
        extras: job.extras.map((each) =>
          each.id === extra ? { ...each, state: kept ? 'kept' : 'refused' } : each
        ),
      };
      if (!kept) {
        put(ruled);
        return { ok: true, text: 'gone, and it will remember' };
      }
      const next: Job = {
        ...ruled,
        pieces: [
          ...ruled.pieces,
          ...freshPieces(ruled, [
            {
              title: one.title,
              done: `${one.about} It is part of the real thing now, and somebody who did not build it has used it there.`,
            },
          ]),
        ],
        /* Keeping one after the job ran its cap out is him asking for a little more. */
        cap: Math.max(ruled.cap, ruled.spent + 0.15),
      };
      wake(next);
      settle(next, 'going', 'an extra was kept');
      const sent = await note(
        task,
        `The person is keeping the extra "${one.title}". It is a piece of the job now: build it into the real thing properly, have it checked like the others, and close the job again.`
      );
      return { ok: sent, text: sent ? 'building it in' : 'nobody in there took that' };
    },
  };
  return jobs;
}
