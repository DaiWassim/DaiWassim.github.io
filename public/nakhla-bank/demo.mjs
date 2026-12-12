// A pretend bank that lives in this browser tab. Nothing is sent anywhere.
import { ApiError } from './errors.mjs';
import { DAILY_LIMIT, checkTransfer, dayOf, sampleData } from './rules.mjs';
export const DEMO_USER = 'client.demo';
export const DEMO_PASSWORD = 'Démonstration-2026';
export function demoCode(now = Date.now()) {
    const step = Math.floor(now / 30_000);
    return String((step * 7919 + 104729) % 1_000_000).padStart(6, '0');
}
export function demoApi() {
    const data = sampleData();
    let signedIn = false;
    const log = [];
    const note = (event) => log.unshift({ at: Date.now(), event, ip: '—' });
    const need = () => { if (!signedIn)
        throw new ApiError('session'); };
    const checkCode = (code) => {
        if (code !== demoCode() && code !== demoCode(Date.now() - 30_000))
            throw new ApiError('code');
    };
    const spentToday = () => data.operations
        .filter((o) => o.external && dayOf(o.at) === dayOf(Date.now()))
        .reduce((sum, o) => sum - o.amount, 0);
    const post = (account, amount, key, text, external) => {
        account.balance += amount;
        data.operations.push({ id: crypto.randomUUID(), account: account.id, at: Date.now(), key, text, amount, balance: account.balance, external });
    };
    return {
        demo: true,
        async login() { return { ticket: 'demo' }; },
        async verify(_ticket, code) { checkCode(code); signedIn = true; note('login'); return {}; },
        async logout() { signedIn = false; note('logout'); return {}; },
        async me() {
            need();
            return structuredClone({ name: data.name, accounts: data.accounts, card: data.card, limit: DAILY_LIMIT, spentToday: spentToday() });
        },
        async operations() { need(); return structuredClone(data.operations).sort((a, b) => b.at - a.at); },
        async transfer(input) {
            need();
            const error = checkTransfer({ accounts: data.accounts, input, spentToday: spentToday() });
            if (error)
                throw new ApiError(error);
            if (!input.toAccount)
                checkCode(input.code);
            const from = data.accounts.find((a) => a.id === input.from);
            const to = data.accounts.find((a) => a.id === input.toAccount);
            post(from, -input.amount, to ? 'op.own' : 'op.sent', input.label || input.beneficiary?.name || '', !to);
            if (to)
                post(to, input.amount, 'op.own', input.label, false);
            note('transfer');
            return {};
        },
        async card(action, code) {
            need();
            if (data.card.status === 'opposed')
                throw new ApiError('opposed');
            if (action !== 'lock')
                checkCode(code);
            const next = { lock: 'locked', unlock: 'active', oppose: 'opposed' };
            data.card.status = next[action];
            note('card_' + action);
            return {};
        },
        async security() {
            need();
            return { sessions: [{ current: true, seen: Date.now(), agent: navigator.userAgent, ip: '—' }], log: log.slice(0, 20) };
        },
        async revokeOthers() { need(); return {}; },
        async password() { throw new ApiError('demo_only'); },
    };
}
