import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { createJsonFileKeyValueStore } from '@emdash/core/primitives/kv/node';
import { CORE_DEPENDENCIES } from '@emdash/core/services/host-dependencies/node';
import { pluginRegistry } from '@emdash/plugins/agents';
import { ReplicaState } from '@emdash/wire/live';
import { app } from 'electron';
import type { MenderRuntimes } from './runtimes';

/** Missing here, and the line that would fetch it. */
export interface MissingDep {
  id: string;
  name: string;
  command: string | null;
}

/** Of everything `CORE_DEPENDENCIES` tracks, the ones Mender actually leans
 *  on itself rather than only an agent's own CLI needing — git and the real
 *  shell's own tools, plus GitHub's `gh`, which pull requests and issues go
 *  through. */
const LEANED_ON = ['git', 'gh', 'ripgrep', 'tmux', 'node'];

/**
 * The app's own settings — the windmill. Not a project's: what agent a fresh
 * session starts with by default, and anything else that is about this
 * install of Mender rather than any one checkout.
 *
 * Small on purpose, and meant to grow the way projects.ts did: this is ours,
 * not a port of Emdash's thirteen settings pages.
 */
export interface Hand {
  id: string;
  name: string;
  here: boolean;
}

/** What a fresh session with this agent starts on, as set on purpose. Picking
    a model or an effort on one session never touches it. */
export interface LastKit {
  model: string | null;
  effort: string | null;
}

/** What this machine hands an agent's own CLI beyond its ordinary command:
    extra arguments split the plain way a shell would, and environment
    variables set only for it. Read into a session's own terminal — the one
    runtime that actually takes a built command apart — so `ps` on that
    process shows exactly what is set here. */
export interface ProviderConfig {
  extraArgs: string[];
  env: Record<string, string>;
}

const NO_PROVIDER_CONFIG: ProviderConfig = { extraArgs: [], env: {} };

/** How a fresh checkout gets made, until a project says otherwise. Blank
    fields fall back to the built-in defaults `tasks.ts` and `projects.ts`
    already used. */
export interface CheckoutSettings {
  branchPrefix: string;
  randomSuffix: boolean;
  projectsDir: string;
  worktreeDir: string;
}

const NO_CHECKOUT_SETTINGS: CheckoutSettings = {
  branchPrefix: '',
  randomSuffix: false,
  projectsDir: '',
  worktreeDir: '',
};

/** How a shell looks and what it starts as, until a project says otherwise. */
export interface TerminalSettings {
  fontSize: number;
  defaultShell: string;
}

const NO_TERMINAL_SETTINGS: TerminalSettings = { fontSize: 0, defaultShell: '' };

/** Whether a villager who wants him while the window is out of sight gets a
    real macOS notification. On until he says otherwise. */
export interface NotificationSettings {
  enabled: boolean;
}

const NO_NOTIFICATION_SETTINGS: NotificationSettings = { enabled: true };

export interface AppSettings {
  /** Whoever a fresh session starts with. Falls back to Claude Code. */
  defaultHand(): Promise<string>;
  setDefaultHand(id: string): Promise<string>;
  /** Every agent Mender knows how to speak to, and whether it is installed. */
  hands(): Promise<Hand[]>;
  /** Which version of an agent's CLI is on this machine, or null if none is. */
  versionOf(agent: string): Promise<string | null>;
  /** Which of git, gh, ripgrep, tmux and node this machine doesn't have. */
  missingCoreDeps(): Promise<MissingDep[]>;
  /** The model and mode a fresh session with this agent starts on. */
  lastKit(agent: string): Promise<LastKit>;
  setDefaultModel(agent: string, model: string): Promise<void>;
  setDefaultEffort(agent: string, effort: string): Promise<void>;
  /** What this machine hands that agent's own CLI beyond its ordinary
      command, for its next terminal session. */
  providerConfig(agent: string): Promise<ProviderConfig>;
  setExtraArgs(agent: string, extraArgs: string): Promise<ProviderConfig>;
  setEnvVar(agent: string, key: string, value: string): Promise<ProviderConfig>;
  removeEnvVar(agent: string, key: string): Promise<ProviderConfig>;
  /** How a fresh checkout gets made: the branch prefix, whether it carries a
      random tail, and where a new project or worktree lands. */
  checkoutSettings(): Promise<CheckoutSettings>;
  setBranchPrefix(prefix: string): Promise<CheckoutSettings>;
  setRandomSuffix(on: boolean): Promise<CheckoutSettings>;
  setProjectsDir(dir: string): Promise<CheckoutSettings>;
  setWorktreeDir(dir: string): Promise<CheckoutSettings>;
  /** How a shell looks and what it starts as: font size and the default
      shell, read into the board's own xterm and into a fresh shell's own
      spawn. */
  terminalSettings(): Promise<TerminalSettings>;
  setTerminalFontSize(fontSize: number): Promise<TerminalSettings>;
  setDefaultShell(shell: string): Promise<TerminalSettings>;
  /** Whether a villager who wants him reaches him with a real notification
      while the window is out of sight. */
  notificationSettings(): Promise<NotificationSettings>;
  setNotificationsEnabled(on: boolean): Promise<NotificationSettings>;
  /** Every chord rebound away from the table's own default, keyed by the
      doing's own `pick`. */
  keybindings(): Promise<Record<string, string>>;
  setKeybinding(pick: string, chord: string): Promise<Record<string, string>>;
  clearKeybinding(pick: string): Promise<Record<string, string>>;
}

const KEY = 'app';
const FALLBACK = 'claude';
const NO_KIT: LastKit = { model: null, effort: null };

interface Stored {
  defaultHand?: string;
  startsOn?: Record<string, { model?: string | null; effort?: string | null }>;
  providers?: Record<string, { extraArgs?: string; env?: Record<string, string> }>;
  checkout?: {
    branchPrefix?: string;
    randomSuffix?: boolean;
    projectsDir?: string;
    worktreeDir?: string;
  };
  terminal?: {
    fontSize?: number;
    defaultShell?: string;
  };
  notifications?: {
    enabled?: boolean;
  };
  keybindings?: Record<string, string>;
}

export function createAppSettings(runtimes: MenderRuntimes): AppSettings {
  const store = createJsonFileKeyValueStore({ path: join(userDataDir(), 'app-settings.json') });

  const stored = async (): Promise<Stored> => {
    const loaded = await store.get(KEY);
    return loaded.success && loaded.data && typeof loaded.data === 'object'
      ? (loaded.data as Stored)
      : {};
  };

  /* Every write here is read-modify-write on one JSON file, and the windmill
     can fire two of them in the same breath — an extra argument saved on
     blur and an environment variable added a moment later. Queued onto the
     same chain, so the second write always starts from what the first one
     actually landed rather than from underneath it. */
  let queue: Promise<unknown> = Promise.resolve();
  const mutate = async (patch: (now: Stored) => Stored): Promise<Stored> => {
    const next = queue.then(async () => {
      const now = await stored();
      const patched = patch(now);
      await store.set(KEY, patched as unknown as never);
      return patched;
    });
    queue = next.catch(() => {});
    return next;
  };

  const setStart = async (agent: string, patch: { model?: string; effort?: string }): Promise<void> => {
    await mutate((now) => {
      const startsOn = { ...now.startsOn };
      startsOn[agent] = { ...startsOn[agent], ...patch };
      return { ...now, startsOn };
    });
  };

  const providerConfigOf = async (agent: string): Promise<ProviderConfig> => {
    const held = (await stored()).providers?.[agent];
    if (!held) return NO_PROVIDER_CONFIG;
    return {
      extraArgs: held.extraArgs?.trim() ? held.extraArgs.trim().split(/\s+/) : [],
      env: held.env ?? {},
    };
  };

  const checkoutSettingsOf = async (): Promise<CheckoutSettings> => {
    const held = (await stored()).checkout;
    if (!held) return NO_CHECKOUT_SETTINGS;
    return {
      branchPrefix: held.branchPrefix ?? '',
      randomSuffix: held.randomSuffix ?? false,
      projectsDir: held.projectsDir ?? '',
      worktreeDir: held.worktreeDir ?? '',
    };
  };

  const terminalSettingsOf = async (): Promise<TerminalSettings> => {
    const held = (await stored()).terminal;
    if (!held) return NO_TERMINAL_SETTINGS;
    return {
      fontSize: held.fontSize ?? 0,
      defaultShell: held.defaultShell ?? '',
    };
  };

  const notificationSettingsOf = async (): Promise<NotificationSettings> => {
    const held = (await stored()).notifications;
    if (!held) return NO_NOTIFICATION_SETTINGS;
    return { enabled: held.enabled ?? true };
  };

  return {
    async defaultHand() {
      return (await stored()).defaultHand ?? FALLBACK;
    },

    async setDefaultHand(id) {
      await mutate((now) => ({ ...now, defaultHand: id }));
      return id;
    },

    async lastKit(agent) {
      const held = (await stored()).startsOn?.[agent];
      if (!held) return NO_KIT;
      return { model: held.model ?? null, effort: held.effort ?? null };
    },

    async setDefaultModel(agent, model) {
      await setStart(agent, { model });
    },

    async setDefaultEffort(agent, effort) {
      await setStart(agent, { effort });
    },

    providerConfig: providerConfigOf,

    async setExtraArgs(agent, extraArgs) {
      await mutate((now) => {
        const providers = { ...now.providers };
        providers[agent] = { ...providers[agent], extraArgs: extraArgs.trim() };
        return { ...now, providers };
      });
      return providerConfigOf(agent);
    },

    async setEnvVar(agent, key, value) {
      await mutate((now) => {
        const providers = { ...now.providers };
        const env = { ...providers[agent]?.env, [key]: value };
        providers[agent] = { ...providers[agent], env };
        return { ...now, providers };
      });
      return providerConfigOf(agent);
    },

    async removeEnvVar(agent, key) {
      await mutate((now) => {
        const providers = { ...now.providers };
        const env = { ...providers[agent]?.env };
        delete env[key];
        providers[agent] = { ...providers[agent], env };
        return { ...now, providers };
      });
      return providerConfigOf(agent);
    },

    checkoutSettings: checkoutSettingsOf,

    async setBranchPrefix(prefix) {
      await mutate((now) => ({ ...now, checkout: { ...now.checkout, branchPrefix: prefix.trim() } }));
      return checkoutSettingsOf();
    },

    async setRandomSuffix(on) {
      await mutate((now) => ({ ...now, checkout: { ...now.checkout, randomSuffix: on } }));
      return checkoutSettingsOf();
    },

    async setProjectsDir(dir) {
      await mutate((now) => ({ ...now, checkout: { ...now.checkout, projectsDir: dir.trim() } }));
      return checkoutSettingsOf();
    },

    async setWorktreeDir(dir) {
      await mutate((now) => ({ ...now, checkout: { ...now.checkout, worktreeDir: dir.trim() } }));
      return checkoutSettingsOf();
    },

    terminalSettings: terminalSettingsOf,

    async setTerminalFontSize(fontSize) {
      await mutate((now) => ({ ...now, terminal: { ...now.terminal, fontSize } }));
      return terminalSettingsOf();
    },

    async setDefaultShell(shell) {
      await mutate((now) => ({ ...now, terminal: { ...now.terminal, defaultShell: shell.trim() } }));
      return terminalSettingsOf();
    },

    notificationSettings: notificationSettingsOf,

    async setNotificationsEnabled(on) {
      await mutate((now) => ({ ...now, notifications: { ...now.notifications, enabled: on } }));
      return notificationSettingsOf();
    },

    async keybindings() {
      return (await stored()).keybindings ?? {};
    },

    async setKeybinding(pick, chord) {
      await mutate((now) => ({
        ...now,
        keybindings: { ...now.keybindings, [pick]: chord.toLowerCase() },
      }));
      return (await stored()).keybindings ?? {};
    },

    async clearKeybinding(pick) {
      await mutate((now) => {
        const keybindings = { ...now.keybindings };
        delete keybindings[pick];
        return { ...now, keybindings };
      });
      return (await stored()).keybindings ?? {};
    },

    async hands() {
      const state = new ReplicaState(runtimes.host.snapshot.state(undefined, 'current'), {
        onChange: () => {},
      });
      await state.ready;
      const value = state.current();
      await state.dispose();
      const here = Object.fromEntries(
        Object.entries(value.dependencies).map(([id, view]) => [id, view.status === 'available'])
      );
      return pluginRegistry
        .getAll()
        .filter((plugin) => plugin.capabilities.acp.kind === 'supported')
        .map((plugin) => ({
          id: plugin.metadata.id,
          name: plugin.metadata.name,
          here: here[plugin.metadata.id] ?? false,
        }))
        .sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name));
    },

    async versionOf(agent) {
      const state = new ReplicaState(runtimes.host.snapshot.state(undefined, 'current'), {
        onChange: () => {},
      });
      await state.ready;
      const view = state.current().dependencies[agent];
      await state.dispose();
      if (!view?.resolved) return null;
      const env = await runtimes.env.current();
      const said = await promisify(execFile)(view.resolved.path, ['--version'], {
        env,
        timeout: 20_000,
      });
      return said.stdout.trim() || null;
    },

    async missingCoreDeps() {
      const state = new ReplicaState(runtimes.host.snapshot.state(undefined, 'current'), {
        onChange: () => {},
      });
      await state.ready;
      const value = state.current();
      await state.dispose();
      return LEANED_ON.filter((id) => value.dependencies[id]?.status !== 'available').map((id) => {
        const definition = CORE_DEPENDENCIES.find((each) => each.id === id);
        const brew = definition?.installCommands?.macos?.find((each) => each.method === 'homebrew');
        return { id, name: definition?.name ?? id, command: brew?.command ?? null };
      });
    },
  };
}

/** Where Mender keeps its own state on this machine. */
function userDataDir(): string {
  return process.env.MENDER_DATA_DIR ?? app.getPath('userData');
}
