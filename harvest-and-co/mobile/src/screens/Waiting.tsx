import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, Press, T } from '../ui/basics';
import { Scale } from '../ui/scale';

export function Waiting() {
  const { me, refresh, signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const width = Math.min(useWindowDimensions().width, 420);
  return (
    <View style={{ flex: 1, backgroundColor: color.peacock, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
      <Scale width={width - 48} supplyKg={0} demandKg={0} />
      <T size={34} weight="heavy" tone={color.white} style={{ textAlign: 'center' }}>{me?.status === 'blocked' ? 'Account blocked' : 'Waiting for approval'}</T>
      <T size={18} tone={color.onPeacock} style={{ textAlign: 'center', maxWidth: 330 }}>
        {me?.status === 'blocked' ? `${me.brokerName ?? 'The app owner'} has blocked this account. Contact them if you think it is a mistake.`
          : `${me?.brokerName ?? 'The app owner'} is checking the details for ${me?.company}. You can use the app once they're approved.`}
      </T>
      <Button look="supply" label="Check again" busy={busy} style={{ alignSelf: 'stretch', maxWidth: 420, marginTop: 14 }} onPress={async () => { setBusy(true); await refresh(); setBusy(false); }} />
      <Press onPress={signOut} style={{ minHeight: 44, justifyContent: 'center' }}><T size={16} weight="medium" tone={color.onPeacock}>Log out</T></Press>
    </View>
  );
}
