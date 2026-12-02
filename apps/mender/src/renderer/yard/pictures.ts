/**
 * A picture an agent put in what it said, drawn where it put it.
 *
 * Markdown says a picture as `![what it is](where it is)`, and an answer
 * about somewhere to eat, a pair of headphones or a species of bird is worth
 * a great deal more with a look at the thing than with a description of it.
 * So a picture goes where the agent wrote it, and how it stands is worked out
 * from what is around it: see `picture-layouts.ts`. It may be on the web or on this machine, since an
 * agent that made a chart or saved a photo has only a path to give. One that
 * will not load is simply not there: a broken frame says less than nothing.
 */

import { swallowed, soft } from '../watch/caught';
import { holdUp, type Sibling } from './picture-view';

const FILM = /\.(mp4|webm|mov|m4v)$/i;

export interface Picture {
  name: string;
  url: string;
  /** Where pressing it goes, when the agent wrapped it in a link: a cover that opens its book's page. */
  href?: string;
}

type Local = (path: string, width: number) => Promise<string | null>;

let local: Local | undefined;
/** A picture on this machine, once read, by its path. */
const read = new Map<string, Promise<string | null>>();
/** How a picture on this machine is read, seeded once at boot. */
export function seedLocalPictures(to: Local): void {
  local = to;
}

/** `![name](url)`, or the same wrapped in a link as `[![name](url)](href)`. */
const IMAGE =
  /(\[\s*)?!\[([^\]]*)\]\(\s*(?:<([^>]+)>|((?:https?:\/\/|file:\/\/|\/)[^)\s]+))(?:\s+"[^"]*")?\s*\)(?:\s*\]\(\s*(https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\s*\))?/g;

/** The writing with its pictures lifted out of it, and the pictures. */
export function pictured(text: string): { text: string; pictures: Picture[] } {
  const pictures: Picture[] = [];
  const rest = text.replace(
    IMAGE,
    (
      whole: string,
      opened: string | undefined,
      name: string,
      bracketed?: string,
      bare?: string,
      href?: string
    ) => {
      const url = (bracketed ?? bare ?? '').trim();
      if (!/^(https?:\/\/|file:\/\/|\/)/.test(url)) return whole;
      const one: Picture = { name: name.replace(/[*_`]/g, '').trim(), url };
      if (opened && href) one.href = href;
      pictures.push(one);
      /* A `[` with no link after it was never the picture's, so it stays. */
      return opened && !href ? opened : '';
    }
  );
  return pictures.length
    ? { text: rest.replace(/\s{2,}/g, ' ').trim(), pictures }
    : { text, pictures };
}

/**
 * One picture's frame: its `<img>`, and while it is first arriving, the big
 * pixels it builds itself out of. Kept by where it is, so a board written
 * again moves the very same frame into the new writing rather than starting
 * a fresh one that has no height yet and replays its arrival.
 */
const panes = new Map<string, HTMLElement>();
/** How wide each picture is for its height, once it has loaded; NaN for one that never will. */
const shapes = new Map<string, number>();
const shapeWaits = new Map<string, Array<() => void>>();
/** Pictures that have already built themselves in once. */
const built = new Set<string>();

function pane(one: Picture): HTMLElement {
  const kept = panes.get(one.url);
  if (kept && !kept.isConnected) {
    const picture = kept.querySelector('img');
    if (picture) picture.alt = one.name;
    return kept;
  }
  const frame = document.createElement('span');
  frame.className = 'pic-pane';
  frame.appendChild(image(one, frame));
  if (!kept) panes.set(one.url, frame);
  return frame;
}

/** Start a picture loading before anything is drawn with it, so its shape is known. */
export function preload(one: Picture): void {
  pane(one);
}

/** How wide a picture is for its height: a number once known, NaN if it failed, undefined while loading. */
export function shapeOf(url: string): number | undefined {
  return shapes.get(url);
}

/**
 * True when every one of these pictures has loaded or failed. Otherwise
 * `then` is called once, the moment the last of them settles.
 */
export function shaped(urls: readonly string[], then: () => void): boolean {
  const missing = urls.filter((url) => !shapes.has(url));
  if (!missing.length) return true;
  let left = missing.length;
  for (const url of missing) {
    const waits = shapeWaits.get(url) ?? [];
    waits.push(() => {
      if (--left === 0) then();
    });
    shapeWaits.set(url, waits);
  }
  return false;
}

function settleShape(url: string, ratio: number): void {
  if (shapes.has(url)) return;
  shapes.set(url, ratio);
  const waits = shapeWaits.get(url) ?? [];
  shapeWaits.delete(url);
  for (const wait of waits) wait();
}

/**
 * Something to read rather than look at: a screenshot, a chart, a diagram,
 * a mockup. Cropping or tilting one throws away the very part it was shown
 * for, so it stands whole and plain. Said so by its name, or it is a png, an
 * svg or a gif the agent made on this machine.
 */
const READ_NAMED =
  /screen ?shot|screen|capture|chart|graph|plot|diagram|figure|mock ?up|render|wireframe|ui\b|dashboard|terminal|output|log\b|table/i;
export function readable(one: Picture): boolean {
  if (READ_NAMED.test(one.name) || READ_NAMED.test(one.url.split('/').pop() ?? '')) return true;
  return !/^https?:\/\//.test(one.url) && /\.(png|svg|gif)$/i.test(one.url);
}

/**
 * One picture with what it was called under it, for wherever it is to stand.
 * `build` has it put itself together out of big pixels the first time it
 * arrives; `caption` false leaves its name off.
 */
export function figure(one: Picture, opts: { build?: boolean; caption?: boolean } = {}): HTMLElement {
  const it = document.createElement('figure');
  it.className = 'prose-picture';
  /* A linked one is an anchor round the picture, so pressing it is the same
     press any link in the answer is, heard one level up. */
  const holder = one.href
    ? Object.assign(document.createElement('a'), {
        className: 'prose-picture-link',
        href: one.href,
      })
    : it;
  if (holder !== it) {
    holder.addEventListener('click', (event) => event.preventDefault());
    it.appendChild(holder);
  }
  const frame = pane(one);
  /* A frame last drifting in a window keeps no offset where it stands now. */
  frame.style.transform = '';
  if (opts.build) frame.dataset.build = '1';
  else delete frame.dataset.build;
  const ready = shapes.get(one.url);
  if (ready === undefined) {
    it.hidden = true;
    it.classList.add('prose-picture-new');
  } else if (Number.isNaN(ready)) it.hidden = true;
  if (FILM.test(one.url)) it.classList.add('prose-picture-film');
  holder.appendChild(frame);
  if (one.name && opts.caption !== false) {
    const said = document.createElement('figcaption');
    said.textContent = one.name;
    it.appendChild(said);
  }
  return it;
}

function image(one: Picture, frame: HTMLElement): HTMLImageElement {
  const picture = document.createElement('img');
  picture.alt = one.name;
  picture.dataset.url = one.url;
  picture.draggable = false;
  picture.referrerPolicy = 'no-referrer';
  const fail = (): void => {
    settleShape(one.url, Number.NaN);
    const it = frame.closest('.prose-picture');
    if (it instanceof HTMLElement) it.hidden = true;
  };
  picture.addEventListener(
    'load',
    () => {
      settleShape(one.url, picture.naturalWidth / Math.max(1, picture.naturalHeight));
      const it = frame.closest('.prose-picture');
      if (it instanceof HTMLElement) it.hidden = false;
      if (frame.dataset.build && !built.has(one.url)) {
        built.add(one.url);
        /* Only where it can be seen arriving: a long session opening does not
           put together every picture scrolled away above. */
        const box = frame.getBoundingClientRect();
        if (frame.isConnected && box.bottom > 0 && box.top < window.innerHeight) buildIn(frame, picture);
      }
    },
    { once: true }
  );
  picture.addEventListener('error', fail, { once: true });
  /* Pressed, it is held up big; dragged across, it is part of a selection. */
  let from = { x: 0, y: 0 };
  picture.addEventListener('pointerdown', (event) => {
    from = { x: event.clientX, y: event.clientY };
  });
  picture.addEventListener('click', (event) => {
    if (event.button !== 0 || !picture.currentSrc || picture.closest('a')) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return;
    event.stopPropagation();
    const everyone = [
      ...document.querySelectorAll<HTMLImageElement>('.prose-picture:not([hidden]) img'),
    ].filter((other) => other.currentSrc);
    const siblings: Sibling[] = everyone.map((other) => ({
      src: other.currentSrc,
      name: other.alt,
      film: other.dataset.url && FILM.test(other.dataset.url) ? other.dataset.url : undefined,
      sharper: () => (other.dataset.url ? larger(other.dataset.url) : undefined),
    }));
    holdUp(
      picture.currentSrc,
      picture.alt,
      larger(one.url),
      siblings,
      everyone.indexOf(picture),
      FILM.test(one.url) ? one.url : undefined
    );
  });
  if (/^https?:\/\//.test(one.url)) picture.src = one.url;
  else {
    void onThisMachine(one.url).then((src) => {
      if (src) picture.src = src;
      else fail();
    });
  }
  return picture;
}

/**
 * The picture putting itself together the first time it arrives: big square
 * pixels in the village's own grain, halving until they are the photo. Drawn
 * on a sheet laid over the picture for about a second and then taken away, so
 * nothing about it costs anything once it has landed.
 */
const BLOCKS = [56, 40, 28, 20, 14, 10, 7, 5, 3, 2];
function buildIn(frame: HTMLElement, picture: HTMLImageElement): void {
  const sheet = document.createElement('canvas');
  sheet.className = 'pic-pixels';
  frame.appendChild(sheet);
  const small = document.createElement('canvas');
  const begun = performance.now();
  const lasting = 1050;
  let drawn = '';
  const tick = (now: number): void => {
    const f = (now - begun) / lasting;
    if (f >= 1 || !picture.naturalWidth) {
      sheet.classList.add('pic-pixels-gone');
      window.setTimeout(() => sheet.remove(), 260);
      return;
    }
    const block = BLOCKS[Math.min(BLOCKS.length - 1, Math.floor(f * BLOCKS.length))] ?? 2;
    const w = picture.clientWidth;
    const h = picture.clientHeight;
    const key = `${block}|${w}|${h}`;
    if (key !== drawn && w && h) {
      drawn = key;
      sheet.style.left = `${picture.offsetLeft}px`;
      sheet.style.top = `${picture.offsetTop}px`;
      sheet.style.width = `${w}px`;
      sheet.style.height = `${h}px`;
      sheet.width = w;
      sheet.height = h;
      const iw = picture.naturalWidth;
      const ih = picture.naturalHeight;
      const fit = getComputedStyle(picture).objectFit;
      const scale = fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
      const sw = w / scale;
      const sh = h / scale;
      const sx = (iw - sw) / 2;
      const sy = (ih - sh) / 2;
      const cw = Math.max(1, Math.ceil(w / block));
      const ch = Math.max(1, Math.ceil(h / block));
      small.width = cw;
      small.height = ch;
      const sg = small.getContext('2d');
      const g = sheet.getContext('2d');
      if (sg && g) {
        sg.drawImage(picture, sx, sy, sw, sh, 0, 0, cw, ch);
        g.imageSmoothingEnabled = false;
        g.clearRect(0, 0, w, h);
        g.drawImage(small, 0, 0, cw, ch, 0, 0, cw * block, ch * block);
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** A picture on this machine, read once at a size, as something an `<img>` can
    draw. A thumbnail asks for a thumbnail's worth: every picture is held as
    long as the window is open, and full size for a square in a grid was a
    window several times heavier than anything it showed. */
export function onThisMachine(url: string, width = 1280): Promise<string | null> {
  let path = url;
  if (path.startsWith('file://')) {
    try {
      path = decodeURIComponent(new URL(path).pathname);
    } catch (caught) { swallowed('pictures.226', caught);
      return Promise.resolve(null);
    }
  }
  const key = `${width}|${path}`;
  let one = read.get(key);
  if (!one) {
    one = local ? local(path, width).catch(soft('pictures.233', null)) : Promise.resolve(null);
    read.set(key, one);
  }
  return one;
}

/** A picture on this machine read again at a size worth holding up, or nothing for one on the web. */
export function larger(url: string): Promise<string | null> | undefined {
  if (/^https?:\/\//.test(url) || !local) return undefined;
  let path = url;
  if (path.startsWith('file://')) {
    try {
      path = decodeURIComponent(new URL(path).pathname);
    } catch (caught) { swallowed('pictures.246', caught);
      return undefined;
    }
  }
  return local(path, 3200).catch(soft('pictures.250', null));
}
