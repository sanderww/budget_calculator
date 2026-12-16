import { describe, it, expect } from 'vitest';
import {
    getUpcoming25th,
    calculateBudgetSummary,
    isPastDue,
    convertFutureCostToProvision,
    changeCommitmentType,
    parseQuickAdd,
    summariseCommitments,
    COMMITMENT_KINDS,
    calculateMonthlyAllocation,
    balanceAllocation,
    calculateInvestmentPerformance,
    monthlyInterestFactor,
    simulateDebt,
    calculateDebtResults,
    xirr,
    parseBudgetCSV,
    generateBudgetCSV,
    parseInvestmentCSV,
    generateInvestmentCSV,
    parseDebtCSV,
    generateDebtCSV,
    taxYearLabel,
    saTaxYear,
    parseRaCSV,
    generateRaTransactionsCSV,
    deriveAssumedFutureMonthly,
    calculateRaProjection,
    calculatePotValueToday,
    RETIREMENT_CONSTANTS,
    fvGrow,
    realValue,
    monthsToAge,
    lumpSumTax,
    raFutureValueTwoPot,
    tfsaFutureValue,
    tfsaLifetimeContributions,
    raCommutationLumpSum,
    raMonthlyIncome,
    projectLivingAnnuityDepletion,
    parseRetirementCSV,
    getDefaultRetirementParams,
    calculateRetirementSnapshot,
    PUBLIC_PARAMS,
    parseConfigJSON,
    generateConfigJSON,
} from '../src/calculations.js';

describe('getUpcoming25th', () => {
    it('returns the 25th of the current month when today is before the 25th', () => {
        expect(getUpcoming25th(new Date(2026, 2, 10))).toBe('2026-03-25');
    });

    it('returns the 25th of the next month when today is after the 25th', () => {
        expect(getUpcoming25th(new Date(2026, 2, 26))).toBe('2026-04-25');
    });

    it('returns the 25th of the same month when today is exactly the 25th', () => {
        expect(getUpcoming25th(new Date(2026, 2, 25))).toBe('2026-03-25');
    });

    it('handles year rollover correctly', () => {
        expect(getUpcoming25th(new Date(2026, 11, 26))).toBe('2027-01-25');
    });
});

describe('calculateBudgetSummary', () => {
    it('calculates current net amount correctly', () => {
        const result = calculateBudgetSummary(
            10000,
            [{ amount: 2000 }, { amount: 1500 }],
            [{ amount: 500 }],
            [],
            null,
            new Date(2026, 0, 1)
        );
        expect(result.totalDebts).toBe(3500);
        expect(result.totalProvisions).toBe(500);
        expect(result.currentNetAmount).toBe(6000);
        expect(result.futureNetAmount).toBe(6000);
        expect(result.monthlySavingsTarget).toBe(0);
    });

    it('filters future costs by date', () => {
        const futureDate = new Date(2026, 5, 15);
        const futureCosts = [
            { amount: 300, date: '2026-04-01' },
            { amount: 200, date: '2026-07-01' },
        ];
        const result = calculateBudgetSummary(5000, [], [], futureCosts, futureDate, new Date(2026, 0, 1));
        expect(result.relevantFutureCosts).toBe(300);
        expect(result.futureNetAmount).toBe(4700);
    });

    it('sets monthlySavingsTarget when futureNetAmount is negative', () => {
        const today = new Date(2026, 0, 1);
        const futureDate = new Date(2026, 6, 1);
        const result = calculateBudgetSummary(
            1000,
            [{ amount: 2000 }],
            [],
            [{ amount: 500, date: '2026-03-01' }],
            futureDate,
            today
        );
        expect(result.futureNetAmount).toBeLessThan(0);
        expect(result.monthlySavingsTarget).toBeCloseTo(1500 / 7, 1);
    });

    it('sets monthlySavingsTarget when both net amounts positive but future is less', () => {
        const today = new Date(2026, 0, 1);
        const futureDate = new Date(2026, 6, 1);
        const result = calculateBudgetSummary(
            5000, [], [],
            [{ amount: 500, date: '2026-03-01' }],
            futureDate,
            today
        );
        expect(result.currentNetAmount).toBe(5000);
        expect(result.futureNetAmount).toBe(4500);
        expect(result.monthlySavingsTarget).toBeCloseTo(500 / 7, 1);
    });

    it('returns zero monthlySavingsTarget with no future date', () => {
        const result = calculateBudgetSummary(5000, [], [], [], null, new Date(2026, 0, 1));
        expect(result.monthlySavingsTarget).toBe(0);
    });

    it('handles empty arrays and zero savings', () => {
        const result = calculateBudgetSummary(0, [], [], [], null, new Date(2026, 0, 1));
        expect(result.totalDebts).toBe(0);
        expect(result.totalProvisions).toBe(0);
        expect(result.currentNetAmount).toBe(0);
    });
});

describe('calculateMonthlyAllocation', () => {
    it('splits available money into buckets correctly', () => {
        const result = calculateMonthlyAllocation(10000, 2000, 30, 20, 10);
        expect(result.remainingMoney).toBe(8000);
        expect(result.mortgageAmount).toBe(2400);
        expect(result.eftAmount).toBe(1600);
        expect(result.cryptoAmount).toBe(800);
        expect(result.totalAllocated).toBe(6800);
        expect(result.leftover).toBe(3200);
    });

    it('passes the full amount through when savings target is zero', () => {
        const result = calculateMonthlyAllocation(5000, 0, 50, 0, 0);
        expect(result.remainingMoney).toBe(5000);
        expect(result.mortgageAmount).toBe(2500);
        expect(result.eftAmount).toBe(0);
        expect(result.cryptoAmount).toBe(0);
    });

    it('returns zero leftover when percentages sum to 100', () => {
        const result = calculateMonthlyAllocation(10000, 0, 40, 40, 20);
        expect(result.leftover).toBeCloseTo(0, 5);
    });

    it('correctly handles fractional percentages', () => {
        const result = calculateMonthlyAllocation(1000, 0, 33.33, 33.33, 33.34);
        expect(result.totalAllocated).toBeCloseTo(1000, 2);
    });
});

describe('balanceAllocation', () => {
    it('sets crypto to the remainder', () => {
        expect(balanceAllocation({ mortgage: 50, eft: 30 }, 'mortgage')).toEqual({ mortgage: 50, eft: 30, crypto: 20 });
    });

    it('reduces ETF when a mortgage edit pushes the total over 100', () => {
        expect(balanceAllocation({ mortgage: 80, eft: 50 }, 'mortgage')).toEqual({ mortgage: 80, eft: 20, crypto: 0 });
    });

    it('reduces mortgage when an ETF edit pushes the total over 100', () => {
        expect(balanceAllocation({ mortgage: 70, eft: 60 }, 'eft')).toEqual({ mortgage: 40, eft: 60, crypto: 0 });
    });

    it('clamps each field to [0, 100]', () => {
        expect(balanceAllocation({ mortgage: 150, eft: 50 }, 'mortgage')).toEqual({ mortgage: 100, eft: 0, crypto: 0 });
        expect(balanceAllocation({ mortgage: -5, eft: 20 }, 'mortgage')).toEqual({ mortgage: 0, eft: 20, crypto: 80 });
        expect(balanceAllocation({ mortgage: 10, eft: 250 }, 'eft')).toEqual({ mortgage: 0, eft: 100, crypto: 0 });
    });

    it('rounds to 0.1 without float drift', () => {
        expect(balanceAllocation({ mortgage: 33.33, eft: 33.33 }, 'mortgage')).toEqual({ mortgage: 33.3, eft: 33.3, crypto: 33.4 });
        expect(balanceAllocation({ mortgage: 0.1, eft: 0.2 }, 'eft')).toEqual({ mortgage: 0.1, eft: 0.2, crypto: 99.7 });
    });

    it('treats non-numeric input as 0', () => {
        expect(balanceAllocation({ mortgage: NaN, eft: undefined }, 'mortgage')).toEqual({ mortgage: 0, eft: 0, crypto: 100 });
    });

    it('always sums to 100', () => {
        for (const field of ['mortgage', 'eft']) {
            for (const m of [0, 12.34, 33.33, 50, 99.9, 100, 140]) {
                for (const e of [0, 0.7, 33.33, 66.6, 100, 180]) {
                    const r = balanceAllocation({ mortgage: m, eft: e }, field);
                    expect(Math.round((r.mortgage + r.eft + r.crypto) * 10)).toBe(1000);
                    expect(r.crypto).toBeGreaterThanOrEqual(0);
                }
            }
        }
    });
});

describe('calculateInvestmentPerformance', () => {
    it('returns zero/null result when no transactions', () => {
        const result = calculateInvestmentPerformance([], 0, new Date(2026, 0, 1));
        expect(result.totalInvested).toBe(0);
        expect(result.absoluteReturn).toBe(0);
        expect(result.percentageReturn).toBe(0);
        expect(result.annualizedReturn).toBeNull();
    });

    it('calculates absolute return and percentage return', () => {
        const txs = [{ amount: 10000, date: '2024-01-01', type: 'Discretionary' }];
        const result = calculateInvestmentPerformance(txs, 12000, new Date(2026, 0, 1));
        expect(result.totalInvested).toBe(10000);
        expect(result.absoluteReturn).toBe(2000);
        expect(result.percentageReturn).toBeCloseTo(20, 5);
    });

    it('calculates savings comparison at 6% compound per transaction', () => {
        const txDate = new Date('2024-01-01'); // match implementation's new Date(t.date)
        const today = new Date(2026, 0, 1);
        const txs = [{ amount: 10000, date: '2024-01-01', type: 'Discretionary' }];
        const result = calculateInvestmentPerformance(txs, 12000, today);
        const ageInDays = (today - txDate) / (1000 * 60 * 60 * 24);
        const expectedGain = 10000 * (Math.pow(1.06, ageInDays / 365.25) - 1);
        expect(result.savingsGain).toBeCloseTo(expectedGain, 2);
        expect(result.netVsSavings).toBeCloseTo(result.absoluteReturn - expectedGain, 2);
    });

    it('returns null for annualizedReturn when ratio is zero', () => {
        const txs = [{ amount: 10000, date: '2023-01-01', type: 'Discretionary' }];
        const result = calculateInvestmentPerformance(txs, 0, new Date(2026, 0, 1));
        expect(result.annualizedReturn).toBeNull();
    });

    it('returns null for annualizedReturn when yearsHeld <= 0.1', () => {
        const txs = [{ amount: 10000, date: '2026-01-01', type: 'Discretionary' }];
        const result = calculateInvestmentPerformance(txs, 10500, new Date(2026, 0, 6));
        expect(result.annualizedReturn).toBeNull();
    });

    it('computes annualizedReturn correctly for a known input', () => {
        const txs = [{ amount: 10000, date: '2024-01-01', type: 'TFSA' }];
        const today = new Date(2026, 0, 1);
        const result = calculateInvestmentPerformance(txs, 12000, today);
        const ageInDays = (today - new Date(2024, 0, 1)) / (1000 * 60 * 60 * 24);
        const yearsHeld = ageInDays / 365.25;
        const expectedAnn = (Math.pow(1.2, 1 / yearsHeld) - 1) * 100;
        expect(result.annualizedReturn).toBeCloseTo(expectedAnn, 1);
    });

    it('uses cash-flow-weighted XIRR for uneven periodic contributions', () => {
        // Two contributions a year apart, then current value today. The simple
        // lump-sum-at-average-age formula would understate the true IRR because
        // it ignores that the later contribution was exposed for less time.
        const txs = [
            { amount: 10000, date: '2024-01-01', type: 'TFSA' },
            { amount: 10000, date: '2025-01-01', type: 'TFSA' },
        ];
        const today = new Date(2026, 0, 1);
        const result = calculateInvestmentPerformance(txs, 23000, today);

        // Simple formula using weighted-average age (≈1.5 years held).
        const simpleAnn = (Math.pow(23000 / 20000, 1 / result.yearsHeld) - 1) * 100;

        // True XIRR: discounting -10000@2024, -10000@2025, +23000@2026 to zero.
        // Solving gives ≈9.68% — materially higher than the simple estimate.
        expect(result.annualizedReturn).toBeCloseTo(9.68, 1);
        expect(result.annualizedReturn).not.toBeCloseTo(simpleAnn, 1);
    });

    it('sums totalCryptoValue from cryptoValue fields', () => {
        const txs = [
            { amount: 5000, date: '2024-01-01', type: 'Crypto', cryptoValue: '0.5' },
            { amount: 3000, date: '2024-06-01', type: 'Crypto', cryptoValue: '0.25' },
        ];
        const result = calculateInvestmentPerformance(txs, 9000, new Date(2026, 0, 1));
        expect(result.totalCryptoValue).toBeCloseTo(0.75, 5);
    });

    it('returns zero estimatedTax when marginalRate is omitted', () => {
        const txs = [{ amount: 10000, date: '2024-01-01', type: 'Discretionary' }];
        const r = calculateInvestmentPerformance(txs, 110000, new Date('2026-04-25'));
        expect(r.estimatedTax).toBe(0);
        expect(r.taxableGain).toBe(0);
        expect(r.netVsSavingsAfterTax).toBe(r.netVsSavings);
    });

    it('returns zero estimatedTax when gain is below the R40k annual exclusion', () => {
        const txs = [{ amount: 100000, date: '2024-01-01', type: 'Discretionary' }];
        const r = calculateInvestmentPerformance(txs, 130000, new Date('2026-04-25'), 41);
        // gain = 30,000 < 40,000 exclusion
        expect(r.taxableGain).toBe(0);
        expect(r.estimatedTax).toBe(0);
        expect(r.netVsSavingsAfterTax).toBe(r.netVsSavings);
    });

    it('calculates estimatedTax using 40% inclusion rate above the R50k exclusion', () => {
        const txs = [{ amount: 100000, date: '2024-01-01', type: 'Discretionary' }];
        const r = calculateInvestmentPerformance(txs, 200000, new Date('2026-04-25'), 41);
        // gain = 100,000; taxable = 50,000; included = 20,000; tax = 20,000 * 0.41 = 8,200
        expect(r.taxableGain).toBe(50000);
        expect(r.estimatedTax).toBeCloseTo(8200, 6);
        expect(r.netVsSavingsAfterTax).toBeCloseTo(r.netVsSavings - 8200, 6);
    });

    it('returns zero estimatedTax when there is a loss', () => {
        const txs = [{ amount: 100000, date: '2024-01-01', type: 'Discretionary' }];
        const r = calculateInvestmentPerformance(txs, 80000, new Date('2026-04-25'), 41);
        expect(r.taxableGain).toBe(0);
        expect(r.estimatedTax).toBe(0);
        expect(r.netVsSavingsAfterTax).toBe(r.netVsSavings);
    });

    it('returns zero estimatedTax when totalInvested is 0', () => {
        const r = calculateInvestmentPerformance([], 0, new Date('2026-04-25'), 41);
        expect(r.taxableGain).toBe(0);
        expect(r.estimatedTax).toBe(0);
        expect(r.netVsSavingsAfterTax).toBe(0);
    });
});

describe('monthlyInterestFactor', () => {
    const annualRate = 0.12;
    const dailyRate = annualRate / 365;

    it('uses 28 days for February in a non-leap year (2025)', () => {
        const factor = monthlyInterestFactor(dailyRate, 2025, 1);
        expect(factor).toBeCloseTo(Math.pow(1 + dailyRate, 28) - 1, 10);
    });

    it('uses 29 days for February in a leap year (2024)', () => {
        const factor = monthlyInterestFactor(dailyRate, 2024, 1);
        expect(factor).toBeCloseTo(Math.pow(1 + dailyRate, 29) - 1, 10);
    });

    it('uses 31 days for January', () => {
        const factor = monthlyInterestFactor(dailyRate, 2026, 0);
        expect(factor).toBeCloseTo(Math.pow(1 + dailyRate, 31) - 1, 10);
    });

    it('uses 30 days for April', () => {
        const factor = monthlyInterestFactor(dailyRate, 2026, 3);
        expect(factor).toBeCloseTo(Math.pow(1 + dailyRate, 30) - 1, 10);
    });

    it('returns 0 when dailyRate is 0', () => {
        expect(monthlyInterestFactor(0, 2026, 0)).toBe(0);
    });
});

describe('simulateDebt', () => {
    it('pays off a zero-interest loan in exactly the right number of months', () => {
        const result = simulateDebt(
            100000,
            new Date(2026, 0, 1),
            10000, // effectiveRepayment
            0,     // serviceFee
            0,     // dailyRate
            [],
            false
        );
        expect(result.months).toBe(10);
        expect(result.totalInterest).toBeCloseTo(0, 5);
        expect(result.totalFees).toBe(0);
    });

    it('accumulates service fees at rate of one fee per month', () => {
        const result = simulateDebt(100000, new Date(2026, 0, 1), 10000, 100, 0, [], false);
        expect(result.totalFees).toBe(result.months * 100);
    });

    it('applies extra repayments only in the matching month, reducing total months', () => {
        // R10000 extra in month 3 cuts a full month: 3 months (80k→60k) + 6 months (60k→0) = 9 vs 10
        const repayments = [{ date: '2026-03-15', amount: 10000 }];
        const withExtras = simulateDebt(100000, new Date(2026, 0, 1), 10000, 0, 0, repayments, true);
        const withoutExtras = simulateDebt(100000, new Date(2026, 0, 1), 10000, 0, 0, repayments, false);
        expect(withExtras.months).toBe(9);
        expect(withoutExtras.months).toBe(10);
    });

    it('does not apply extras when withExtras is false', () => {
        const repayments = [{ date: '2026-03-15', amount: 50000 }];
        const withExtras = simulateDebt(100000, new Date(2026, 0, 1), 10000, 0, 0, repayments, false);
        const noExtras = simulateDebt(100000, new Date(2026, 0, 1), 10000, 0, 0, [], false);
        expect(withExtras.months).toBe(noExtras.months);
    });

    it('stops when balance drops below 10', () => {
        const result = simulateDebt(50, new Date(2026, 0, 1), 100, 0, 0, [], false);
        expect(result.months).toBe(1);
    });
});

describe('calculateDebtResults', () => {
    it('returns zero moneySaved and diffMonths with no extras and no interest', () => {
        const result = calculateDebtResults({
            currentPrincipal: 100000,
            totalRepayment: 10000,
            serviceFee: 0,
            interestRate: 0,
            nextPaymentDateStr: '2026-02-01',
            repayments: [],
        });
        expect(result.moneySaved).toBeCloseTo(0, 2);
        expect(result.diffMonths).toBe(0);
        expect(result.totalExtra).toBe(0);
    });

    it('reports positive moneySaved when extra repayments reduce interest paid', () => {
        const result = calculateDebtResults({
            currentPrincipal: 100000,
            totalRepayment: 5000,
            serviceFee: 0,
            interestRate: 12,
            nextPaymentDateStr: '2026-02-01',
            repayments: [{ date: '2026-02-15', amount: 10000 }],
        });
        expect(result.moneySaved).toBeGreaterThan(0);
        expect(result.diffMonths).toBeGreaterThan(0);
        expect(result.totalExtra).toBe(10000);
    });

    it('returns baseline and actual simulation objects', () => {
        const result = calculateDebtResults({
            currentPrincipal: 50000,
            totalRepayment: 4000,
            serviceFee: 0,
            interestRate: 10,
            nextPaymentDateStr: '2026-02-01',
            repayments: [],
        });
        expect(result.baseline).toBeDefined();
        expect(result.actual).toBeDefined();
        expect(typeof result.baseline.months).toBe('number');
        expect(typeof result.baseline.endDate).toBe('object');
    });

    it('moneySaved equals difference in total costs between baseline and actual', () => {
        const result = calculateDebtResults({
            currentPrincipal: 100000,
            totalRepayment: 5000,
            serviceFee: 100,
            interestRate: 12,
            nextPaymentDateStr: '2026-02-01',
            repayments: [{ date: '2026-03-15', amount: 20000 }],
        });
        const baselineCost = result.baseline.totalInterest + result.baseline.totalFees;
        const actualCost = result.actual.totalInterest + result.actual.totalFees;
        expect(result.moneySaved).toBeCloseTo(baselineCost - actualCost, 5);
    });
});

describe('xirr', () => {
    it('converges to ~10% for a simple 1-year investment', () => {
        const cashFlows = [
            { amount: -10000, date: new Date(2025, 0, 1) },
            { amount: 11000,  date: new Date(2026, 0, 1) },
        ];
        expect(xirr(cashFlows)).toBeCloseTo(0.10, 2);
    });

    it('converges to ~9.54% for a 2-year 20% total return', () => {
        const cashFlows = [
            { amount: -10000, date: new Date(2024, 0, 1) },
            { amount: 12000,  date: new Date(2026, 0, 1) },
        ];
        // (1.2)^(1/2) - 1 ≈ 0.0954
        expect(xirr(cashFlows)).toBeCloseTo(0.0954, 2);
    });

    it('accepts a custom initial guess', () => {
        const cashFlows = [
            { amount: -10000, date: new Date(2025, 0, 1) },
            { amount: 11000,  date: new Date(2026, 0, 1) },
        ];
        expect(xirr(cashFlows, 0.5)).toBeCloseTo(0.10, 2);
    });
});

describe('CSV round-trips', () => {
    describe('budget', () => {
        it('round-trips budget data without data loss', () => {
            const data = {
                savings: 15000,
                debts: [{ id: 'x1', description: 'Car loan', amount: 3000, date: '' }],
                provisions: [{ id: 'x2', description: 'Holiday', amount: 2000, date: '2026-12-01' }],
                futureCosts: [{ id: 'x3', description: 'Laptop', amount: 1500, date: '2026-06-01' }],
            };
            const csv = generateBudgetCSV(data);
            const parsed = parseBudgetCSV(csv);
            expect(parsed.savings).toBe(15000);
            expect(parsed.debts).toHaveLength(1);
            expect(parsed.debts[0].description).toBe('Car loan');
            expect(parsed.debts[0].amount).toBe(3000);
            expect(parsed.provisions[0].date).toBe('2026-12-01');
            expect(parsed.futureCosts[0].amount).toBe(1500);
        });

        it('handles items with no date', () => {
            const csv = 'type,description,amount,date\ndebt,Test debt,500,\n';
            const parsed = parseBudgetCSV(csv);
            expect(parsed.debts).toHaveLength(1);
            expect(parsed.debts[0].amount).toBe(500);
        });

        it('parse then generate reproduces the CSV byte-for-byte', () => {
            const csv = 'type,description,amount,date\n'
                + 'savings,,15000.5,\n'
                + 'debt,Sample loan,3000,\n'
                + 'debt,Credit card,12000,\n'
                + 'provision,Holiday fund,2000,2026-12-01\n'
                + 'provision,No date yet,750,\n'
                + 'costfuturecost,Laptop,1500,2026-09-01\n'
                + 'costfuturecost,Car service,6500.25,2027-03-01\n';
            expect(generateBudgetCSV(parseBudgetCSV(csv))).toBe(csv);
        });

        it('still round-trips byte-for-byte after a type change and back', () => {
            const csv = 'type,description,amount,date\n'
                + 'savings,,15000,\n'
                + 'debt,Sample loan,3000,\n'
                + 'provision,Holiday fund,2000,2026-12-01\n'
                + 'costfuturecost,Laptop,1500,2026-09-01\n';
            const data = parseBudgetCSV(csv);
            const id = data.provisions[0].id;
            const there = changeCommitmentType(data, id, 'futureCost');
            const back = changeCommitmentType(there, id, 'provision');
            expect(generateBudgetCSV(back)).toBe(csv);
        });

        it('skips unknown row types silently', () => {
            const csv = 'type,description,amount,date\nunknown,foo,100,\nsavings,,5000,\n';
            const parsed = parseBudgetCSV(csv);
            expect(parsed.savings).toBe(5000);
            expect(parsed.debts).toHaveLength(0);
        });
    });

    describe('investments', () => {
        it('round-trips investment transactions and current values', () => {
            const data = {
                transactions: [{
                    id: 'x1', date: '2024-06-15', description: 'Buy ETF',
                    amount: 5000, type: 'TFSA', cryptoValue: ''
                }],
                currentValues: { Discretionary: 1000, TFSA: 6500, Crypto: 0 },
            };
            const csv = generateInvestmentCSV(data);
            const parsed = parseInvestmentCSV(csv);
            expect(parsed.transactions).toHaveLength(1);
            expect(parsed.transactions[0].description).toBe('Buy ETF');
            expect(parsed.transactions[0].amount).toBe(5000);
            expect(parsed.transactions[0].type).toBe('TFSA');
            expect(parsed.transactions[0].date).toBe('2024-06-15');
            expect(parsed.currentValues.TFSA).toBe(6500);
            expect(parsed.currentValues.Discretionary).toBe(1000);
        });

        it('loads an old file without Unit Trust rows as value 0 and no snapshot', () => {
            const csv = [
                'Date,Description,amount,account type,crypto_value',
                '15-01-2025,Stock,2000,Discretionary,',
                'current_value,Discretionary,2050,',
            ].join('\n');
            const r = parseInvestmentCSV(csv);
            expect(r.currentValues['Unit Trust']).toBe(0);
            expect(r.yearStartValues).toEqual({});
        });

        it('round-trips Unit Trust rows, current value and the tax-year snapshot', () => {
            const csv = [
                'Date,Description,amount,account type,crypto_value',
                '15-12-2026,10X MMF,10000,Unit Trust,',
                'current_value,Unit Trust,10060,2027-01-16',
                'year_start_value,Unit Trust,9990,2027-02-20',
            ].join('\n');
            const first = parseInvestmentCSV(csv);
            expect(first.transactions).toHaveLength(1);
            expect(first.transactions[0].type).toBe('Unit Trust');
            expect(first.currentValues['Unit Trust']).toBe(10060);
            expect(first.yearStartValues).toEqual({ 'Unit Trust': { value: 9990, date: '2027-02-20' } });
            const again = parseInvestmentCSV(generateInvestmentCSV(first));
            expect(again.currentValues).toEqual(first.currentValues);
            expect(again.currentValueDates).toEqual(first.currentValueDates);
            expect(again.yearStartValues).toEqual(first.yearStartValues);
            expect(again.transactions[0].type).toBe('Unit Trust');
        });

        it('converts DD-MM-YYYY dates to YYYY-MM-DD on parse', () => {
            const csv = 'Date,Description,amount,account type,crypto_value\n15-06-2024,Buy,5000,TFSA,\n';
            const parsed = parseInvestmentCSV(csv);
            expect(parsed.transactions[0].date).toBe('2024-06-15');
        });

        it('parseInvestmentCSV still reads a marginal_rate param row when present (legacy CSVs)', () => {
            const csv = [
                'Date,Description,amount,account type,crypto_value',
                '15-01-2025,Stock,2000,Discretionary,',
                'current_value,Discretionary,2050,',
                'param,marginal_rate,36,',
            ].join('\n');
            const r = parseInvestmentCSV(csv);
            expect(r.marginalRate).toBe(36);
        });

        it('parseInvestmentCSV defaults marginalRate to 41 when no param row is present', () => {
            const csv = [
                'Date,Description,amount,account type,crypto_value',
                '15-01-2025,Stock,2000,Discretionary,',
                'current_value,Discretionary,2050,',
            ].join('\n');
            expect(parseInvestmentCSV(csv).marginalRate).toBe(41);
        });

        it('parseInvestmentCSV does not treat a param row as a transaction', () => {
            const csv = [
                'Date,Description,amount,account type,crypto_value',
                '15-01-2025,Stock,2000,Discretionary,',
                'param,marginal_rate,36,',
            ].join('\n');
            const r = parseInvestmentCSV(csv);
            expect(r.transactions).toHaveLength(1);
            expect(r.transactions[0].description).toBe('Stock');
        });

        it('generateInvestmentCSV emits no param rows', () => {
            const data = {
                transactions: [{ id: 'x', date: '2025-01-15', description: 'Stock', amount: 2000, type: 'Discretionary', cryptoValue: '' }],
                currentValues: { Discretionary: 2050, TFSA: 0, Crypto: 0 },
                marginalRate: 31,
            };
            const csv = generateInvestmentCSV(data);
            expect(csv).not.toMatch(/^param,/m);
        });
    });

    describe('debt', () => {
        it('round-trips debt repayments only (no param rows)', () => {
            const repayments = [{ id: 'x1', date: '2026-02-15', description: 'Bonus', amount: 5000 }];
            const csv = generateDebtCSV(repayments);
            const parsed = parseDebtCSV(csv);
            expect(parsed.repayments).toHaveLength(1);
            expect(parsed.repayments[0].amount).toBe(5000);
            expect(parsed.repayments[0].description).toBe('Bonus');
            expect(csv).not.toMatch(/^param,/m);
        });

        it('parseDebtCSV still reads param rows for legacy CSVs', () => {
            const csv = [
                'Date,Description,Amount',
                'param,principal,500000',
                'param,interest_rate,11.25',
                '2026-02-15,Bonus,5000',
            ].join('\n');
            const parsed = parseDebtCSV(csv);
            expect(parsed.params.principal).toBe('500000');
            expect(parsed.params.interest_rate).toBe('11.25');
            expect(parsed.repayments).toHaveLength(1);
        });

        it('handles empty repayments list', () => {
            const csv = generateDebtCSV([]);
            const parsed = parseDebtCSV(csv);
            expect(parsed.repayments).toHaveLength(0);
        });
    });
});

describe('smoke', () => {
    it('imports all functions', () => {
        expect(typeof getUpcoming25th).toBe('function');
        expect(typeof calculateBudgetSummary).toBe('function');
        expect(typeof calculateMonthlyAllocation).toBe('function');
        expect(typeof calculateInvestmentPerformance).toBe('function');
        expect(typeof monthlyInterestFactor).toBe('function');
        expect(typeof simulateDebt).toBe('function');
        expect(typeof calculateDebtResults).toBe('function');
        expect(typeof xirr).toBe('function');
        expect(typeof parseBudgetCSV).toBe('function');
        expect(typeof generateBudgetCSV).toBe('function');
        expect(typeof parseInvestmentCSV).toBe('function');
        expect(typeof generateInvestmentCSV).toBe('function');
        expect(typeof parseDebtCSV).toBe('function');
        expect(typeof generateDebtCSV).toBe('function');
        expect(typeof fvGrow).toBe('function');
        expect(typeof realValue).toBe('function');
        expect(typeof monthsToAge).toBe('function');
        expect(typeof lumpSumTax).toBe('function');
        expect(typeof raFutureValueTwoPot).toBe('function');
        expect(typeof tfsaFutureValue).toBe('function');
        expect(typeof tfsaLifetimeContributions).toBe('function');
        expect(typeof raCommutationLumpSum).toBe('function');
        expect(typeof raMonthlyIncome).toBe('function');
        expect(typeof projectLivingAnnuityDepletion).toBe('function');
        expect(typeof parseRetirementCSV).toBe('function');
        expect(typeof generateRaTransactionsCSV).toBe('function');
        expect(typeof getDefaultRetirementParams).toBe('function');
        expect(typeof calculateRetirementSnapshot).toBe('function');
    });
});

describe('saTaxYear', () => {
    it.each([
        ['2026-02-28', '2025/26'],
        ['2027-02-28', '2026/27'],
        ['2028-02-28', '2027/28'],
        ['2028-02-29', '2027/28'],
        ['2024-02-29', '2023/24'],
        ['2026-03-01', '2026/27'],
        ['2028-03-01', '2028/29'],
        ['2026-01-01', '2025/26'],
        ['2026-12-31', '2026/27'],
        ['2099-12-01', '2099/00'],
    ])('puts %s in tax year %s (1 March to end February)', (iso, label) => {
        expect(saTaxYear(iso)).toBe(label);
    });

    it('reads the date string, not a time-zone shifted Date', () => {
        expect(saTaxYear('2026-03-01')).toBe('2026/27');
        expect(saTaxYear('2026-02-28')).toBe('2025/26');
    });

    it.each([[''], [undefined], [null], ['2026-13-01'], ['01-03-2026'], ['not a date'], ['2026-02-30']])(
        'returns an empty string for %j', (bad) => {
            expect(saTaxYear(bad)).toBe('');
        });
});

describe('taxYearLabel', () => {
    it('returns YYYY/YY for a March date (start of SA tax year)', () => {
        expect(taxYearLabel(new Date('2026-03-01'))).toBe('2026/27');
    });
    it('returns YYYY/YY for a February date (end of SA tax year)', () => {
        expect(taxYearLabel(new Date('2026-02-28'))).toBe('2025/26');
    });
    it('returns YYYY/YY for a mid-year date', () => {
        expect(taxYearLabel(new Date('2026-08-15'))).toBe('2026/27');
    });
    it('handles century rollover with leading zero', () => {
        expect(taxYearLabel(new Date('2099-12-01'))).toBe('2099/00');
    });
});

describe('parseRaCSV', () => {
    it('parses transactions and params', () => {
        const csv = `2026-03-15,monthly repayment,5000
2026-04-15,monthly repayment,5000
param,tax_refund_rate_pct,41,
param,nominal_return_pct,10,
param,future_years_to_project,10,
param,assumed_future_monthly,6000,
`;
        const result = parseRaCSV(csv);
        expect(result.transactions).toHaveLength(2);
        expect(result.transactions[0].date).toBe('2026-03-15');
        expect(result.transactions[0].description).toBe('monthly repayment');
        expect(result.transactions[0].amount).toBe(5000);
        expect(result.params.tax_refund_rate_pct).toBe(41);
        expect(result.params.nominal_return_pct).toBe(10);
        expect(result.params.future_years_to_project).toBe(10);
        expect(result.params.assumed_future_monthly).toBe(6000);
    });

    it('returns empty arrays and undefined params for empty input', () => {
        const result = parseRaCSV('');
        expect(result.transactions).toEqual([]);
        expect(result.params).toEqual({});
    });

    it('skips an optional header row', () => {
        const csv = `date,description,amount
2026-03-15,monthly repayment,5000
`;
        const result = parseRaCSV(csv);
        expect(result.transactions).toHaveLength(1);
    });

    it('tolerates blank lines', () => {
        const csv = `2026-03-15,monthly repayment,5000

param,tax_refund_rate_pct,41,
`;
        const result = parseRaCSV(csv);
        expect(result.transactions).toHaveLength(1);
        expect(result.params.tax_refund_rate_pct).toBe(41);
    });

    it('parses an actual current_value row', () => {
        const csv = `2026-03-15,monthly repayment,5000
current_value,RA,750000,
`;
        const result = parseRaCSV(csv);
        expect(result.transactions).toHaveLength(1);
        expect(result.currentValue).toBe(750000);
    });

    it('returns undefined currentValue when no row is present', () => {
        const csv = `2026-03-15,monthly repayment,5000
`;
        const result = parseRaCSV(csv);
        expect(result.currentValue).toBeUndefined();
    });

    it('preserves a zero current_value distinct from missing', () => {
        const csv = `current_value,RA,0,
`;
        const result = parseRaCSV(csv);
        expect(result.currentValue).toBe(0);
    });
});

describe('generateRaTransactionsCSV', () => {
    it('round-trips transactions (transactions only, no params)', () => {
        const transactions = [
            { id: 'a', date: '2026-03-15', description: 'monthly repayment', amount: 5000 },
            { id: 'b', date: '2026-04-15', description: 'monthly repayment', amount: 5000 },
        ];
        const csv = generateRaTransactionsCSV(transactions);
        const parsed = parseRaCSV(csv);
        expect(parsed.transactions).toHaveLength(2);
        expect(parsed.transactions[0].date).toBe('2026-03-15');
        expect(parsed.transactions[0].amount).toBe(5000);
    });

    it('emits no param rows', () => {
        const csv = generateRaTransactionsCSV([
            { id: 'a', date: '2026-03-15', description: 'monthly repayment', amount: 5000 },
        ]);
        expect(csv).not.toMatch(/^param,/m);
    });

    it('handles empty transactions list', () => {
        const csv = generateRaTransactionsCSV([]);
        expect(csv).toBe('');
    });

    it('emits a current_value row when provided', () => {
        const csv = generateRaTransactionsCSV(
            [{ id: 'a', date: '2026-03-15', description: 'monthly repayment', amount: 5000 }],
            750000,
        );
        expect(csv).toMatch(/^current_value,RA,750000,$/m);
        const parsed = parseRaCSV(csv);
        expect(parsed.transactions).toHaveLength(1);
        expect(parsed.currentValue).toBe(750000);
    });

    it('omits the current_value row when undefined', () => {
        const csv = generateRaTransactionsCSV(
            [{ id: 'a', date: '2026-03-15', description: 'monthly repayment', amount: 5000 }],
        );
        expect(csv).not.toMatch(/^current_value,/m);
    });

    it('omits the current_value row when blank string', () => {
        const csv = generateRaTransactionsCSV([], '');
        expect(csv).toBe('');
    });

    it('emits a current_value of 0 when explicitly set', () => {
        const csv = generateRaTransactionsCSV([], 0);
        expect(csv).toMatch(/^current_value,RA,0,$/m);
    });
});

describe('deriveAssumedFutureMonthly', () => {
    it('returns 0 when there are no transactions', () => {
        expect(deriveAssumedFutureMonthly([])).toBe(0);
    });

    it('returns the only amount when there is one transaction', () => {
        expect(deriveAssumedFutureMonthly([
            { date: '2026-03-15', amount: 5000 },
        ])).toBe(5000);
    });

    it('averages the most recent up-to-3 transactions', () => {
        const txs = [
            { date: '2026-01-15', amount: 3000 },
            { date: '2026-02-15', amount: 4000 },
            { date: '2026-03-15', amount: 5000 },
            { date: '2026-04-15', amount: 6000 },
        ];
        expect(deriveAssumedFutureMonthly(txs)).toBe(5000);
    });

    it('is order-independent (sorts by date internally)', () => {
        const txs = [
            { date: '2026-04-15', amount: 6000 },
            { date: '2026-01-15', amount: 3000 },
            { date: '2026-03-15', amount: 5000 },
            { date: '2026-02-15', amount: 4000 },
        ];
        expect(deriveAssumedFutureMonthly(txs)).toBe(5000);
    });
});

describe('calculateRaProjection', () => {
    const rate = 41;
    const cap = 430000;

    it('returns empty rows when no transactions and no future projection', () => {
        const today = new Date('2026-04-29');
        const result = calculateRaProjection({
            transactions: [],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 0,
            futureYearsToProject: 0,
        }, today);
        expect(result.rows).toHaveLength(0);
        expect(result.total.contributions).toBe(0);
        expect(result.total.refund).toBe(0);
    });

    it('buckets a past tax year as actual', () => {
        const today = new Date('2026-04-29');  // we are in 2026/27
        const result = calculateRaProjection({
            transactions: [
                { date: '2025-06-15', amount: 10000 },
                { date: '2025-12-15', amount: 10000 },
                { date: '2026-02-15', amount: 10000 },
            ],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 0,
            futureYearsToProject: 0,
        }, today);
        const past = result.rows.find(r => r.taxYear === '2025/26');
        expect(past).toBeTruthy();
        expect(past.status).toBe('actual');
        expect(past.contributions).toBe(30000);
        expect(past.deductible).toBe(30000);
        expect(past.refund).toBe(30000 * 0.41);
        expect(past.capHit).toBe(false);
    });

    it('caps deductible at R430k and flags capHit', () => {
        const today = new Date('2027-04-29');
        const result = calculateRaProjection({
            transactions: [
                { date: '2025-06-15', amount: 500000 },
            ],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 0,
            futureYearsToProject: 0,
        }, today);
        const past = result.rows.find(r => r.taxYear === '2025/26');
        expect(past.contributions).toBe(500000);
        expect(past.deductible).toBe(cap);
        expect(past.refund).toBe(cap * 0.41);
        expect(past.capHit).toBe(true);
    });

    it('mixes actual + projected for the current tax year', () => {
        // Current year: 2026/27 (starts 2026-03-01).
        // Today: 2026-08-15. Months remaining (after Aug → Sep..Feb) = 6.
        // 2 actual contributions of 5000, 6 projected of 5000 → year_total = 10000 + 30000 = 40000
        const today = new Date('2026-08-15');
        const result = calculateRaProjection({
            transactions: [
                { date: '2026-03-15', amount: 5000 },
                { date: '2026-04-15', amount: 5000 },
            ],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 5000,
            futureYearsToProject: 0,
        }, today);
        const cur = result.rows.find(r => r.taxYear === '2026/27');
        expect(cur).toBeTruthy();
        expect(cur.status).toMatch(/^partial/);
        expect(cur.contributions).toBe(40000);
        expect(cur.deductible).toBe(40000);
        expect(cur.refund).toBeCloseTo(40000 * 0.41, 2);
    });

    it('emits projected rows for futureYearsToProject years after current', () => {
        const today = new Date('2026-04-29');
        const result = calculateRaProjection({
            transactions: [],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 5000,
            futureYearsToProject: 3,
        }, today);
        const projected = result.rows.filter(r => r.status === 'projected');
        expect(projected).toHaveLength(3);
        expect(projected.map(r => r.taxYear)).toEqual(['2027/28', '2028/29', '2029/30']);
        projected.forEach(r => {
            expect(r.contributions).toBe(60000);
            expect(r.deductible).toBe(60000);
            expect(r.refund).toBeCloseTo(60000 * 0.41, 2);
        });
    });

    it('sums totals across all rows', () => {
        const today = new Date('2026-04-29');
        const result = calculateRaProjection({
            transactions: [
                { date: '2025-06-15', amount: 10000 },
            ],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 5000,
            futureYearsToProject: 2,
        }, today);
        const sumContribs = result.rows.reduce((s, r) => s + r.contributions, 0);
        const sumRefund   = result.rows.reduce((s, r) => s + r.refund, 0);
        expect(result.total.contributions).toBeCloseTo(sumContribs, 2);
        expect(result.total.refund).toBeCloseTo(sumRefund, 2);
    });

    it('orders rows chronologically', () => {
        const today = new Date('2026-04-29');
        const result = calculateRaProjection({
            transactions: [
                { date: '2024-06-15', amount: 1000 },
                { date: '2025-06-15', amount: 1000 },
                { date: '2026-06-15', amount: 1000 },
            ],
            taxRefundRatePct: rate,
            assumedFutureMonthly: 1000,
            futureYearsToProject: 2,
        }, today);
        const labels = result.rows.map(r => r.taxYear);
        expect(labels).toEqual(['2024/25', '2025/26', '2026/27', '2027/28', '2028/29']);
    });
});

describe('calculatePotValueToday', () => {
    it('returns 0 with no transactions', () => {
        expect(calculatePotValueToday([], 10, new Date('2026-04-29'))).toBe(0);
    });

    it('returns the principal sum when nominal rate is 0', () => {
        const txs = [
            { date: '2025-04-01', amount: 5000 },
            { date: '2026-01-01', amount: 5000 },
        ];
        expect(calculatePotValueToday(txs, 0, new Date('2026-04-29'))).toBe(10000);
    });

    it('compounds at the monthly rate from each contribution', () => {
        // R10,000 made exactly 12 months ago at 12% nominal:
        // (1+r_m)^12 = 1.12, so the value today should be 11200.
        const today = new Date('2026-04-29');
        const oneYearAgo = '2025-04-29';
        const result = calculatePotValueToday(
            [{ date: oneYearAgo, amount: 10000 }],
            12,
            today
        );
        expect(result).toBeCloseTo(11200, 0);
    });

    it('treats future-dated contributions as having grown 0 months', () => {
        const today = new Date('2026-04-29');
        const future = '2027-04-29';
        const result = calculatePotValueToday(
            [{ date: future, amount: 5000 }],
            10,
            today
        );
        expect(result).toBe(5000);
    });
});

describe('fvGrow', () => {
    it('returns pv when rate is 0', () => {
        expect(fvGrow(1000, 0, 120)).toBe(1000);
    });
    it('returns pv when months is 0', () => {
        expect(fvGrow(1000, 10, 0)).toBe(1000);
    });
    it('compounds monthly: 10% over 12 months ≈ 10%', () => {
        expect(fvGrow(1000, 10, 12)).toBeCloseTo(1100, 2);
    });
    it('compounds monthly: 10% over 24 months ≈ 21%', () => {
        expect(fvGrow(1000, 10, 24)).toBeCloseTo(1210, 1);
    });
});

describe('realValue', () => {
    it('returns nominal when cpi is 0', () => {
        expect(realValue(1000, 0, 10)).toBe(1000);
    });
    it('deflates by CPI compounded annually', () => {
        // 1000 / 1.05^10 ≈ 613.91
        expect(realValue(1000, 5, 10)).toBeCloseTo(613.91, 1);
    });
});

describe('monthsToAge', () => {
    it('returns months to a target age from today', () => {
        // DOB 1990-01-15, target age 35 → 2025-01-15. From 2024-01-15 = 12 months.
        expect(monthsToAge('1990-01-15', 35, new Date(2024, 0, 15))).toBe(12);
    });
    it('returns 0 when target is in the past', () => {
        expect(monthsToAge('1990-01-15', 30, new Date(2026, 0, 15))).toBe(0);
    });
    it('returns 0 for invalid dob', () => {
        expect(monthsToAge('', 65, new Date(2026, 0, 1))).toBe(0);
        expect(monthsToAge('not-a-date', 65, new Date(2026, 0, 1))).toBe(0);
    });
});

describe('lumpSumTax', () => {
    it('zero tax under R550k', () => {
        expect(lumpSumTax(500_000)).toBe(0);
        expect(lumpSumTax(550_000)).toBe(0);
    });
    it('18% in the R550k–R770k bracket', () => {
        expect(lumpSumTax(700_000)).toBeCloseTo((700_000 - 550_000) * 0.18, 5);
    });
    it('R39,600 + 27% in the R770k–R1.155m bracket', () => {
        expect(lumpSumTax(1_000_000)).toBeCloseTo(39_600 + (1_000_000 - 770_000) * 0.27, 5);
    });
    it('R143,550 + 36% above R1.155m', () => {
        expect(lumpSumTax(2_000_000)).toBeCloseTo(143_550 + (2_000_000 - 1_155_000) * 0.36, 5);
    });
});

describe('RETIREMENT_CONSTANTS', () => {
    it('exposes the SARS / SA-Budget hardcoded constants', () => {
        expect(RETIREMENT_CONSTANTS.RA_ACCESS_AGE).toBe(55);
        expect(RETIREMENT_CONSTANTS.TFSA_ANNUAL_CAP).toBe(46_000);
        expect(RETIREMENT_CONSTANTS.TFSA_LIFETIME_CAP).toBe(500_000);
        expect(RETIREMENT_CONSTANTS.DE_MINIMIS).toBe(360_000);
        expect(RETIREMENT_CONSTANTS.LIVING_ANNUITY_THRESHOLD).toBe(150_000);
    });
});

describe('raFutureValueTwoPot', () => {
    it('grows three components passively when no contributions', () => {
        const r = raFutureValueTwoPot({
            vestedToday: 100_000, savingsToday: 50_000, retirementToday: 100_000,
            annualRatePct: 10, extraMonthly: 0, months: 12,
        });
        expect(r.vested).toBeCloseTo(110_000, 0);
        expect(r.savings).toBeCloseTo(55_000, 0);
        expect(r.retirement).toBeCloseTo(110_000, 0);
        expect(r.total).toBeCloseTo(275_000, 0);
        expect(r.savingsPotWithdrawnGross).toBe(0);
    });

    it('splits new monthly contributions 33/67 into savings/retirement', () => {
        // 12 months, R1000 extra, 0% rate → savings += 1000*0.33*12 = 3960, retirement += 1000*0.67*12 = 8040
        const r = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 0, retirementToday: 0,
            annualRatePct: 0, extraMonthly: 1000, months: 12,
        });
        expect(r.savings).toBeCloseTo(3960, 5);
        expect(r.retirement).toBeCloseTo(8040, 5);
        expect(r.vested).toBe(0);
    });

    it('applies annual savings-pot withdrawals capped at balance', () => {
        const r = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 100_000, retirementToday: 0,
            annualRatePct: 0, extraMonthly: 0, months: 36,
            savingsPotAnnualWithdrawal: 30_000,
        });
        // 100k → after y1 -30k = 70k → after y2 -30k = 40k → after y3 -30k = 10k
        expect(r.savings).toBeCloseTo(10_000, 5);
        expect(r.savingsPotWithdrawnGross).toBeCloseTo(90_000, 5);
    });

    it('caps a too-large withdrawal at the available balance', () => {
        const r = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 5_000, retirementToday: 0,
            annualRatePct: 0, extraMonthly: 0, months: 24,
            savingsPotAnnualWithdrawal: 10_000,
        });
        expect(r.savings).toBeCloseTo(0, 5);
        expect(r.savingsPotWithdrawnGross).toBeCloseTo(5_000, 5);
    });

    it('computes net withdrawn at the configured tax rate', () => {
        const r = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 100_000, retirementToday: 0,
            annualRatePct: 0, extraMonthly: 0, months: 12,
            savingsPotAnnualWithdrawal: 30_000, taxRatePct: 30,
        });
        expect(r.savingsPotWithdrawnGross).toBeCloseTo(30_000, 5);
        expect(r.savingsPotWithdrawnNet).toBeCloseTo(21_000, 5);
        expect(r.savingsPotTaxPaid).toBeCloseTo(9_000, 5);
    });

    it('applies ZAR depreciation to offshore portion of total', () => {
        const baseline = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 0, retirementToday: 100_000,
            annualRatePct: 0, extraMonthly: 0, months: 12,
            offshorePct: 0, zarDeprePct: 2,
        });
        const offshore = raFutureValueTwoPot({
            vestedToday: 0, savingsToday: 0, retirementToday: 100_000,
            annualRatePct: 0, extraMonthly: 0, months: 12,
            offshorePct: 50, zarDeprePct: 2,
        });
        expect(baseline.total).toBeCloseTo(100_000, 5);
        // Half offshore, depreciated 2% over 1 year: 50,000*1.02 + 50,000 = 101,000
        expect(offshore.total).toBeCloseTo(101_000, 5);
    });
});

describe('tfsaFutureValue', () => {
    it('returns simple FV when option disabled', () => {
        const r = tfsaFutureValue({
            currentValue: 100_000, annualRatePct: 10, monthsToRetirement: 12, optEnabled: false,
        });
        expect(r).toBeCloseTo(110_000, 0);
    });

    it('caps annual contributions when option enabled', () => {
        // Today = 2026-03-01 (start of 2026/27 tax year). 12 months to retirement.
        // Plug 46k current-year top-up, FV grown 12 months at 0%.
        const r = tfsaFutureValue({
            currentValue: 0, annualRatePct: 0, monthsToRetirement: 12, optEnabled: true,
            transactions: [],
        }, new Date(2026, 2, 1));
        // Year 1 top-up: 46k contributed at month 0, no further years (only 12 mo horizon = ends 2027-03 which is end of current year exactly).
        expect(r).toBeCloseTo(46_000, 0);
    });

    it('respects R500k lifetime cap', () => {
        // Already contributed full lifetime → no further contributions added.
        const txs = [{ date: '2024-03-01', amount: 500_000 }];
        const r = tfsaFutureValue({
            currentValue: 600_000, annualRatePct: 0, monthsToRetirement: 120,
            optEnabled: true, transactions: txs,
        }, new Date(2026, 2, 1));
        expect(r).toBeCloseTo(600_000, 0);
    });

    it('skips current-year top-up when annual cap already hit', () => {
        const txs = [{ date: '2026-03-15', amount: 46_000 }];
        const r = tfsaFutureValue({
            currentValue: 46_000, annualRatePct: 0, monthsToRetirement: 12,
            optEnabled: true, transactions: txs,
        }, new Date(2026, 5, 1));
        // Current value 46k passive, 12 months 0% → 46k. No additional this-year top-up. Next March (still inside horizon? months=12 from June 2026 → end of horizon is June 2027; tax-year-end is March 2027 = 9 months in). At month 9, full 46k contribution → fv += 46k grown 3 months at 0% = 46k.
        expect(r).toBeCloseTo(92_000, 0);
    });
});

describe('tfsaLifetimeContributions', () => {
    it('returns zero state for empty transactions', () => {
        const r = tfsaLifetimeContributions([]);
        expect(r.contributed).toBe(0);
        expect(r.lifetimeCap).toBe(500_000);
        expect(r.remaining).toBe(500_000);
        expect(r.percentUsed).toBe(0);
    });

    it('sums transaction amounts and computes percent used', () => {
        const txs = [
            { amount: 36_000 },
            { amount: 36_000 },
            { amount: 50_000 },
        ];
        const r = tfsaLifetimeContributions(txs);
        expect(r.contributed).toBe(122_000);
        expect(r.remaining).toBe(378_000);
        expect(r.percentUsed).toBeCloseTo(24.4, 1);
    });

    it('clamps percent and remaining when over the lifetime cap', () => {
        const txs = [{ amount: 600_000 }];
        const r = tfsaLifetimeContributions(txs);
        expect(r.contributed).toBe(600_000);
        expect(r.remaining).toBe(0);
        expect(r.percentUsed).toBe(100);
    });
});

describe('raCommutationLumpSum', () => {
    it('returns zeros when commutation is off', () => {
        const r = raCommutationLumpSum(3_000_000, false);
        expect(r).toEqual({ gross: 0, tax: 0, net: 0 });
    });

    it('takes 1/3 and applies the lump-sum tax table', () => {
        // pot 3m → gross = 1m → tax = 39_600 + (1m - 770k)*0.27 = 39_600 + 62_100 = 101_700
        const r = raCommutationLumpSum(3_000_000, true);
        expect(r.gross).toBeCloseTo(1_000_000, 5);
        expect(r.tax).toBeCloseTo(101_700, 5);
        expect(r.net).toBeCloseTo(898_300, 5);
    });

    it('zero tax under R550k commutation', () => {
        // pot 1.5m → gross 500k → no tax
        const r = raCommutationLumpSum(1_500_000, true);
        expect(r.tax).toBe(0);
        expect(r.net).toBeCloseTo(500_000, 5);
    });
});

describe('raMonthlyIncome', () => {
    it('flags fullCommutation when pot is below R360k de minimis', () => {
        const r = raMonthlyIncome(300_000, 4, 18, true);
        expect(r.fullCommutation).toBe(true);
        expect(r.gross).toBe(0);
        expect(r.net).toBe(0);
    });

    it('annuitises 2/3 when commutation is on', () => {
        // pot 3m → annuitised 2m → 4% / 12 = 6,666.67
        const r = raMonthlyIncome(3_000_000, 4, 0, true);
        expect(r.gross).toBeCloseTo(6_666.67, 1);
        expect(r.net).toBeCloseTo(6_666.67, 1);
    });

    it('annuitises full pot when commutation is off', () => {
        const r = raMonthlyIncome(3_000_000, 4, 0, false);
        expect(r.gross).toBeCloseTo(10_000, 1);
    });

    it('applies tax rate to net', () => {
        const r = raMonthlyIncome(3_000_000, 4, 25, true);
        expect(r.gross).toBeCloseTo(6_666.67, 1);
        expect(r.net).toBeCloseTo(5_000, 1);
    });
});

describe('projectLivingAnnuityDepletion', () => {
    it('returns null when pot grows faster than withdrawals', () => {
        // 10% return, 4% drawdown → pot grows over time
        const r = projectLivingAnnuityDepletion(2_000_000, 10, 4, 65);
        expect(r).toBeNull();
    });

    it('flags depletion year when withdrawals exceed returns and pot dips below R150k', () => {
        // Tiny pot, high drawdown
        const r = projectLivingAnnuityDepletion(200_000, 0, 12, 65);
        expect(r).not.toBeNull();
        expect(r.ageAtThreshold).toBeGreaterThan(65);
        expect(r.potAtThreshold).toBeLessThan(150_000);
    });

    it('returns null for non-positive pot', () => {
        expect(projectLivingAnnuityDepletion(0, 10, 4, 65)).toBeNull();
        expect(projectLivingAnnuityDepletion(-100, 10, 4, 65)).toBeNull();
    });
});

describe('retirement CSV round-trip', () => {
    it('falls back to defaults when text is empty', () => {
        const p = parseRetirementCSV('');
        expect(p.dob).toBe('1985-08-08');
        expect(p.retirement_age).toBe(65);
        expect(p.withdrawal_rate_pct).toBe(4);
    });

    it('round-trips param overrides', () => {
        const csv = [
            'param,retirement_age,60,',
            'param,cpi_pct,6.5,',
            'param,opt_dutch_enabled,1,',
            'param,ra_vested_balance,250000,',
            'param,dob,1990-01-15,',
        ].join('\n');
        const parsed = parseRetirementCSV(csv);
        expect(parsed.retirement_age).toBe(60);
        expect(parsed.cpi_pct).toBe(6.5);
        expect(parsed.opt_dutch_enabled).toBe(1);
        expect(parsed.ra_vested_balance).toBe(250_000);
        expect(parsed.dob).toBe('1990-01-15');
    });

    it('ignores non-param rows silently', () => {
        const csv = 'header,row,1,\nparam,retirement_age,70,\nrandom\n';
        const parsed = parseRetirementCSV(csv);
        expect(parsed.retirement_age).toBe(70);
    });

    it('keeps default for invalid numeric values', () => {
        const csv = 'param,retirement_age,not-a-number,\n';
        const parsed = parseRetirementCSV(csv);
        expect(parsed.retirement_age).toBe(65); // unchanged
    });
});

describe('calculateRetirementSnapshot', () => {
    const baseInput = {
        params: {
            ...getDefaultRetirementParams(),
            dob: '1985-08-08',
            retirement_age: 65,
            show_real_terms: 0, // base case asserts nominal math; real-terms test overrides to 1
        },
        discretionaryToday: 100_000,
        tfsaToday: 50_000,
        cryptoToday: 20_000,
        tfsaTransactions: [],
        raPotToday: 200_000,
        raAnnualContributionLast12: 0,
    };

    it('returns sane structure with default inputs', () => {
        const r = calculateRetirementSnapshot(baseInput, new Date(2026, 4, 1));
        expect(r.ra.atRetirement.total).toBeGreaterThan(0);
        expect(r.lumpSum.projected55).toBeGreaterThan(0);
        expect(r.monthly.projected55.gross).toBeGreaterThanOrEqual(0);
        expect(r.params.retirement_age).toBe(65);
    });

    it('current funds at 55 use only liquid (no commutation, no extras)', () => {
        const r = calculateRetirementSnapshot(baseInput, new Date(2026, 4, 1));
        expect(r.lumpSum.current55).toBeCloseTo(
            r.liquid.at55.discretionary + r.liquid.at55.tfsaCurrent + r.liquid.at55.crypto, 5);
    });

    it('clamps vested balance to current RA pot', () => {
        const r = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseInput.params, ra_vested_balance: 999_999_999 },
        }, new Date(2026, 4, 1));
        expect(r.ra.vestedToday).toBeLessThanOrEqual(baseInput.raPotToday);
    });

    it('shows real-terms values when toggle is on', () => {
        const nominal = calculateRetirementSnapshot(baseInput, new Date(2026, 4, 1));
        const real = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseInput.params, show_real_terms: 1 },
        }, new Date(2026, 4, 1));
        expect(real.lumpSum.projected55).toBeLessThan(nominal.lumpSum.projected55);
    });

    it('reports deduction cap headroom from current contribution', () => {
        const r = calculateRetirementSnapshot({
            ...baseInput,
            raAnnualContributionLast12: 200_000,
        }, new Date(2026, 4, 1));
        expect(r.ra.deductionCapHeadroom).toBe(RETIREMENT_CONSTANTS.RA_DEDUCTION_CAP - 200_000);
    });

    it('changing retirement_age moves the at-retirement totals', () => {
        const withExtras = {
            ...baseInput,
            params: {
                ...baseInput.params,
                opt_ra_monthly_enabled: 1,
                opt_ra_monthly_amount: 10_000,
            },
        };
        const r60 = calculateRetirementSnapshot(
            { ...withExtras, params: { ...withExtras.params, retirement_age: 60 } },
            new Date(2026, 4, 1));
        const r65 = calculateRetirementSnapshot(
            { ...withExtras, params: { ...withExtras.params, retirement_age: 65 } },
            new Date(2026, 4, 1));
        // More contribution years → bigger pot at retirement and bigger lump sum.
        expect(r65.ra.atRetirement.total).toBeGreaterThan(r60.ra.atRetirement.total);
        expect(r65.lumpSum.atRetirement).toBeGreaterThan(r60.lumpSum.atRetirement);
    });

    it('caps RA contributions at retirement_age — early retirement leaves passive growth window to age 55', () => {
        const params = {
            ...baseInput.params,
            retirement_age: 50,
            opt_ra_monthly_enabled: 1,
            opt_ra_monthly_amount: 10_000,
        };
        const withCap = calculateRetirementSnapshot(
            { ...baseInput, params }, new Date(2026, 4, 1));
        // Sanity: pot at 55 must be >= pot at retirement (passive growth never decreases the value).
        expect(withCap.ra.at55.total).toBeGreaterThanOrEqual(withCap.ra.atRetirement.total);
        // And a hypothetical projection that ran extras all the way to 55 would beat the capped one,
        // which we approximate by comparing against a longer-retirement-age scenario.
        const noEarly = calculateRetirementSnapshot(
            { ...baseInput, params: { ...params, retirement_age: 55 } },
            new Date(2026, 4, 1));
        expect(noEarly.ra.at55.total).toBeGreaterThan(withCap.ra.at55.total);
    });

    it('Dutch pension uses configurable opt_dutch_age and opt_dutch_eur_monthly', () => {
        const baseRet = 70;
        const params = {
            ...baseInput.params,
            retirement_age: baseRet,
            opt_dutch_enabled: 1,
            opt_dutch_eur_zar: 20,
            opt_dutch_age: 67,
            opt_dutch_eur_monthly: 1200,
        };
        const r = calculateRetirementSnapshot(
            { ...baseInput, params }, new Date(2026, 4, 1));
        // retAge (70) >= dutchAge (67), so monthly atRetirement should include Dutch contribution.
        // dutchMonthlyZAR (nominal, before deflation) = 1200 * 20 = 24000.
        expect(r.monthly.dutchMonthlyZAR).toBeCloseTo(24_000, 0);
    });

    it('opt_include_* flags zero out the corresponding fund FV at every snapshot age', () => {
        const allOff = calculateRetirementSnapshot({
            ...baseInput,
            params: {
                ...baseInput.params,
                opt_include_discretionary: 0,
                opt_include_tfsa: 0,
                opt_include_crypto: 0,
            },
        }, new Date(2026, 4, 1));
        expect(allOff.liquid.atRetirement.discretionary).toBe(0);
        expect(allOff.liquid.atRetirement.tfsa).toBe(0);
        expect(allOff.liquid.atRetirement.tfsaCurrent).toBe(0);
        expect(allOff.liquid.atRetirement.crypto).toBe(0);
        expect(allOff.liquid.at55.discretionary).toBe(0);
        expect(allOff.liquid.at55.tfsa).toBe(0);
        expect(allOff.liquid.at68.crypto).toBe(0);
    });

    it('unchecking a single fund reduces lump sums but leaves the others intact', () => {
        const baseline = calculateRetirementSnapshot(baseInput, new Date(2026, 4, 1));
        const cryptoOff = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseInput.params, opt_include_crypto: 0 },
        }, new Date(2026, 4, 1));
        expect(cryptoOff.liquid.atRetirement.crypto).toBe(0);
        expect(cryptoOff.liquid.atRetirement.discretionary).toBeCloseTo(baseline.liquid.atRetirement.discretionary, 5);
        expect(cryptoOff.liquid.atRetirement.tfsa).toBeCloseTo(baseline.liquid.atRetirement.tfsa, 5);
        expect(cryptoOff.lumpSum.atRetirement).toBeLessThan(baseline.lumpSum.atRetirement);
    });

    it('lump-sum monthly drawdown is a PMT annuity sized to deplete by life_expectancy', () => {
        // Use a zero-return drawdown so the figure collapses to PV/N — easier to reason about.
        const r = calculateRetirementSnapshot({
            ...baseInput,
            params: {
                ...baseInput.params,
                retirement_age: 65,
                life_expectancy: 95,
                lump_sum_drawdown_return_pct: 0,
            },
        }, new Date(2026, 4, 1));
        const months = (95 - 65) * 12;
        expect(r.monthly.lumpSumDrawdownMonths).toBe(months);
        expect(r.monthly.lumpSumDrawdown).toBeCloseTo(r.lumpSum.atRetirement / months, 5);
    });

    it('lump-sum monthly is higher with positive drawdown return than with zero return', () => {
        const baseParams = {
            ...baseInput.params,
            retirement_age: 65,
            life_expectancy: 95,
        };
        const at0 = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseParams, lump_sum_drawdown_return_pct: 0 },
        }, new Date(2026, 4, 1));
        const at6 = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseParams, lump_sum_drawdown_return_pct: 6 },
        }, new Date(2026, 4, 1));
        expect(at6.monthly.lumpSumDrawdown).toBeGreaterThan(at0.monthly.lumpSumDrawdown);
    });

    it('max monthly equals RA monthly net plus lump-sum monthly', () => {
        const r = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseInput.params, show_real_terms: 0 },
        }, new Date(2026, 4, 1));
        expect(r.monthly.maxAt55).toBeCloseTo(r.monthly.projected55.net + r.monthly.lumpSumDrawdown, 5);
        expect(r.monthly.maxAt68).toBeCloseTo(r.monthly.projected68.net + r.monthly.lumpSumDrawdown, 5);
    });

    it('lump-sum drawdown is zero when retirement_age >= life_expectancy', () => {
        const r = calculateRetirementSnapshot({
            ...baseInput,
            params: { ...baseInput.params, retirement_age: 95, life_expectancy: 95 },
        }, new Date(2026, 4, 1));
        expect(r.monthly.lumpSumDrawdownMonths).toBe(0);
        expect(r.monthly.lumpSumDrawdown).toBe(0);
    });

    it('Dutch pension is excluded before opt_dutch_age', () => {
        const params = {
            ...baseInput.params,
            retirement_age: 60,
            opt_dutch_enabled: 1,
            opt_dutch_eur_zar: 20,
            opt_dutch_age: 70,
            opt_dutch_eur_monthly: 900,
        };
        const r = calculateRetirementSnapshot(
            { ...baseInput, params }, new Date(2026, 4, 1));
        // monthsTo68 is now monthsTo70.
        expect(r.monthsTo68).toBeGreaterThan(r.monthsToRetirement);
    });
});

describe('PUBLIC_PARAMS', () => {
    it('contains exactly the 13 public params from the design', () => {
        const expected = new Set([
            'life_expectancy',
            'lump_sum_drawdown_return_pct',
            'withdrawal_rate_pct',
            'cpi_pct',
            'return_discretionary_pct',
            'return_tfsa_pct',
            'return_crypto_pct',
            'return_ra_pct',
            'offshore_discretionary_pct',
            'offshore_tfsa_pct',
            'zar_depreciation_pct',
            'ra_savings_component_pct',
            'nominal_return_pct',
        ]);
        expect(PUBLIC_PARAMS instanceof Set).toBe(true);
        expect(PUBLIC_PARAMS.size).toBe(expected.size);
        for (const k of expected) expect(PUBLIC_PARAMS.has(k)).toBe(true);
    });
});

describe('parseConfigJSON', () => {
    it('parses a flat JSON object into the same map', () => {
        const json = '{"cpi_pct":5,"return_ra_pct":10}';
        expect(parseConfigJSON(json)).toEqual({ cpi_pct: 5, return_ra_pct: 10 });
    });

    it('preserves string values (e.g. dob)', () => {
        const json = '{"dob":"1985-08-08"}';
        expect(parseConfigJSON(json)).toEqual({ dob: '1985-08-08' });
    });

    it('returns an empty map for empty or malformed input', () => {
        expect(parseConfigJSON('')).toEqual({});
        expect(parseConfigJSON(null)).toEqual({});
        expect(parseConfigJSON('not json')).toEqual({});
    });
});

describe('generateConfigJSON', () => {
    it('emits only public params when public:true', () => {
        const map = { cpi_pct: 5, dob: '1985-08-08', return_ra_pct: 10 };
        const json = generateConfigJSON(map, { public: true });
        expect(JSON.parse(json)).toEqual({ cpi_pct: 5, return_ra_pct: 10 });
    });

    it('emits only private params when public:false', () => {
        const map = { cpi_pct: 5, dob: '1985-08-08', return_ra_pct: 10 };
        const json = generateConfigJSON(map, { public: false });
        expect(JSON.parse(json)).toEqual({ dob: '1985-08-08' });
    });

    it('round-trips through parseConfigJSON', () => {
        const map = { cpi_pct: 5, return_ra_pct: 10 };
        const json = generateConfigJSON(map, { public: true });
        expect(parseConfigJSON(json)).toEqual(map);
    });

    it('emits keys in stable sorted order', () => {
        const json = generateConfigJSON(
            { return_ra_pct: 10, cpi_pct: 5 },
            { public: true },
        );
        const order = Object.keys(JSON.parse(json));
        expect(order).toEqual(['cpi_pct', 'return_ra_pct']);
    });

    it('pretty-prints with 2-space indent', () => {
        const json = generateConfigJSON({ cpi_pct: 5 }, { public: true });
        expect(json).toBe('{\n  "cpi_pct": 5\n}');
    });
});


describe('isPastDue', () => {
    const today = new Date('2026-08-11T12:00:00');

    it('is true for yesterday', () => expect(isPastDue('2026-08-10', today)).toBe(true));
    it('is false for today', () => expect(isPastDue('2026-08-11', today)).toBe(false));
    it('is false for tomorrow', () => expect(isPastDue('2026-08-12', today)).toBe(false));
    it('is false for a blank date', () => expect(isPastDue('', today)).toBe(false));
    it('is false for an unparseable date', () => expect(isPastDue('not-a-date', today)).toBe(false));
    it('is false for a missing date', () => expect(isPastDue(undefined, today)).toBe(false));

    it('ignores the time of day on the reference date', () => {
        // Late in the day must not make today's row suddenly past due.
        expect(isPastDue('2026-08-11', new Date('2026-08-11T23:59:59'))).toBe(false);
    });
});

describe('convertFutureCostToProvision', () => {
    const today = new Date('2026-08-11T12:00:00');
    const baseData = () => ({
        savings: 100000,
        debts: [],
        provisions: [{ id: 'p1', description: 'washing machine', amount: 8500, date: '2025-09-15' }],
        futureCosts: [
            { id: 'f1', description: 'rent tax 2025', amount: 5000, date: '2026-08-08' },
            { id: 'f2', description: 'Geyser', amount: 20000, date: '2034-01-06' },
            { id: 'f3', description: 'undated', amount: 1000, date: '' },
        ],
    });

    it('moves a past-due cost into provisions with every field intact', () => {
        const out = convertFutureCostToProvision(baseData(), 'f1', today);
        expect(out.futureCosts.map(c => c.id)).toEqual(['f2', 'f3']);
        expect(out.provisions).toHaveLength(2);
        expect(out.provisions[1]).toEqual({
            id: 'f1', description: 'rent tax 2025', amount: 5000, date: '2026-08-08',
        });
    });

    it('preserves the original date rather than stamping today', () => {
        const out = convertFutureCostToProvision(baseData(), 'f1', today);
        expect(out.provisions[1].date).toBe('2026-08-08');
    });

    it('moves exactly one row: one out, one in', () => {
        const before = baseData();
        const out = convertFutureCostToProvision(before, 'f1', today);
        expect(out.futureCosts).toHaveLength(before.futureCosts.length - 1);
        expect(out.provisions).toHaveLength(before.provisions.length + 1);
    });

    it('does not mutate the input data or its arrays', () => {
        const before = baseData();
        convertFutureCostToProvision(before, 'f1', today);
        expect(before.futureCosts).toHaveLength(3);
        expect(before.provisions).toHaveLength(1);
    });

    it('leaves unrelated fields alone', () => {
        const out = convertFutureCostToProvision(baseData(), 'f1', today);
        expect(out.savings).toBe(100000);
        expect(out.debts).toEqual([]);
    });

    it('refuses a future-dated cost, returning the input by reference', () => {
        const before = baseData();
        expect(convertFutureCostToProvision(before, 'f2', today)).toBe(before);
    });

    it('refuses an undated cost', () => {
        const before = baseData();
        expect(convertFutureCostToProvision(before, 'f3', today)).toBe(before);
    });

    it('refuses an unknown id', () => {
        const before = baseData();
        expect(convertFutureCostToProvision(before, 'nope', today)).toBe(before);
    });

    it('refuses a cost dated exactly today', () => {
        const before = baseData();
        before.futureCosts.push({ id: 'f4', description: 'due today', amount: 100, date: '2026-08-11' });
        expect(convertFutureCostToProvision(before, 'f4', today)).toBe(before);
    });

    it('drops current net by the amount and leaves future net unchanged', () => {
        // The moved cost was already inside relevantFutureCosts (its date is
        // <= any future target), so only the "now" figure should move.
        const before = baseData();
        const target = new Date('2027-01-01');
        const summaryBefore = calculateBudgetSummary(
            before.savings, before.debts, before.provisions, before.futureCosts, target, today);

        const after = convertFutureCostToProvision(before, 'f1', today);
        const summaryAfter = calculateBudgetSummary(
            after.savings, after.debts, after.provisions, after.futureCosts, target, today);

        expect(summaryAfter.currentNetAmount).toBe(summaryBefore.currentNetAmount - 5000);
        expect(summaryAfter.futureNetAmount).toBe(summaryBefore.futureNetAmount);
    });
});

describe('COMMITMENT_KINDS', () => {
    it('lists the three kinds in display order', () => {
        expect(COMMITMENT_KINDS).toEqual(['debt', 'provision', 'futureCost']);
    });
});

describe('changeCommitmentType', () => {
    const baseData = () => ({
        savings: 1000,
        debts: [{ id: 'd1', description: 'Credit card', amount: 12000, date: '' }],
        provisions: [{ id: 'p1', description: 'Holiday', amount: 2000, date: '2026-12-01' }],
        futureCosts: [
            { id: 'f1', description: 'Car service', amount: 6500, date: '2027-03-01' },
            { id: 'f2', description: 'Geyser', amount: 20000, date: '2034-01-06' },
        ],
    });

    it('moves a future cost to provisions, keeping id, description, amount and date', () => {
        const out = changeCommitmentType(baseData(), 'f1', 'provision');
        expect(out.futureCosts.map(c => c.id)).toEqual(['f2']);
        expect(out.provisions[1]).toEqual({ id: 'f1', description: 'Car service', amount: 6500, date: '2027-03-01' });
    });

    it('moves a provision to future costs', () => {
        const out = changeCommitmentType(baseData(), 'p1', 'futureCost');
        expect(out.provisions).toEqual([]);
        expect(out.futureCosts[2]).toEqual({ id: 'p1', description: 'Holiday', amount: 2000, date: '2026-12-01' });
    });

    it('drops the date when moving to debt', () => {
        const out = changeCommitmentType(baseData(), 'f1', 'debt');
        expect(out.debts[1]).toEqual({ id: 'f1', description: 'Car service', amount: 6500 });
        expect('date' in out.debts[1]).toBe(false);
    });

    it('gives a debt moved to provisions an empty date', () => {
        const out = changeCommitmentType(baseData(), 'd1', 'provision');
        expect(out.debts).toEqual([]);
        expect(out.provisions[1]).toEqual({ id: 'd1', description: 'Credit card', amount: 12000, date: '' });
    });

    it('does not mutate the input data, its arrays or the moved item', () => {
        const before = baseData();
        const item = before.futureCosts[0];
        changeCommitmentType(before, 'f1', 'debt');
        expect(before.futureCosts).toHaveLength(2);
        expect(before.debts).toHaveLength(1);
        expect(item.date).toBe('2027-03-01');
    });

    it('leaves savings and untouched lists alone', () => {
        const before = baseData();
        const out = changeCommitmentType(before, 'f1', 'provision');
        expect(out.savings).toBe(1000);
        expect(out.debts).toEqual(before.debts);
    });

    it('returns the input by reference for an unknown id', () => {
        const before = baseData();
        expect(changeCommitmentType(before, 'nope', 'debt')).toBe(before);
    });

    it('returns the input by reference when the kind does not change', () => {
        const before = baseData();
        expect(changeCommitmentType(before, 'p1', 'provision')).toBe(before);
    });

    it('returns the input by reference for an unknown kind', () => {
        const before = baseData();
        expect(changeCommitmentType(before, 'p1', 'savings')).toBe(before);
    });
});

describe('summariseCommitments', () => {
    it('counts and totals each kind and all of them', () => {
        const out = summariseCommitments({
            savings: 5,
            debts: [{ id: 'd1', amount: 100 }, { id: 'd2', amount: '' }],
            provisions: [{ id: 'p1', amount: '250.5' }],
            futureCosts: [{ id: 'f1', amount: 1000 }, { id: 'f2', amount: 50 }, { id: 'f3', amount: 'x' }],
        });
        expect(out.count).toEqual({ all: 6, debt: 2, provision: 1, futureCost: 3 });
        expect(out.total).toEqual({ all: 1400.5, debt: 100, provision: 250.5, futureCost: 1050 });
    });

    it('is all zeros for an empty budget', () => {
        const out = summariseCommitments({ savings: 0, debts: [], provisions: [], futureCosts: [] });
        expect(out.count).toEqual({ all: 0, debt: 0, provision: 0, futureCost: 0 });
        expect(out.total).toEqual({ all: 0, debt: 0, provision: 0, futureCost: 0 });
    });
});

describe('parseQuickAdd', () => {
    const ok = (kind, description, amount, date = '') => ({ kind, description, amount, date });
    it.each([
        ['car service 6.5k mar 2027', ok('futureCost', 'Car service', 6500, '2027-03-01')],
        ['credit card 12000 debt', ok('debt', 'Credit card', 12000)],
        ['school fees 45k 2027-01-15', ok('futureCost', 'School fees', 45000, '2027-01-15')],
        ['2027 budget review 5k', ok('futureCost', '2027 budget review', 5000)],
        ['Provision holiday R 20,000 dec 2026', ok('provision', 'Holiday', 20000, '2026-12-01')],
        ['DEBT store account 1,250.50', ok('debt', 'Store account', 1250.5)],
        ['new geyser 20000 January 2034', ok('futureCost', 'New geyser', 20000, '2034-01-01')],
        ['  tyres    8k   sep 2027  ', ok('futureCost', 'Tyres', 8000, '2027-09-01')],
        ['car 2000', ok('futureCost', 'Car', 2000)],
        ['bike 2026 3000', ok('futureCost', 'Bike 2026', 3000)],
        ['laptop 1.2m', ok('futureCost', 'Laptop', 1200000)],
        ['laptop R15000', ok('futureCost', 'Laptop', 15000)],
        ['debts are bad 500', ok('futureCost', 'Debts are bad', 500)],
        ['medical 3k 2027-02-30', ok('futureCost', 'Medical 2027-02-30', 3000)],
        ['flights 9k provision 2027-06-01', ok('provision', 'Flights', 9000, '2027-06-01')],
    ])('parses %j', (text, expected) => {
        expect(parseQuickAdd(text)).toEqual(expected);
    });

    it('drops a date typed on a debt (debts have no due date)', () => {
        expect(parseQuickAdd('car loan 50k debt 2027-01-01')).toEqual(ok('debt', 'Car loan', 50000));
    });

    it('takes the first amount when several are typed', () => {
        expect(parseQuickAdd('rates 1500 300')).toEqual(ok('futureCost', 'Rates 300', 1500));
    });

    it.each([
        ['', { error: 'empty', missing: ['description', 'amount'] }],
        ['   ', { error: 'empty', missing: ['description', 'amount'] }],
        ['car service', { error: 'missing', missing: ['amount'] }],
        ['6.5k mar 2027', { error: 'missing', missing: ['description'] }],
        ['debt', { error: 'missing', missing: ['description', 'amount'] }],
        ['mar 2027', { error: 'missing', missing: ['description', 'amount'] }],
    ])('reports what is missing for %j', (text, expected) => {
        expect(parseQuickAdd(text)).toEqual(expected);
    });

    it('treats non-string input as empty', () => {
        expect(parseQuickAdd(undefined)).toEqual({ error: 'empty', missing: ['description', 'amount'] });
    });
});

// A comma inside a free-text description would split the CSV row, so the
// generators write it as ";" (comma-free data is unchanged byte-for-byte).
describe('CSV generators replace commas in descriptions', () => {
    it('generateBudgetCSV', () => {
        const csv = generateBudgetCSV({
            savings: 100,
            debts: [{ description: 'Loan, car', amount: 10 }],
            provisions: [{ description: 'Tax, VAT, PAYE', amount: 20, date: '2026-12-01' }],
            futureCosts: [{ description: 'Trip, NL', amount: 30, date: '2027-01-01' }],
        });
        expect(csv).toBe('type,description,amount,date\n'
            + 'savings,,100,\n'
            + 'debt,Loan; car,10,\n'
            + 'provision,Tax; VAT; PAYE,20,2026-12-01\n'
            + 'costfuturecost,Trip; NL,30,2027-01-01\n');
        const back = parseBudgetCSV(csv);
        expect(back.debts[0].amount).toBe(10);
        expect(back.provisions[0].date).toBe('2026-12-01');
    });

    it('generateInvestmentCSV', () => {
        const csv = generateInvestmentCSV({
            transactions: [{ date: '2025-01-15', description: 'ETF, monthly', amount: 500, type: 'TFSA' }],
            currentValues: { TFSA: 600 },
        });
        expect(csv).toBe('Date,Description,amount,account type,crypto_value\n'
            + '15-01-2025,ETF; monthly,500,TFSA,\n'
            + 'current_value,TFSA,600,\n');
        expect(parseInvestmentCSV(csv).transactions[0].type).toBe('TFSA');
    });

    it('generateDebtCSV', () => {
        const csv = generateDebtCSV([{ date: '2025-05-31', description: 'Bonus, May', amount: 4000 }]);
        expect(csv).toBe('Date,Description,Amount\n2025-05-31,Bonus; May,4000\n');
        expect(parseDebtCSV(csv).repayments[0].amount).toBe(4000);
    });

    it('generateRaTransactionsCSV', () => {
        const csv = generateRaTransactionsCSV(
            [{ date: '2025-03-01', description: 'Top-up, annual', amount: 1000 }], 5000);
        expect(csv).toBe('2025-03-01,Top-up; annual,1000\ncurrent_value,RA,5000,\n');
        expect(parseRaCSV(csv).transactions[0].amount).toBe(1000);
    });
});
