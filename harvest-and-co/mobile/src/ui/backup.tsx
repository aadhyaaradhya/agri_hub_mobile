import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isDemo, isSample } from '../api';
import { lastBackup, shareBackup } from '../api/backupFile';
import { ago } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, T } from './basics';

const DAY = 24 * 3_600_000;

/** Shown for the person's own book on this phone. With `onlyWhenDue` it appears once the last backup is a day old. */
export function BackupPanel({ onlyWhenDue }: { onlyWhenDue?: boolean }) {
  const { people } = useSession();
  const [made, setMade] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { lastBackup().then(setMade); }, []);
  if (!isDemo || isSample() || made === undefined) return null;
  if (onlyWhenDue && (people.length === 0 || (made && Date.now() - Date.parse(made) < DAY))) return null;
  const send = async () => {
    setBusy(true);
    setError(null);
    try { await shareBackup(); setMade(await lastBackup()); } catch { setError("Couldn't make the backup. Try again."); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 10, backgroundColor: color.supplySoft, borderRadius: 18, padding: 16 }}>
      <T size={18} weight="bold">{onlyWhenDue ? 'Time for a backup' : 'Backup'}</T>
      <T size={16}>{made ? `Last backup made ${ago(made)}.` : 'No backup made yet.'} Your data is only on this phone. Choose Google Drive or WhatsApp on the next screen. The file holds names, prices and payments, so keep it private.</T>
      <ErrorText>{error}</ErrorText>
      <Button label="Back up now" busy={busy} onPress={send} />
    </View>
  );
}
