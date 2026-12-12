import { ApiError } from './errors.mjs';
import mode from './mode.mjs';
export { ApiError };
function serverApi() {
    let csrf = '';
    async function call(path, body) {
        let res;
        try {
            res = await fetch('api/' + path, {
                method: body ? 'POST' : 'GET',
                credentials: 'same-origin',
                headers: body ? { 'content-type': 'application/json', 'x-csrf-token': csrf } : {},
                body: body ? JSON.stringify(body) : undefined,
            });
        }
        catch {
            throw new ApiError('network');
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok)
            throw new ApiError(data.error || 'server', data.retryAfter);
        if (data.csrf)
            csrf = data.csrf;
        return data;
    }
    return {
        demo: false,
        login: (username, password) => call('login', { username, password }),
        verify: (ticket, code) => call('login/verify', { ticket, code }),
        logout: () => call('logout', {}),
        me: () => call('me'),
        operations: () => call('operations').then((d) => d.operations),
        transfer: (body) => call('transfers', body),
        card: (action, code) => call('card', { action, code }),
        security: () => call('security'),
        revokeOthers: () => call('security/revoke-others', {}),
        password: (current, next, code) => call('password', { current, next, code }),
    };
}
export const api = mode === 'server' ? serverApi() : (await import('./demo.mjs')).demoApi();
