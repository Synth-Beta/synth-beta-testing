const inFlight = new Map<string, Promise<unknown>>();

/**
 * Callers asking for the same thing while a request is already running share its answer.
 * Nothing is kept once it settles, so the next call always asks the server again.
 * Don't use it right after a write: the running request may predate it.
 */
export function shareInFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const started = load().finally(() => {
    if (inFlight.get(key) === started) inFlight.delete(key);
  });
  inFlight.set(key, started);
  return started;
}

/** Gives up waiting after `ms` and uses `fallback`. Also used if `work` fails. */
export function withDeadline<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    const done = (value: T) => {
      clearTimeout(timer);
      resolve(value);
    };
    work.then(done, () => done(fallback));
  });
}
