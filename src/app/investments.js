// Investment tab: portfolio performance panels and the transaction list.
import {
    calculateInvestmentPerformance as _calculateInvestmentPerformance,
    parseInvestmentCSV as _parseInvestmentCSV,
    generateInvestmentCSV as _generateInvestmentCSV,
    tfsaLifetimeContributions as _tfsaLifetimeContributions,
    calculateUnitTrustPerformance,
    rollYearStart,
    fmtShortDate,
    CGT_ANNUAL_EXCLUSION,
} from '../calculations.js';
import { fmtZAR as formatCurrency, fmtZAR, fmtZARWhole, fmtNum } from '../lib/format.js';
import { generateId, bindAmountInput } from '../lib/rows.js';
import { createLedger, strong } from '../lib/ledger.js';
import { parseInvestmentQuickAdd, todayISO } from '../lib/quick-add.js';
import { renderPerformancePanel } from '../lib/perf-panel.js';
import { dbPath, debouncedSave, getConfigMap, setConfig, unsetConfig, persistConfig } from './persistence.js';
import { hideUndoToast } from '../lib/undo-toast.js';

// main.js points this at the retirement re-render — the
// retirement tab reads live investment values; importing that renderer here
// directly would create a module cycle.
let onStateChanged = () => {};
export const setOnStateChanged = (fn) => { onStateChanged = fn; };

const emptyInvestmentData = () => ({
    transactions: [],
    currentValues: {
        Discretionary: 0,
        TFSA: 0,
        Crypto: 0,
        'Unit Trust': 0,
    },
    currentValueDates: {}, // account -> ISO date the value was last entered
    yearStartValues: {}, // account -> { value, date } this tax year's interest is measured from
    marginalRate: 41
});
let investmentData = emptyInvestmentData();

const loadInvCsvBtn = document.getElementById('load-inv-csv');

// Inputs for current values
const valDiscretionary = document.getElementById('val-discretionary');
const valTfsa = document.getElementById('val-tfsa');
const valCrypto = document.getElementById('val-crypto');
const marginalRateInput = document.getElementById('marginal-rate-discretionary');
const valUnitTrust = document.getElementById('val-unittrust');
const utYieldInput = document.getElementById('ut-yield');
const utOtherInterestInput = document.getElementById('ut-other-interest');

// Current-value fields are formatted amount inputs; state keeps plain numbers.
const refreshCurrentValues = [
    ['Discretionary', valDiscretionary],
    ['TFSA', valTfsa],
    ['Crypto', valCrypto],
    ['Unit Trust', valUnitTrust],
].map(([key, input]) => bindAmountInput(input, {
    get: () => investmentData.currentValues[key],
    set: (v) => {
        // The first Unit Trust value of a new tax year keeps last year's value
        // as the point this year's interest is measured from.
        if (key === 'Unit Trust') rollUnitTrustYearStart();
        investmentData.currentValues[key] = v === null ? '' : v;
        if (v === null) delete investmentData.currentValueDates[key];
        else investmentData.currentValueDates[key] = todayISO();
        updatePerformanceDisplay();
        // Retirement projection reads these current values live — keep it in sync.
        onStateChanged();
        debouncedSave('transactions_investments', generateInvestmentCSV);
    },
}));

const updatePerformanceDisplay = () => {
    calculatePerformance('Discretionary', investmentData.currentValues.Discretionary, 'inv-discretionary', 'gain-discretionary', 'ann-discretionary', 'gain-money-discretionary');
    calculatePerformance('TFSA', investmentData.currentValues.TFSA, 'inv-tfsa', 'gain-tfsa', 'ann-tfsa', 'gain-money-tfsa');
    calculatePerformance('Crypto', investmentData.currentValues.Crypto, 'inv-crypto', 'gain-crypto', 'ann-crypto', 'gain-money-crypto');
    updateTfsaCapDisplay();
    renderUnitTrustCard();
};

const rollUnitTrustYearStart = () => {
    const ys = investmentData.yearStartValues || (investmentData.yearStartValues = {});
    const next = rollYearStart({
        prevValue: investmentData.currentValues['Unit Trust'],
        prevDate: investmentData.currentValueDates['Unit Trust'],
        yearStart: ys['Unit Trust'] || null,
        todayIso: todayISO(),
    });
    if (next) ys['Unit Trust'] = next;
    else delete ys['Unit Trust'];
};

const configNumber = (key) => {
    const n = parseFloat(getConfigMap()[key]);
    return Number.isFinite(n) ? n : null;
};

const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
const signedZAR = (v) => `${v >= 0 ? '+' : ''}${fmtZAR(v)}`;

// Unit Trust (money market) card: interest earned, the shared interest
// exemption and interest tax — never CGT. Bond line and year-end projection
// show only when there is a bond (Debt tab) and a fund yield.
const renderUnitTrustCard = () => {
    if (!valUnitTrust) return;
    const bondRate = configNumber('interest_rate');
    const hasBond = (Number(getConfigMap().current_balance) || 0) > 0 && bondRate !== null && bondRate > 0;
    const yieldPct = configNumber('ut_yield_pct');
    const r = calculateUnitTrustPerformance({
        transactions: investmentData.transactions.filter(t => t.type === 'Unit Trust'),
        currentValue: parseFloat(investmentData.currentValues['Unit Trust']) || 0,
        valueDate: investmentData.currentValueDates['Unit Trust'] || null,
        yearStart: investmentData.yearStartValues?.['Unit Trust'] || null,
        todayIso: todayISO(),
        marginalRatePct: parseFloat(investmentData.marginalRate) || 0,
        otherInterestAnnual: configNumber('ut_other_interest_annual') || 0,
        yieldPct,
        bondRatePct: hasBond ? bondRate : null,
    });

    // Deposits logged but no value typed yet: ask for the value rather than
    // showing a -100% "loss".
    const noValue = !(parseFloat(investmentData.currentValues['Unit Trust']) > 0)
        && !investmentData.currentValueDates['Unit Trust'];
    document.getElementById('ut-value-hint')?.classList.toggle('hidden', !(noValue && r.totalInvested > 0));
    renderPerformancePanel(noValue ? { ...r, totalInvested: 0 } : r, {
        gain:         document.getElementById('gain-unittrust'),
        ann:          document.getElementById('ann-unittrust'),
        money:        document.getElementById('gain-money-unittrust'),
        savingsGain:  document.getElementById('savings-gain-unittrust'),
        netVsSavings: document.getElementById('net-savings-unittrust'),
        tax:          document.getElementById('tax-unittrust'),
    }, { fmt: fmtZAR });
    setText('inv-unittrust', fmtZAR(r.totalInvested));

    setText('ut-window-start', r.windowStart ? fmtShortDate(r.windowStart) : '—');
    setText('ut-interest-year', fmtZAR(r.interestThisYear));
    setText('ut-excl-pct', `${r.exemptionUsedPct.toFixed(1)}%`);
    setText('ut-excl-left', fmtNum(Math.round(r.exemptionLeft)));
    const bar = document.getElementById('ut-excl-bar');
    if (bar) {
        const pct = r.exemptionUsedPct;
        bar.style.width = `${Math.min(100, pct)}%`;
        bar.className = `h-1.5 rounded-full transition-all ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`;
    }

    const bondRow = document.getElementById('ut-bond-row');
    if (bondRow) bondRow.classList.toggle('hidden', r.netVsBond === null);
    if (r.netVsBond !== null) {
        setText('ut-bond-rate', String(bondRate));
        const el = document.getElementById('ut-net-bond');
        el.textContent = signedZAR(r.netVsBond);
        el.className = `font-medium ${r.netVsBond >= 0 ? 'text-green-600' : 'text-red-500'}`;
    }

    const proj = document.getElementById('ut-projection');
    if (proj) proj.classList.toggle('hidden', r.projectedYearInterest === null);
    if (r.projectedYearInterest !== null) {
        setText('ut-proj-interest', fmtZARWhole(r.projectedYearInterest));
        setText('ut-proj-tax', fmtZARWhole(r.projectedYearTax));
        setText('ut-proj-yield', String(yieldPct));
    }
};

// Fund yield and other interest live in config (private), like marginal_rate.
[[utYieldInput, 'ut_yield_pct'], [utOtherInterestInput, 'ut_other_interest_annual']].forEach(([input, key]) => {
    input?.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        if (Number.isNaN(v)) unsetConfig(key);
        else setConfig(key, v);
        renderUnitTrustCard();
    });
});

const updateTfsaCapDisplay = () => {
    const tfsaTxs = investmentData.transactions.filter(t => t.type === 'TFSA');
    const cap = _tfsaLifetimeContributions(tfsaTxs);
    const contribEl = document.getElementById('tfsa-lifetime-contrib');
    const barEl = document.getElementById('tfsa-cap-bar');
    const pctEl = document.getElementById('tfsa-cap-pct');
    const remEl = document.getElementById('tfsa-cap-remaining');
    if (contribEl) contribEl.textContent = formatCurrency(Math.max(0, cap.contributed));
    if (barEl) {
        barEl.style.width = `${cap.percentUsed.toFixed(1)}%`;
        barEl.className = `h-1.5 rounded-full transition-all ${cap.percentUsed >= 100 ? 'bg-red-500' : cap.percentUsed >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`;
    }
    if (pctEl) pctEl.textContent = `${cap.percentUsed.toFixed(1)}%`;
    if (remEl) remEl.textContent = fmtNum(Math.round(cap.remaining));
};

// Progress toward the annual CGT exclusion (gain vs CGT_ANNUAL_EXCLUSION) for Discretionary.
const updateCgtExclusionDisplay = (gain) => {
    const exclusion = CGT_ANNUAL_EXCLUSION;
    const g = Math.max(0, gain || 0);
    const pct = (g / exclusion) * 100;
    const remaining = Math.max(0, exclusion - g);
    const barEl = document.getElementById('cgt-excl-bar');
    const pctEl = document.getElementById('cgt-excl-pct');
    const remEl = document.getElementById('cgt-excl-remaining');
    if (barEl) {
        barEl.style.width = `${Math.min(100, pct)}%`;
        barEl.className = `h-1.5 rounded-full transition-all ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`;
    }
    if (pctEl) pctEl.textContent = `${pct.toFixed(1)}%`;
    if (remEl) remEl.textContent = fmtNum(Math.round(remaining));
};

// ---- Transactions ledger (UX-4.2) -------------------------------------------
// Built on the shared ledger (src/lib/ledger.js) over
// investmentData.transactions, newest-first; each row's group is its account.
const ACCOUNTS = ['Discretionary', 'TFSA', 'Crypto', 'Unit Trust'];
const TRANSACTION_COLUMNS = [
    { key: 'date', type: 'date', label: 'Date' },
    { key: 'description', type: 'text', label: 'Description' },
    { key: 'amount', type: 'amount', label: 'Amount' },
    // A select styled as a chip; the ledger keeps data-value = the account,
    // which app.css colours like the History donut.
    { key: 'type', type: 'select', label: 'Account', options: ACCOUNTS, inputClass: 'type-input account-chip' },
    // BTC quantity, only on Crypto rows.
    { key: 'cryptoValue', type: 'number', label: 'BTC', ariaLabel: 'BTC quantity', inputClass: 'crypto-value-input',
        when: (item) => item.type === 'Crypto' },
];
let ledger;
const renderTransactions = () => ledger.render();
const saveInvestments = () => debouncedSave('transactions_investments', generateInvestmentCSV);

const MISSING_TEXT = {
    'description,amount': 'Add a description and an amount.',
    description: 'Add a description.',
    amount: 'Add an amount, e.g. 3k or 3000.',
};
const quickAddPreviewFor = (parsed) => {
    if (parsed.error === 'empty') {
        return { state: 'idle', content: 'Press Enter on an empty field to add a blank row dated today.' };
    }
    if (parsed.error) return { state: 'error', content: MISSING_TEXT[parsed.missing.join(',')] };
    const parts = ['Will add ', strong(parsed.account), ' · ', strong(parsed.description), ' · ',
        strong(formatCurrency(parsed.amount))];
    if (parsed.btc !== '') parts.push(' · ', strong(`${parsed.btc} BTC`));
    parts.push(' on ', strong(parsed.date));
    return { state: 'ok', content: parts };
};

const addTransaction = (fields) => {
    const item = { id: generateId(), ...fields };
    investmentData.transactions.push(item);
    ledger.ensureVisible({ item, group: item.type });
    renderTransactions();
    updatePerformanceDisplay();
    saveInvestments();
    return item;
};

// Enter: add the parsed row and clear the field. On an empty field, add a
// blank Discretionary row dated today and focus its description.
const submitQuickAdd = (parsed) => {
    if (parsed.error === 'empty') {
        const item = addTransaction({ date: todayISO(), description: '', amount: '', cryptoValue: '', type: 'Discretionary' });
        ledger.rowElement(item.id)?.querySelector('.description-input')?.focus();
        return false;
    }
    if (parsed.error) return false;
    addTransaction({
        date: parsed.date,
        description: parsed.description,
        amount: parsed.amount,
        type: parsed.account,
        cryptoValue: parsed.btc === '' ? '' : String(parsed.btc),
    });
    return true;
};

ledger = createLedger({
    elements: {
        list: document.getElementById('transaction-list'),
        filters: document.getElementById('transaction-filters'),
        footer: document.getElementById('transaction-footer'),
        head: document.getElementById('transaction-head'),
        quickAdd: document.getElementById('transaction-quick-add'),
        preview: document.getElementById('transaction-quick-add-preview'),
    },
    getRows: () => investmentData.transactions.map(item => ({ item, group: item.type })),
    getList: () => investmentData.transactions,
    columns: TRANSACTION_COLUMNS,
    rowClass: 'ledger-row inv-ledger',
    filters: {
        storageKey: 'investments.accountFilter',
        options: [{ value: 'all', label: 'All' }, ...ACCOUNTS.map(a => ({ value: a, label: a }))],
        chipText: (o, { count, total }) => `${o.label} (${count}) · ${fmtZARWhole(total)}`,
    },
    footer: ({ filter, stats }) => {
        const total = document.createElement('span');
        total.className = 'font-semibold text-slate-800';
        total.textContent = `${filter === 'all' ? 'Total' : filter} contributed ${formatCurrency(stats[filter].total)}`;
        return [total];
    },
    empty: { none: 'No transactions yet. Type one above, for example "tfsa etf 3000".' },
    quickAdd: { parse: (text) => parseInvestmentQuickAdd(text), preview: quickAddPreviewFor, onSubmit: submitQuickAdd },
    onChange: ({ item, field }) => {
        // A BTC quantity belongs to Crypto rows only.
        if (field === 'type' && item.type !== 'Crypto') item.cryptoValue = '';
        updatePerformanceDisplay();
        saveInvestments();
    },
    onRemove: () => { updatePerformanceDisplay(); saveInvestments(); },
});

const renderFullInvestmentUI = () => {
    // Update Inputs from State
    refreshCurrentValues.forEach(refresh => refresh());
    marginalRateInput.value = (investmentData.marginalRate ?? 41);
    if (utYieldInput) utYieldInput.value = configNumber('ut_yield_pct') ?? '';
    if (utOtherInterestInput) utOtherInterestInput.value = configNumber('ut_other_interest_annual') ?? '';

    renderTransactions();
    updatePerformanceDisplay();
};

const calculatePerformance = (type, currentValueStr, invId, gainId, annId, moneyGainId) => {
    const currentValue = parseFloat(currentValueStr) || 0;
    const txs = investmentData.transactions.filter(t => t.type === type);

    const rate = (type === 'Discretionary') ? (parseFloat(investmentData.marginalRate) || 0) : 0;
    const r = _calculateInvestmentPerformance(txs, currentValue, new Date(), rate);

    if (type === 'Crypto') {
        const cryptoValEl = document.getElementById('total-crypto-value');
        if (cryptoValEl) cryptoValEl.textContent = r.totalCryptoValue.toFixed(8);
    }

    // invEl is written here (not via renderPerformancePanel) so it updates even
    // when gainEl is absent — matching the pre-refactor order.
    const invEl = document.getElementById(invId);
    if (invEl) invEl.textContent = fmtZAR(r.totalInvested);

    const typeKey = type.toLowerCase();
    // CGT exclusion bar tracks the gain vs the annual exclusion (Discretionary only).
    // Reset to 0 when nothing is invested, matching the performance panel's empty state.
    if (type === 'Discretionary') updateCgtExclusionDisplay(r.totalInvested === 0 ? 0 : r.absoluteReturn);
    const gainEl = document.getElementById(gainId);
    if (!gainEl) return;

    renderPerformancePanel(r, {
        gain:         gainEl,
        ann:          document.getElementById(annId),
        money:        document.getElementById(moneyGainId),
        savingsGain:  document.getElementById(`savings-gain-${typeKey}`),
        netVsSavings: document.getElementById(`net-savings-${typeKey}`),
        tax:          document.getElementById(`tax-${typeKey}`),
        netAfterTax:  document.getElementById(`net-savings-after-tax-${typeKey}`),
    }, { fmt: fmtZAR, mutedNet: typeKey === 'discretionary' });
};

marginalRateInput.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    investmentData.marginalRate = Number.isNaN(v) ? 0 : v;
    setConfig('marginal_rate', investmentData.marginalRate);
    updatePerformanceDisplay();
    debouncedSave('transactions_investments', generateInvestmentCSV);
});

// Investment CSV Handling
const parseInvestmentCSV = (text) => _parseInvestmentCSV(text);
const generateInvestmentCSV = () => _generateInvestmentCSV(investmentData);

// Load investments.csv. A missing file starts empty, so the other data
// mode's transactions never stay in memory; a failed fetch rejects so a
// data-mode switch can revert (functional §8).
const loadInvestmentCSVFromServer = async () => {
    const response = await fetch(dbPath('transactions/investments.csv'), { cache: 'no-store' });
    if (response.ok) {
        const text = await response.text();
        const parsed = parseInvestmentCSV(text);
        investmentData.transactions = parsed.transactions;
        investmentData.currentValues = parsed.currentValues;
        investmentData.currentValueDates = parsed.currentValueDates || {};
        investmentData.yearStartValues = parsed.yearStartValues || {};
        investmentData.marginalRate = (getConfigMap().marginal_rate ?? parsed.marginalRate ?? 41);
    } else {
        const empty = emptyInvestmentData();
        investmentData.transactions = empty.transactions;
        investmentData.currentValues = empty.currentValues;
        investmentData.currentValueDates = empty.currentValueDates;
        investmentData.yearStartValues = empty.yearStartValues;
        investmentData.marginalRate = getConfigMap().marginal_rate ?? empty.marginalRate;
    }
    renderFullInvestmentUI();
};


loadInvCsvBtn.addEventListener('click', async () => {
    if (!window.showOpenFilePicker) return;
    try {
        const [handle] = await window.showOpenFilePicker({
            multiple: false,
            types: [{ description: 'CSV Files', accept: { 'text/csv': ['.csv'] } }],
        });
        const file = await handle.getFile();
        const text = await file.text();
        const parsed = parseInvestmentCSV(text);
        hideUndoToast(); // an Undo would put a row back into replaced data
        investmentData.transactions = parsed.transactions;
        investmentData.currentValues = parsed.currentValues;
        investmentData.currentValueDates = parsed.currentValueDates || {};
        investmentData.yearStartValues = parsed.yearStartValues || {};
        investmentData.marginalRate = (getConfigMap().marginal_rate ?? parsed.marginalRate ?? 41);
        if (getConfigMap().marginal_rate === undefined && parsed.marginalRate !== undefined) {
            getConfigMap().marginal_rate = parsed.marginalRate;
            persistConfig();
        }
        renderFullInvestmentUI();
        debouncedSave('transactions_investments', generateInvestmentCSV);
    } catch (err) {
        console.error(err);
    }
});


export const getInvestmentData = () => investmentData;
export { renderFullInvestmentUI, updatePerformanceDisplay, loadInvestmentCSVFromServer };
