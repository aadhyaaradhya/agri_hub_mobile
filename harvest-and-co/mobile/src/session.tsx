import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, SessionEnded, type BrokerMatch, type BuyerMatch, type Inquiry, type Market, type Me, type Message, type Money, type Offer, type Person, type RateCard, type RateDesk, type Sale, type Sample } from './api';

/** `matches` is the broker's list. `tried` is what a buyer sees of theirs: samples sent to them. */
type Data = { market: Market; offers: Offer[]; inquiries: Inquiry[]; people: Person[]; matches: BrokerMatch[]; tried: BuyerMatch[]; samples: Sample[]; sales: Sale[]; money: Money | null; messages: Message[]; connected: boolean; rates: RateCard[]; desk: RateDesk | null };
const empty: Data = { market: { supplyKg: 0, demandKg: 0, grades: [] }, offers: [], inquiries: [], people: [], matches: [], tried: [], samples: [], sales: [], money: null, messages: [], connected: false, rates: [], desk: null };

type Session = Data & {
  me: Me | null;
  starting: boolean;
  loaded: boolean;
  toast: string | null;
  setMe(me: Me): void;
  refresh(): Promise<void>;
  /** Runs an action, reloads the lists, then shows the message. Errors go back to the caller. */
  act(work: () => Promise<unknown>, done: string): Promise<void>;
  notify(message: string): void;
  signOut(): Promise<void>;
  useCompany(id: string): Promise<void>;
  deleteAccount(): Promise<void>;
};

const Context = createContext<Session | null>(null);
export const useSession = () => useContext(Context)!;

export const isBroker = (me: Me | null) => !!me?.roles.includes('broker');
export const isAdmin = (me: Me | null) => !!me?.roles.includes('superadmin');
export const isBuyer = (me: Me | null) => !!me?.roles.includes('buyer');
export const isSupplier = (me: Me | null) => !!me?.roles.includes('supplier');

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [starting, setStarting] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [data, setData] = useState<Data>(empty);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = useCallback((message: string) => {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const clear = useCallback(() => {
    setMe(null);
    setData(empty);
    setLoaded(false);
  }, []);

  useEffect(() => {
    api.restore().then(setMe).catch((e: Error) => notify(e.message)).finally(() => setStarting(false));
  }, [notify]);

  const refresh = useCallback(async () => {
    try {
      const fresh = await api.me();
      setMe(fresh);
      if (fresh.status !== 'approved') return;
      const broker = isBroker(fresh);
      const [market, offers, inquiries, people, matches, tried, samples, sales, money, chat, rates, desk] = await Promise.all([
        api.market(),
        broker || isSupplier(fresh) ? api.offers() : [],
        broker || isBuyer(fresh) ? api.inquiries() : [],
        broker ? api.people() : [],
        broker ? api.brokerMatches() : [],
        !broker && isBuyer(fresh) ? api.buyerMatches() : [],
        broker || isSupplier(fresh) ? api.samples() : [],
        isSupplier(fresh) ? api.sales() : [],
        broker ? api.money() : null,
        broker ? api.messages() : { connected: false, messages: [] },
        api.rates(),
        broker ? api.rateDesk() : null,
      ]);
      setData({ market, offers, inquiries, people, matches, tried, samples, sales, money, ...chat, rates, desk });
      setLoaded(true);
    } catch (error) {
      if (error instanceof SessionEnded) clear();
      notify((error as Error).message);
    }
  }, [clear, notify]);

  const approved = me?.status === 'approved';
  useEffect(() => { if (approved) refresh(); }, [approved, refresh]);

  const value = useMemo<Session>(() => ({
    ...data, me, starting, loaded, toast, setMe, refresh, notify,
    async act(work, done) {
      try {
        await work();
      } catch (error) {
        if (error instanceof SessionEnded) { clear(); notify(error.message); }
        throw error;
      }
      await refresh();
      notify(done);
    },
    async deleteAccount() { await api.deleteAccount(); clear(); notify('Your account is deleted'); },
    async useCompany(id) { const next = await api.useCompany(id); setData(empty); setLoaded(false); setMe(next); await refresh(); },
    async signOut() { await api.signOut(); clear(); },
  }), [data, me, starting, loaded, toast, refresh, notify, clear]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
