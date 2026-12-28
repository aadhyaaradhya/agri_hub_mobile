import type { Grade, Product } from './api/types';

export const KG_PER_TON = 1000;
export const KG_PER_LOT = 10_000;

const number = (value: number, digits: number) => {
  const [whole, part] = Math.abs(value).toFixed(digits).split('.');
  const sign = value < 0 ? '-' : '';
  // Indian grouping: 12,34,567
  const grouped = whole.length > 3 ? whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',') + ',' + whole.slice(-3) : whole;
  const tail = part?.replace(/0+$/, '');
  return sign + (tail ? `${grouped}.${tail}` : grouped);
};

/** 7500 -> { value: '7.5', unit: 'tons' } */
export function quantity(kg: number): { value: string; unit: string } {
  if (kg !== 0 && kg < KG_PER_TON) return { value: number(kg, 0), unit: 'kg' };
  const tons = kg / KG_PER_TON;
  return { value: number(tons, 3), unit: tons === 1 ? 'ton' : 'tons' };
}

export const quantityText = (kg: number) => {
  const q = quantity(kg);
  return `${q.value} ${q.unit}`;
};

export const lotsText = (kg: number) => {
  const lots = kg / KG_PER_LOT;
  return `${number(lots, 2)} ${lots === 1 ? 'lot' : 'lots'}`;
};

export const rupees = (value: number) => {
  const [whole, paise] = value.toFixed(2).split('.');
  return `₹${number(Number(whole), 0)}${paise === '00' ? '' : '.' + paise}`;
};

/**
 * GST on the goods, as a starting point when booking. Seed has been exempt since 1 November 2026
 * (Notification 03/2026, entry 87A). Khakha and chit have no ruling of its own that we know of, so ask a CA.
 */
export const usualGst: Record<Product, number> = { husk: 5, powder: 5, khakha: 5, chit: 5, seed: 0 };

export const productName: Record<Product, string> = { husk: 'Husk', powder: 'Powder', seed: 'Seed', khakha: 'Khakha', chit: 'Chit' };

/** "Husk 98%", "Powder 95%, 60 mesh". For an inquiry: "Husk 98% or better". */
export function gradeText({ product, purity, mesh }: { product: Product; purity: number | null; mesh?: number | null }, wanted = false) {
  const least = wanted && purity !== null && purity < 99 ? ' or better' : '';
  return `${productName[product]}${purity === null ? '' : ` ${purity}%${least}`}${mesh ? `, ${mesh} mesh` : ''}`;
}

/** What falls short of the buyer's wish. The server decides; this copy only serves the sample data. */
export function shortfall(lot: Grade, wanted: Grade): string | null {
  if (wanted.purity !== null) {
    if (lot.purity === null) return 'Purity not stated';
    if (lot.purity < wanted.purity) return `${lot.purity}% is below the ${wanted.purity}% asked for`;
  }
  if (wanted.mesh !== null && lot.mesh !== wanted.mesh) return lot.mesh === null ? 'Mesh not stated' : `${lot.mesh} mesh, not ${wanted.mesh}`;
  return null;
}

/** Large sums the way they are spoken: ₹53.9 lakh, ₹1.2 crore. */
export const roughly = (value: number) => {
  const size = Math.abs(value);
  if (size >= 9_995_000) return `₹${number(value / 10_000_000, 2)} crore`;
  if (size >= 100_000) return `₹${number(value / 100_000, 1)} lakh`;
  return rupees(Math.round(value));
};

/** A date in India as 2026-12-27, whatever the phone's own time zone. */
export const indiaDate = (daysAgo = 0) => new Date(Date.now() + 330 * 60_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** "27 Dec" */
export const day = (iso: string) => `${Number(iso.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}`;

export function due(on: string | null) {
  if (!on) return { text: 'due after delivery', late: false, now: false };
  const days = Math.round((Date.parse(on) - Date.parse(indiaDate())) / 86_400_000);
  if (days < 0) return { text: `${-days} ${days === -1 ? 'day' : 'days'} late`, late: true, now: true };
  return { text: days === 0 ? 'due today' : `due ${day(on)}`, late: false, now: days === 0 };
}

export function ago(iso: string) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
};

// ---------- GST number ----------

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export function gstCheckDigit(first14: string) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = ALPHABET.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return ALPHABET[(36 - (sum % 36)) % 36];
}

/** A mobile number as typed, pasted or filled in from contacts: +91 98765 43210, 098765 43210 or 9876543210. */
export function mobileDigits(text: string) {
  const d = text.replace(/\D/g, '');
  return (d.length > 10 && d.startsWith('91') && d.length >= 12 ? d.slice(2) : d.length > 10 && d.startsWith('0') ? d.slice(1) : d).slice(0, 10);
}
export const isMobile = (digits: string) => /^[6-9]\d{9}$/.test(digits);

/** Catches typing mistakes. The server repeats this check; neither proves the number is active. */
export const isValidGstin = (gstin: string) =>
  /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin) && gstCheckDigit(gstin.slice(0, 14)) === gstin[14];

export const gstState = (gstin: string) => STATES[gstin.slice(0, 2)];
