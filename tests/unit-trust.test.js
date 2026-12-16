// Unit Trust (money market) maths: interest this tax year, the shared
// interest exemption, interest tax, year-end projection and the bond
// comparison, plus the tax-year snapshot rollover.
import { describe, it, expect } from 'vitest';
import {
    calculateUnitTrustPerformance, rollYearStart,
    INTEREST_EXEMPTION_UNDER_65, INTEREST_EXEMPTION_65_PLUS,
} from '../src/calculations.js';

const dep = (date, amount) => ({ date, amount, type: 'Unit Trust', description: 'MMF' });

const FIRST_MONTH = {
    transactions: [dep('2026-12-16', 10000)],
    currentValue: 10060,
    yearStart: null,
    todayIso: '2027-01-16',
    marginalRatePct: 41,
    bondRatePct: 10.75,
};

describe('interest exemption constants', () => {
    it('match SARS', () => {
        expect(INTEREST_EXEMPTION_UNDER_65).toBe(23_800);
        expect(INTEREST_EXEMPTION_65_PLUS).toBe(34_500);
    });
});

describe('calculateUnitTrustPerformance', () => {
    it('first month, no snapshot', () => {
        const r = calculateUnitTrustPerformance(FIRST_MONTH);
        expect(r.totalInvested).toBe(10000);
        expect(r.absoluteReturn).toBe(60);
        expect(r.interestThisYear).toBe(60);
        expect(r.interestTax).toBe(0);
        expect(r.estimatedTax).toBe(0);
        expect(r.exemptionLeft).toBe(23740);
        expect(r.windowStart).toBe('2026-12-16');
        expect(r.bondSaving).toBeCloseTo(91.25, 1);
        expect(r.netVsBond).toBeCloseTo(-31.25, 1);
        expect(r.projectedYearInterest).toBeNull();
        expect(r.projectedYearTax).toBeNull();
    });

    it('deposit after snapshot is not interest', () => {
        const r = calculateUnitTrustPerformance({
            transactions: [dep('2026-12-16', 10000), dep('2027-03-10', 50000)],
            currentValue: 480000,
            yearStart: { value: 400000, date: '2027-02-25' },
            todayIso: '2027-12-01',
            marginalRatePct: 41,
            otherInterestAnnual: 5000,
        });
        expect(r.windowStart).toBe('2027-02-25');
        expect(r.interestThisYear).toBe(30000);
        expect(r.exemptionAvailable).toBe(18800);
        expect(r.interestTax).toBeCloseTo(4592, 2);
        expect(r.estimatedTax).toBeCloseTo(4592, 2);
        expect(r.exemptionLeft).toBe(0);
        expect(r.exemptionUsedPct).toBe(100);
    });

    it('other interest above the exemption taxes all Unit Trust interest', () => {
        const r = calculateUnitTrustPerformance({
            transactions: [dep('2026-12-16', 10000)],
            currentValue: 11000,
            yearStart: null,
            todayIso: '2027-01-16',
            marginalRatePct: 41,
            otherInterestAnnual: 30000,
        });
        expect(r.interestThisYear).toBe(1000);
        expect(r.exemptionAvailable).toBe(0);
        expect(r.exemptionLeft).toBe(0);
        expect(r.interestTax).toBeCloseTo(410, 6);
    });

    it('projects to tax-year end when a yield is set', () => {
        const r = calculateUnitTrustPerformance({ ...FIRST_MONTH, yieldPct: 7 });
        expect(r.projectedYearInterest).toBeCloseTo(142.96, 1);
        expect(r.projectedYearTax).toBe(0);
    });

    it('leaves bond fields null without a bond', () => {
        const r = calculateUnitTrustPerformance({ ...FIRST_MONTH, bondRatePct: null });
        expect(r.bondSaving).toBeNull();
        expect(r.netVsBond).toBeNull();
    });

    it('treats a value last entered in an earlier tax year as this year\'s start', () => {
        const r = calculateUnitTrustPerformance({
            transactions: [dep('2026-12-16', 10000)],
            currentValue: 10700, valueDate: '2027-12-01',
            yearStart: { value: 10200, date: '2027-02-20' },
            todayIso: '2028-03-05', marginalRatePct: 41, otherInterestAnnual: 30000,
        });
        expect(r.windowStart).toBe('2027-12-01');
        expect(r.interestThisYear).toBe(0);
        expect(r.interestTax).toBe(0);
    });

    it('does not count last tax year\'s interest in the first year either', () => {
        const r = calculateUnitTrustPerformance({ ...FIRST_MONTH, valueDate: '2027-01-16', todayIso: '2027-03-05' });
        expect(r.windowStart).toBe('2027-01-16');
        expect(r.interestThisYear).toBe(0);
    });

    it('keeps the snapshot when the value was entered this tax year', () => {
        const r = calculateUnitTrustPerformance({ ...FIRST_MONTH, valueDate: '2027-01-16' });
        expect(r.windowStart).toBe('2026-12-16');
        expect(r.interestThisYear).toBe(60);
    });

    it('returns zeros with no deposits', () => {
        const r = calculateUnitTrustPerformance({ ...FIRST_MONTH, transactions: [], currentValue: 0 });
        expect(r.totalInvested).toBe(0);
        expect(r.interestThisYear).toBe(0);
        expect(r.interestTax).toBe(0);
        expect(r.windowStart).toBeNull();
    });
});

describe('rollYearStart', () => {
    it('snapshots the last value of the previous tax year', () => {
        expect(rollYearStart({ prevValue: 9990, prevDate: '2027-02-20', yearStart: null, todayIso: '2027-03-05' }))
            .toEqual({ value: 9990, date: '2027-02-20' });
    });
    it('does nothing within the same tax year', () => {
        expect(rollYearStart({ prevValue: 9990, prevDate: '2027-02-28', yearStart: null, todayIso: '2027-02-28' }))
            .toBeNull();
    });
    it('rolls over after a leap day', () => {
        expect(rollYearStart({ prevValue: 5, prevDate: '2028-02-29', yearStart: null, todayIso: '2028-03-01' }))
            .toEqual({ value: 5, date: '2028-02-29' });
    });
    it('keeps a newer existing snapshot', () => {
        const ys = { value: 7, date: '2027-02-25' };
        expect(rollYearStart({ prevValue: 5, prevDate: '2027-02-20', yearStart: ys, todayIso: '2027-03-05' }))
            .toBe(ys);
    });
});
