/** Shapes shared by the interface, the demo and the business rules. Money is in centimes. */
export type Currency = 'DZD' | 'EUR';
export type CardStatus = 'active' | 'locked' | 'opposed';
export type CardAction = 'lock' | 'unlock' | 'oppose';

export interface Account { id: string; kind: 'current' | 'savings' | 'fx'; currency: Currency; rib: string; balance: number }
export interface Operation { id: string | number; account: string; at: number; key: string; text: string; amount: number; balance: number; external?: boolean }
export interface Card { last4: string; status: CardStatus }
export interface Me { name: string; accounts: Account[]; card: Card; limit: number; spentToday: number; csrf?: string }
export interface Beneficiary { name: string; rib: string }
export interface TransferInput { from: string; amount: number; label: string; toAccount?: string; beneficiary?: Beneficiary }
export interface TransferRequest extends TransferInput { code?: string; idempotencyKey: string }
export interface Session { current: boolean; seen: number; agent: string; ip: string }
export interface AuditEntry { at: number; event: string; ip: string }
export interface Security { sessions: Session[]; log: AuditEntry[] }

export interface BankApi {
  demo: boolean;
  login(username: string, password: string): Promise<{ ticket: string }>;
  verify(ticket: string, code: string): Promise<unknown>;
  logout(): Promise<unknown>;
  me(): Promise<Me>;
  operations(): Promise<Operation[]>;
  transfer(body: TransferRequest): Promise<unknown>;
  card(action: CardAction, code?: string): Promise<unknown>;
  security(): Promise<Security>;
  revokeOthers(): Promise<unknown>;
  password(current: string, next: string, code: string): Promise<unknown>;
}
