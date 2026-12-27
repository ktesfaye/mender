import { expect, it } from 'vitest';
import { newer } from './fresh-agents';

it('only calls a later release newer', () => {
  expect(newer('0.180.0', 'codex-cli 0.99.2')).toBe(true);
  expect(newer('0.180.0', '0.180.0')).toBe(false);
  expect(newer('0.99.9', '0.180.0')).toBe(false);
});
