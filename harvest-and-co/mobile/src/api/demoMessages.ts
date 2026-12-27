import type { Grade, Language, Message } from './types';
import texts from './whatsapp.json';

/** Sample WhatsApp messages. The words come from the same file the server uses (api/whatsapp.json). */
type Words = Record<Language, string>;
const templates = texts.templates as Record<string, Words & { buttons: string[] }>;
const buttons = texts.buttons as Record<string, Words>;
const words = texts.words as Record<string, Words>;

type Stored = Message & { keys: string[]; language: Language; sampleId?: string };
export const demoMessages: Stored[] = [];

/** Values written in the reader's language. */
type Writer = { grade: (g: Grade) => string; kg: (kg: number) => string; notGiven: string };
const writer = (l: Language): Writer => ({
  grade: (g) => `${words[g.product][l]}${g.purity === null ? '' : ` ${g.purity}%`}${g.mesh ? ` (${g.mesh} ${words.mesh[l]})` : ''}`,
  kg: (kg) => (kg < 1000 ? `${kg} ${words.kg[l]}` : `${kg / 1000} ${words[kg === 1000 ? 'ton' : 'tons'][l]}`),
  notGiven: words.notgiven[l],
});

export function say(to: { name: string; role: string }, language: Language, template: string, values: (w: Writer) => string[], about: { matchId?: string; sampleId?: string }) {
  const filled = values(writer(language));
  const t = templates[template];
  demoMessages.push({
    id: `w${demoMessages.length}`, to: to.name, role: to.role, language, keys: t.buttons, sampleId: about.sampleId, matchId: about.matchId ?? null,
    text: t[language].replace(/\{\{(\d)\}\}/g, (_, n: string) => filled[Number(n) - 1]),
    buttons: t.buttons.map((b) => buttons[b][language]), answer: null, status: 'test', error: null, createdAt: new Date().toISOString(),
  });
}

export function takeAnswer(id: string, button: number) {
  const m = demoMessages.find((x) => x.id === id);
  if (!m || m.answer) return null;
  if (m.keys[button] !== 'callme') m.answer = m.buttons[button];
  return { key: m.keys[button], matchId: m.matchId, sampleId: m.sampleId };
}
