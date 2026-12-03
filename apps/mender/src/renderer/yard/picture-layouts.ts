/**
 * How the pictures in an answer stand, worked out from what is around them.
 *
 * An answer about books, places or things to buy is mostly the pictures, and
 * a picture squeezed into a lane beside its paragraph read as an afterthought
 * with a hole next to it. So nobody chooses: the board looks at how many there
 * are, what shape they are and whether each comes with its own writing.
 *
 * - Several things, each with its own writing, that are taller than wide
 *   (covers, posters, products): a cover flow, swiped sideways, the one facing
 *   you with its writing set under it.
 * - The same with wide photos (places, food): windows the width of the column,
 *   the photo drifting slower than the writing laid over it.
 * - A bunch of pictures with no writing each: a collage that tilts toward you.
 * - One picture on its own: it stands wide where it was written.
 * - Anything to read rather than look at (a screenshot, a chart, a page):
 *   whole and plain, never cropped or tilted. Several of those, each with
 *   its own writing, stand side by side as sheets, each one's writing over
 *   it, rather than a tall stack you scroll through between sentences.
 *
 * Every one but the last builds itself in out of big pixels the first time it
 * arrives (`pictures.ts`).
 */

import { figure, preload, readable, shapeOf, shaped, type Picture } from './pictures';

/** One thing in an answer: its picture, its writing, and a name when it had a heading. */
export interface Entry {
  pic: Picture;
  writing: HTMLElement;
  title?: string;
}

const div = (className: string): HTMLElement => {
  const it = document.createElement('div');
  it.className = className;
  return it;
};

/** One picture standing on its own where it was written. */
export function single(one: Picture): HTMLElement {
  if (readable(one)) return plain([one]);
  const it = figure(one, { build: true });
  it.classList.add('pic-single');
  return it;
}

/** Pictures to read: whole, uncropped and still. */
export function plain(pictures: readonly Picture[]): HTMLElement {
  const row = div('pic-plain');
  for (const one of pictures) row.appendChild(figure(one));
  return row;
}

/** Pictures on their own, more than one. */
export function loose(pictures: readonly Picture[]): HTMLElement {
  if (pictures.length === 1) return single(pictures[0] as Picture);
  if (pictures.some(readable)) return plain(pictures);
  return collage(pictures);
}

/** The name an entry wears over its writing, unless the writing already starts with it. */
function titled(entry: Entry): HTMLElement | null {
  const name = (entry.title ?? entry.pic.name).trim();
  if (!name) return null;
  const said = (entry.writing.textContent ?? '').trim().toLowerCase();
  if (said.startsWith(name.toLowerCase())) return null;
  const it = div('pic-title');
  it.textContent = name;
  return it;
}

/* ----------------------------------------------------------------- sheets */

/**
 * Things to read, each with its own writing: side by side, the writing of
 * each over its own picture, every picture whole and the same height so the
 * row reads as a row. Pressing one holds it up to be read at full size.
 */
export function sheets(entries: readonly Entry[]): HTMLElement {
  const row = div('pic-sheets');
  row.style.setProperty('--across', String(Math.min(entries.length, 4)));
  for (const entry of entries) {
    const sheet = div('pic-sheet');
    const words = div('pic-sheet-words');
    const title = entry.title ? titled(entry) : null;
    if (title) words.appendChild(title);
    words.appendChild(entry.writing);
    sheet.append(words, figure(entry.pic, { caption: false }));
    row.appendChild(sheet);
  }
  return row;
}

/* ---------------------------------------------------------------- gallery */

/**
 * Several things, each with its own writing. Which way they stand waits on
 * the shape of the pictures, so until they have all loaded it holds their
 * room and nothing else.
 */
export function gallery(entries: readonly Entry[]): HTMLElement {
  const host = div('pic-gallery');
  for (const entry of entries) preload(entry.pic);
  const lay = (): void => {
    host.classList.remove('pic-waiting');
    const good = entries.filter((entry) => {
      const ratio = shapeOf(entry.pic.url);
      return ratio !== undefined && !Number.isNaN(ratio);
    });
    const ratios = good.map((entry) => shapeOf(entry.pic.url) ?? 1).sort((a, b) => a - b);
    const middle = ratios[Math.floor(ratios.length / 2)] ?? 1;
    const parts: HTMLElement[] = [];
    if (good.length >= 2) parts.push(middle < 0.95 ? flow(good) : windows(good));
    else if (good.length === 1) {
      const only = good[0] as Entry;
      parts.push(only.writing, single(only.pic));
    }
    /* Whatever never loaded keeps its writing, with nothing beside it. */
    for (const entry of entries) if (!good.includes(entry)) parts.push(entry.writing);
    host.replaceChildren(...parts);
    requestAnimationFrame(drift);
  };
  if (shaped(entries.map((entry) => entry.pic.url), lay)) lay();
  else host.classList.add('pic-waiting');
  return host;
}

/* ------------------------------------------------------------------ flow */

/** Where each cover flow was left, by its first picture, so a board written again stays put. */
const flowAt = new Map<string, number>();
/** Pictures that have already flown in. */
const flown = new Set<string>();

function flow(entries: readonly Entry[]): HTMLElement {
  const key = entries[0]?.pic.url ?? '';
  const root = div('pic-flow');
  const stage = div('pic-flow-stage');
  const dots = div('pic-flow-dots');
  const said = div('pic-flow-said');
  const height = 300;
  let arriving = 0;
  const cards = entries.map((entry, i) => {
    const ratio = Math.min(1.25, Math.max(0.5, shapeOf(entry.pic.url) ?? 0.66));
    const card = div('pic-flow-card');
    card.style.width = `${Math.round(height * ratio)}px`;
    card.style.height = `${height}px`;
    card.style.marginLeft = `${-Math.round((height * ratio) / 2)}px`;
    const face = div('pic-flow-face');
    if (!flown.has(entry.pic.url)) {
      flown.add(entry.pic.url);
      face.classList.add('pic-flow-arriving');
      face.style.animationDelay = `${arriving++ * 90}ms`;
    }
    face.appendChild(figure(entry.pic, { build: true, caption: false }));
    card.appendChild(face);
    /* A cover off to the side is pressed to turn to it; only the one facing
       you is held up big. */
    card.addEventListener(
      'click',
      (event) => {
        if (i === at) return;
        event.stopPropagation();
        event.preventDefault();
        go(i);
      },
      true
    );
    stage.appendChild(card);
    const dot = document.createElement('i');
    dot.addEventListener('click', () => go(i));
    dots.appendChild(dot);
    const words = div('pic-flow-words');
    const title = titled(entry);
    if (title) words.appendChild(title);
    words.appendChild(entry.writing);
    said.appendChild(words);
    return card;
  });
  const widths = cards.map((card) => parseFloat(card.style.width));
  const across = widths.reduce((a, b) => a + b, 0) / Math.max(1, widths.length);
  let at = Math.min(entries.length - 1, flowAt.get(key) ?? 0);

  const place = (): void => {
    cards.forEach((card, i) => {
      const d = i - at;
      const far = Math.abs(d);
      const side = Math.sign(d);
      const x = side * (Math.min(far, 1) * across * 0.86 + Math.max(far - 1, 0) * across * 0.3);
      const z = -Math.min(far, 1) * 220 - Math.max(far - 1, 0) * 30;
      card.style.transform = `translateX(${x}px) translateZ(${z}px) rotateY(${-Math.max(-1, Math.min(1, d)) * 48}deg)`;
      card.style.zIndex = String(100 - far);
      card.style.setProperty('--shade', String(Math.min(0.72, far * 0.38)));
      card.style.opacity = far > 5 ? '0' : '1';
      card.classList.toggle('pic-flow-facing', d === 0);
    });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('pic-on', i === at));
    [...said.children].forEach((words, i) => words.classList.toggle('pic-on', i === at));
  };
  const go = (to: number): void => {
    const next = Math.max(0, Math.min(entries.length - 1, to));
    if (next === at) return;
    at = next;
    flowAt.set(key, at);
    root.classList.add('pic-flow-turning');
    place();
  };
  /* Up and down always scroll the answer; only a sideways swipe turns it. */
  let swept = 0;
  let quiet = 0;
  root.addEventListener(
    'wheel',
    (event) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      const now = performance.now();
      if (now - quiet > 260) swept = 0;
      quiet = now;
      swept += event.deltaX;
      /* One cover a stroke: after a turn it takes a good deal more of the
         same swipe to turn again, so a flick does not fling through them. */
      if (Math.abs(swept) > 46) {
        const way = Math.sign(swept);
        go(at + way);
        swept = -way * 160;
      }
    },
    { passive: false }
  );
  place();
  root.append(stage, dots, said);
  return root;
}

/* --------------------------------------------------------------- windows */

/** Windows whose writing has already slid in. */
const opened = new Set<string>();
let watching: IntersectionObserver | null = null;

function windows(entries: readonly Entry[]): HTMLElement {
  const root = div('pic-windows');
  listenForDrift();
  watching ??= new IntersectionObserver(
    (seen) => {
      for (const one of seen) {
        if (!one.isIntersecting) continue;
        const band = one.target as HTMLElement;
        band.classList.add('pic-in');
        if (band.dataset.url) opened.add(band.dataset.url);
        watching?.unobserve(band);
      }
    },
    { threshold: 0.35 }
  );
  for (const entry of entries) {
    const band = div('pic-window');
    band.dataset.url = entry.pic.url;
    band.appendChild(figure(entry.pic, { build: true, caption: false }));
    band.appendChild(div('pic-window-shade'));
    const words = div('pic-window-words');
    const title = titled(entry);
    if (title) words.appendChild(title);
    words.appendChild(entry.writing);
    band.appendChild(words);
    if (opened.has(entry.pic.url)) band.classList.add('pic-in');
    else watching.observe(band);
    root.appendChild(band);
  }
  return root;
}

/**
 * The photo in a window drifts slower than the writing over it as the column
 * scrolls, which is what gives it depth. Only ever worked out on a scroll.
 */
function drift(): void {
  const tall = window.innerHeight || 1;
  for (const band of document.querySelectorAll<HTMLElement>('.pic-window')) {
    const box = band.getBoundingClientRect();
    if (box.bottom < -200 || box.top > tall + 200) continue;
    const rel = (box.top + box.height / 2 - tall / 2) / tall;
    const frame = band.querySelector<HTMLElement>('.pic-pane');
    if (frame) frame.style.transform = `translateY(${(rel * -60).toFixed(1)}px)`;
  }
}
let drifting = false;
function listenForDrift(): void {
  if (drifting) return;
  drifting = true;
  document.addEventListener('scroll', () => requestAnimationFrame(drift), {
    capture: true,
    passive: true,
  });
}

/* --------------------------------------------------------------- collage */

function collage(pictures: readonly Picture[]): HTMLElement {
  const grid = div('pic-collage');
  for (const one of pictures) preload(one);
  const lay = (): void => {
    const good = pictures.filter((one) => {
      const ratio = shapeOf(one.url);
      return ratio !== undefined && !Number.isNaN(ratio);
    });
    const ratios = good.map((one) => shapeOf(one.url) ?? 1).sort((a, b) => a - b);
    const tall = (ratios[Math.floor(ratios.length / 2)] ?? 1) < 0.95;
    grid.classList.toggle('pic-collage-tall', tall);
    grid.classList.toggle('pic-collage-two', good.length === 2);
    grid.classList.remove('pic-waiting');
    grid.replaceChildren(
      ...good.map((one, i) => {
        const tile = figure(one, { build: true });
        tile.classList.add('pic-tile');
        if (i === 0 && !tall && good.length >= 3) tile.classList.add('pic-tile-big');
        tilts(tile);
        return tile;
      })
    );
  };
  if (shaped(pictures.map((one) => one.url), lay)) lay();
  else grid.classList.add('pic-waiting');
  return grid;
}

/** A tile leans toward the pointer and catches the light, and settles back when it leaves. */
function tilts(tile: HTMLElement): void {
  tile.addEventListener('pointermove', (event) => {
    const box = tile.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    tile.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
    tile.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
    tile.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
    tile.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
    tile.classList.add('pic-tilted');
  });
  tile.addEventListener('pointerleave', () => {
    tile.classList.remove('pic-tilted');
    tile.style.setProperty('--ry', '0deg');
    tile.style.setProperty('--rx', '0deg');
  });
}
