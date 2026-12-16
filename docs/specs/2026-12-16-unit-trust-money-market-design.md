# Unit Trust (Money Market) Account — Design

Status: draft for approval · 2026-12-16

## Intent and why

The user opened a 10X unit trust in December 2026 with a R10,000 lump sum: the
**10X Money Market Fund, Class A**, with income distributions reinvested,
funded from savings. It is **parked cash**: an emergency/opportunity buffer
that earns more than a bank account, not a long-term growth holding.

The tool should show this money next to Discretionary, TFSA and Crypto, and
answer the three questions parked cash raises:

1. **Is it earning its keep?** Interest earned vs a 6% savings account and vs
   paying the same money into the bond.
2. **How much will be taxed?** Interest income above the annual interest
   exemption is taxed at the marginal rate — not CGT.
3. **How fast can I reach it?** It counts as cash, available within days.

## What the 10X agreement tells us (and what it doesn't change)

- Fund: 10X Money Market Fund, Class A; lump sum, source of funds "Savings";
  income reinvested.
- Class C fee-free promotions: contributions may sit in Class C during a
  promotion and switch to Class A afterwards **with no CGT and no fee**. The
  tool ignores the class — the current value the user enters already reflects
  whatever class and fees apply.
- Fees (TER) are not modelled separately for the same reason.
- The agreement holds personal data (ID, bank details, tax number). **None of
  it is stored in the app.**

## Domain: why this is not the Discretionary card with a new label

- A money market fund keeps its unit price at about R1. **All growth is
  interest**, paid out monthly and (here) reinvested as new units.
- Reinvested distributions are **income, not contributions**. Deposits in the
  ledger are only money the user put in; growth = current value − net deposits.
- Tax: interest is **income tax**, not capital gains. SARS gives an annual
  **interest exemption** (R23,800 under 65; R34,500 for 65+) that is
  **shared across all interest** the person earns (bank savings included).
  Interest above it is taxed at the marginal rate. 10X issues an IT3(b) each
  tax year. CGT on a money market fund is effectively nil and is not shown.
- Tax years run 1 March – end February (`taxYearEndIso` in `sa-tax.js`).

## Goals

- New investment account **"Unit Trust"** in the existing Investments ledger.
- A **Unit Trust card** in Portfolio Performance showing invested, current
  value, interest earned, annualised yield, vs 6% savings, vs bond, interest
  earned this tax year, exemption left, and estimated interest tax.
- Unit Trust included in the Overview balance sheet and portfolio-mix lenses
  as cash.
- A "Money market" destination in the Budget tab money comparison.
- Specs (`core-requirements.md`, `functional-requirements.md`) updated.

## Non-goals

- Multiple funds or equity unit trusts (CGT-taxed). If added later, the account
  would grow a per-fund "taxed as interest / capital gains" flag.
- Logging monthly distributions as rows (Option 2 — deferred; the data model
  below doesn't block it).
- Exact IT3(b) reconciliation; the figure is an estimate.
- Unit Trust in the **Retirement projection** (parked cash is expected to be
  spent; it is not a retirement pool). *My call — easy to add later as a pool
  with an include toggle.*
- Age-based exemption switching (user is under 65; the 65+ constant is stored
  for later).
- Fees / TER, class switches, dividend withholding tax.

## Anti-goals

- Showing CGT on this card, or showing R0 tax because the CGT exclusion covers
  it — that would be confidently wrong.
- Counting reinvested interest as "invested", which would make the gain read 0.
- Any change to backup logic, real save endpoints in tests, or storing the
  user's personal details from the agreement.

## Approaches (decided)

1. **New "Unit Trust" account in the existing Investments ledger — chosen.**
   Deposits are ledger rows; the user updates the current value from the 10X
   app. Interest = value − deposits; this tax year's interest from a value
   snapshot at the tax-year boundary. Minimal new data entry, matches how the
   other three accounts work; interest is only as fresh as the last value
   entered and is an estimate.
2. Same, plus each monthly distribution logged as an "Income" row — exact
   per-tax-year interest, ~12 extra rows a year. Deferred.
3. Separate tab modelled on the RA tab — most detailed, but a second ledger for
   one fund. Overkill for parked cash.

The user picked **1**.

## Design

### Data

`db/transactions/investments.csv` (and the `test` / `examples` copies):

- Account type value **`Unit Trust`** on transaction rows (deposits positive,
  withdrawals negative — same convention as other accounts).
- `current_value,Unit Trust,<value>,<iso date>` — same as other accounts.
- New row: `year_start_value,Unit Trust,<value>,<iso date>` — the value
  snapshot that "this tax year's interest" is measured from. Absent = no
  snapshot (measure from first deposit, value 0).

`parseInvestmentCSV` / `generateInvestmentCSV`:

- `currentValues` gains `'Unit Trust': 0`; older files without the row load as
  0 (no migration needed).
- Parse and write `year_start_value` into `investmentData.yearStartValues`
  (`{ 'Unit Trust': { value, date } }`).

Config (`config.private.json`, via `setConfig`):

- `ut_other_interest_annual` — estimated other interest per year (e.g. bank
  savings), uses the exemption first. Default 0.
- `ut_yield_pct` — current fund yield from the 10X fact sheet, used for the
  year-end projection and the money comparison. Default empty → projection
  hidden; comparison falls back to 7.
- Marginal rate: reuse the existing `marginal_rate` key (already shown on the
  Discretionary card). One rate for both cards.

### Snapshot rollover

When the user sets a new Unit Trust current value and the **previous** value's
date falls in an earlier tax year than today, first copy the previous value
and its date into `year_start_value` (if that row is older or missing). This
makes the snapshot the last value entered before 1 March. The card labels the
interest window honestly: "Interest since 21 Feb 2027".

First tax year (no snapshot): window starts at the first deposit, value 0.

### Calculations (`src/calc/unit-trust.js`, new)

Constants in `sa-tax.js`:
`INTEREST_EXEMPTION_UNDER_65 = 23_800`, `INTEREST_EXEMPTION_65_PLUS = 34_500`.

`calculateUnitTrustPerformance({ transactions, currentValue, yearStart,
marginalRatePct, otherInterestAnnual, yieldPct, bondRatePct, today })` returns:

- Everything `calculateInvestmentPerformance(txs, value, today, 0)` returns
  (invested, gain, % gain, annualised, 6% savings, net vs savings) — reused so
  the shared perf panel renders it. "Gain" is labelled **Interest earned**.
- `interestThisYear = currentValue − snapshotValue − netDepositsSince(snapshotDate)`
  (never < 0).
- `exemptionLeft = max(0, EXEMPTION − otherInterestAnnual − interestThisYear)`.
- `interestTax = max(0, interestThisYear − max(0, EXEMPTION − otherInterestAnnual)) × marginal`.
- `projectedYearInterest` (only when `yieldPct` set):
  `interestThisYear + currentValue × yieldPct/100 × daysToTaxYearEnd/365`, and
  the matching projected tax.
- `bondSaving` (only when a bond exists: config `current_balance` > 0 and
  `interest_rate` > 0, the same test `compareAssumptions` in `app/budget.js`
  uses): interest the same deposits would have saved on the bond, per deposit
  `amount × ((1 + bondRate/1200)^(months held) − 1)` (negative amounts =
  withdrawals reduce it the same way), untaxed.
  `netVsBond = interestEarned − interestTax − bondSaving`. An approximation:
  it charges only this tax year's estimated tax.

Edge cases: no deposits → all zeros; value not yet entered → card shows
"Enter current value"; negative growth (shouldn't happen in money market) →
shown as-is, tax 0.

### Investments tab UI

New fourth card "Unit Trust" (grid becomes 2×2 on md, 4 across on xl), same
styling as the others. Text sketch:

```
Unit Trust · money market
Current value  [ R 10,054.20 ]   updated 3 Jan
Invested        R 10,000.00
Interest earned +R 54.20        Annualised  +7.1%
───────────────────────────────────────────────
6% savings would be       +R 45.10
Net vs savings            +R  9.10
vs paying into bond       −R 30.40   (bond 10.75%, tax-free)
───────────────────────────────────────────────
Interest since 16 Dec      R 54.20
Interest exemption  ▓░░░░░░░░  0.2%   R 23,746 left
  (after other interest of R 0/yr  [edit])
Estimated interest tax     R 0.00
On track for this tax year R 210 interest · R 0 tax   (at 7.0% yield)
```

- An (i) popover explains: interest not CGT, shared exemption, IT3(b), estimate.
- Inputs on the card: current value, fund yield %, other interest per year.
  Marginal rate is read from the Discretionary card input.
- Ledger: account select gains "Unit Trust", with its own chip colour in
  `app.css`; filter chip "Unit Trust (n) · R…". Quick-add keywords:
  `ut`, `unit`, `unittrust`, `mmf` → Unit Trust ("mmf 10x deposit 10000").

### Overview

- `buildBalanceSheet`: new holding `unittrust`, label "Unit Trust", asOf from
  `currentValueDates['Unit Trust']`, tab `investment`.
- Lenses: type → `cash` (group renamed "Cash (provisions, money market)");
  access → `days`; tax → `taxable` (label adds "money market"); currency →
  `zar`.
- Stale-value flag works as for other accounts.

### History tab

`INV_KEY` in `app/history.js` and `HISTORY_CATEGORIES` in
`charts/chart_history.js` gain `unittrust` ("Unit Trust"), so deposits show
per year in the table, donut and timeline. Same colour as the ledger chip.

### Other places that read `currentValues`

Retirement reads only `Discretionary`, `TFSA`, `Crypto` by name, so the new key
does not change the projection (by design, see Non-goals). The builder should
grep for `currentValues` and `t.type ===` to confirm nothing iterates all keys
and silently starts including Unit Trust.

### Budget money comparison

`compareDestinations` gains row `moneymarket`, label "Money market unit trust":
`value = A × (1 + y × (1 − m))^n` with interest taxed each year at the marginal
rate (conservative: ignores the exemption, flagged "Interest taxed yearly";
second flag "Cash within days"). `y` = `ut_yield_pct` or 7.

### Tests (Vitest, existing patterns)

- `unit-trust.test.js`: interest this year with/without snapshot; deposits
  after snapshot excluded; exemption shared with other interest; tax above
  exemption at marginal rate; projection; bond comparison; no-deposit zeros.
- CSV round-trip incl. `year_start_value` and files without Unit Trust rows.
- Snapshot rollover across 28/29 Feb.
- Quick-add keywords; overview buckets; compare row.
- Only test keys / test data mode — never real save endpoints.

### Docs

Update `docs/specs/core-requirements.md` (domain concept: Unit Trust money
market, interest-exemption formula, hard requirement "interest not CGT") and
`docs/specs/functional-requirements.md` (card, ledger, overview, comparison
behaviour).

## Left to the builder

- Exact card markup/class strings and responsive grid breakpoints.
- Chip colour (pick one distinct from the existing three and the History donut).
- Whether `calculateUnitTrustPerformance` composes or inlines the shared
  performance maths.
