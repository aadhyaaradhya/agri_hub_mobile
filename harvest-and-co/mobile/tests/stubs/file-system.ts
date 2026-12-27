/** Files in memory that can be made to fail at any step, the way a dying battery or a full phone would. */
export const disk = new Map<string, string>();
export const trouble = { failAt: 0, step: 0, half: false };
const step = () => { trouble.step++; if (trouble.failAt && trouble.step >= trouble.failAt) throw new Error('the phone died'); };
export const Paths = { document: 'doc', cache: 'cache' };
export class File {
  uri: string;
  constructor(folder: string, name: string) { this.uri = `${folder}/${name}`; }
  get exists() { return disk.has(this.uri); }
  textSync() { const t = disk.get(this.uri); if (t === undefined) throw new Error('no file'); return t; }
  delete() { step(); if (!this.exists) throw new Error('no file'); disk.delete(this.uri); }
  create() { step(); if (this.exists) throw new Error('already there'); disk.set(this.uri, ''); }
  writeSync(text: string) { trouble.step++; if (trouble.failAt && trouble.step >= trouble.failAt) { disk.set(this.uri, text.slice(0, text.length >> 1)); throw new Error('the phone died'); } disk.set(this.uri, text); }
  moveSync(to: File) { step(); if (to.exists) throw new Error('already there'); const t = this.textSync(); disk.delete(this.uri); disk.set(to.uri, t); this.uri = to.uri; }
}
