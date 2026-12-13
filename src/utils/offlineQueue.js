const QUEUE_KEY = 'finaios_offline_sync_queue';

export function readOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineAction(kind, payload) {
  try {
    const queue = readOfflineQueue();
    queue.push({
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      payload,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    return queue.length;
  } catch {
    return 0;
  }
}

export async function flushOfflineQueue(handlers) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, remaining: readOfflineQueue().length };
  }
  const queue = readOfflineQueue();
  if (!queue.length) return { synced: 0, remaining: 0 };

  const remaining = [];
  let synced = 0;
  for (const item of queue) {
    try {
      const fn = handlers?.[item.kind];
      if (fn) {
        await fn(item.payload);
        synced += 1;
      }
    } catch (err) {
      // Keep item in queue if still network-unreachable; drop only on 4xx validation error
      if (!err?.status || err.status >= 500) {
        remaining.push(item);
      }
    }
  }
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } catch {}
  return { synced, remaining: remaining.length };
}
