import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/** Opens the phone's share screen with the PDF. A browser saves it instead. */
export async function sharePdf(text: string, name: string) {
  const fileName = `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'certificate'}.pdf`;
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/pdf' })); a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return;
  }
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  f.writeSync(text);
  await Sharing.shareAsync(f.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Send the certificate' });
}
