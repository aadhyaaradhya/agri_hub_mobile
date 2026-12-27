export const kept = new Map<string, string>();
export default {
  getItem: async (k: string) => kept.get(k) ?? null,
  setItem: async (k: string, v: string) => { kept.set(k, v); },
  removeItem: async (k: string) => { kept.delete(k); },
};
