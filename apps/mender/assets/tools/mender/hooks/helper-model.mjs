#!/usr/bin/env node
/**
 * A helper sent out without saying what it thinks with takes after whoever
 * sent it, so a session on Fable quietly sends out Fable helpers. This stops
 * that one case and asks for a model by name; everything else goes through
 * untouched, and so does anything here that cannot be read.
 */
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** These settle their own model, whoever sends them. */
const SETTLED = new Set(['fork', 'Explore', 'statusline-setup', 'claude-code-guide']);

function lastModel(path) {
  const fd = openSync(path, 'r');
  try {
    const { size } = fstatSync(fd);
    const span = Math.min(size, 512 * 1024);
    const buffer = Buffer.alloc(span);
    readSync(fd, buffer, 0, span, size - span);
    return [...buffer.toString('utf8').matchAll(/"model":"(claude-[^"]+)"/g)].at(-1)?.[1] ?? '';
  } finally {
    closeSync(fd);
  }
}

/** Whether the kind of helper asked for has a model written into it. */
function hasOwn(kind, cwd) {
  if (kind.includes(':')) return true;
  for (const root of [join(cwd, '.claude'), join(homedir(), '.claude')]) {
    const file = join(root, 'agents', `${kind}.md`);
    if (!existsSync(file)) continue;
    const head = readFileSync(file, 'utf8').split(/^---$/m)[1] ?? '';
    const model = /^model:\s*(\S+)/m.exec(head)?.[1];
    return Boolean(model && model !== 'inherit');
  }
  return false;
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const asked = input.tool_input ?? {};
  const kind = asked.subagent_type ?? 'general-purpose';
  if (
    !asked.model &&
    !SETTLED.has(kind) &&
    /fable|mythos/i.test(lastModel(input.transcript_path)) &&
    !hasOwn(kind, input.cwd ?? process.cwd())
  ) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            'You are on Fable and this helper would be too. Send it again with `model` set for the work: "opus" to build, "sonnet" to research or try something out, "haiku" to fetch or list, and "fable" only if it truly needs it.',
        },
      })
    );
  }
} catch {
  /* A helper is never held up because this could not make its mind up. */
}
