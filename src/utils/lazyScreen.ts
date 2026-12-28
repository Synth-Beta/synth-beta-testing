import React from 'react';

type Screen = React.ComponentType<any>;

const loaders: (() => Promise<unknown>)[] = [];

/**
 * A screen whose code downloads when first opened, not with the app.
 * `soon` screens (the main tabs) also download quietly once the app is idle, so opening one is instant.
 */
export function lazyScreen<M, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
  { soon = false } = {}
): M[K] extends Screen ? React.LazyExoticComponent<M[K]> : never {
  if (soon) loaders.push(load);
  return React.lazy(() => load().then((m) => ({ default: m[name] as Screen }))) as never;
}

/** Downloads the `soon` screens one at a time. Failures are left for the real open to report. */
export async function preloadScreens(): Promise<void> {
  for (const load of loaders.splice(0)) {
    try {
      await load();
    } catch {
      /* opening the screen tries again */
    }
  }
}
