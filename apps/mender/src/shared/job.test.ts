import { describe, expect, it } from 'vitest';
import { capWord, mayPass, type Piece } from './job';

const piece = (by?: string): Piece => ({
  id: 'p1',
  title: 'map',
  done: 'it scrolls',
  state: 'checking',
  sentBack: 0,
  ...(by ? { by } : {}),
});

describe('capWord', () => {
  it('lands before the cap and only forces a stop well past it', () => {
    expect([0.2, 0.34, 0.4, 0.46].map((spent) => capWord(spent, 0.4))).toEqual([
      'fine',
      'landing',
      'over',
      'far-over',
    ]);
  });
});

describe('mayPass', () => {
  it('never lets a builder pass their own piece, however they spell their name', () => {
    expect(mayPass(piece('Map builder'), ' map builder ')).toBe(false);
    expect(mayPass(piece('map builder'), 'tester')).toBe(true);
  });
});
