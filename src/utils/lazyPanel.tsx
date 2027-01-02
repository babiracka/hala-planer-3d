import React, { lazy, Suspense } from 'react';

/**
 * A panel that is rarely opened, in a file of its own: the game starts without it. `preloadPanels` fetches them all once the
 * game runs, so that they open at once, also without a connection or after a new build took the old files off the server.
 */
const waiting: Array<() => Promise<unknown>> = [];
const RETRY_MS = 4000;

/** Until it works: a phone on the move loses its connection now and then, and a failed `lazy` would take the whole game down */
const persist = <T,>(load: () => Promise<T>): Promise<T> =>
  load().catch(() => new Promise<void>((r) => { window.setTimeout(r, RETRY_MS); }).then(() => persist(load)));

export function lazyPanel<P extends object>(load: () => Promise<React.ComponentType<P>>): React.FC<P> {
  let loading: Promise<{ default: React.ComponentType<P> }> | null = null;
  const once = () => (loading ??= persist(load).then((c) => ({ default: c })));
  waiting.push(once);
  const Panel = lazy(once) as unknown as React.FC<P>;
  return (props) => <Suspense fallback={null}><Panel {...props} /></Suspense>;
}

/** One after another, so that they do not hold up the models */
export async function preloadPanels(): Promise<void> {
  for (const load of waiting.splice(0)) await load();
}
