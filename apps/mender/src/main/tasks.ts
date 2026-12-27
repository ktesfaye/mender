import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { LOCAL_HOST_REF } from '@emdash/core/primitives/host/api';
import { createJsonFileKeyValueStore } from '@emdash/core/primitives/kv/node';
import { parseNativeAbsolute } from '@emdash/core/primitives/path/api';
import type { ActiveRootStatus } from '@emdash/core/runtimes/file-search/api';
import { shortName } from '@emdash/core/runtimes/git/api';
import type { WorkspaceRecord } from '@emdash/core/runtimes/workspace-registry/api';
import { log } from '@emdash/shared/logger';
import { ReplicaState } from '@emdash/wire/live';
import { cell, type Cell } from '@emdash/wire/state';
import { app } from 'electron';
import type { AppSettings } from './app-settings';
import {
  adoptClaudeSession,
  claudeProjectDirName,
  listClaudeSessions,
  listClaudeSessionsElsewhere,
  forgetClaudeSession,
  readClaudeTurns,
  type ClaudeCliSession,
  type ClaudeTurn,
} from './claude-cli-history';
import { lost, noteCaught, swallow, trackOp } from './ops';
import { createPastSessions, type PastTold } from './past-sessions';
import type { Project, Projects } from './projects';
import type { MenderRuntimes } from './runtimes';

/**
 * The tasks, which are the sessions.
 *
 * A task works in the project's own folder, alongside every other session in
 * that project, the way several Claude Code terminals opened in one checkout
 * do. The agents are left to stay out of each other's way. A task can instead
 * be a checkout of its own, its own branch and its own worktree, when that is
 * asked for on purpose; that is the only time anything is cut.
 *
 * It may also stand in one of its district's buildings, and when it does the
 * island lights up for it. That is decoration. A project can have more
 * sessions than its district has houses, and a session without one is in no
 * way lesser.
 *
 * Cutting the worktree is emdash's, not ours. Its registry owns the pipeline
 * that inspects the repository, resolves the base, adds the worktree under an
 * exclusive claim and verifies it, and owns tearing it down again with whatever
 * was running inside it. We name the thing and say where it goes.
 */
export interface Task {
  readonly id: string;
  /** The project whose district it stands in. */
  readonly project: string;
  /** What it was cut as, which is what the branch is made of. */
  readonly name: string;
  /** What it is called now: the agent's own name for it, or his. */
  readonly title: string;
  /** Set once he has named it himself, so nothing renames it back. */
  readonly named?: boolean;
  /** Who works in here. Whoever it was when it started, until he says otherwise. */
  readonly agent?: string;
  /** What they think with. Handed to the session when it starts. */
  readonly model?: string | null;
  readonly branch: string;
  /** What it was cut from. The board measures what was done in here from it. */
  readonly base?: string | null;
  /** Which of the district's buildings it stands in, if it got one. */
  readonly slot: number | null;
  /** The worktree, as the filesystem spells it. */
  readonly path: string;
  readonly startedAt: string;
  /** `terminal` for a session whose board is the agent's own CLI in a real
      terminal, `shell` for a plain login shell. Unset means the ordinary
      chat yard. */
  readonly kind?: 'chat' | 'terminal' | 'shell';
  /** A pull request picked by hand, in place of matching this session's
      branch. */
  readonly pull?: string;
  /** Works in the project's own folder alongside everybody else, rather than
      a worktree of its own. There is nothing to cut and nothing to tear
      down: taking it off the rail leaves every file exactly where it is. */
  readonly shared?: boolean;
  /** The isolated workspace it works in. Every session in one shares its
      worktree and its branch, and taking one of them down leaves the
      worktree standing for the rest. */
  readonly workspace?: string;
  /** A lead: supervises other sessions and is kept from touching code. */
  readonly lead?: boolean;
  /** The lead this session is crew under, by its task id. */
  readonly under?: string;
}

/**
 * An isolated workspace: the project cut into a worktree of its own, on a
 * branch of its own, holding whatever sessions are working in it, none
 * included. The worktree is the registry's, under this same id, and it lives
 * until the workspace is taken down on purpose, not when its last session
 * goes.
 */
export interface Workspace {
  readonly id: string;
  readonly project: string;
  /** What its signboard says. */
  readonly name: string;
  readonly branch: string;
  readonly base?: string | null;
  readonly path: string;
  readonly startedAt: string;
}

/**
 * A session that has been taken down, remembered for the ledger.
 *
 * The worktree is gone and the task record with it, so this is what is left
 * to say about it: what it was called, what branch it was, and when. Its
 * conversation is not stored here: it is the agent's own transcript, found
 * again by `session`, since everything else that knew which one was whose
 * goes when the session comes down.
 */
export interface HistoryEntry {
  readonly id: string;
  readonly project: string;
  readonly title: string;
  readonly branch: string;
  readonly endedAt: string;
  /** The agent's own id for the conversation. Absent on ones that ended
      before it was written down, and where the agent never gave one. */
  readonly session?: string;
}

export type TaskError =
  | { kind: 'no-such-project' }
  | { kind: 'nameless' }
  | { kind: 'already-here'; name: string }
  | { kind: 'taken' }
  /** The one being forked from is gone. */
  | { kind: 'no-such-task' }
  /** The registry refused, and this is what it said. */
  | { kind: 'refused'; because: string };

export interface Tasks {
  list(project?: string): Promise<Task[]>;
  /** Every session, as it changes, for whoever is showing them. */
  watch(): Cell<Task[]>;
  begin(
    project: string,
    name: string,
    slot: number | null,
    kind?: 'chat' | 'terminal' | 'shell',
    /** An existing branch to stand the session on, instead of cutting a
        fresh one out of the name. `createWorktree` reuses it rather than
        cutting from a base ref when it finds one already there. */
    branch?: string,
    /** Its own worktree on its own branch. Without it, and without a
        branch to stand on, the session works in the project's own folder. */
    isolated?: boolean,
    /** An isolated workspace already standing, to work in beside whoever
        else is in there. Outranks both of the above. */
    workspace?: string,
    /** Who works in it. Without it, whoever a fresh session starts with. */
    agent?: string
  ): Promise<{ success: true; data: Task } | { success: false; error: TaskError }>;
  /** Every isolated workspace, as it changes. */
  watchWorkspaces(): Cell<Workspace[]>;
  workspaces(project?: string): Promise<Workspace[]>;
  /** A new isolated workspace with nobody in it yet. */
  cutWorkspace(
    project: string,
    name?: string
  ): Promise<{ success: true; data: Workspace } | { success: false; error: TaskError }>;
  /** What deleting a workspace would throw away. */
  dropCost(id: string): Promise<{
    sessions: number;
    uncommitted: number;
    unshared: number;
    branch: string;
  }>;
  /** Deletes a workspace entirely: its worktree, its branch, and every
      session in it. */
  dropWorkspace(id: string): Promise<void>;
  /** Writes something else on its signboard. Its branch keeps its name. */
  renameWorkspace(id: string, name: string): Promise<void>;
  /** The branches this project's checkout already knows about, for the
      naming step to offer alongside a fresh one. */
  branches(project: string): Promise<string[]>;
  /** Every past session the Claude Code CLI has kept for this project's own
      checkout path, for the naming step to offer as a thing to pick up
      instead of starting blank. */
  claudeHistory(project: string, workspace?: string): Promise<ClaudeCliSession[]>;
  /** What one of those came to, in turns and in a sentence or two. */
  claudeTold(
    project: string,
    id: string,
    mtimeMs: number,
    dir?: string,
    workspace?: string
  ): Promise<PastTold>;
  /** Every past session had in any other folder on this machine. */
  claudeElsewhere(project: string, workspace?: string): Promise<ClaudeCliSession[]>;
  /** Brings one of those over into this project's own, to be resumed here. */
  claudeAdopt(project: string, dir: string, id: string, workspace?: string): Promise<void>;
  /** The script that failed setting this task's worktree up, if any is still
      unresolved — read off the workspace registry's own record, never
      guessed. */
  setupFailure(id: string): Promise<{ script: string; message: string } | null>;
  /** Runs that script again. Its own failure lands back on `setupFailure`
      the next time it is read; this never fails the call itself, the same
      way the registry never fails activation over a script. */
  retrySetup(id: string): Promise<void>;
  /** Picks a pull request for this session by hand. */
  linkPull(id: string, url: string): Promise<Task[]>;
  unlinkPull(id: string): Promise<Task[]>;
  /**
   * What is in that checkout, by name, nearest first.
   *
   * For naming a file on the line you write on rather than typing the whole
   * way to it from memory.
   */
  files(id: string, like: string): Promise<string[]>;
  /** Called something else by him, and it sticks. */
  rename(id: string, title: string): Promise<Task[]>;
  /** Called something else by whoever is working in it, which his name outranks. */
  retitle(id: string, title: string): Promise<void>;
  /** Somebody else works here now. */
  rehand(id: string, agent: string): Promise<Task[]>;
  /** Make a session a lead, or crew under one (`under: null` takes it off). */
  setRole(id: string, role: { lead?: boolean; under?: string | null }): Promise<Task[]>;
  /** Turns a session nobody has spoken to yet into its own terminal — the
      agent's raw CLI rather than a chat. A no-op once it is awake. */
  retool(id: string): Promise<Task[]>;
  /** What whoever is in here thinks with, next time they start. */
  remodel(id: string, model: string | null): Promise<Task[]>;
  abandon(id: string, unoffered?: boolean): Promise<Task[]>;
  /**
   * The one just taken down in this project, if putting it back up is still
   * on offer — kept for the rest of this sitting, on disk nowhere.
   */
  revivable(project: string): { title: string } | null;
  /**
   * Told the agent's own session id as a session comes down. Answers whether
   * it is being held to be put back up, in which case what was said in it is
   * not forgotten yet: that waits until it falls off the end of what can be
   * put back, or the next time the app starts.
   */
  holds(task: string, session: string): boolean;
  /** Every session taken down in this project, newest first. */
  history(project: string): Promise<HistoryEntry[]>;
  /** Writes down which of the agent's own conversations an ended session had. */
  hadSession(task: string, session: string): Promise<void>;
  /** What was said in an ended session, oldest first, or null once it is gone. */
  readEnded(task: string): Promise<ClaudeTurn[] | null>;
  /** Cuts a fresh worktree from that same branch and stands it back up. */
  revive(
    project: string
  ): Promise<
    | { success: true; data: { task: Task; session: string | null } }
    | { success: false; error: TaskError }
  >;
  /**
   * A new session, its own worktree cut from the branch as it stands.
   *
   * The original is left alone — this only ever adds a lantern, never takes
   * one away. What it was carrying in when it was cut is somebody else's to
   * say, once the worktree is real.
   */
  fork(id: string): Promise<{ success: true; data: Task } | { success: false; error: TaskError }>;
  /** Take down every session in one project, for when the project is forgotten. */
  sweep(project: string): Promise<void>;
  /** Whoever is lodging in a session's building when it comes down, taken
   *  down or swept alike, so nothing goes on answering for a place that no
   *  longer exists. Set after construction, same reason as `Projects.sweeps`:
   *  the two need each other and one has to be told second. */
  onGone(hook: (task: string, forget: boolean) => void): void;
  /** Lets go of what was worked out about a Claude session now forgotten. */
  forgetPast(id: string): Promise<void>;
  /** Whether what was said in this session goes with it when it ends. */
  forgets(task: string): Promise<boolean>;
  dispose(): Promise<void>;
}

/** How many sessions taken down in one project can still be put back up. */
const HELD = 10;

/** A session taken down, held so it can be put back up. */
interface Held {
  task: Task;
  /** Whether what was said in it is forgotten once it falls off. */
  forget: boolean;
  /** The agent's own session id, once the agent has said it. */
  session?: string;
}

/** How many names a checkout offers up at once. */
const NAMES = 12;

const KEY = 'tasks';
const WORKSPACES_KEY = 'workspaces';
const HISTORY_KEY = 'history';
/** How many ended sessions the ledger keeps before the oldest fall off. */
const HISTORY_KEPT = 200;

export function createTasks(
  runtimes: MenderRuntimes,
  projects: Projects,
  appSettings: AppSettings
): Tasks {
  const store = createJsonFileKeyValueStore({ path: join(userDataDir(), 'tasks.json') });
  const historyStore = createJsonFileKeyValueStore({ path: join(userDataDir(), 'history.json') });
  const past = createPastSessions(runtimes.env);

  const allHistory = async (): Promise<HistoryEntry[]> => {
    const loaded = await historyStore.get(HISTORY_KEY);
    if (!loaded.success || !Array.isArray(loaded.data)) return [];
    return loaded.data as unknown as HistoryEntry[];
  };

  /** One at a time, so sessions ending together never write back each other's. */
  let ledger: Promise<unknown> = Promise.resolve();
  const inLedger = (change: (entries: HistoryEntry[]) => HistoryEntry[]): Promise<void> => {
    const next = ledger.then(async () => {
      await historyStore.set(HISTORY_KEY, change(await allHistory()) as unknown as never);
    });
    ledger = next.catch(swallow(log, 'ended sessions write'));
    return next;
  };

  /** Remembers a session that just came down, newest first, capped. */
  const remember = (entry: HistoryEntry): Promise<void> =>
    inLedger((entries) => [entry, ...entries].slice(0, HISTORY_KEPT));
  const standing = cell<Task[]>([], { name: 'tasks:all' });
  /* Which checkouts have had their contents read. Holding one of these open is
     what keeps that worktree's index alive and watched. */
  const indexed = new Map<string, ReplicaState<ActiveRootStatus>>();
  /* The sessions just taken down in each project, newest last, for the rest
     of this sitting — not written to disk, so a restart forgets them the same
     way the agent itself is not woken back up by a restart either. Each keeps
     the agent's own session id once it is known, so putting it back up picks
     its conversation back up rather than starting a blank one. */
  const lastTakenDown = new Map<string, Held[]>();
  /* Transcripts a project would have forgotten straight away, held back only
     so a reopen can bring them back. Written down so that if the app goes
     before they are let go, the next start forgets them instead. */
  const pending = createJsonFileKeyValueStore({ path: join(userDataDir(), 'held.json') });
  const PENDING_KEY = 'forget';
  const pendingNow = (): string[] =>
    [...lastTakenDown.values()]
      .flat()
      .filter((each) => each.forget && each.session)
      .map((each) => each.session as string);
  const notePending = (): void =>
    void pending
      .set(PENDING_KEY, pendingNow() as unknown as never)
      .catch(swallow(log, 'pending forget write'));
  /** Something held falls off without being put back: what it was holding
      back from being forgotten goes now. */
  const release = (held: Held): void => {
    if (!held.forget || !held.session) return;
    const session = held.session;
    void past.forget(session);
    void forgetClaudeSession(session).catch(swallow(log, 'forget transcript'));
  };
  void (async () => {
    const loaded = await pending.get(PENDING_KEY).catch(() => null);
    const left: unknown = loaded?.success ? loaded.data : null;
    if (!Array.isArray(left) || !left.length) return;
    log.info('tasks: forgetting what was held at the last close', {
      area: 'tasks',
      sessions: left.length,
    });
    await pending.set(PENDING_KEY, [] as unknown as never);
    for (const session of left) {
      if (typeof session !== 'string') continue;
      void past.forget(session);
      void forgetClaudeSession(session).catch(swallow(log, 'forget transcript at start'));
    }
  })();
  /** Told once a session's building is gone, so its lodger can be let go too. */
  let gone: ((task: string, forget: boolean) => void) | undefined;

  const raw = async (): Promise<Task[]> => {
    const loaded = await store.get(KEY);
    if (!loaded.success || !Array.isArray(loaded.data)) return [];
    // Tasks written before a session had a name of its own still answer to
    // the one they were cut under.
    return (loaded.data as unknown as Task[]).map((task) => ({
      ...task,
      title: task.title || task.name,
      slot: task.slot ?? null,
    }));
  };

  const rawWorkspaces = async (): Promise<Workspace[]> => {
    const loaded = await store.get(WORKSPACES_KEY);
    if (!loaded.success || !Array.isArray(loaded.data)) return [];
    return loaded.data as unknown as Workspace[];
  };

  /* A session cut into its own worktree before a worktree could hold more
     than one session was its own workspace all along, under its own id, so
     that is what it becomes: the same worktree, a signboard of its own, and
     the session standing in it. Done once, the first time anything asks. */
  let settled: Promise<void> | undefined;
  const settle = (): Promise<void> =>
    (settled ??= (async () => {
      const tasks = await raw();
      const lone = tasks.filter((task) => !task.shared && !task.workspace);
      if (!lone.length) return;
      const had = await rawWorkspaces();
      const made: Workspace[] = lone
        .filter((task) => !had.some((each) => each.id === task.id))
        .map((task) => ({
          id: task.id,
          project: task.project,
          name: signboardFor(task.branch),
          branch: task.branch,
          base: task.base ?? null,
          path: task.path,
          startedAt: task.startedAt,
        }));
      await store.set(WORKSPACES_KEY, [...had, ...made] as unknown as never);
      await store.set(
        KEY,
        tasks.map((task) =>
          !task.shared && !task.workspace ? { ...task, workspace: task.id } : task
        ) as unknown as never
      );
    })());

  const all = async (): Promise<Task[]> => {
    await settle();
    return await raw();
  };

  const standingWorkspaces = cell<Workspace[]>([], { name: 'tasks:workspaces' });

  /** Every workspace whose worktree is still on disk. One cleared from under
      the village, by hand or from the windmill, is simply not there any more. */
  const allWorkspaces = async (): Promise<Workspace[]> => {
    await settle();
    return (await rawWorkspaces()).filter((each) => existsSync(each.path));
  };

  /** The folder the CLI's sessions are kept for: the workspace you are
      standing in, else the project's own checkout. */
  const claudeFolder = async (project: string, workspace?: string): Promise<string | null> => {
    const found = (await projects.list()).find((candidate) => candidate.id === project);
    if (!found) return null;
    if (!workspace) return found.path;
    return (await allWorkspaces()).find((each) => each.id === workspace)?.path ?? found.path;
  };

  const saveWorkspaces = async (list: Workspace[]): Promise<Workspace[]> => {
    await store.set(WORKSPACES_KEY, list as unknown as never);
    standingWorkspaces.set(list.filter((each) => existsSync(each.path)));
    return list;
  };

  /**
   * Cuts a worktree for a new workspace and writes it down.
   *
   * From the branch the project calls home unless told otherwise, onto
   * `branch`, which `createWorktree` reuses rather than cutting from the base
   * when it already exists.
   */
  const cut = async (
    found: Project,
    name: string,
    branch: string,
    from?: string | null
  ): Promise<{ success: true; data: Workspace } | { success: false; error: TaskError }> =>
    trackOp(log, 'workspace cut', { area: 'tasks' }, async (op) => {
      if (found.folderOnly) {
        return fail({
          kind: 'refused',
          because: `${found.name} is a plain folder with no repository, so there is nothing to cut a copy from.`,
        });
      }
      const repository = await op.stage('repository', () => repositoryOf(runtimes, found));
      if (!repository.success) return repository;

      const parsed = parseNativeAbsolute(found.path);
      if (!parsed.success) return fail({ kind: 'refused', because: 'that checkout has moved.' });
      // A task starts from the branch the project calls home, not from whatever
      // happens to be checked out. A repository made with `git init` and pushed
      // up rather than cloned has no remote HEAD pointer to ask, so the next
      // fallback is the branch the project's own checkout is actually on, and
      // only a detached checkout falls all the way back to HEAD itself.
      let baseRef = from;
      if (!baseRef) {
        const asked = await op.stage('getDefaultBranch', () =>
          runtimes.git.repository.getDefaultBranch({
            repository: parsed.data,
            remote: 'origin',
          })
        );
        baseRef =
          (asked.success && asked.data.branch) ||
          (await op.stage('currentBranch', () => currentBranch(runtimes, parsed.data))) ||
          'HEAD';
      }

      /* Under the folder's own name, not the project's: a project renamed on
       the island is not a reason for its next worktree to live somewhere
       else from its last. */
      const path = join(
        await worktreeRoot(appSettings),
        basename(found.path),
        branch.replaceAll('/', '-')
      );
      const made = await op.stage('createWorktree', () =>
        runtimes.workspaces.createWorktree(
          {
            workspaceId: crypto.randomUUID(),
            repositoryId: repository.data,
            branch,
            baseRef,
            path,
            preservePatterns: [],
          },
          // Cutting a worktree copies a repository's whole working tree and then
          // runs whatever that project does to make a checkout usable. On a big
          // one that is minutes, not seconds.
          { timeoutMs: 0 }
        )
      );
      if (!made.success) return fail({ kind: 'refused', because: whatItSaid(made.error) });

      // A project that says who its commits go out as writes that into the
      // worktree's own git config, not the machine's — so it holds only here,
      // and never leaks into a session cut from a different project.
      if (found.gitName || found.gitEmail) {
        await op.stage('identity', () =>
          identityIn(runtimes, made.data.path, found.gitName, found.gitEmail)
        );
      }

      // Whatever the project says runs on a fresh worktree runs now: prepare
      // gates on completing (the registry's own session-gating point), setup
      // and run keep going after. A script failure is a notice on the
      // registry's own record, never a reason this session fails to start —
      // an agent staring at a checkout that never ran `npm install` is still
      // better than no session at all.
      try {
        await op.stage('activateWorkspace', () =>
          runtimes.workspaces.activateWorkspace({ workspaceId: made.data.id }, { timeoutMs: 0 })
        );
      } catch (caught) {
        noteCaught('tasks.ts:512', caught);
        // Nothing this call can do about a registry that would not answer;
        // the stage has already written down how it failed.
      }

      const workspace: Workspace = {
        id: made.data.id,
        project: found.id,
        name,
        branch,
        base: baseRef === 'HEAD' ? null : baseRef,
        path: made.data.path,
        startedAt: new Date().toISOString(),
      };
      await op.stage('save', async () => saveWorkspaces([...(await rawWorkspaces()), workspace]));
      return { success: true as const, data: workspace };
    });

  /** A session standing in a workspace, beside whoever else is in there. */
  const into = (
    workspace: Workspace,
    rest: Omit<Task, 'id' | 'project' | 'branch' | 'base' | 'path' | 'startedAt' | 'workspace'>
  ): Task => ({
    ...rest,
    id: crypto.randomUUID(),
    project: workspace.project,
    branch: workspace.branch,
    base: workspace.base ?? null,
    path: workspace.path,
    startedAt: new Date().toISOString(),
    workspace: workspace.id,
  });

  /** Lets go of everything held for a session that has just come down. */
  const letGo = (id: string, forget = false): void => {
    indexed.get(id)?.dispose();
    indexed.delete(id);
    gone?.(id, forget);
  };

  /** Whether what was said in this project's sessions goes with them when
      they come down. It is kept, unless the project says to delete it. */
  const forgets = async (project: string): Promise<boolean> =>
    (await projects.list()).find((each) => each.id === project)?.keepsTranscripts === false;

  const save = async (tasks: Task[]): Promise<Task[]> => {
    await store.set(KEY, tasks as unknown as never);
    standing.set(tasks);
    return tasks;
  };

  /** Reads the list as it stands and writes the change back, one at a time,
      so sessions taken down together never write back each other's. */
  let writing: Promise<unknown> = Promise.resolve();
  const rewrite = (change: (tasks: Task[]) => Task[]): Promise<Task[]> => {
    const next = writing.then(async () => await save(change(await all())));
    writing = next.catch(lost('tasks.ts:568'));
    return next;
  };

  // What is on disk, published once, so anyone watching starts out right
  // rather than empty until the first thing changes.
  void all().then((tasks) => standing.set(tasks));
  void allWorkspaces().then((list) => standingWorkspaces.set(list));

  /** A session in the project's own folder, on whatever branch it is on. */
  const sharedIn = async (
    found: Project,
    rest: Omit<Task, 'id' | 'branch' | 'base' | 'path' | 'startedAt' | 'shared'>
  ): Promise<Task | null> => {
    const parsed = parseNativeAbsolute(found.path);
    if (!parsed.success) return null;
    return {
      ...rest,
      id: crypto.randomUUID(),
      branch: found.folderOnly ? '' : ((await currentBranch(runtimes, parsed.data)) ?? 'HEAD'),
      base: null,
      path: found.path,
      startedAt: new Date().toISOString(),
      shared: true,
    };
  };

  /** The branches this project's checkout already knows about. */
  const branchesOf = async (project: string): Promise<string[]> => {
    const found = (await projects.list()).find((candidate) => candidate.id === project);
    if (!found) return [];
    try {
      const env = await runtimes.env.current();
      const listed = await ran(
        'git',
        ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'],
        { cwd: found.path, env }
      );
      return listed.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    } catch (caught) {
      noteCaught('tasks.ts:610', caught);
      return [];
    }
  };

  return {
    watch: () => standing,
    watchWorkspaces: () => standingWorkspaces,

    async workspaces(project) {
      const list = await allWorkspaces();
      return project ? list.filter((each) => each.project === project) : list;
    },

    async cutWorkspace(project, name) {
      const found = (await projects.list()).find((candidate) => candidate.id === project);
      if (!found) return fail({ kind: 'no-such-project' });
      const here = (await rawWorkspaces()).filter((each) => each.project === project);
      const settings = await appSettings.checkoutSettings();
      const branches = new Set([
        ...(await branchesOf(project)),
        ...here.map((each) => each.branch),
      ]);
      const written = name?.trim();
      if (written) {
        const branch = branchFor(written, settings);
        if (here.some((each) => each.name === written) || branches.has(branch)) {
          return fail({ kind: 'already-here', name: written });
        }
        return await cut(found, written, branch);
      }
      /* Named the way a second copy of a folder is, counting on from the
         project's own folder, which is the first. */
      const folder = basename(found.path);
      for (let n = 2; ; n += 1) {
        const name = `${folder}-${n}`;
        const branch = branchFor(name, settings);
        if (here.some((each) => each.name === name) || branches.has(branch)) continue;
        return await cut(found, name, branch);
      }
    },

    async dropCost(id) {
      const workspace = (await rawWorkspaces()).find((each) => each.id === id);
      const sessions = (await all()).filter((task) => task.workspace === id).length;
      if (!workspace) return { sessions, uncommitted: 0, unshared: 0, branch: '' };
      const env = await runtimes.env.current();
      const count = async (args: string[], cwd: string): Promise<string> => {
        try {
          return (await ran('git', args, { cwd, env })).stdout;
        } catch (caught) {
          noteCaught('tasks.ts:660', caught);
          return '';
        }
      };
      const status = await count(['status', '--porcelain'], workspace.path);
      const unshared = await count(
        [
          'rev-list',
          '--count',
          workspace.branch,
          '--not',
          `--exclude=${workspace.branch}`,
          '--branches',
          '--remotes',
        ],
        workspace.path
      );
      return {
        sessions,
        uncommitted: status.split('\n').filter(Boolean).length,
        unshared: Number(unshared.trim()) || 0,
        branch: workspace.branch,
      };
    },

    dropWorkspace: (id) =>
      trackOp(log, 'workspace drop', { area: 'tasks' }, async (op) => {
        const workspace = (await rawWorkspaces()).find((each) => each.id === id);
        if (!workspace) return;
        const deleted = await op.stage('deleteWorktree', () =>
          runtimes.workspaces
            .deleteWorktree({ workspaceId: id, deleteBranch: true }, { timeoutMs: 0 })
            .catch(() => ({ success: false as const }))
        );
        /* A worktree the registry has lost track of is still git's, so it is
         taken down the plain way instead. */
        if (!deleted.success || existsSync(workspace.path)) {
          const found = (await projects.list()).find((each) => each.id === workspace.project);
          const env = await runtimes.env.current();
          const cwd = found?.path ?? workspace.path;
          await op.stage('gitWorktreeRemove', () =>
            ran('git', ['worktree', 'remove', '--force', workspace.path], { cwd, env }).catch(
              swallow(log, 'worktree remove')
            )
          );
          await ran('git', ['worktree', 'prune'], { cwd, env }).catch(
            swallow(log, 'worktree prune')
          );
          await ran('git', ['branch', '-D', workspace.branch], { cwd, env }).catch(
            swallow(log, 'branch delete')
          );
        }
        const tasks = await all();
        const going = tasks.filter((task) => task.workspace === id);
        const forget = await forgets(workspace.project);
        for (const task of going) {
          if (!forget) {
            await remember({
              id: task.id,
              project: task.project,
              title: task.title,
              branch: task.branch,
              endedAt: new Date().toISOString(),
            });
          }
          letGo(task.id, forget);
        }
        await op.stage('save', async () => {
          await save(tasks.filter((task) => task.workspace !== id));
          await saveWorkspaces((await rawWorkspaces()).filter((each) => each.id !== id));
        });
      }),

    async renameWorkspace(id, name) {
      const written = name.trim();
      if (!written) return;
      await saveWorkspaces(
        (await rawWorkspaces()).map((each) => (each.id === id ? { ...each, name: written } : each))
      );
    },

    async list(project) {
      const tasks = await all();
      return project ? tasks.filter((task) => task.project === project) : tasks;
    },

    branches: branchesOf,

    async claudeHistory(project, workspace) {
      const folder = await claudeFolder(project, workspace);
      if (!folder) return [];
      const sessions = await listClaudeSessions(folder);
      past.warm(claudeProjectDirName(folder), sessions);
      return sessions;
    },

    async claudeTold(project, id, mtimeMs, dir, workspace) {
      const folder = await claudeFolder(project, workspace);
      if (!folder) return { turns: 0, did: null };
      return await past.told(dir ?? claudeProjectDirName(folder), id, mtimeMs);
    },

    async claudeElsewhere(project, workspace) {
      const folder = await claudeFolder(project, workspace);
      if (!folder) return [];
      return await listClaudeSessionsElsewhere(folder);
    },

    async claudeAdopt(project, dir, id, workspace) {
      const folder = await claudeFolder(project, workspace);
      if (!folder) return;
      await adoptClaudeSession(folder, dir, id);
    },

    async setupFailure(id) {
      const records = await workspaceRecords(runtimes);
      const task = (await all()).find((each) => each.id === id);
      const notice = records[task?.workspace ?? id]?.runtime?.notices?.find(
        (each) => each.kind === 'script-failed' && each.script !== 'teardown'
      );
      return notice && notice.kind === 'script-failed'
        ? { script: notice.script, message: notice.message }
        : null;
    },

    async retrySetup(id) {
      const records = await workspaceRecords(runtimes);
      const workspace = (await all()).find((each) => each.id === id)?.workspace ?? id;
      const notice = records[workspace]?.runtime?.notices?.find(
        (each) => each.kind === 'script-failed' && each.script !== 'teardown'
      );
      const script = notice && notice.kind === 'script-failed' ? notice.script : 'setup';
      try {
        await runtimes.workspaces.runScript(
          { workspaceId: workspace, script, provenance: 'retry' },
          { timeoutMs: 0 }
        );
      } catch (caught) {
        noteCaught('tasks.ts:795', caught);
        // A run that would not even start is the same as one that failed:
        // the notice stays, and the board says so next time it is read.
      }
    },

    begin: (project, name, slot, kind, branch, isolated, workspace, agent) =>
      trackOp(
        log,
        'task begin',
        {
          area: 'tasks',
          tier: workspace ? 'workspace' : isolated || branch?.trim() ? 'isolated' : 'shared',
        },
        async (op) => {
          const written = name.trim();
          if (!written) return fail({ kind: 'nameless' });

          const tasks = await all();
          const found = (await projects.list()).find((candidate) => candidate.id === project);
          if (!found) return fail({ kind: 'no-such-project' });
          if (
            slot !== null &&
            tasks.some((task) => task.project === project && task.slot === slot)
          ) {
            return fail({ kind: 'taken' });
          }
          const rest = {
            name: written,
            title: written,
            slot,
            ...(kind === 'terminal' || kind === 'shell' ? { kind } : {}),
            ...(agent ? { agent } : {}),
          };

          if (workspace) {
            const standing = (await allWorkspaces()).find((each) => each.id === workspace);
            if (!standing) return fail({ kind: 'refused', because: 'that workspace is gone.' });
            const task = into(standing, rest);
            await save([...tasks, task]);
            return { success: true as const, data: task };
          }

          if (!isolated && !branch?.trim()) {
            const task = await sharedIn(found, { project, ...rest });
            if (!task) return fail({ kind: 'refused', because: 'that checkout has moved.' });
            await save([...tasks, task]);
            return { success: true as const, data: task };
          }

          const settings = await appSettings.checkoutSettings();
          const standingOn = branch?.trim();
          const onto = standingOn || branchFor(written, settings);
          /* A branch that already has a workspace standing on it is that
         workspace: starting from it walks in beside whoever is there. */
          const already = (await allWorkspaces()).find(
            (each) => each.project === project && each.branch === onto
          );
          if (already) {
            if (!standingOn) return fail({ kind: 'already-here', name: written });
            const task = into(already, rest);
            await save([...tasks, task]);
            return { success: true as const, data: task };
          }

          const made = await cut(found, standingOn ?? signboardFor(onto), onto);
          if (!made.success) return made;
          const task = into(made.data, rest);
          await op.stage('save', async () => save([...(await all()), task]));
          return { success: true as const, data: task };
        }
      ),

    async files(id, like) {
      const tasks = await all();
      const task = tasks.find((candidate) => candidate.id === id);
      if (!task) return [];
      const parsed = parseNativeAbsolute(task.path);
      if (!parsed.success) return [];
      const root = parsed.data;

      /* Asking is what builds the index, and building it takes a moment, so
         the root is held open from the first question onwards: the answer to
         the second keystroke has to arrive before the third. */
      let held = indexed.get(id);
      if (!held) {
        held = new ReplicaState<ActiveRootStatus>(
          runtimes.files.activeRoot.state({ root }, 'status'),
          { onChange: () => {} }
        );
        indexed.set(id, held);
        await held.ready;
      }

      const found = await runtimes.files.searchPaths({
        root,
        query: like,
        kinds: ['file'],
        limit: NAMES,
      });
      // A checkout still being read is not an error worth saying out loud; the
      // next letter typed asks again, and by then it usually knows.
      return found.success ? found.data.hits.map((hit) => hit.path) : [];
    },

    async rename(id, title) {
      const written = title.trim();
      const tasks = await all();
      if (!written) return tasks;
      return await save(
        tasks.map((task) => (task.id === id ? { ...task, title: written, named: true } : task))
      );
    },

    /* What the agent calls the session. It only ever lands on a task he has
       not named himself: his name for a thing is the last word on it. */
    async retitle(id, title) {
      const written = title.trim();
      if (!written) return;
      const tasks = await all();
      const task = tasks.find((candidate) => candidate.id === id);
      if (!task || task.named || task.title === written) return;
      await save(tasks.map((each) => (each.id === id ? { ...each, title: written } : each)));
    },

    async retool(id) {
      const tasks = await all();
      // Only ever a not-yet-awake session's to do: once an ACP conversation
      // exists there is a transcript to lose, and the board it opens is
      // decided at open time, purely off this field.
      return await save(
        tasks.map((task) => (task.id === id && !task.kind ? { ...task, kind: 'terminal' } : task))
      );
    },

    async linkPull(id, url) {
      const tasks = await all();
      return await save(tasks.map((task) => (task.id === id ? { ...task, pull: url } : task)));
    },

    async unlinkPull(id) {
      const tasks = await all();
      return await save(
        tasks.map((task) => {
          if (task.id !== id) return task;
          const { pull: _pull, ...rest } = task;
          return rest;
        })
      );
    },

    async rehand(id, agent) {
      const tasks = await all();
      // A different agent has a different list of models, so the old choice
      // means nothing to them.
      return await save(
        tasks.map((task) => (task.id === id ? { ...task, agent, model: null } : task))
      );
    },

    async setRole(id, role) {
      const tasks = await all();
      return await save(
        tasks.map((task) => {
          if (task.id !== id) return task;
          const { under: _under, lead: _lead, ...rest } = task;
          const lead = role.lead ?? task.lead;
          const under = role.under === undefined ? task.under : (role.under ?? undefined);
          return { ...rest, ...(lead ? { lead: true } : {}), ...(under ? { under } : {}) };
        })
      );
    },

    async remodel(id, model) {
      const tasks = await all();
      return await save(tasks.map((task) => (task.id === id ? { ...task, model } : task)));
    },

    async abandon(id, unoffered = false) {
      const tasks = await all();
      const going = tasks.find((task) => task.id === id);
      if (going) {
        // The branch outlives the building. Abandoning a task takes down the
        // place the work was done, not the work. A shared session never had
        // a place of its own: the folder is the project's. Nor does one in a
        // workspace: the worktree is the workspace's, and it stays standing
        // for whoever else is in there, or nobody, until it is taken down.
        if (!going.shared && !going.workspace) {
          await runtimes.workspaces.deleteWorktree(
            { workspaceId: id, deleteBranch: false },
            { timeoutMs: 0 }
          );
        }
        // A session that is only a terminal takes its shell down with it:
        // it lives in its own tmux, which would otherwise outlive the app.
        const at = parseNativeAbsolute(going.path);
        if (going.kind === 'shell' && at.success) {
          await runtimes.terminals
            .kill({
              key: { workspace: { host: LOCAL_HOST_REF, path: at.data }, id: `session-${id}` },
            })
            .catch(swallow(log, 'kill session terminal'));
        }
      }
      // What was said goes with it, unless the project keeps it, and then
      // the ledger remembers it past the end of this sitting, since there is
      // still something to read back once it is off the hook.
      const forget = going ? await forgets(going.project) : false;
      if (going && !unoffered) {
        // The empty hook, and command-shift-T, remember this one, in case
        // letting go of it was a slip.
        const stack = [...(lastTakenDown.get(going.project) ?? []), { task: going, forget }];
        while (stack.length > HELD) release(stack.shift() as Held);
        lastTakenDown.set(going.project, stack);
      }
      if (going && !forget) {
        await remember({
          id: going.id,
          project: going.project,
          title: going.title,
          branch: going.branch,
          endedAt: new Date().toISOString(),
        });
      }
      letGo(id, forget);
      return await rewrite((now) => now.filter((task) => task.id !== id));
    },

    revivable(project) {
      const held = lastTakenDown.get(project)?.at(-1);
      return held ? { title: held.task.title } : null;
    },

    holds(task, session) {
      const held = [...lastTakenDown.values()].flat().find((each) => each.task.id === task);
      if (!held) return false;
      held.session = session;
      notePending();
      return true;
    },

    async history(project) {
      const all = await allHistory();
      return all.filter((entry) => entry.project === project);
    },

    hadSession: (task, session) =>
      inLedger((entries) =>
        entries.map((entry) => (entry.id === task ? { ...entry, session } : entry))
      ),

    async readEnded(task) {
      const entry = (await allHistory()).find((each) => each.id === task);
      const turns = entry?.session ? await readClaudeTurns(entry.session) : null;
      log.info('tasks: read an ended session back', {
        area: 'tasks',
        task,
        session: entry?.session ?? null,
        turns: turns?.length ?? null,
      });
      return turns;
    },

    async revive(project) {
      const top = lastTakenDown.get(project)?.at(-1);
      if (!top) return fail({ kind: 'no-such-project' });
      const stash = top.task;
      const session = top.session ?? null;
      /** Off the pile for good: it is standing again, so nothing it held
          back is to be forgotten now. */
      const taken = (): void => {
        lastTakenDown.set(
          project,
          (lastTakenDown.get(project) ?? []).filter((each) => each !== top)
        );
        notePending();
      };
      const found = (await projects.list()).find((candidate) => candidate.id === project);
      if (!found) return fail({ kind: 'no-such-project' });
      const rest = {
        name: stash.name,
        title: stash.title,
        named: stash.named,
        agent: stash.agent,
        model: stash.model,
        slot: stash.slot,
        kind: stash.kind,
      };

      if (stash.shared) {
        const task = await sharedIn(found, { project, ...rest });
        if (!task) return fail({ kind: 'refused', because: 'that checkout has moved.' });
        taken();
        await save([...(await all()), task]);
        return { success: true as const, data: { task, session } };
      }

      /* Back into the workspace it came down out of, while that is still
         standing; otherwise the branch outlived it, so a workspace is cut
         again on that same branch, not a new one. */
      let workspace = (await allWorkspaces()).find(
        (each) =>
          each.id === stash.workspace || (each.project === project && each.branch === stash.branch)
      );
      if (!workspace) {
        const made = await cut(
          found,
          signboardFor(stash.branch),
          stash.branch,
          stash.base ?? stash.branch
        );
        if (!made.success) return made;
        workspace = made.data;
      }
      taken();
      const task = into(workspace, rest);
      /* Claude only looks for a session under the folder it runs in, and a
         workspace cut again may not be the folder it was had in. */
      if (session && task.path !== stash.path) {
        await adoptClaudeSession(task.path, claudeProjectDirName(stash.path), session).catch(
          () => undefined
        );
      }
      await save([...(await all()), task]);
      return { success: true as const, data: { task, session } };
    },

    async fork(id) {
      const tasks = await all();
      const original = tasks.find((task) => task.id === id);
      if (!original) return fail({ kind: 'no-such-task' });
      const found = (await projects.list()).find((candidate) => candidate.id === original.project);
      if (!found) return fail({ kind: 'no-such-project' });
      const rest = {
        name: `${original.name}-carry-on`,
        title: `${original.title} · carried on`,
        agent: original.agent,
        slot: null,
        kind: original.kind,
      };

      if (original.shared) {
        const task = await sharedIn(found, { project: original.project, ...rest });
        if (!task) return fail({ kind: 'refused', because: 'that checkout has moved.' });
        await save([...tasks, task]);
        return { success: true as const, data: task };
      }

      // Cut from the branch as it stands, into a workspace of its own: there
      // is no per-turn commit kept anywhere to cut from instead, so this is
      // the tip, not the moment the line being carried on from was actually
      // said.
      const naming = await appSettings.checkoutSettings();
      const taken = new Set((await allWorkspaces()).map((each) => each.branch));
      let branch = branchFor(rest.name, naming);
      if (taken.has(branch)) {
        branch = branchFor(`${rest.name}-${Date.now().toString(36)}`, naming);
      }
      const made = await cut(found, signboardFor(branch), branch, original.branch);
      if (!made.success) return made;
      const task = into(made.data, rest);
      await save([...(await all()), task]);
      return { success: true as const, data: task };
    },

    /** Take down every session in one project, worktrees and all. */
    async sweep(project) {
      const tasks = await all();
      const going = tasks.filter((task) => task.project === project);
      const forget = await forgets(project);
      for (const task of going) {
        if (!task.shared && !task.workspace) {
          await runtimes.workspaces.deleteWorktree(
            { workspaceId: task.id, deleteBranch: false },
            { timeoutMs: 0 }
          );
        }
        letGo(task.id, forget);
      }
      if (going.length) await save(tasks.filter((task) => task.project !== project));
      const standing = await rawWorkspaces();
      for (const each of standing.filter((one) => one.project === project)) {
        await runtimes.workspaces.deleteWorktree(
          { workspaceId: each.id, deleteBranch: false },
          { timeoutMs: 0 }
        );
      }
      await saveWorkspaces(standing.filter((one) => one.project !== project));
      for (const held of lastTakenDown.get(project) ?? []) release(held);
      lastTakenDown.delete(project);
      notePending();
    },

    onGone(hook) {
      gone = hook;
    },

    forgetPast: (id) => past.forget(id),

    async forgets(task) {
      const found = (await all()).find((each) => each.id === task);
      return found ? await forgets(found.project) : false;
    },

    async dispose() {
      await Promise.all([...indexed.values()].map((held) => held.dispose()));
      indexed.clear();
    },
  };
}

function fail(error: TaskError): { success: false; error: TaskError } {
  return { success: false, error };
}

/**
 * The registry's id for the project's repository, registering it if this is the
 * first task on it.
 *
 * Registering the same path under the same id twice is a no-op success, so this
 * is safe to run every time rather than remembering whether it has been done.
 * If the project's own checkout is a worktree, the repository is its parent —
 * a worktree cannot be the thing new worktrees are cut from.
 */
async function repositoryOf(
  runtimes: MenderRuntimes,
  project: Project
): Promise<{ success: true; data: string } | { success: false; error: TaskError }> {
  const registered = await runtimes.workspaces.createWorkspace({
    workspaceId: project.id,
    path: project.path,
  });
  if (!registered.success) return fail({ kind: 'refused', because: whatItSaid(registered.error) });
  return { success: true as const, data: registered.data.parentId ?? registered.data.id };
}

/** The workspace registry's own records, read once and let go of — the
 *  board that shows them resamples on its own rewrite rather than staying
 *  subscribed here. */
async function workspaceRecords(
  runtimes: MenderRuntimes
): Promise<Record<string, WorkspaceRecord>> {
  const replica = new ReplicaState(runtimes.workspaces.records.state(undefined, 'list'), {
    onChange: () => {},
  });
  await replica.ready;
  const value = replica.current();
  await replica.dispose();
  return value;
}

/**
 * The branch the project's own checkout is actually on, when there is no
 * remote to ask instead: a repository made with `git init` and pushed up
 * rather than cloned never gets a remote HEAD pointer, so a session cut in
 * one recorded no base and its board said nothing about its history. A
 * detached checkout has no branch to give, so it comes back empty like the
 * remote lookup this backs up.
 */
async function currentBranch(
  runtimes: MenderRuntimes,
  root: Parameters<MenderRuntimes['git']['checkout']['model']['state']>[0]['checkout']
): Promise<string | null> {
  try {
    const head = await runtimes.git.checkout.model.state({ checkout: root }, 'head').snapshot();
    return head.data.kind === 'detached' ? null : shortName(head.data.ref);
  } catch (caught) {
    noteCaught('tasks.ts:1227', caught);
    return null;
  }
}

/** What the registry actually said, in a sentence rather than a type name. */
function whatItSaid(error: { type: string; message?: string; path?: string }): string {
  if (error.message) return error.message;
  if (error.type === 'path-conflict') return `there is already something at ${error.path}.`;
  if (error.type === 'path-not-found') return `there is nothing at ${error.path}.`;
  if (error.type === 'repository-not-found') return 'that checkout is not a repository.';
  return error.type;
}

/**
 * The branch a task's name becomes.
 *
 * Under one prefix, so every branch a village made is obvious in `git branch`
 * and none of them collide with a branch somebody made by hand. The prefix
 * and whether a random tail rides along are both the windmill's own to set;
 * blank prefix falls back to `mender`.
 */
export function branchFor(
  name: string,
  config: { branchPrefix: string; randomSuffix: boolean } = {
    branchPrefix: '',
    randomSuffix: false,
  }
): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const prefix = config.branchPrefix.trim().replace(/^\/+|\/+$/g, '') || 'mender';
  const tail = config.randomSuffix ? `-${randomTail()}` : '';
  return `${prefix}/${slug || 'work'}${tail}`;
}

/** What a workspace's signboard says for a branch the village cut: the name
 *  without the prefix every one of them shares. */
function signboardFor(branch: string): string {
  const cut = branch.indexOf('/');
  return cut > 0 ? branch.slice(cut + 1) : branch;
}

/** A short, unguessable tail — base-36, six characters wide. */
function randomTail(): string {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

/** Where worktrees are cut. Out of the repository, so nothing appears inside
 *  it. `MENDER_WORKTREE_ROOT` is a dev/test override and always wins; next
 *  is the windmill's own "default worktree dir" setting; last is the
 *  built-in fallback. */
async function worktreeRoot(appSettings: AppSettings): Promise<string> {
  if (process.env.MENDER_WORKTREE_ROOT) return process.env.MENDER_WORKTREE_ROOT;
  const set = (await appSettings.checkoutSettings()).worktreeDir;
  return set || join(homedir(), 'mender', 'worktrees');
}

const ran = promisify(execFile);

/** Sets a worktree's own git identity, local to that checkout alone. */
async function identityIn(
  runtimes: MenderRuntimes,
  path: string,
  name?: string,
  email?: string
): Promise<void> {
  try {
    const env = await runtimes.env.current();
    if (name) await ran('git', ['config', 'user.name', name], { cwd: path, env });
    if (email) await ran('git', ['config', 'user.email', email], { cwd: path, env });
  } catch (caught) {
    noteCaught('tasks.ts:1301', caught);
    // A worktree that refuses a local config write still works; it just
    // commits under whatever git would have used anyway.
  }
}

/** Where Mender keeps its own state on this machine. */
function userDataDir(): string {
  return process.env.MENDER_DATA_DIR ?? app.getPath('userData');
}
