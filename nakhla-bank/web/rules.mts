// Business rules shared by the server and the in-browser demo.
import type { Account, Operation, Card, TransferInput } from './types.mjs';

export type LoanKind = 'classic' | 'murabaha';
export const DAILY_LIMIT = 200_000_00; // centimes, transfers to other people
export const MAX_AMOUNT = 10_000_000_00;

const mod97 = (digits: string): number => [...digits].reduce((r, d) => (r * 10 + Number(d)) % 97, 0);

export const ribKey = (first18: string): string => String(97 - mod97(first18 + '00')).padStart(2, '0');

export function validRib(rib: string): boolean {
  return /^\d{20}$/.test(rib) && ribKey(rib.slice(0, 18)) === rib.slice(18);
}

export const makeRib = (account: number): string => {
  const base = '99900123' + String(account).padStart(10, '0'); // 999 = fictional bank code
  return base + ribKey(base);
};

export function parseAmount(text: unknown): number | null {
  const clean = String(text).replace(/[\s  ]/g, '').replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const dayOf = (ms: number): string => new Date(ms + 3_600_000).toISOString().slice(0, 10); // Algiers, UTC+1

/** Returns an error code, or null when the transfer is allowed. */
export function checkTransfer({ accounts, input, spentToday }: { accounts: Account[]; input: TransferInput; spentToday: number }): string | null {
  const from = accounts.find((a) => a.id === input.from);
  if (!from) return 'account';
  const { amount } = input;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) return 'amount';
  if (typeof input.label !== 'string' || input.label.length > 60) return 'label';
  if (input.toAccount) {
    const to = accounts.find((a) => a.id === input.toAccount);
    if (!to || to.id === from.id) return 'account';
    if (to.currency !== from.currency) return 'currency';
  } else {
    const b = input.beneficiary;
    if (!b || typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 60) return 'name';
    if (typeof b.rib !== 'string' || !validRib(b.rib)) return 'rib';
    if (accounts.some((a) => a.rib === b.rib)) return 'own_rib';
    if (from.currency !== 'DZD') return 'currency';
    if (spentToday + amount > DAILY_LIMIT) return 'limit';
  }
  if (amount > from.balance) return 'funds';
  return null;
}

export function strongPassword(p: unknown): boolean {
  return typeof p === 'string' && p.length >= 12 && p.length <= 128 &&
    /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p);
}

/** Illustrative rates only. Murabaha adds a fixed margin, not interest. */
export function loanQuote({ kind, amount, months }: { kind: LoanKind; amount: number; months: number }) {
  if (kind === 'murabaha') {
    const total = Math.round(amount * (1 + 0.06 * (months / 12)));
    return { monthly: Math.round(total / months), total, extra: total - amount };
  }
  const r = 0.085 / 12;
  const monthly = Math.round((amount * r) / (1 - (1 + r) ** -months));
  return { monthly, total: monthly * months, extra: monthly * months - amount };
}

/** Quotes every cell and defuses spreadsheet formulas. */
export function toCsv(rows: unknown[][]): string {
  const cell = (v: unknown) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return `"${s.replaceAll('"', '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

/** Fictional customer used by the demo and by `npm run seed`. */
export function sampleData(now = Date.now()): { name: string; accounts: Account[]; operations: Operation[]; card: Card } {
  const accounts: Account[] = [
    { id: 'cur', kind: 'current', currency: 'DZD', rib: makeRib(4567001), balance: 0 },
    { id: 'sav', kind: 'savings', currency: 'DZD', rib: makeRib(4567002), balance: 0 },
    { id: 'eur', kind: 'fx', currency: 'EUR', rib: makeRib(4567003), balance: 0 },
  ];
  const history: [string, number, string, number][] = [ // [account, days ago, label key, centimes]
    ['sav', 60, 'op.opening', 320_000_00], ['eur', 45, 'op.opening', 850_00], ['cur', 40, 'op.opening', 96_400_00],
    ['cur', 24, 'op.salary', 118_000_00], ['cur', 21, 'op.power', -6_240_00], ['cur', 17, 'op.atm', -20_000_00],
    ['eur', 12, 'op.abroad', 210_00], ['cur', 9, 'op.shop', -8_735_50], ['cur', 6, 'op.phone', -2_000_00],
    ['cur', 3, 'op.pharmacy', -3_180_00], ['cur', 1, 'op.shop', -4_960_00],
  ];
  const operations = history.map(([account, days, key, amount], i) => {
    const a = accounts.find((x) => x.id === account)!;
    a.balance += amount;
    return { id: `seed-${i}`, account, at: now - days * 86_400_000, key, text: '', amount, balance: a.balance };
  });
  return { name: 'Amine Benali', accounts, operations, card: { last4: '4821', status: 'active' } };
}
