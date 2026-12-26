import { describe, expect, it } from 'vitest';
import { claudeProjectDirName, parseClaudeSessionLines, lastAiTitle } from './claude-cli-history';

describe('claudeProjectDirName', () => {
  it('folds every path separator to a dash, matching a real checkout on disk', () => {
    expect(claudeProjectDirName('/Users/kirubel/Documents/dev/a-cozy-agents-village')).toBe(
      '-Users-kirubel-Documents-dev-a-cozy-agents-village'
    );
  });

  it('leaves an already-hyphenated segment alone rather than collapsing it', () => {
    expect(claudeProjectDirName('/a/b-c/d')).toBe('-a-b-c-d');
  });

  it('folds other non-alphanumeric characters too, not only slashes', () => {
    expect(claudeProjectDirName('/a/b.c/d_e')).toBe('-a-b-c-d-e');
  });
});

describe('parseClaudeSessionLines', () => {
  it('counts what was said mid-turn, and nothing the CLI told itself', () => {
    const queued = (humanTurn: boolean, text: string) =>
      JSON.stringify({
        type: 'attachment',
        attachment: { type: 'queued_command', humanTurn, prompt: [{ type: 'text', text }] },
      });
    const meta = JSON.stringify({ type: 'user', isMeta: true, message: { content: 'a skill' } });
    expect(parseClaudeSessionLines([meta, queued(false, 'a notice')]).title).toBeNull();
    expect(parseClaudeSessionLines([meta, queued(true, 'and the icon')]).title).toBe('and the icon');
  });

  it('reads a turn written as text blocks, skipping tool results', () => {
    const lines = [
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', content: 'x' },
            { type: 'text', text: 'no' },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'image' }, { type: 'text', text: 'fix the webview' }] },
      }),
    ];
    expect(parseClaudeSessionLines(lines).title).toBe('fix the webview');
  });

  it('reads sessionId, gitBranch, and the first real user message', () => {
    const lines = [
      JSON.stringify({ type: 'mode', mode: 'normal', sessionId: 'abc-123' }),
      JSON.stringify({
        type: 'attachment',
        sessionId: 'abc-123',
        gitBranch: 'main',
        cwd: '/x',
      }),
      JSON.stringify({
        parentUuid: null,
        isSidechain: false,
        type: 'user',
        message: { role: 'user', content: 'fix the thing that is broken' },
      }),
    ];
    expect(parseClaudeSessionLines(lines)).toEqual({
      sessionId: 'abc-123',
      gitBranch: 'main',
      title: 'fix the thing that is broken',
      said: 'fix the thing that is broken',
      cwd: '/x',
    });
  });

  it('skips a tool-result "user" turn whose content is an array, not a string', () => {
    const lines = [
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: [{ type: 'tool_result', content: 'ls output' }] },
      }),
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: 'the real first thing typed' },
      }),
    ];
    expect(parseClaudeSessionLines(lines).title).toBe('the real first thing typed');
  });

  it('skips a synthetic wrapper message that opens with a tag', () => {
    const lines = [
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: '<system-reminder>hidden context</system-reminder>' },
      }),
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: 'what a person actually typed' },
      }),
    ];
    expect(parseClaudeSessionLines(lines).title).toBe('what a person actually typed');
  });

  it('skips a sidechain (subagent) turn even if it has plain string content', () => {
    const lines = [
      JSON.stringify({
        type: 'user',
        isSidechain: true,
        message: { role: 'user', content: 'a subagent instruction, not the human' },
      }),
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: 'the actual human turn' },
      }),
    ];
    expect(parseClaudeSessionLines(lines).title).toBe('the actual human turn');
  });

  it('truncates a long message and never throws on a malformed line', () => {
    const long = 'x'.repeat(200);
    const lines = [
      'not json at all',
      JSON.stringify({
        type: 'user',
        isSidechain: false,
        message: { role: 'user', content: long },
      }),
    ];
    const result = parseClaudeSessionLines(lines);
    expect(result.title?.length).toBeLessThanOrEqual(81);
    expect(result.title?.endsWith('…')).toBe(true);
  });

  it('returns all-null on an empty or fully-unparseable file', () => {
    const none = { sessionId: null, gitBranch: null, title: null, said: null, cwd: null };
    expect(parseClaudeSessionLines([])).toEqual(none);
    expect(parseClaudeSessionLines(['not json', '{broken'])).toEqual(none);
  });

  it('takes the last name Claude Code gave the session', () => {
    const lines = [
      JSON.stringify({ type: 'ai-title', aiTitle: 'Early guess' }),
      '{"type":"user","message":{"role":"user","content":"hi"}}',
      JSON.stringify({ type: 'ai-title', aiTitle: 'Session resume picker' }),
    ];
    expect(lastAiTitle(lines)).toBe('Session resume picker');
  });
});
