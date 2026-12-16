// Unit Trust (money market) account: all growth is interest income, taxed at
// the marginal rate above the shared annual interest exemption — not CGT.
// See docs/specs/2026-12-16-unit-trust-money-market-design.md.

import { calculateInvestmentPerformance } from './investment.js';
import { INTEREST_EXEMPTION_UNDER_65, daysToTaxYearEnd, taxYearEndIso } from './sa-tax.js';

const DAY_MS = 86_400_000;
const isoMs = (iso) => Date.parse(String(iso) + 'T00:00:00Z');
const num = (v) => parseFloat(v) || 0;

// transactions: Unit Trust ledger rows (deposits +, withdrawals −).
// yearStart: { value, date } snapshot this tax year's interest is measured
// from, or null (measure from the first deposit, value 0).
// valueDate: ISO date the current value was entered. A value entered in an
// earlier tax year is this year's starting point until a new one is typed,
// so last year's interest is never counted against this year's exemption.
// bondRatePct / yieldPct: null or <= 0 leave the bond / projection fields null.
export function calculateUnitTrustPerformance({
    transactions = [], currentValue = 0, valueDate = null, yearStart: storedYearStart = null, todayIso,
    marginalRatePct = 0, otherInterestAnnual = 0, yieldPct = null, bondRatePct = null,
} = {}) {
    const value = num(currentValue);
    const base = calculateInvestmentPerformance(transactions, value, new Date(todayIso + 'T00:00:00'), 0);
    const m = num(marginalRatePct) / 100;
    const yearStart = valueDate
        ? rollYearStart({ prevValue: value, prevDate: valueDate, yearStart: storedYearStart, todayIso })
        : storedYearStart;

    const dated = transactions.filter(t => t.date);
    const firstDeposit = dated.map(t => t.date).sort()[0] || null;
    const windowStart = yearStart ? yearStart.date : firstDeposit;

    const depositsSince = transactions
        .filter(t => !yearStart || (t.date && t.date > yearStart.date))
        .reduce((s, t) => s + num(t.amount), 0);
    const interestThisYear = base.totalInvested === 0 && !yearStart
        ? 0
        : Math.max(0, value - (yearStart ? num(yearStart.value) : 0) - depositsSince);

    const exemptionAvailable = Math.max(0, INTEREST_EXEMPTION_UNDER_65 - num(otherInterestAnnual));
    const exemptionLeft = Math.max(0, exemptionAvailable - interestThisYear);
    const exemptionUsedPct = (INTEREST_EXEMPTION_UNDER_65 - exemptionLeft) / INTEREST_EXEMPTION_UNDER_65 * 100;
    const taxOn = (interest) => Math.max(0, interest - exemptionAvailable) * m;
    const interestTax = taxOn(interestThisYear);

    let projectedYearInterest = null;
    let projectedYearTax = null;
    if (num(yieldPct) > 0) {
        projectedYearInterest = interestThisYear + value * num(yieldPct) / 100 * daysToTaxYearEnd(todayIso) / 365;
        projectedYearTax = taxOn(projectedYearInterest);
    }

    let bondSaving = null;
    let netVsBond = null;
    if (num(bondRatePct) > 0) {
        const monthly = 1 + num(bondRatePct) / 1200;
        const now = isoMs(todayIso);
        bondSaving = dated.reduce((s, t) => {
            const days = Math.max(0, (now - isoMs(t.date)) / DAY_MS);
            return s + num(t.amount) * (Math.pow(monthly, days / 30.4375) - 1);
        }, 0);
        netVsBond = base.absoluteReturn - interestTax - bondSaving;
    }

    return {
        ...base,
        estimatedTax: interestTax,
        netVsSavingsAfterTax: base.netVsSavings - interestTax,
        windowStart, interestThisYear, exemptionAvailable, exemptionLeft, exemptionUsedPct,
        interestTax, projectedYearInterest, projectedYearTax, bondSaving, netVsBond,
    };
}

// When a new value is entered, the previous value becomes this tax year's
// starting point if it was entered in an earlier tax year (and is newer than
// any snapshot we already hold). Returns the snapshot to keep, or null.
export function rollYearStart({ prevValue, prevDate, yearStart = null, todayIso }) {
    if (prevDate && taxYearEndIso(prevDate) < taxYearEndIso(todayIso)
        && (!yearStart || yearStart.date < prevDate)) {
        return { value: num(prevValue), date: prevDate };
    }
    return yearStart;
}
