const MAX_CONCURRENT_REQUESTS = 2;
const RETRY_DELAY_MS = 60_000;

type Request = {
  readers: Set<() => boolean>;
  promise: Promise<void>;
};

const requests = new Map<string, Request>();
const recentFailures = new Map<string, { error: unknown; retryAfter: number }>();
const waiting: Array<() => Promise<void>> = [];
let running = 0;

function startWaitingRequests() {
  while (running < MAX_CONCURRENT_REQUESTS && waiting.length) {
    const start = waiting.shift()!;
    running++;
    void start().finally(() => {
      running--;
      startWaitingRequests();
    });
  }
}

export function requestJournalTrack(
  key: string,
  isCurrent: () => boolean,
  load: (hasReader: () => boolean) => Promise<void>,
  thumbnail: boolean,
): Promise<void> {
  const existing = requests.get(key);
  if (existing) {
    existing.readers.add(isCurrent);
    return existing.promise;
  }

  const now = Date.now();
  for (const [id, failure] of recentFailures) {
    if (failure.retryAfter <= now) recentFailures.delete(id);
  }
  const failure = recentFailures.get(key);
  if (thumbnail && failure) return Promise.reject(failure.error);

  const readers = new Set([isCurrent]);
  const hasReader = () => [...readers].some((reader) => reader());
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  requests.set(key, { readers, promise });
  waiting.push(async () => {
    try {
      if (hasReader()) await load(hasReader);
      resolve();
    } catch (error) {
      recentFailures.set(key, { error, retryAfter: Date.now() + RETRY_DELAY_MS });
      reject(error);
    } finally {
      requests.delete(key);
    }
  });
  startWaitingRequests();
  return promise;
}
