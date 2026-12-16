# Unit Trust (Money Market) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Unit Trust" (money market) investment account whose card reports interest earned, interest-exemption use and interest tax, compared with 6% savings and the bond. The account also shows up in the Overview, History and the Budget money comparison.

**Architecture:** Pure maths goes in a new `src/calc/unit-trust.js`, exported through the `src/calculations.js` barrel. Data rides in the existing `investments.csv`: a new account type plus a `year_start_value` row. Settings ride in the existing config map. The UI adds a fourth card on the Investments tab, rendered by its own function in `src/app/investments.js`.

**Tech Stack:** Vanilla ES modules, Tailwind, Vitest + happy-dom (`npm test`).

**Spec:** `docs/specs/2026-12-16-unit-trust-money-market-design.md`

## Global Constraints

- Work on branch `dev` only. Commit after each task. Never commit to `main`.
- Never touch `/Users/sanderwiersma/Documents/budget_backups/` or the backup logic in `src/server.py`.
- Never POST to real save endpoints. Tests use stubbed fetch and test mode (key prefix `test_`).
- The account type string is exactly `Unit Trust`. The key in lower-case holdings and categories is `unittrust`.
- `INTEREST_EXEMPTION_UNDER_65 = 23_800` and `INTEREST_EXEMPTION_65_PLUS = 34_500`, both in `src/calc/sa-tax.js`.
- No capital gains tax is shown on the Unit Trust card.
- Reinvested interest is never counted as invested. Invested = the sum of the ledger amounts.
- Config keys: `ut_yield_pct` (blank means no projection; the comparison falls back to 7) and `ut_other_interest_annual` (default 0). Both are private, so they stay out of `PUBLIC_PARAMS`. The marginal rate reuses `marginal_rate`.
- Unit Trust is **not** added to the Retirement projection.
- The colour is teal `#14b8a6` (Tailwind `teal-500`) everywhere: the chip, History and the comparison bar.
- Baseline: `npm test` shows 641 passing tests before Task 1.

## Review Focus

1. **A CSV with no Unit Trust rows** (the user's real file today). It must load with value 0, an empty `yearStartValues`, and no new UI errors. Tested in Task 2.
2. **A deposit after the 1 March snapshot.** It must not count as this year's interest. Tested in Task 1.
3. **A value entered on 28/29 Feb, then the next one in March.** The snapshot must roll over exactly once, and a newer snapshot must never be overwritten by an older one. Tested in Task 2.
4. **No bond on the Debt tab, or no yield entered.** The bond line and the projection must be hidden, not shown as R0 or NaN. Tested in Task 1 (null fields) and Task 4 (hidden rows).
5. **Other interest above the exemption.** All Unit Trust interest is taxed, and "exemption left" shows R0, never a negative figure. Tested in Task 1.

---

### Task 1: Unit Trust maths

**Files:**
- Modify: `src/calc/sa-tax.js` (add the two exemption constants under the CGT constants, with a comment citing the SARS interest exemption)
- Create: `src/calc/unit-trust.js`
- Modify: `src/calculations.js` (add `export * from './calc/unit-trust.js';`)
- Test: `tests/unit-trust.test.js`

**Interfaces:**
- Consumes: `calculateInvestmentPerformance` (calc/investment.js), `daysToTaxYearEnd`, `taxYearEndIso` (calc/sa-tax.js)
- Produces:
  - `calculateUnitTrustPerformance({ transactions, currentValue, yearStart, todayIso, marginalRatePct, otherInterestAnnual = 0, yieldPct = null, bondRatePct = null })`, where `yearStart` is `{ value, date } | null`. It returns every field of `calculateInvestmentPerformance(transactions, currentValue, new Date(todayIso + 'T00:00:00'), 0)`, with `estimatedTax` set to `interestTax`, plus:
    - `windowStart` (ISO: `yearStart.date`, or the earliest deposit date, or null)
    - `interestThisYear`
    - `exemptionAvailable`
    - `exemptionLeft`
    - `exemptionUsedPct`
    - `interestTax`
    - `projectedYearInterest` and `projectedYearTax` (null when no yield)
    - `bondSaving` and `netVsBond` (null when no bond)
  - `rollYearStart({ prevValue, prevDate, yearStart, todayIso })`, which returns `{ value, date } | null`.

The formulas (from the spec):
```
deposits since window = sum(amount where !yearStart || date > yearStart.date)
interestThisYear      = max(0, currentValue − (yearStart?.value ?? 0) − deposits since window)
exemptionAvailable    = max(0, INTEREST_EXEMPTION_UNDER_65 − otherInterestAnnual)
exemptionLeft         = max(0, exemptionAvailable − interestThisYear)
exemptionUsedPct      = INTEREST_EXEMPTION_UNDER_65 > 0 ? (INTEREST_EXEMPTION_UNDER_65 − exemptionLeft) / INTEREST_EXEMPTION_UNDER_65 × 100 : 0
interestTax           = max(0, interestThisYear − exemptionAvailable) × marginalRatePct/100
projectedYearInterest = interestThisYear + currentValue × yieldPct/100 × daysToTaxYearEnd(todayIso)/365   (yieldPct > 0 only)
projectedYearTax      = max(0, projectedYearInterest − exemptionAvailable) × marginalRatePct/100
bondSaving            = Σ amount × ((1 + bondRatePct/1200)^(daysHeld/30.4375) − 1)               (bondRatePct > 0 only)
netVsBond             = absoluteReturn − interestTax − bondSaving
```
`rollYearStart`: return `{ value: prevValue, date: prevDate }` when `prevDate` is set and `taxYearEndIso(prevDate) < taxYearEndIso(todayIso)` and (`!yearStart` or `yearStart.date < prevDate`). Otherwise return `yearStart` unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/unit-trust.test.js`:
  - `first month, no snapshot`: one deposit `{date:'2026-12-16', amount:10000, type:'Unit Trust'}`, value 10060, today `'2027-01-16'`, rate 41, bond 10.75. Expect `interestThisYear` 60, `interestTax` 0, `exemptionLeft` 23740, `windowStart` `'2026-12-16'`, `bondSaving` toBeCloseTo(91.25, 1), `netVsBond` toBeCloseTo(-31.25, 1), and `projectedYearInterest` null.
  - `deposit after snapshot is not interest`: yearStart `{value:400000, date:'2027-02-25'}`, deposits `2026-12-16` 10000 and `2027-03-10` 50000, value 480000, today `'2027-12-01'`, other 5000, rate 41. Expect `interestThisYear` 30000, `exemptionAvailable` 18800, `interestTax` toBeCloseTo(4592, 2), `exemptionLeft` 0.
  - `other interest above exemption`: other 30000, interestThisYear 1000. Expect `exemptionAvailable` 0, `exemptionLeft` 0, `interestTax` 410.
  - `projection`: the first case with `yieldPct: 7`. Expect `projectedYearInterest` toBeCloseTo(142.96, 1) (43 days left) and `projectedYearTax` 0.
  - `no bond, no deposits`: `bondSaving` and `netVsBond` are null. Empty transactions give `interestThisYear` 0 and `windowStart` null.
  - `rollYearStart`:
    - prev `2027-02-20`, today `2027-03-05`, no yearStart: returns the prev value and date
    - same tax year (`2027-02-28` → `2027-02-28`): returns null
    - leap year (`2028-02-29` → `2028-03-01`): rolls over
    - an existing yearStart dated after prev: kept as is

- [ ] **Step 2: Run** `npx vitest run tests/unit-trust.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the constants, `unit-trust.js` and the barrel export, following the formulas above.
- [ ] **Step 4: Run** `npx vitest run tests/unit-trust.test.js`. Expected: PASS. Then run `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(unit-trust): interest, exemption, tax and bond maths`.

### Task 2: CSV storage and snapshot rollover data

**Files:**
- Modify: `src/calc/investment.js` (`parseInvestmentCSV` and `generateInvestmentCSV`)
- Modify: `db/test/transactions/investments.csv` and `db/examples/transactions/investments.csv` (if present). Add a sample Unit Trust deposit and a `current_value,Unit Trust,…` row with sample numbers. **Do not edit `db/transactions/investments.csv`.**
- Test: `tests/calculations.test.js` (in the existing investment CSV describe block)

**Interfaces:**
- Produces: `parseInvestmentCSV(text)` also returns `yearStartValues: { [account]: { value, date } }`, and `currentValues` always has a `'Unit Trust'` key (default 0). `generateInvestmentCSV(data)` writes `year_start_value,<account>,<value>,<date>` for each entry in `data.yearStartValues || {}`, after the `current_value` rows.

- [ ] **Step 1: Write the failing tests:**
  - `old file without Unit Trust`: an existing-format CSV parses to `currentValues['Unit Trust'] === 0` and `yearStartValues` deep-equals `{}`.
  - `round-trip`: a CSV containing `15-12-2026,10X MMF,10000,Unit Trust,`, `current_value,Unit Trust,10060,2027-01-16` and `year_start_value,Unit Trust,9990,2027-02-20` parses, then generates and parses again to the same `currentValues`, `currentValueDates` and `yearStartValues`. The Unit Trust transaction keeps `type === 'Unit Trust'`.
- [ ] **Step 2: Run** `npx vitest run tests/calculations.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the parse branch for `cols[0] === 'year_start_value'` (only when the value parses and the date is ISO), the `'Unit Trust': 0` default, and the generate rows.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(unit-trust): store Unit Trust value and tax-year snapshot in investments.csv`.

### Task 3: Ledger account, quick-add, chip colour, History

**Files:**
- Modify: `src/lib/quick-add.js` (`INVESTMENT_KEYWORDS` gains `ut`, `unit`, `unittrust` and `mmf` → `'Unit Trust'`)
- Modify: `src/app/investments.js` (`ACCOUNTS` becomes `['Discretionary', 'TFSA', 'Crypto', 'Unit Trust']`)
- Modify: `src/styles/app.css` (`.account-chip[data-value="Unit Trust"]` in teal, mirroring the Crypto rule), then run `npm run build:css` if the Tailwind classes changed
- Modify: `src/charts/chart_history.js` (`HISTORY_CATEGORIES` gains `{ key: 'unittrust', name: 'Unit Trust', color: '#14b8a6' }` after crypto)
- Modify: `src/app/history.js` (`INV_KEY['Unit Trust'] = 'unittrust'`, a `unittrust: 0` bucket, and a table column after Crypto following the existing column pattern)
- Test: `tests/quick-add.test.js`, `tests/investments-ledger.test.js`

- [ ] **Step 1: Write the failing tests:**
  - quick-add: `parseInvestmentQuickAdd('mmf 10x deposit 10000', { today: '2026-12-16' })` gives `account: 'Unit Trust'`, amount 10000 and btc `''`. `'ut top up 5k'` gives `'Unit Trust'`.
  - ledger: the account select has a `Unit Trust` option, and there is a filter chip labelled `Unit Trust (`. Extend the existing chip-colour assertion so every `ACCOUNTS` value has a CSS rule and a `HISTORY_CATEGORIES` entry.
- [ ] **Step 2: Run** `npx vitest run tests/quick-add.test.js tests/investments-ledger.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the edits listed above.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(unit-trust): Unit Trust account in ledger, quick-add and History`.

### Task 4: Unit Trust card on the Investments tab

**Files:**
- Modify: `src/budget_calculator.html`. Change the Portfolio Performance grid (line ~385) to `grid-cols-1 md:grid-cols-2 xl:grid-cols-4`, and add the Unit Trust card after the Crypto card. Copy the card structure and classes of the existing cards; the copy and layout follow the sketch in the spec.
- Modify: `src/app/investments.js`
- Test: `tests/investments-ledger.test.js`, or a new `tests/unit-trust-card.test.js` using the same happy-dom harness

**Interfaces:**
- Consumes: `calculateUnitTrustPerformance`, `rollYearStart` (Task 1); `yearStartValues` (Task 2); `getConfigMap`/`setConfig` (persistence.js); `renderPerformancePanel` (lib/perf-panel.js).
- Element ids:

  | Element | Id |
  |---|---|
  | current value input | `val-unittrust` |
  | yield input | `ut-yield` |
  | other-interest input | `ut-other-interest` |
  | invested | `inv-unittrust` |
  | interest earned | `gain-money-unittrust` |
  | gain % | `gain-unittrust` |
  | annualised | `ann-unittrust` |
  | savings comparison | `savings-gain-unittrust` |
  | net vs savings | `net-savings-unittrust` |
  | estimated tax | `tax-unittrust` |
  | bond row (hidden when null) | `ut-bond-row` |
  | net vs bond | `ut-net-bond` |
  | bond rate label | `ut-bond-rate` |
  | window start date | `ut-window-start` |
  | interest this year | `ut-interest-year` |
  | exemption bar | `ut-excl-bar` |
  | exemption % | `ut-excl-pct` |
  | exemption left | `ut-excl-left` |
  | projection row (hidden when null) | `ut-projection` |
  | help popover | `ut-help` |

**Behaviour:**
- `emptyInvestmentData()` gains `'Unit Trust': 0` and `yearStartValues: {}`. Both load paths copy `parsed.yearStartValues`.
- The `bindAmountInput` setter for `Unit Trust` first sets `investmentData.yearStartValues['Unit Trust'] = rollYearStart({ prevValue, prevDate, yearStart, todayIso: todayISO() })` (dropping the key when null), then runs the existing set/date/save/onStateChanged flow.
- `ut-yield` and `ut-other-interest` save via `setConfig('ut_yield_pct' | 'ut_other_interest_annual', value)`, then re-render.
- `renderUnitTrustCard()` runs from `updatePerformanceDisplay()`. It reads the bond the same way `compareAssumptions` in `app/budget.js` does (`cfg.current_balance > 0` and `cfg.interest_rate > 0`). It sets the gain label to "Interest earned". The bar colour thresholds match `updateCgtExclusionDisplay`.
- The `ut-help` popover copy: interest is taxed as income, not CGT; the R23,800 exemption is shared with all interest (bank included); 10X sends an IT3(b); this is an estimate, not tax advice.

- [ ] **Step 1: Write the failing DOM tests** (stubbed fetch, test mode, sample CSV with one Unit Trust deposit of 10000 on `2026-12-16`; freeze the date with `vi.setSystemTime(new Date('2027-01-16T10:00:00'))`):
  - After load, `#inv-unittrust` shows `R 10,000.00`.
  - Typing 10060 into `#val-unittrust` makes `#gain-money-unittrust` show `+R 60.00`, `#ut-excl-left` show `23,740` and `#tax-unittrust` show `R 0.00`.
  - With no bond config, `#ut-bond-row` has class `hidden`. With no yield, `#ut-projection` has class `hidden`. Setting `#ut-yield` to 7 un-hides it.
  - Rollover: load with `current_value,Unit Trust,9990,2027-02-20`, set the system time to `2027-03-05` and enter 10100. The saved CSV body (captured from the stubbed `test_transactions_investments` POST) contains `year_start_value,Unit Trust,9990,2027-02-20`.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** the markup and `src/app/investments.js` changes as specified.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(unit-trust): Unit Trust card with interest exemption and tax`.

### Task 5: Overview balance sheet and mix

**Files:**
- Modify: `src/calc/overview.js`:
  - `buildBalanceSheet` adds `{ key: 'unittrust', label: 'Unit Trust', value, asOf: dates['Unit Trust'], tab: 'investment' }` after Crypto, **only when the value is > 0**
  - `splitHolding`: type `unittrust → 'cash'`, tax `unittrust → 'taxable'`
  - `MIX_LENSES` labels:

    | Group | New label |
    |---|---|
    | `cash` | `'Cash (provisions, money market)'` |
    | `days` | `'Within days (provisions, money market, Discretionary, crypto)'` |
    | `taxable` | `'Taxable growth (provisions, money market, Discretionary, crypto)'` |
- Modify: `src/app/overview.js` (`gather()` passes `unitTrust: inv.currentValues['Unit Trust']`)
- Test: `tests/overview-calc.test.js`

- [ ] **Step 1: Write the failing tests:**
  - `buildBalanceSheet({ ...SHEET_INPUT, unitTrust: 10_000 })` has a `unittrust` holding with asOf from `investmentDates['Unit Trust']`, and its assets go up by 10,000.
  - Leaving out `unitTrust` gives no `unittrust` holding.
  - `groupHoldings` puts the 10,000 in `cash` (type), `days` (access), `taxable` (tax) and `zar` (currency).
- [ ] **Step 2: Run** `npx vitest run tests/overview-calc.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Update any existing assertions on the three renamed labels.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(overview): count Unit Trust as cash`.

### Task 6: Budget money comparison row

**Files:**
- Modify: `src/calc/compare.js` (`compareDestinations` reads `input.moneyMarketYieldPct`)
- Modify: `src/app/budget.js`:
  - `compareAssumptions` passes `moneyMarketYieldPct`: `parseFloat(cfg.ut_yield_pct)` when finite, else 7
  - `DEST_COLOR.moneymarket = 'bg-teal-500'`
  - the assumptions caption mentions `money market Y%`
- Test: `tests/compare.test.js`

The row:
```
key 'moneymarket', label 'Money market unit trust'
value = A × (1 + y/100 × (1 − m/100))^n
flags [{ text: 'Interest taxed yearly', tone: 'muted' }, { text: 'Cash within days', tone: 'good' }]
```

- [ ] **Step 1: Write the failing test:** for `{ amount: 10000, years: 5, moneyMarketYieldPct: 7, marginalRatePct: 41 }`, the `moneymarket` row value is toBeCloseTo(10000 × 1.0413^5, 0) (≈ 12,243). Update the existing row-count assertions.
- [ ] **Step 2: Run** `npx vitest run tests/compare.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(compare): money market destination`.

### Task 7: Specs and end-to-end check

**Files:**
- Modify: `docs/specs/core-requirements.md`:
  - domain concept: Unit Trust (money market) is interest income
  - formulas from Task 1
  - hard requirements: no CGT on this card, reinvested interest never counts as invested, not part of Retirement
- Modify: `docs/specs/functional-requirements.md`:
  - the card and its inputs
  - quick-add keywords
  - snapshot rollover
  - Overview groups, History column, comparison row

- [ ] **Step 1: Update** both specs.
- [ ] **Step 2: Run** `npm test`. Expected: all pass (641 plus the new tests).
- [ ] **Step 3: Manual check in test data mode** (never real data). Start the app as in `readme.md` and switch to test mode. Add `mmf 10x deposit 10000` and enter a current value. Check:
  - the card figures
  - the hidden bond and projection rows
  - the Overview mix groups
  - the History column
  - the comparison row

  Confirm that only `test_` save keys are hit in the network log.
- [ ] **Step 4: Commit** `docs(specs): Unit Trust money market account`.
