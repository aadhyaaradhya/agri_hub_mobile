import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/**
 * Keeps the server-less version's data on this phone. Nothing leaves the phone, and nobody else sees it.
 * The sample book and the person's own book never touch each other.
 * The own book is a file, because Android can't read back a stored value once it is over about 2 MB.
 */
export type Book = 'sample' | 'own';
const KEY = { sample: 'harvest-local-v1', own: 'harvest-book-v1' };
const CHOSEN = 'harvest-chosen-book';
const asFile = (book: Book) => book === 'own' && Platform.OS !== 'web';
const file = (which: 'now' | 'next' | 'before') => new File(Paths.document, `harvest-book-${which}.json`);

const unreadable = () => new Error("Your saved book couldn't be read, so nothing was changed. Don't uninstall the app. Restore your last backup here.");

export const chosenBook = async (): Promise<Book> => ((await AsyncStorage.getItem(CHOSEN).catch(() => null)) === 'own' ? 'own' : 'sample');
export const chooseBook = (book: Book) => AsyncStorage.setItem(CHOSEN, book).catch(() => {});

/** Null means nothing was ever saved. An own book that is there but damaged throws, so it is never written over by mistake. */
export async function loadLocal<T>(book: Book): Promise<T | null> {
  if (!asFile(book)) {
    const text = await AsyncStorage.getItem(KEY[book]).catch(() => null);
    if (!text) return null;
    try { return JSON.parse(text) as T; } catch { if (book === 'own') throw unreadable(); return null; }
  }
  let found = false;
  for (const f of [file('now'), file('next'), file('before')]) {
    if (!f.exists) continue;
    found = true;
    try { return JSON.parse(f.textSync()) as T; } catch { /* try the next copy */ }
  }
  if (found) throw unreadable();
  return null;
}

// One write at a time, so an older save can never land on top of a newer one.
let queue: Promise<void> = Promise.resolve();
let last = '';
export function saveLocal(book: Book, state: unknown): Promise<void> {
  const text = JSON.stringify(state);
  if (text === last) return queue;
  last = text;
  const write = async () => {
    if (!asFile(book)) return AsyncStorage.setItem(KEY[book], text);
    // The new copy is complete before the old one is moved, so a phone that dies midway still has a good one.
    const next = file('next');
    if (next.exists) next.delete();
    next.create();
    next.writeSync(text);
    const before = file('before');
    if (file('now').exists) { if (before.exists) before.delete(); file('now').moveSync(before); }
    file('next').moveSync(file('now'));
  };
  const mine = queue.then(write).catch(() => { last = ''; throw new Error("Your last change is on the screen but couldn't be saved on the phone. Don't close the app. Free up some space, then make any other change to save both."); });
  queue = mine.catch(() => {});
  return mine;
}

export async function clearSample() {
  await queue;
  last = '';
  try { await AsyncStorage.removeItem(KEY.sample); } catch { /* nothing was kept */ }
}
