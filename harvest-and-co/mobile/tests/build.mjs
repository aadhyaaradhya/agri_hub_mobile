// Bundles the app's own code for Node, with stand-ins for the phone's storage.
import { build } from 'esbuild';
import path from 'node:path';
const stub = (f) => path.resolve('stubs', f);
await build({
  entryPoints: ['same-as-server.ts', 'storage.ts'], bundle: true, platform: 'node', format: 'esm', outdir: 'out', outExtension: { '.js': '.mjs' }, target: 'node20',
  // The phone version pauses a little so its buttons feel real; the tests don't wait for that.
  banner: { js: 'const setTimeout = (f) => setImmediate(f);' },
  alias: { '@react-native-async-storage/async-storage': stub('async-storage.ts'), 'expo-file-system': stub('file-system.ts'), 'react-native': stub('react-native.ts'), 'expo-secure-store': stub('secure-store.ts') },
});
