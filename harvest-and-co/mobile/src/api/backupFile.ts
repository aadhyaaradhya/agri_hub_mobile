import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { indiaDate } from '../format';
import { backupText, readBackup, type Backup } from './demo';

const MADE = 'harvest-backup-made';
/** Browsers lose their data too easily for real business, so a real book is offered only in the installed app. */
export const canKeepBook = Platform.OS !== 'web' || process.env.EXPO_PUBLIC_BOOK_ON_WEB === '1';

export const lastBackup = () => AsyncStorage.getItem(MADE).catch(() => null);

/** Makes the file and opens the phone's share screen. The phone doesn't tell us whether it was really sent. */
export async function shareBackup() {
  const f = new File(Paths.cache, `HarvestAndCo-backup-${indiaDate()}.json`);
  if (f.exists) f.delete();
  f.create();
  f.writeSync(backupText());
  await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: 'Send the backup' });
  await AsyncStorage.setItem(MADE, new Date().toISOString()).catch(() => {});
}

/** Null when the person closed the picker. WhatsApp may hand the file over with any type, so all are allowed. */
export async function pickBackup(): Promise<Backup | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  return readBackup(asset.file ? await asset.file.text() : await new File(asset.uri).text());
}
