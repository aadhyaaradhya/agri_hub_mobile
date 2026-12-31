import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Api, Me } from './types';

const TOKEN = 'session-token', COMPANY = 'company';
// SecureStore uses the phone's keystore. It does not exist on web, where the session lasts until reload.
const secure = Platform.OS !== 'web';

/** Talks to the .NET API. */
export function httpApi(baseUrl: string): Api {
  let token: string | null = null;
  let company: string | null = null;
  async function forget() {
    token = company = null;
    if (secure) { await SecureStore.deleteItemAsync(TOKEN); await SecureStore.deleteItemAsync(COMPANY); }
  }

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(baseUrl + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(company ? { 'X-Company': company } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error("Can't reach the server. Check your internet and try again.");
    }
    const text = await response.text();
    if (response.status === 401) throw new SessionEnded();
    if (!response.ok) {
      let message = 'Something went wrong on the server. Try again.';
      try { message = JSON.parse(text).message ?? message; } catch { /* not JSON */ }
      throw new Error(message);
    }
    return (text ? JSON.parse(text) : undefined) as T;
  }

  return {
    requestOtp: (phone) => call('POST', '/auth/otp', { phone }),
    async verify(phone, code) {
      const reply = await call<{ token: string; me: Me }>('POST', '/auth/verify', { phone, code });
      token = reply.token;
      if (secure) await SecureStore.setItemAsync(TOKEN, token);
      return reply.me;
    },
    async restore() {
      token = secure ? await SecureStore.getItemAsync(TOKEN) : null;
      company = secure ? await SecureStore.getItemAsync(COMPANY) : null;
      if (!token) return null;
      try {
        return await call<Me>('GET', '/me');
      } catch (error) {
        if (!(error instanceof SessionEnded)) throw error; // offline: keep the session
        await forget();
        return null;
      }
    },
    async signOut() {
      try { await call('POST', '/auth/signout'); } catch { /* sign out on the phone anyway */ }
      await forget();
    },
    async deleteAccount() {
      await call('DELETE', '/me');
      await forget();
    },
    me: () => call('GET', '/me'),
    async useCompany(id) {
      company = id;
      if (secure) await SecureStore.setItemAsync(COMPANY, id);
      return call<Me>('GET', '/me');
    },
    register: (body) => call('POST', '/register', body),
    people: () => call('GET', '/people'),
    addPerson: (body) => call('POST', '/people', body),
    updatePerson: (id, body) => call('PUT', `/people/${id}`, body),
    removePerson: (id) => call('DELETE', `/people/${id}`),
    updateOffer: (id, body) => call('PUT', `/offers/${id}`, body),
    updateInquiry: (id, body) => call('PUT', `/inquiries/${id}`, body),
    setPersonRole: (id, role) => call('PUT', `/people/${id}/role`, { role }),
    decide: (id, approve, reason) => call('POST', `/people/${id}/decision`, { approve, reason }),
    offers: () => call('GET', '/offers'),
    addOffer: (body) => call('POST', '/offers', body),
    setSupplier: (id, partyId) => call('PUT', `/offers/${id}/supplier`, { partyId }),
    setNegotiatedPrice: (id, pricePerKg) => call('PUT', `/offers/${id}/negotiated-price`, { pricePerKg }),
    setCertificate: (id, certificate) => call(certificate ? 'PUT' : 'DELETE', `/offers/${id}/certificate`, certificate ?? undefined),
    setLetterhead: (head) => call('PUT', '/letterhead', head),
    closeOffer: (id) => call('POST', `/offers/${id}/close`),
    inquiries: () => call('GET', '/inquiries'),
    addInquiry: (body) => call('POST', '/inquiries', body),
    setBuyer: (id, partyId) => call('PUT', `/inquiries/${id}/buyer`, { partyId }),
    closeInquiry: (id) => call('POST', `/inquiries/${id}/close`),
    priceHistory: (id) => call('GET', `/price-history/${id}`),
    market: () => call('GET', '/market'),
    candidates: (inquiryId) => call('GET', `/inquiries/${inquiryId}/candidates`),
    brokerMatches: () => call('GET', '/matches'),
    buyerMatches: () => call('GET', '/matches'),
    buyersFor: (id) => call('GET', `/offers/${id}/buyers`),
    setPrices: (id, body) => call('PUT', `/matches/${id}/prices`, body),
    addMatch: (body) => call('POST', '/matches', body),
    samples: () => call('GET', '/samples'),
    askForSample: (offerId) => call('POST', `/offers/${offerId}/sample`),
    markSampleSent: (id, courier) => call('POST', `/samples/${id}/sent`, { courier }),
    markSampleReceived: (id) => call('POST', `/samples/${id}/received`),
    sendSample: (id, courier) => call('POST', `/matches/${id}/send-sample`, { courier }),
    skipSample: (id) => call('POST', `/matches/${id}/skip-sample`),
    answerSample: (id, approve, feedback) => call('POST', `/matches/${id}/verdict`, { approve, feedback }),
    setDealMode: (dealMode) => call('PUT', '/settings', { dealMode }),
    setMyBrokerage: (brokeragePerKg) => call('PUT', '/settings', { brokeragePerKg }),
    admin: () => call('GET', '/admin'),
    setUsualBrokerage: (brokeragePerKg) => call('PUT', '/admin/settings', { brokeragePerKg }),
    addPartner: (name, phone) => call('POST', '/admin/partners', { name, phone }),
    removePartner: (id) => call('DELETE', `/admin/partners/${id}`),
    setBlocked: (id, blocked) => call('POST', `/admin/users/${id}/block`, { blocked }),
    sendQuote: (id, body) => call('POST', `/matches/${id}/quote`, body),
    answerQuote: (id, answer) => call('POST', `/matches/${id}/quote/answer`, { answer }),
    book: (id, body) => call('POST', `/matches/${id}/book`, body),
    dispatch: (id, body) => call('POST', `/matches/${id}/dispatch`, body),
    markDelivered: (id) => call('POST', `/matches/${id}/delivered`),
    addPayment: (id, body) => call('POST', `/matches/${id}/payments`, body),
    removePayment: (id, paymentId) => call('DELETE', `/matches/${id}/payments/${paymentId}`),
    setWhatsApp: ({ whatsApp, ...rest }) => call('PUT', '/whatsapp', { enabled: whatsApp, ...rest }),
    rates: () => call('GET', '/rates'),
    rateDesk: () => call('GET', '/rates/desk'),
    addRateSource: (body) => call('POST', '/rates/sources', body),
    removeRateSource: (id) => call('DELETE', `/rates/sources/${id}`),
    reportRates: (sourceId, rates) => call('POST', '/rates/reports', { sourceId, rates }),
    confirmReport: (id) => call('POST', `/rates/reports/${id}/confirm`),
    removeReport: (id) => call('DELETE', `/rates/reports/${id}`),
    askForRates: () => call('POST', '/rates/ask'),
    publishRates: (estimates, audience) => call('POST', '/rates/publish', { estimates, audience }),
    messages: () => call('GET', '/messages'),
    money: () => call('GET', '/money'),
    sales: () => call('GET', '/my-sales'),
    cancelMatch: (id) => call('POST', `/matches/${id}/cancel`),
  };
}

export class SessionEnded extends Error {
  constructor() { super('Your session ended. Log in again.'); }
}
