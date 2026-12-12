import { api, ApiError } from './api.mjs';
import { t, getLang, setLang, locale, LANGS } from './i18n.mjs';
import { checkTransfer, loanQuote, makeRib, parseAmount, strongPassword, toCsv, type LoanKind } from './rules.mjs';
import type { CardAction, Currency, Me, Operation, TransferInput } from './types.mjs';

type Child = Node | string | number | null | false | undefined;
type View = 'home' | 'transfer' | 'card' | 'loans' | 'security';

if (window.top !== window.self) { document.body.textContent = ''; throw new Error('framed'); }

const root = document.getElementById('app')!;
const demo = api.demo ? await import('./demo.mjs') : null;
const state: { view: View | 'login'; me: Me | null; ops: Operation[]; filter: string; query: string; flash: string } =
  { view: 'login', me: null, ops: [], filter: '', query: '', flash: '' };
let timers: number[] = [];

/** The signed-in customer. Only call from views that require a session. */
const current = (): Me => state.me!;

/* Build DOM with text nodes only, so user content is never parsed as HTML. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> | null = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list' && k !== 'form') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  el.append(...children.flat().filter((c): c is Node | string | number => c !== null && c !== false && c !== undefined).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

const money = (centimes: number, currency: Currency = 'DZD', signed = false): string => {
  const n = new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto' }).format(centimes / 100);
  return `${n} ${currency === 'EUR' ? '€' : getLang() === 'ar' ? 'دج' : 'DA'}`;
};
const when = (ms: number, time = false): string => new Intl.DateTimeFormat(locale(), time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(ms);
const amountEl = (c: number, cur?: Currency, signed = false) => h('bdi', { class: 'num' + (signed && c > 0 ? ' in' : ''), dir: getLang() === 'ar' ? 'rtl' : 'ltr' }, money(c, cur, signed));
const field = (label: string, input: Node, help?: string) => h('label', { class: 'field' }, h('span', {}, label), input, help ? h('small', {}, help) : null);
const codeInput = () => h('input', { name: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', pattern: '\\d{6}', maxLength: 6, required: true, class: 'code', dir: 'ltr' });
const errorBox = () => h('p', { class: 'error', role: 'alert' });

function explain(e: unknown): string {
  if (!(e instanceof ApiError)) { console.error(e); return t('err.server'); }
  return t('err.' + e.code, { n: Math.ceil((e.retryAfter || 60) / 60) });
}

/** Runs a form action once at a time and shows its error beside the form. */
function form(children: Child[], action: (data: FormData, el: HTMLFormElement) => unknown, cls = 'form') {
  const err = errorBox();
  let busy = false;
  return h('form', { class: cls, noValidate: true, onsubmit: async (ev: SubmitEvent) => {
    ev.preventDefault();
    if (busy) return;
    busy = true; err.textContent = '';
    const el = ev.target as HTMLFormElement;
    try { await action(new FormData(el), el); }
    catch (e) {
      if (e instanceof ApiError && e.code === 'session') return signedOut(t('err.session'));
      err.textContent = explain(e);
    } finally { busy = false; }
  } }, children, err);
}

function phone() {
  if (!demo) return null;
  const out = h('output', { class: 'num', dir: 'ltr' }, demo.demoCode());
  timers.push(window.setInterval(() => { out.textContent = demo.demoCode(); }, 1000));
  return h('div', { class: 'phone' }, h('span', {}, t('phone_code')), out);
}

const langSwitch = () => h('div', { class: 'langs', role: 'group', 'aria-label': 'Langue' },
  LANGS.map((l) => h('button', { type: 'button', lang: l, 'aria-pressed': String(l === getLang()), onclick: () => { setLang(l); render(); } }, { fr: 'Français', ar: 'العربية', en: 'English' }[l])));

const brand = () => h('span', { class: 'brand' }, h('img', { src: 'logo.svg', alt: '', width: 32, height: 32 }), t('brand'));

const text = (data: FormData, name: string): string => String(data.get(name) ?? '');

/* ---------- sign in ---------- */
function loginView() {
  let ticket = '';
  const side = h('div', { class: 'gate-form' });
  const step1 = () => side.replaceChildren(
    h('h1', {}, t('signin')),
    form([
      field(t('username'), h('input', { name: 'u', autocomplete: 'username', required: true, maxLength: 60, dir: 'ltr', value: demo?.DEMO_USER ?? '', readOnly: !!demo })),
      field(t('password'), h('input', { name: 'p', type: 'password', autocomplete: 'current-password', required: true, maxLength: 128, dir: 'ltr', value: demo?.DEMO_PASSWORD ?? '', readOnly: !!demo })),
      h('button', { class: 'primary' }, t('continue')),
    ], async (f) => { ({ ticket } = await api.login(text(f, 'u'), text(f, 'p'))); step2(); }),
    demo ? h('p', { class: 'hint' }, t('prefilled')) : '',
  );
  const step2 = () => {
    side.replaceChildren(
      h('h1', {}, t('code')),
      h('p', {}, t('code_help')),
      phone() ?? '',
      form([
        field(t('code'), codeInput()),
        h('button', { class: 'primary' }, t('confirm')),
        h('button', { type: 'button', class: 'link', onclick: step1 }, t('back')),
      ], async (f) => { await api.verify(ticket, text(f, 'code')); await enter(); }),
    );
    side.querySelector('input')?.focus();
  };
  step1();
  const help = h('a', { href: `help-${getLang()}.html` }, t('help'));
  if (state.flash) side.append(h('p', { class: 'hint', role: 'status' }, state.flash));
  return h('main', { class: 'gate' },
    h('section', { class: 'lattice' }, brand(),
      h('p', { class: 'headline' }, t('hero')),
      h('ul', {}, ['hero_1', 'hero_2', 'hero_3'].map((k) => h('li', {}, t(k))))),
    h('section', { class: 'gate-side' }, langSwitch(), side, help));
}

/* ---------- signed in ---------- */
async function refresh() {
  [state.me, state.ops] = await Promise.all([api.me(), api.operations()]);
  lastPing = Date.now();
}
async function enter() { state.flash = ''; await refresh(); state.view = 'home'; lastActive = Date.now(); render(); }
function signedOut(message = '') { Object.assign(state, { view: 'login', me: null, ops: [], flash: message, filter: '', query: '' }); render(); }
async function signOut() { try { await api.logout(); } catch { /* session already gone */ } signedOut(); }

function toast(message: string) {
  const el = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

const VIEWS: View[] = ['home', 'transfer', 'card', 'loans', 'security'];
function go(view: View) { state.view = view; render(); window.scrollTo(0, 0); }

function shell(content: Node[]) {
  return h('div', { class: 'shell' },
    h('header', {}, brand(), langSwitch(), h('button', { type: 'button', class: 'link', onclick: signOut }, t('signout'))),
    h('nav', {}, VIEWS.map((v) => h('button', { type: 'button', 'aria-current': v === state.view ? 'page' : 'false', onclick: () => go(v) }, t(v)))),
    h('main', {}, content));
}

function rib(value: string) {
  const parts: [string, string][] = [['rib_bank', value.slice(0, 3)], ['rib_branch', value.slice(3, 8)], ['rib_account', value.slice(8, 18)], ['rib_key', value.slice(18)]];
  return h('div', { class: 'rib' },
    h('dl', { dir: 'ltr' }, parts.map(([k, v]) => h('div', {}, h('dt', {}, t(k)), h('dd', { class: 'num' }, v)))),
    h('button', { type: 'button', class: 'link', onclick: async () => { await navigator.clipboard.writeText(value); toast(t('copied')); } }, t('copy')));
}

function homeView() {
  const me = current();
  const rows = h('tbody');
  const visible = () => state.ops.filter((o) => (!state.filter || o.account === state.filter) &&
    `${t(o.key)} ${o.text}`.toLowerCase().includes(state.query.toLowerCase()));
  const acc = (id: string) => me.accounts.find((a) => a.id === id)!;
  const draw = () => {
    const list = visible();
    rows.replaceChildren(...(list.length ? list.map((o) => h('tr', {},
      h('td', { class: 'when' }, when(o.at)),
      h('td', { class: 'what' }, t(o.key), o.text ? h('small', {}, o.text) : null, h('small', {}, t(acc(o.account).kind))),
      h('td', { class: 'end' }, amountEl(o.amount, acc(o.account).currency, true)),
      h('td', { class: 'end bal' }, amountEl(o.balance, acc(o.account).currency))))
      : [h('tr', {}, h('td', { colSpan: 4 }, t('none')))]));
  };
  const download = () => {
    const csv = toCsv([[t('date'), t('label'), t('amount'), t('balance'), 'RIB'],
      ...visible().map((o) => [new Date(o.at).toISOString().slice(0, 10), `${t(o.key)} ${o.text}`.trim(), (o.amount / 100).toFixed(2), (o.balance / 100).toFixed(2), acc(o.account).rib])]);
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    h('a', { href: url, download: 'releve-nakhla.csv' }).click();
    URL.revokeObjectURL(url);
  };
  draw();
  return [
    h('h1', {}, t('hello', { name: me.name.split(' ')[0] })),
    h('ul', { class: 'accounts' }, me.accounts.map((a) => h('li', {},
      h('h2', {}, t(a.kind)), h('p', { class: 'total' }, amountEl(a.balance, a.currency)), rib(a.rib)))),
    h('section', {},
      h('h2', {}, t('operations')),
      h('div', { class: 'tools' },
        h('select', { 'aria-label': t('all_accounts'), onchange: (e: Event) => { state.filter = (e.target as HTMLSelectElement).value; draw(); } },
          h('option', { value: '' }, t('all_accounts')), me.accounts.map((a) => h('option', { value: a.id, selected: state.filter === a.id }, t(a.kind)))),
        h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: state.query, oninput: (e: Event) => { state.query = (e.target as HTMLInputElement).value; draw(); } }),
        h('button', { type: 'button', onclick: download }, t('export'))),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, t('date')), h('th', {}, t('label')), h('th', { class: 'end' }, t('amount')), h('th', { class: 'end bal' }, t('balance')))), rows)),
  ];
}

function transferView() {
  const me = current();
  const holder = h('div', { class: 'narrow' });
  const options = (selected: string) => me.accounts.map((a) => h('option', { value: a.id, selected: a.id === selected }, `${t(a.kind)} (${money(a.balance, a.currency)})`));
  let draft = { own: true, from: 'cur', to: 'sav', name: '', rib: '', amount: '', label: '' };

  const edit = () => {
    const own = h('fieldset', { class: 'field' }, h('span', {}, t('to')), h('select', { name: 'to', 'aria-label': t('to') }, options(draft.to)));
    const name = h('input', { name: 'name', value: draft.name, maxLength: 60 });
    const ribIn = h('input', { name: 'rib', value: draft.rib, inputMode: 'numeric', maxLength: 26, dir: 'ltr' });
    const other = h('div', { class: 'group' }, field(t('ben_name'), name), field(t('ben_rib'), ribIn),
      demo ? h('button', { type: 'button', class: 'link', onclick: () => { name.value = 'Lina Haddad'; ribIn.value = makeRib(7788001); } }, t('sample')) : null,
      h('p', { class: 'hint' }, t('limit_left', { x: money(Math.max(0, me.limit - me.spentToday)) })));
    const show = (isOwn: boolean) => { own.hidden = !isOwn; other.hidden = isOwn; draft.own = isOwn; };
    const radio = (isOwn: boolean, key: string) => h('label', {}, h('input', { type: 'radio', name: 'kind', checked: draft.own === isOwn, onchange: () => show(isOwn) }), t(key));
    show(draft.own);
    holder.replaceChildren(form([
      field(t('from'), h('select', { name: 'from' }, options(draft.from))),
      h('div', { class: 'switch' }, radio(true, 'to_own'), radio(false, 'to_other')),
      own, other,
      field(t('amount'), h('input', { name: 'amount', inputMode: 'decimal', value: draft.amount, dir: 'ltr', class: 'big', required: true })),
      field(t('reason'), h('input', { name: 'label', maxLength: 60, value: draft.label })),
      h('button', { class: 'primary' }, t('review')),
    ], async (f) => {
      draft = { ...draft, from: text(f, 'from'), to: text(f, 'to'), name: text(f, 'name').trim(), rib: text(f, 'rib').replace(/\s/g, ''), amount: text(f, 'amount'), label: text(f, 'label').trim() };
      const input: TransferInput = { from: draft.from, amount: parseAmount(draft.amount) ?? 0, label: draft.label,
        ...(draft.own ? { toAccount: draft.to } : { beneficiary: { name: draft.name, rib: draft.rib } }) };
      await refresh();
      const problem = checkTransfer({ accounts: current().accounts, input, spentToday: current().spentToday });
      if (problem) throw new ApiError(problem);
      review(input);
    }));
  };

  const review = (input: TransferInput) => {
    const idempotencyKey = crypto.randomUUID(); // a double click or retry cannot pay twice
    const from = current().accounts.find((a) => a.id === input.from)!;
    const to = current().accounts.find((a) => a.id === input.toAccount);
    const line = (k: string, v: Child) => h('div', {}, h('dt', {}, t(k)), h('dd', {}, v));
    holder.replaceChildren(
      h('h2', {}, t('review_title')),
      h('dl', { class: 'summary' },
        line('from', t(from.kind)),
        line('to', to ? t(to.kind) : h('span', {}, input.beneficiary!.name, h('small', { class: 'num', dir: 'ltr' }, input.beneficiary!.rib))),
        line('amount', amountEl(input.amount, from.currency)),
        input.label ? line('reason', input.label) : null),
      to ? '' : phone() ?? '',
      form([
        to ? null : field(t('code'), codeInput(), t('code_help')),
        h('button', { class: 'primary' }, t('send', { x: money(input.amount, from.currency) })),
        h('button', { type: 'button', class: 'link', onclick: edit }, t('back')),
      ], async (f) => {
        await api.transfer({ ...input, code: to ? undefined : text(f, 'code'), idempotencyKey });
        await refresh(); toast(t('sent')); go('home');
      }));
  };
  edit();
  return [h('h1', {}, t('transfer')), holder];
}

function cardView() {
  const { card, name } = current();
  const act = async (action: CardAction, code: string | undefined, done: string) => { await api.card(action, code); await refresh(); toast(t(done)); render(); };
  const controls: Child[] = [];
  if (card.status === 'active') controls.push(h('p', {}, t('lock_help')), form([h('button', { class: 'primary' }, t('lock'))], () => act('lock', undefined, 'card_locked')));
  if (card.status === 'locked') controls.push(phone() ?? '', form([field(t('code'), codeInput()), h('button', { class: 'primary' }, t('unlock'))], (f) => act('unlock', text(f, 'code'), 'card_unlocked')));
  if (card.status !== 'opposed') {
    controls.push(h('details', {}, h('summary', {}, t('oppose')), h('p', {}, t('oppose_warn')), card.status === 'active' ? phone() ?? '' : '',
      form([field(t('code'), codeInput()), h('button', { class: 'danger' }, t('oppose'))], (f) => act('oppose', text(f, 'code'), 'card_opposed'))));
  }
  return [h('h1', {}, t('card')), h('div', { class: 'narrow' },
    h('div', { class: 'plastic ' + card.status, dir: 'ltr' }, h('span', {}, 'Nakhla CIB'), h('span', { class: 'num' }, `••••  ••••  ••••  ${card.last4}`), h('span', {}, name)),
    h('h2', {}, t('card_title', { x: card.last4 })),
    h('p', { class: 'status ' + card.status }, t(card.status)),
    controls)];
}

function loansView() {
  const out = h('dl', { class: 'summary' });
  const months = h('input', { type: 'range', min: 12, max: 60, step: 6, value: 36, name: 'm' });
  const amount = h('input', { inputMode: 'numeric', value: '800000', dir: 'ltr', class: 'big', name: 'a' });
  const kind = h('select', { name: 'k' }, ['classic', 'murabaha'].map((k) => h('option', { value: k }, t(k))));
  const monthsLabel = h('span');
  const draw = () => {
    monthsLabel.textContent = t('loan_months', { n: months.value });
    const value = parseAmount(amount.value);
    if (!value) return out.replaceChildren(h('p', { class: 'error' }, t('err.amount')));
    const q = loanQuote({ kind: kind.value as LoanKind, amount: value, months: Number(months.value) });
    const lines: [string, number][] = [['monthly', q.monthly], ['total', q.total], ['extra', q.extra]];
    out.replaceChildren(...lines.map(([k, v]) => h('div', {}, h('dt', {}, t(k)), h('dd', {}, amountEl(v)))));
  };
  [months, amount, kind].forEach((el) => el.addEventListener('input', draw));
  draw();
  return [h('h1', {}, t('loans')), h('div', { class: 'narrow form' },
    field(t('loan_kind'), kind), field(t('loan_amount'), amount), h('label', { class: 'field' }, monthsLabel, months), out, h('p', { class: 'hint' }, t('loan_note')))];
}

function securityView() {
  const box = h('div', { class: 'narrow' }, h('p', {}, '…'));
  api.security().then(({ sessions, log }) => {
    box.replaceChildren(
      h('h2', {}, t('sessions')),
      h('ul', { class: 'plain' }, sessions.map((s) => h('li', {}, h('strong', {}, s.current ? t('this_device') : s.ip), h('small', { dir: 'ltr' }, s.agent), h('small', {}, when(s.seen, true))))),
      sessions.length > 1 ? form([h('button', {}, t('revoke'))], async () => { await api.revokeOthers(); toast(t('revoked')); render(); }) : '',
      h('h2', {}, t('activity')),
      h('ul', { class: 'plain' }, log.map((e) => h('li', {}, h('strong', {}, t('ev.' + e.event)), h('small', {}, `${when(e.at, true)}  ${e.ip}`)))),
      h('h2', {}, t('change_pw')),
      demo ? h('p', { class: 'hint' }, t('pw_demo')) : form([
        field(t('pw_current'), h('input', { name: 'c', type: 'password', autocomplete: 'current-password', dir: 'ltr' })),
        field(t('pw_new'), h('input', { name: 'n', type: 'password', autocomplete: 'new-password', dir: 'ltr' }), t('pw_rule')),
        field(t('code'), codeInput()),
        h('button', { class: 'primary' }, t('change_pw')),
      ], async (f, el) => {
        if (!strongPassword(text(f, 'n'))) throw new ApiError('weak');
        await api.password(text(f, 'c'), text(f, 'n'), text(f, 'code'));
        el.reset(); toast(t('pw_done'));
      }));
  }).catch((e: unknown) => (e instanceof ApiError && e.code === 'session' ? signedOut(t('err.session')) : box.replaceChildren(h('p', { class: 'error' }, explain(e)))));
  return [h('h1', {}, t('security')), box];
}

function render() {
  timers.forEach(clearInterval); timers = [];
  document.documentElement.lang = getLang();
  document.documentElement.dir = getLang() === 'ar' ? 'rtl' : 'ltr';
  document.title = t('brand');
  document.querySelector('.banner')!.textContent = t('demo_banner');
  const views: Record<View, () => Node[]> = { home: homeView, transfer: transferView, card: cardView, loans: loansView, security: securityView };
  root.replaceChildren(state.view === 'login' ? loginView() : shell(views[state.view]()));
}

/* ---------- automatic sign-out ---------- */
const IDLE_MS = 5 * 60_000;
let lastActive = Date.now();
let lastPing = Date.now();
let warning: HTMLDialogElement | null = null;

for (const type of ['pointerdown', 'keydown', 'scroll']) addEventListener(type, () => { if (!warning) lastActive = Date.now(); }, { passive: true, capture: true });

setInterval(() => {
  if (state.view === 'login') { warning?.remove(); warning = null; return; }
  const left = IDLE_MS - (Date.now() - lastActive);
  if (left <= 0) { warning?.remove(); warning = null; return signOut(); }
  if (left > 60_000) {
    // Keep the server session alive only while the person is really using the page.
    if (lastActive > lastPing && Date.now() - lastPing > 60_000) { lastPing = Date.now(); api.me().catch(() => signedOut(t('err.session'))); }
    return;
  }
  if (!warning) {
    warning = h('dialog', { oncancel: (e: Event) => e.preventDefault() }, h('h2', {}, t('idle_title')), h('p'),
      h('button', { type: 'button', class: 'primary', onclick: () => { lastActive = Date.now(); warning?.remove(); warning = null; api.me().catch(() => signedOut(t('err.session'))); } }, t('stay')));
    document.body.append(warning);
    warning.showModal();
  }
  warning.querySelector('p')!.textContent = t('idle_text', { n: Math.ceil(left / 1000) });
}, 1000);

render();
