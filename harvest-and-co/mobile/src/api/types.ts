/** A partner always comes with 'broker' too: they work as the owner's business. */
export type Role = 'superadmin' | 'partner' | 'broker' | 'supplier' | 'buyer';
/** What a company is to its broker. One company, known by its GST number, can be both. */
export type PartyRole = 'supplier' | 'buyer' | 'both';
export type Status = 'new' | 'pending' | 'approved' | 'rejected' | 'blocked';

export type Me = {
  phone: string;
  status: Status;
  roles: Role[];
  name: string | null;
  company: string | null;
  city: string | null;
  gstin: string | null;
  brokerName: string | null;
  brokerCode: string | null;
  /** How a broker's new deals start. */
  dealMode: DealMode | null;
  /** What a broker's new deals suggest from each side. */
  brokeragePerKg?: number | null;
  letterhead?: Letterhead | null;
  whatsApp: boolean;
  language: Language | null;
  dailyRate: boolean;
  rejectReason: string | null;
  /** Companies that share this mobile number, when there are more than one. */
  companies?: { id: string; company: string; current: boolean }[];
};

export type Person = {
  id: string;
  role: Role | 'both';
  status: Status;
  name: string;
  company: string;
  city: string;
  gstin: string;
  phone: string;
  createdAt: string;
  whatsApp?: boolean;
  language?: Language;
  dailyRate?: boolean;
  /** Its name and GST number when earlier deals were booked. */
  earlier?: { company: string; gstin: string; until: string }[];
};

/** For the super admin only. */
export type AdminPanel = { brokeragePerKg: number; partners: Person[]; users: { person: Person; broker: string }[]; log: { at: string; who: string; action: string; detail: string }[] };

export type Product = 'husk' | 'powder' | 'seed' | 'khakha' | 'chit';
/** Purity in percent. On an inquiry it is the lowest the buyer accepts. Mesh is for powder only. */
export type Grade = { product: Product; purity: number | null; mesh: number | null };

/** Results copied from a lab report. A key is one test in coa.ts; a value is a number, "<number", "pass" or "fail". Missing means not tested. */
export type Certificate = {
  batchNo: string;
  manufacturer: string;
  /** Null when the manufacturer tested it in their own laboratory. */
  testedBy: string | null;
  reportNo: string | null;
  testedOn: string;
  /** Year and month, 2026-12. */
  mfgMonth: string | null;
  expMonth: string | null;
  batchKg: number;
  method: string;
  results: Record<string, string>;
};
/** What stands at the top of a certificate. */
export type Letterhead = { company: string; address: string; phone: string; email: string; gstin: string };

/** The optional fields arrive only when the person signed in is the broker. */
export type Offer = {
  id: string;
  grade: Grade;
  quantityKg: number;
  bookedKg: number;
  askingPricePerKg: number;
  note: string | null;
  open: boolean;
  createdAt: string;
  /** Null while the broker doesn't know yet whose lot it is. */
  supplierId?: string | null;
  supplierCompany?: string | null;
  supplierCity?: string | null;
  /** The trader or broker it came through. It names the lot until the supplier is known. */
  contactName?: string | null;
  negotiatedPricePerKg?: number | null;
  certificate?: Certificate | null;
};

export type Inquiry = {
  id: string;
  grade: Grade;
  quantityKg: number;
  bookedKg: number;
  note: string | null;
  open: boolean;
  createdAt: string;
  /** Null while the broker doesn't know yet who is asking. */
  buyerId?: string | null;
  buyerCompany?: string | null;
  buyerCity?: string | null;
  /** The trader or broker it came through. It names the demand until the buyer is known. */
  contactName?: string | null;
  /** What the buyer told the broker they would pay. */
  buyerPricePerKg?: number | null;
};

/** A price that was corrected or bargained. For the broker only. `by` is null when nobody was signed in. */
export type PriceChange = { at: string; by: string | null; field: string; from: number | null; to: number | null };

export type GradeTotal = { product: Product; purity: number | null; supplyKg: number; demandKg: number };
export type Market = { supplyKg: number; demandKg: number; grades: GradeTotal[] };

export type Candidate = { offer: Offer; leftKg: number; fits: boolean; reason: string | null };

/** A demand that a lot could serve, seen from the lot. */
export type Wanted = { inquiry: Inquiry; leftKg: number; fits: boolean; reason: string | null };
export type Prices = { buyPricePerKg: number | null; sellPricePerKg: number | null };

export type SampleStatus = 'requested' | 'sent' | 'received';
/** Broker: with the code buyers see. Supplier: with their lot, and no code. */
export type Sample = {
  id: string;
  offerId: string;
  status: SampleStatus;
  requestedAt: string;
  code?: string;
  supplierCourier?: string | null;
  grade?: Grade;
  lotKg?: number;
};

export type MatchStatus = 'matched' | 'samplesent' | 'approved' | 'rejected' | 'booked' | 'cancelled';

export type DealMode = 'trader' | 'broker';
export type Side = 'buyer' | 'supplier';
export type Terms = { kind: 'advance' | 'delivery' | 'days'; days: number };
export type Payment = { id: string; side: Side; amount: number; paidOn: string; reference: string | null };
export type QuoteAnswer = 'accepted' | 'declined' | 'callme';
export type Quote = { quantityKg: number; pricePerKg: number; brokeragePerKg: number; total: number; status: 'sent' | QuoteAnswer; validUntil: string };

/** What is agreed when booking. */
export type Booking = {
  quantityKg: number;
  mode: DealMode;
  buyPricePerKg: number;
  sellPricePerKg: number;
  buyerBrokeragePerKg: number;
  supplierBrokeragePerKg: number;
  gstPercent: number;
  brokerageGstPercent: number;
  buyerTerms: Terms;
  supplierTerms: Terms;
};
export type GoodsStage = 'booked' | 'dispatched' | 'delivered';
export type BrokerDeal = Omit<Booking, 'quantityKg'> & {
  stage: GoodsStage | 'closed';
  buyerTotal: number;
  supplierTotal: number;
  earning: number;
  buyerPaid: number;
  supplierPaid: number;
  buyerDueOn: string | null;
  supplierDueOn: string | null;
  bookedOn: string;
  dispatchedOn: string | null;
  deliveredOn: string | null;
  transport: string | null;
  payments: Payment[];
};
/** Amounts are null when the price was agreed by phone. */
export type BuyerDeal = { stage: GoodsStage; paid: boolean; dueOn: string | null; transport: string | null; total: number | null; paidAmount: number | null };
/** Never carries an amount. */
export type Sale = { id: string; offerId: string; grade: Grade; quantityKg: number; stage: GoodsStage; paid: boolean; dueOn: string | null };
export type Money = { heldForSuppliers: number; toReceive: number; receiveOverdue: number; toPay: number; payOverdue: number; earnedOnClosed: number; earningOnRunning: number };

type MatchBase = { quote: Quote | null;  id: string; inquiryId: string; grade: Grade; quantityKg: number; status: MatchStatus; courier: string | null; feedback: string | null };
export type BrokerMatch = MatchBase & {
  offerId: string;
  /** Null while not named. A booked deal always has both. */
  supplierCompany: string | null;
  buyerCompany: string | null;
  supplierContact: string | null;
  buyerContact: string | null;
  wantedGrade: Grade;
  pricePerKg: number;
  sample: Sample | null;
  /** False when the buyer didn't need one. */
  sampleSent: boolean;
  supplierId: string | null;
  buyerId: string | null;
  /** The broker's own two prices while bargaining. Final only once booked. */
  buyPricePerKg?: number | null;
  sellPricePerKg?: number | null;
  deal: BrokerDeal | null;
  createdAt: string;
};
/** What a buyer gets: a sample code, never the supplier. */
export type BuyerMatch = MatchBase & { code: string | null; sentAt: string; deal: BuyerDeal | null };

export type Language = 'en' | 'gu' | 'hi';
/** Whether someone agreed to WhatsApp messages, and in which language. */
export type Contact = { whatsApp: boolean; language: Language; dailyRate: boolean };

/** Sources is 0 for the broker's own estimate. */
export type RateLine = { product: Product; purity: number | null; low: number; middle: number; high: number; sources: number };
export type RateCard = { date: string; lines: RateLine[]; publishedAt: string };
export type Audience = 'everyone' | 'suppliers' | 'broker';
export type RateSource = { id: string; name: string; phone: string | null; whatsApp: boolean; language: Language };
export type RateReport = { id: string; sourceId: string; product: Product; purity: number | null; pricePerKg: number; counted: boolean };
export type RateInput = { grade: Grade; pricePerKg: number };
/** For the broker only, while preparing today's rate. */
export type RateDesk = {
  today: string;
  sourcesNeeded: number;
  sources: RateSource[];
  reports: RateReport[];
  ready: RateLine[];
  tooFew: RateLine[];
  published: boolean;
  audience: Audience | null;
  subscribers: number;
};

export type Message = {
  id: string;
  /** "You" for messages to the broker. */
  to: string;
  role: string;
  text: string;
  buttons: string[];
  answer: string | null;
  status: 'queued' | 'test' | 'sent' | 'delivered' | 'read' | 'failed';
  error: string | null;
  matchId: string | null;
  createdAt: string;
};

export type CompanyDetails = { name: string; company: string; gstin: string; city: string };

export interface Api {
  requestOtp(phone: string): Promise<{ devCode: string | null }>;
  verify(phone: string, code: string): Promise<Me>;
  /** Returns the signed-in person if a saved session still works. */
  restore(): Promise<Me | null>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  me(): Promise<Me>;
  /** For a mobile number with several companies: which one to work as from now on. */
  useCompany(id: string): Promise<Me>;
  register(body: CompanyDetails & Contact & { role: PartyRole | 'broker'; brokerCode: string }): Promise<Me>;
  people(): Promise<Person[]>;
  addPerson(body: CompanyDetails & Contact & { role: PartyRole; phone: string }): Promise<Person>;
  updatePerson(id: string, body: CompanyDetails & Contact & { phone: string }): Promise<void>;
  /** Only for one without any supply or demand. */
  removePerson(id: string): Promise<void>;
  setPersonRole(id: string, role: PartyRole): Promise<void>;
  decide(id: string, approve: boolean, reason?: string): Promise<void>;
  offers(): Promise<Offer[]>;
  updateOffer(id: string, body: { grade: Grade; quantityKg: number; askingPricePerKg: number; note: string; contactName?: string | null }): Promise<void>;
  updateInquiry(id: string, body: { grade: Grade; quantityKg: number; note: string; buyerPricePerKg?: number | null; contactName?: string | null }): Promise<void>;
  addOffer(body: { supplierId?: string; grade: Grade; quantityKg: number; askingPricePerKg: number; note: string; contactName?: string | null }): Promise<void>;
  /** Only while it has none. */
  setSupplier(offerId: string, personId: string): Promise<void>;
  setNegotiatedPrice(id: string, pricePerKg: number | null): Promise<void>;
  /** Null removes it. Husk only. */
  setCertificate(offerId: string, certificate: Certificate | null): Promise<void>;
  setLetterhead(head: Letterhead): Promise<void>;
  closeOffer(id: string): Promise<void>;
  inquiries(): Promise<Inquiry[]>;
  addInquiry(body: { buyerId?: string; grade: Grade; quantityKg: number; note: string; buyerPricePerKg?: number | null; contactName?: string | null }): Promise<void>;
  setBuyer(inquiryId: string, personId: string): Promise<void>;
  closeInquiry(id: string): Promise<void>;
  /** How the prices of one lot, demand or match moved, oldest first. */
  priceHistory(id: string): Promise<PriceChange[]>;
  market(): Promise<Market>;
  candidates(inquiryId: string): Promise<Candidate[]>;
  buyersFor(offerId: string): Promise<Wanted[]>;
  brokerMatches(): Promise<BrokerMatch[]>;
  buyerMatches(): Promise<BuyerMatch[]>;
  addMatch(body: { offerId: string; inquiryId: string; quantityKg: number; acceptLowerGrade: boolean } & Partial<Prices>): Promise<{ id: string }>;
  setPrices(matchId: string, body: Prices & { quantityKg: number }): Promise<void>;
  samples(): Promise<Sample[]>;
  askForSample(offerId: string): Promise<void>;
  markSampleSent(id: string, courier: string): Promise<void>;
  markSampleReceived(id: string): Promise<void>;
  sendSample(matchId: string, courier: string): Promise<void>;
  skipSample(matchId: string): Promise<void>;
  answerSample(matchId: string, approve: boolean, feedback: string): Promise<void>;
  setDealMode(mode: DealMode): Promise<void>;
  setMyBrokerage(perKg: number): Promise<void>;
  admin(): Promise<AdminPanel>;
  setUsualBrokerage(perKg: number): Promise<void>;
  addPartner(name: string, phone: string): Promise<unknown>;
  removePartner(id: string): Promise<void>;
  setBlocked(id: string, blocked: boolean): Promise<void>;
  sendQuote(matchId: string, body: { pricePerKg: number; brokeragePerKg: number; validHours: number }): Promise<void>;
  answerQuote(matchId: string, answer: QuoteAnswer): Promise<void>;
  book(matchId: string, body: Booking): Promise<void>;
  dispatch(matchId: string, body: { transport: string; withoutAdvance: boolean }): Promise<void>;
  markDelivered(matchId: string): Promise<void>;
  addPayment(matchId: string, body: { side: Side; amount: number; paidOn: string; reference: string; aheadOfBuyer: boolean }): Promise<void>;
  removePayment(matchId: string, paymentId: string): Promise<void>;
  money(): Promise<Money>;
  setWhatsApp(contact: Contact): Promise<void>;
  rates(): Promise<RateCard[]>;
  rateDesk(): Promise<RateDesk>;
  addRateSource(body: { name: string; phone: string; whatsApp: boolean; language: Language }): Promise<void>;
  removeRateSource(id: string): Promise<void>;
  reportRates(sourceId: string, rates: RateInput[]): Promise<void>;
  confirmReport(id: string): Promise<void>;
  removeReport(id: string): Promise<void>;
  askForRates(): Promise<{ asked: number }>;
  publishRates(estimates: RateInput[], audience: Audience): Promise<void>;
  messages(): Promise<{ connected: boolean; messages: Message[] }>;
  sales(): Promise<Sale[]>;
  cancelMatch(matchId: string): Promise<void>;
}
