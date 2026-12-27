import type { Scope } from '@emdash/shared/concurrency';
import { log } from '@emdash/shared/logger';
import type { Agents } from './agents';

const EVERY_MS = 6 * 60 * 60 * 1000;
const AGAIN_MS = 10 * 60 * 1000;

/**
 * Keeping the Claude Code on this machine current, on its own.
 *
 * Every session here runs the host's own `claude`, and Claude Code only
 * updates itself from an interactive terminal, never when it is driven the
 * way the village drives it. Someone who works only in the village never
 * opens one, so it sat on one version for two months and `/model` never
 * offered the models that came out since. This runs the card's own "bring it
 * up to date" shortly after the app opens and every few hours after.
 * Sessions already running keep the binary they started with.
 */
export function keepClaudeFresh(scope: Scope, agents: Agents): void {
  const run = async (): Promise<void> => {
    try {
      const done = await agents.update('claude');
      if (done.success) log.info('claude code brought up to date');
      else log.warn('claude code would not update', { error: done.error });
    } catch (error) {
      log.warn('claude code update failed', { error: String(error) });
    }
  };
  const first = setTimeout(() => void run(), 60_000);
  const every = setInterval(() => void run(), EVERY_MS);
  scope.add(() => {
    clearTimeout(first);
    clearInterval(every);
  });
}

/**
 * Codex the same way: it never updates itself, and OpenAI offers an old one
 * only the models it is about to drop. Only where it already is, only when
 * there is a newer one, and never under a session at work, since its update
 * replaces the very files a running one reaches for. Then it is tried again a
 * little later.
 */
export function keepCodexFresh(
  scope: Scope,
  agents: Agents,
  installed: () => Promise<string | null>
): void {
  let next: ReturnType<typeof setTimeout>;
  let over = false;
  const run = async (): Promise<number> => {
    try {
      const has = await installed();
      if (!has) return EVERY_MS;
      const latest = await latestCodex();
      if (!newer(latest, has)) return EVERY_MS;
      const done = await agents.freshen('codex');
      if (done === 'busy') return AGAIN_MS;
      if (done.success) log.info('codex brought up to date', { from: has, to: latest });
      else log.warn('codex would not update', { error: done.error });
    } catch (error) {
      log.warn('codex update failed', { error: String(error) });
    }
    return EVERY_MS;
  };
  const after = (ms: number): void => {
    next = setTimeout(() => {
      void run().then((wait) => {
        if (!over) after(wait);
      });
    }, ms);
  };
  after(60_000);
  scope.add(() => {
    over = true;
    clearTimeout(next);
  });
}

async function latestCodex(): Promise<string> {
  const said = await fetch('https://registry.npmjs.org/@openai/codex/latest', {
    signal: AbortSignal.timeout(20_000),
  });
  if (!said.ok) throw new Error(`npm answered ${said.status}`);
  return ((await said.json()) as { version: string }).version;
}

/** Whether `a` is a later release than `b`; only the three numbers count. */
export function newer(a: string, b: string): boolean {
  const [one, two] = [a, b].map((each) => (each.match(/\d+/g) ?? []).slice(0, 3).map(Number));
  for (let at = 0; at < 3; at += 1) {
    const by = (one?.[at] ?? 0) - (two?.[at] ?? 0);
    if (by) return by > 0;
  }
  return false;
}
