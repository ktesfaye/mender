/**
 * Taking what is written by selecting it.
 *
 * Only what somebody said can be selected; the marks, the times and the
 * village round it cannot. Chromium handles the way out of a selectable
 * stretch badly: a drag that wanders off the column lets go of everything it
 * had, and select-all lights the whole column up while holding nothing, so
 * there is nothing for a copy to copy. Both are put right here.
 */

const WRITING = '.prose, .gr-prose';
const EDITABLE = '[contenteditable], input, textarea';

function elementOf(node: Node | null): HTMLElement | null {
  return node instanceof HTMLElement ? node : (node?.parentElement ?? null);
}

function canTake(el: Element | null): boolean {
  return !!el && !el.closest(EDITABLE) && getComputedStyle(el).userSelect === 'text';
}

/** What a stretch of writing is read as part of: the whole conversation, or
    the one page a board has open. */
function pageOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('.said-face') ?? el.closest<HTMLElement>(WRITING);
}

/** The pieces of text on a page that can be taken, first to last. */
function wordsOn(page: HTMLElement): Text[] {
  const found: Text[] = [];
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.trim() || !text.parentElement?.closest(WRITING)) continue;
    if (text.parentElement.getClientRects().length && canTake(text.parentElement)) found.push(text);
  }
  return found;
}

/** The place in the writing nearest a point that is not on any of it. */
function nearest(page: HTMLElement, x: number, y: number): { node: Node; offset: number } | null {
  const seen = page.getBoundingClientRect();
  const level = Math.min(Math.max(y, seen.top + 1), seen.bottom - 1);
  let best: { rect: DOMRect; text: Text; far: number } | null = null;
  const range = document.createRange();
  for (const text of wordsOn(page)) {
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (!rect.width || rect.bottom <= seen.top || rect.top >= seen.bottom) continue;
      const up = Math.max(rect.top - level, 0, level - rect.bottom);
      const across = Math.max(rect.left - x, 0, x - rect.right);
      const far = up * 10_000 + across;
      if (!best || far < best.far) best = { rect, text, far };
    }
  }
  if (!best) return null;
  const { rect, text } = best;
  /* Off the end of a line is the end of it, whichever end that is. Asked of
     each letter rather than of the point, which may have something over it. */
  const above = level < rect.top;
  const below = level > rect.bottom;
  let offset = 0;
  for (let at = 0; at < text.length; at++) {
    range.setStart(text, at);
    range.setEnd(text, at + 1);
    const letter = range.getBoundingClientRect();
    const middle = (letter.top + letter.bottom) / 2;
    if (middle > rect.bottom) break;
    if (middle < rect.top || below || (!above && x > (letter.left + letter.right) / 2)) {
      offset = at + 1;
    }
  }
  return { node: text, offset };
}

/** Listen for writing being selected. `keep` is handed whatever a drag took. */
export function installTaking(keep: (text: string) => void): void {
  let pressed = false;
  let from: { node: Node; offset: number } | null = null;
  let page: HTMLElement | null = null;
  let astray: { x: number; y: number } | null = null;
  let due = 0;

  const reach = (): void => {
    cancelAnimationFrame(due);
    due = 0;
    if (!page || !astray || !from?.node.isConnected) return;
    const to = nearest(page, astray.x, astray.y);
    if (to) window.getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
  };
  const follow = (event: MouseEvent): void => {
    if (!pressed) return;
    /* Where it was pressed, read before the first move can lose it. */
    const at = window.getSelection();
    if (!from && at?.anchorNode) from = { node: at.anchorNode, offset: at.anchorOffset };
    if (!page) return;
    const over = event.target instanceof Element ? event.target : null;
    const on = canTake(over) && page.contains(over);
    astray = on ? null : { x: event.clientX, y: event.clientY };
  };

  window.addEventListener(
    'mousedown',
    (event) => {
      pressed = event.button === 0;
      page = null;
      from = null;
      astray = null;
    },
    true
  );
  /* Carrying a selection off somewhere never ends in a mouseup. */
  window.addEventListener('dragstart', () => (pressed = false), true);
  document.addEventListener('selectstart', (event) => {
    if (!pressed || page) return;
    const el = elementOf(event.target as Node | null);
    page = el && !el.closest(EDITABLE) ? pageOf(el) : null;
  });
  window.addEventListener(
    'mousemove',
    (event) => {
      follow(event);
      /* After Chromium has had its own go at it, and before it is drawn. */
      if (astray && !due) due = requestAnimationFrame(reach);
    },
    true
  );
  window.addEventListener(
    'mouseup',
    (event) => {
      follow(event);
      reach();
      pressed = false;
      page = null;
      from = null;
      astray = null;
      const picked = window.getSelection();
      const text = picked?.toString() ?? '';
      if (!text.trim()) return;
      if (elementOf(picked?.anchorNode ?? null)?.closest(EDITABLE)) return;
      keep(text);
    },
    true
  );
  /* Select-all, from the key or the menu: lit, and holding nothing. */
  document.addEventListener('selectionchange', () => {
    const picked = window.getSelection();
    if (pressed || !picked || picked.type !== 'Range' || picked.toString()) return;
    const el = elementOf(picked.anchorNode);
    const lit = canTake(el) && el ? pageOf(el) : null;
    const words = lit ? wordsOn(lit) : [];
    const [first, last] = [words[0], words.at(-1)];
    if (first && last) picked.setBaseAndExtent(first, 0, last, last.length);
  });
}
