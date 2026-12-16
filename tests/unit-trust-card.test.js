// @vitest-environment happy-dom
// Unit Trust card on the Investments tab, driven through the real page markup
// and controller. fetch is stubbed and test mode is on, so only test_ save
// keys are ever used.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const html = readFileSync(resolve(process.cwd(), 'src/budget_calculator.html'), 'utf8');
const bodyOpen = html.indexOf('<body');
const body = html.slice(html.indexOf('>', bodyOpen) + 1, html.lastIndexOf('</body>'))
    .replace(/<script[\s\S]*?<\/script>/g, '');

const HEAD = 'Date,Description,amount,account type,crypto_value\n'
    + '16-12-2026,Example MMF,10000,Unit Trust,\n'
    + 'current_value,Discretionary,0,\n'
    + 'current_value,TFSA,0,\n'
    + 'current_value,Crypto,0,\n';
let csv;
let inv;
let persistence;
let saves;
const fetchMock = vi.fn(async (url, opts) => {
    if (opts?.method === 'POST') {
        saves.push({ url, body: opts.body });
        return { ok: true };
    }
    if (String(url).endsWith('transactions/investments.csv')) return { ok: true, text: async () => csv };
    return { ok: false, text: async () => '' };
});

const $ = (id) => document.getElementById(id);
const typeInto = (el, text, event = 'input') => {
    el.value = text;
    el.dispatchEvent(new Event(event, { bubbles: true }));
};
const setValue = (text) => { typeInto($('val-unittrust'), text); typeInto($('val-unittrust'), text, 'change'); $('val-unittrust').dispatchEvent(new Event('blur')); };
const investmentSaves = async () => {
    await vi.advanceTimersByTimeAsync(1000);
    return saves.filter(s => s.url.endsWith('test_transactions_investments'));
};

beforeAll(async () => {
    document.body.innerHTML = body;
    persistence = await import('../src/app/persistence.js');
    persistence.setTestMode(true);
    inv = await import('../src/app/investments.js');
});

const load = async (today, text = HEAD) => {
    vi.setSystemTime(new Date(`${today}T10:00:00`));
    csv = text;
    await inv.loadInvestmentCSVFromServer();
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('fetch', fetchMock);
    saves = [];
    const cfg = persistence.getConfigMap();
    delete cfg.ut_yield_pct;
    delete cfg.ut_other_interest_annual;
    delete cfg.interest_rate;
    delete cfg.current_balance;
});

afterEach(async () => {
    await vi.advanceTimersByTimeAsync(10000);
    expect(saves.every(s => s.url.startsWith('/api/save/test_'))).toBe(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('Unit Trust card', () => {
    it('shows the amount invested after load', async () => {
        await load('2027-01-16');
        expect($('inv-unittrust').textContent).toBe('R 10,000.00');
    });

    it('asks for the current value instead of showing a -100% loss before one is entered', async () => {
        await load('2027-01-16');
        expect($('ut-value-hint').classList.contains('hidden')).toBe(false);
        expect($('gain-unittrust').textContent).toBe('0.00%');
        expect($('gain-money-unittrust').textContent).toBe('R 0.00');
        expect($('inv-unittrust').textContent).toBe('R 10,000.00');
        setValue('10060');
        expect($('ut-value-hint').classList.contains('hidden')).toBe(true);
    });

    it('shows no interest this year after 1 March until a new value is entered', async () => {
        await load('2028-03-05', HEAD
            + 'current_value,Unit Trust,10700,2027-12-01\n'
            + 'year_start_value,Unit Trust,10200,2027-02-20\n');
        expect($('ut-window-start').textContent).toBe('1 Dec 2027');
        expect($('ut-interest-year').textContent).toBe('R 0.00');
    });

    it('shows interest earned, exemption left and zero tax once a value is entered', async () => {
        await load('2027-01-16');
        setValue('10060');
        expect($('gain-money-unittrust').textContent).toBe('+R 60.00');
        expect($('ut-interest-year').textContent).toBe('R 60.00');
        expect($('ut-excl-left').textContent).toBe('23,740');
        expect($('tax-unittrust').textContent).toBe('R 0.00');
    });

    it('hides the bond and projection rows until there is a bond and a yield', async () => {
        await load('2027-01-16');
        setValue('10060');
        expect($('ut-bond-row').classList.contains('hidden')).toBe(true);
        expect($('ut-projection').classList.contains('hidden')).toBe(true);
        typeInto($('ut-yield'), '7');
        expect($('ut-projection').classList.contains('hidden')).toBe(false);
        expect(persistence.getConfigMap().ut_yield_pct).toBe(7);
    });

    it('shows the bond comparison when the Debt tab has a bond', async () => {
        const cfg = persistence.getConfigMap();
        cfg.interest_rate = 10.75;
        cfg.current_balance = 1_000_000;
        await load('2027-01-16');
        setValue('10060');
        expect($('ut-bond-row').classList.contains('hidden')).toBe(false);
        expect($('ut-net-bond').textContent).toBe('R -31.25');
    });

    it('other interest uses the exemption first', async () => {
        await load('2027-01-16');
        setValue('10060');
        typeInto($('ut-other-interest'), '23800');
        expect($('ut-excl-left').textContent).toBe('0');
        expect($('tax-unittrust').textContent).toBe('-R 24.60');
    });

    it('snapshots last year\'s value when the first value of a new tax year is entered', async () => {
        await load('2027-03-05', HEAD + 'current_value,Unit Trust,9990,2027-02-20\n');
        setValue('10100');
        const body = (await investmentSaves()).at(-1).body;
        expect(body).toContain('year_start_value,Unit Trust,9990,2027-02-20\n');
        expect(body).toContain(`current_value,Unit Trust,10100,2027-03-05\n`);
        expect($('ut-window-start').textContent).toBe('20 Feb 2027');
        expect($('ut-interest-year').textContent).toBe('R 110.00');
    });
});
