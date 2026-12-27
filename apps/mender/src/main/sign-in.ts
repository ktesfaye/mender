import { spawn, type ChildProcess } from 'node:child_process';

/** A sign-in nobody finished in the browser is let go after this long. */
const GIVE_UP_MS = 10 * 60_000;

const running = new Map<string, ChildProcess>();

/**
 * Runs an agent's own sign-in, which opens the browser itself, and waits for
 * him to finish there. Answers with what went wrong, or nothing once it is in.
 *
 * Pressed again it starts afresh, since the first holds the port it is
 * answered on, and the first answers `again`: it is not over, only moved on.
 * A CLI called off can still leave saying all is well, so the word that counts
 * is its own status asked afterwards.
 */
export async function runSignIn(cli: string): Promise<'again' | { because: string } | undefined> {
  const before = running.get(cli);
  if (before) {
    running.delete(cli);
    const gone = new Promise((resolve) => before.once('exit', resolve));
    before.kill();
    await gone;
  }
  const child = spawn(cli, ['login'], { stdio: 'ignore', timeout: GIVE_UP_MS });
  running.set(cli, child);
  const wrong = await ended(child);
  if (running.get(cli) !== child) return 'again';
  running.delete(cli);
  if (wrong) return { because: `${cli} would not start: ${wrong.message}` };
  const status = spawn(cli, ['login', 'status'], { stdio: 'ignore' });
  await ended(status);
  return status.exitCode === 0
    ? undefined
    : { because: 'the sign-in was not finished. press sign in to try again.' };
}

function ended(child: ChildProcess): Promise<Error | undefined> {
  return new Promise((resolve) => {
    child.once('error', resolve);
    child.once('exit', () => resolve(undefined));
  });
}
