import type { Scope } from '@emdash/shared/concurrency';
import { log } from '@emdash/shared/logger';
import type { Agents } from './agents';

const EVERY_MS = 6 * 60 * 60 * 1000;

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
