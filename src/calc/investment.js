// Investments tab: performance metrics and investment CSV parse/generate.

import { generateRecordId as _generateId, xirr, csvText } from './util.js';
import { CGT_ANNUAL_EXCLUSION, CGT_INCLUSION_RATE } from './sa-tax.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function calculateInvestmentPerformance(transactions, currentValue, today = new Date(), marginalRate = 0) {
    const totalInvested = transactions.reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0);
    const totalCryptoValue = transactions.reduce((sum, t) => sum + (parseFloat(t.cryptoValue) || 0), 0);

    if (totalInvested === 0) {
        return { totalInvested: 0, totalCryptoValue: 0, absoluteReturn: 0, percentageReturn: 0, savingsGain: 0, netVsSavings: 0, taxableGain: 0, estimatedTax: 0, netVsSavingsAfterTax: 0, averageAgeDays: null, yearsHeld: null, annualizedReturn: null };
    }

    const absoluteReturn = currentValue - totalInvested;
    const percentageReturn = (absoluteReturn / totalInvested) * 100;

    let savingsGain = 0;
    let weightedAgeSum = 0;
    let validTxCount = 0;

    transactions.forEach(t => {
        const amount = parseFloat(t.amount) || 0;
        if (amount > 0 && t.date) {
            const txDate = new Date(t.date);
            const ageInDays = (today - txDate) / (1000 * 60 * 60 * 24);
            if (ageInDays > 0) {
                savingsGain += amount * (Math.pow(1.06, ageInDays / 365.25) - 1);
                weightedAgeSum += amount * ageInDays;
                validTxCount++;
            }
        }
    });

    const netVsSavings = absoluteReturn - savingsGain;

    const rate = parseFloat(marginalRate) || 0;
    const taxableGain = (absoluteReturn > 0 && rate > 0) ? Math.max(0, absoluteReturn - CGT_ANNUAL_EXCLUSION) : 0;
    const estimatedTax = taxableGain * CGT_INCLUSION_RATE * (rate / 100);
    const netVsSavingsAfterTax = netVsSavings - estimatedTax;

    if (validTxCount === 0 || weightedAgeSum === 0) {
        return { totalInvested, totalCryptoValue, absoluteReturn, percentageReturn, savingsGain, netVsSavings, taxableGain, estimatedTax, netVsSavingsAfterTax, averageAgeDays: null, yearsHeld: null, annualizedReturn: null };
    }

    const averageAgeDays = weightedAgeSum / totalInvested;
    const yearsHeld = averageAgeDays / 365.25;

    // Don't annualize very short holding periods — annualizing a few weeks'
    // gain produces meaningless extremes (e.g. a 5% gain over 5 days → ~3600%).
    if (yearsHeld <= 0.1) {
        return { totalInvested, totalCryptoValue, absoluteReturn, percentageReturn, savingsGain, netVsSavings, taxableGain, estimatedTax, netVsSavingsAfterTax, averageAgeDays, yearsHeld, annualizedReturn: null };
    }

    // Build cash flows for XIRR
    const cashFlows = [];
    transactions.forEach(t => {
        const amount = parseFloat(t.amount) || 0;
        if (amount > 0 && t.date) {
            cashFlows.push({ amount: -amount, date: new Date(t.date) });
        }
    });

    if (cashFlows.length > 0 && currentValue > 0) {
        cashFlows.push({ amount: currentValue, date: today });
        cashFlows.sort((a, b) => a.date - b.date);
    }

    let annualizedReturn = null;
    if (cashFlows.length >= 2 && currentValue > 0) {
        try {
            const rate = xirr(cashFlows);
            if (!isNaN(rate) && Number.isFinite(rate)) {
                annualizedReturn = rate * 100;
            }
        } catch (e) {
            // Ignore and let fallback handle it
        }
    }

    // Fallback to simple annualized return if XIRR calculation is not available/failed
    if (annualizedReturn === null) {
        const ratio = currentValue / totalInvested;
        if (ratio > 0) {
            annualizedReturn = (Math.pow(ratio, 1 / yearsHeld) - 1) * 100;
        }
    }

    return { totalInvested, totalCryptoValue, absoluteReturn, percentageReturn, savingsGain, netVsSavings, taxableGain, estimatedTax, netVsSavingsAfterTax, averageAgeDays, yearsHeld, annualizedReturn };
}

export function parseInvestmentCSV(text) {
    const rows = text.split('\n').filter(row => row.trim() !== '');
    const contentRows = rows.slice(1);
    const transactions = [];
    const currentValues = { Discretionary: 0, TFSA: 0, Crypto: 0, 'Unit Trust': 0 };
    // ISO date each current value was last entered (4th column); older files
    // leave it blank, which reads as "date unknown".
    const currentValueDates = {};
    // account -> { value, date }: the value this tax year's interest is
    // measured from (Unit Trust only today).
    const yearStartValues = {};
    let marginalRate = 41;

    contentRows.forEach(row => {
        const cols = row.split(',').map(s => s.trim());
        if (cols[0] === 'current_value') {
            const type = cols[1];
            const amount = parseFloat(cols[2]) || 0;
            if (Object.prototype.hasOwnProperty.call(currentValues, type)) {
                currentValues[type] = amount;
                if (ISO_DATE.test(cols[3] || '')) currentValueDates[type] = cols[3];
            }
        } else if (cols[0] === 'year_start_value') {
            const v = parseFloat(cols[2]);
            if (cols[1] && !Number.isNaN(v) && ISO_DATE.test(cols[3] || '')) {
                yearStartValues[cols[1]] = { value: v, date: cols[3] };
            }
        } else if (cols[0] === 'param') {
            if (cols[1] === 'marginal_rate') {
                const v = parseFloat(cols[2]);
                if (!Number.isNaN(v)) marginalRate = v;
            }
        } else {
            let dateStr = cols[0];
            if (dateStr && dateStr.includes('-') && dateStr.split('-')[0].length === 2) {
                const [dd, mm, yyyy] = dateStr.split('-');
                dateStr = `${yyyy}-${mm}-${dd}`;
            }
            transactions.push({
                id: _generateId(),
                date: dateStr,
                description: cols[1],
                amount: parseFloat(cols[2]) || 0,
                type: cols[3],
                cryptoValue: cols[4] || '',
            });
        }
    });
    return { transactions, currentValues, currentValueDates, yearStartValues, marginalRate };
}

export function generateInvestmentCSV(data) {
    let csv = 'Date,Description,amount,account type,crypto_value\n';
    data.transactions.forEach(t => {
        let dateStr = t.date;
        if (dateStr && dateStr.includes('-')) {
            const [yyyy, mm, dd] = dateStr.split('-');
            dateStr = `${dd}-${mm}-${yyyy}`;
        }
        csv += `${dateStr},${csvText(t.description)},${t.amount},${t.type},${t.cryptoValue || ''}\n`;
    });
    const dates = data.currentValueDates || {};
    Object.keys(data.currentValues).forEach(type => {
        // Files from before the Unit Trust account have no row for it; keep
        // them byte-identical until a value is actually entered.
        if (type === 'Unit Trust' && !Number(data.currentValues[type]) && !dates[type]) return;
        csv += `current_value,${type},${data.currentValues[type]},${dates[type] || ''}\n`;
    });
    Object.entries(data.yearStartValues || {}).forEach(([type, ys]) => {
        if (ys) csv += `year_start_value,${type},${ys.value},${ys.date}\n`;
    });
    return csv;
}
