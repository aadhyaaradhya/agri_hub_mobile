import { demoApi } from './demo';
import { httpApi } from './http';

const url = process.env.EXPO_PUBLIC_API_URL;

/** With no server address the app starts on sample data and keeps changes on the phone. */
export const isDemo = !url;
export const api = url ? httpApi(url.replace(/\/$/, '')) : demoApi();
export { demoAccounts, demoTap, resetDemo } from './demo';
export { SessionEnded } from './http';
export * from './types';
