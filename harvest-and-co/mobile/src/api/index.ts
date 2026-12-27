import { demoApi, isSampleBook } from './demo';
import { httpApi } from './http';

const url = process.env.EXPO_PUBLIC_API_URL;

/** With no server address the app keeps everything on the phone: a sample to try, and the person's own book. */
export const isDemo = !url;
export const api = url ? httpApi(url.replace(/\/$/, '')) : demoApi();
export { backupText, demoAccounts, demoTap, openOwnBook, openSample, ownBook, readBackup, resetDemo, restoreBackup, startBook, type Backup } from './demo';
/** The invented companies are on screen, so nothing may look or act like real business. */
export const isSample = () => isDemo && isSampleBook();
export { SessionEnded } from './http';
export * from './types';
