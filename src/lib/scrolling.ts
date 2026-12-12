// Whether Home's sheet is being scrolled. The live stage behind the clock holds still meanwhile
// (on a budget phone its animations and the scroll compete for the same frames), and carries on
// from where it would be once the sheet settles.

const listeners = new Set<(on: boolean) => void>();
let on = false;
let settle: ReturnType<typeof setTimeout> | undefined;

function set(next: boolean) {
  if (next === on) return;
  on = next;
  listeners.forEach((l) => l(on));
}

export const homeScroll = {
  start() {
    clearTimeout(settle);
    set(true);
  },
  /** The finger lifted or a fling ended: a beat later, if nothing else moves, it's still. */
  end() {
    clearTimeout(settle);
    settle = setTimeout(() => set(false), 180);
  },
  subscribe(listener: (on: boolean) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
