import AsyncStorage from '@react-native-async-storage/async-storage';

/** Keeps the server-less version's data on this phone. Nothing leaves the phone, and nobody else sees it. */
const KEY = 'harvest-local-v1';

export async function loadLocal<T>(): Promise<T | null> {
  try {
    const text = await AsyncStorage.getItem(KEY);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

// One write at a time, so an older save can never land on top of a newer one.
let queue: Promise<void> = Promise.resolve();
let last = '';
export function saveLocal(state: unknown): Promise<void> {
  const text = JSON.stringify(state);
  if (text === last) return queue;
  last = text;
  queue = queue.then(() => AsyncStorage.setItem(KEY, text)).catch(() => { last = ''; });
  return queue;
}

export async function clearLocal() {
  await queue;
  last = '';
  try { await AsyncStorage.removeItem(KEY); } catch { /* nothing was kept */ }
}
