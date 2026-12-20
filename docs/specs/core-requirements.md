# Personal Finance Dashboard — Core Requirements

## Purpose

A personal finance tool for an individual to:

1. **Know where they stand today** — liquid savings minus current obligations (debts, reserved amounts).
2. **Plan ahead** — understand how future known expenses affect their net position and how much they need to save monthly to meet that future position.
3. **Allocate surplus money** — once a savings target is known, split any end-of-month surplus across investment categories in a controlled, percentage-based way.
4. **Track investment performance** — see how each investment account is performing in absolute, percentage, and annualized terms, benchmarked against a simple savings alternative.
5. **Manage a mortgage** — quantify the financial benefit of making extra repayments and see when the loan will be paid off.
6. **View financial history** — a year-by-year summary of debt repaid and investments made.
7. **Plan retirement** — project funds available at age 55 and 68, monthly net income, RA commutation impact, and optional scenarios (Dutch pension, TFSA top-ups, etc.).
8. **See the whole picture and what to do next** — net worth and what it is made of (by asset type, access, tax treatment and currency), a ranked list of next steps with deadlines, retirement income against a target, the savings rate, and a fair after-tax comparison of where the next rand goes (§6a, §1.5a).

Currency is South African Rand (R) throughout.

### Currency notation (hard requirement)

Every displayed amount — summary cards, tables, tooltips, chart axes and chart tooltips, static HTML placeholders — uses **comma thousands separators and a dot decimal separator**: `R 3,000.50` means three thousand rand and fifty cents.

- The `en-ZA` locale must **not** be used for display; it renders `3 000,50` (space groups, comma decimal) and is explicitly forbidden.
- All formatting goes through `src/lib/format.js`, which pins `ZAR_LOCALE = 'en-US'`. No module may call `toLocaleString` directly.
- Cent-precise amounts show exactly two decimals (`fmtZAR`); whole-rand amounts show none (`fmtZARWhole`, `fmtZARSigned`, `fmtZARAxis`); bare grouped numbers without the `R` prefix use `fmtNum`.

### Amount entry and undo (hard requirements)

- **Rand amount inputs** (list-row amounts, current savings, available money, planned monthly savings, investment current values, debt loan/balance/repayment/service fee, RA current value, and the Retirement tab's money inputs) are `type="text" inputmode="decimal"`. They show a grouped value when idle (`400,000`, `45,000.50`; `fmtAmountInput`) and the raw value while focused.
- `parseAmount(text)` in `src/lib/format.js` is the single parser. It accepts `45000`, `45,000`, `45000.5`, `R 45,000.50`, `45k`, `1.2m` and a leading minus; commas are valid only as thousands groups (`1,2` is rejected); empty or unparseable text gives `null`. Invalid text never changes the stored value and marks the field `aria-invalid` until corrected.
- Stored state, config and CSV values stay plain numbers. Code must never read an amount input's `.value` with `parseFloat` (a formatted `"400,000"` would read as 400). Percent, age and BTC inputs stay `type="number"`.
- **Every delete of a list row is undoable** for 8 seconds: the row is removed and saved immediately, and an Undo toast restores the same object (same `id`) at its original index and saves that as a new edit.

---

## 1. Budget Module

### 1.1 Domain Concepts

| Concept | Definition |
|---|---|
| **Savings** | Total liquid cash available right now. |
| **Debt** | A fixed obligation that reduces available savings immediately (e.g. a bill owed). Each debt has a description and an amount. |
| **Provision** | Money set aside for a known future obligation, treated as already spent for planning purposes. Each provision has a description, amount, and a target date. |
| **Future Cost** | An anticipated expense at a specific future date. Unlike provisions, future costs are not yet deducted — they are projected against a chosen future date. Each future cost has a description, amount, and date. |
| **Commitment** | The umbrella term for a debt, a provision or a future cost (its *kind*). The Budget tab shows all commitments in one ledger, sorted soonest-first with undated rows (all debts, fresh rows) at the top. Changing a commitment's kind moves it between the three lists and keeps its id, description and amount; a debt has no due date, so becoming a debt drops the date (`changeCommitmentType`). Storage is unchanged: `budgetData` keeps `debts`, `provisions` and `futureCosts`, and the budget CSV layout is the same. |
| **Ledger** | The shared editable-table pattern (`createLedger` in `src/lib/ledger.js`): rows, filter chips with counts, footer totals, quick-add with a preview line, empty state and delete-with-undo. Quick-add lines are split by the general `parseQuickAddTokens(text, { keywords })` (`src/lib/quick-add.js`); each tab maps keywords to its own row type. The Budget Commitments table is the first ledger; the Investments transactions (filtered by account), Debt extra repayments (by calendar year) and RA contributions (by SA tax year) use the same component, newest first, with quick-add lines dated today when no date is typed (UX-4.2 to UX-4.4). Edits refresh only the filter chips and footer; a generated filter (a year) whose last row is edited away stays selected until the next full render. |

### 1.1a Future Cost → Provision

Once a future cost's date has passed, the money behind it was either **saved** (it is now genuinely set aside, and the cost becomes a provision) or **spent** (the savings balance already reflects it, and the row is simply deleted). Nothing in the data distinguishes the two, so the app never converts automatically — a past-due cost shows a **Past due** badge and a **Move to provisions** text button; the user either moves it across or deletes it.

Converting carries the description, amount and original date over unchanged. It reduces Current Net Amount by the row's amount and leaves Future Net unchanged, since a past-dated cost was already counted against every future target date.

### 1.2 Current Net Amount

The user's financial position right now, after settling all current obligations.

```
Current Net = Savings − Total Debts − Total Provisions
```

A negative result means the user is currently in deficit.

### 1.3 Future Net Amount

The user selects a target future date (default: 1 year from today). The future net amount shows what their position will be if all future costs due on or before that date are also paid.

```
Relevant Future Costs = sum of Future Costs where cost.date ≤ target date

Future Net = Current Net − Relevant Future Costs
```

A negative future net means the user needs to save money between now and the target date.

### 1.4 Monthly Savings Target

How much the user must save per month to avoid a deficit at the target date.

```
Days remaining = target date − today
Months remaining = max(1, ceil(days remaining / 30))
```

The savings target logic:

- If `Future Net < 0`: the user needs to cover a shortfall.
  ```
  Monthly Savings Target = |Future Net| / Months remaining
  ```
- If `Future Net ≥ 0` but `Future Net < Current Net`: future costs are eroding the current surplus, so the user needs to rebuild.
  ```
  Monthly Savings Target = (Current Net − Future Net) / Months remaining
  ```
- If `Current Net < 0` and `Future Net ≥ 0`: the user needs to climb out of deficit and reach a positive future position.
  ```
  Monthly Savings Target = (|Current Net| + Future Net) / Months remaining
  ```
- Otherwise (future net is positive and ≥ current net): no savings required.
  ```
  Monthly Savings Target = 0
  ```

### 1.5 Monthly Money Allocation (removed)

*Removed 2026-12.* The Budget tab no longer splits end-of-month money across required savings, mortgage, ETF and crypto. `calculateMonthlyAllocation` and `balanceAllocation` are gone. The private config keys `budget_alloc_available`, `budget_alloc_mortgage_pct` and `budget_alloc_etf_pct` are no longer read or written; values already saved are left in place and ignored.

### 1.6 Timeline Overview Chart (runway)

A read-only visualisation at the **bottom** of the budget tab, full width below the Commitments ledger and Financial Summary. It answers: "what monthly savings rate do I need so my running balance stays at or above the debts + provisions floor at every future cost up to my target date, how close does my planned line get to the floor, and when?"

**Target date and horizon (two separate dates):**
- The **target date** is the §1.3 `future-date` value ("Net savings on"). It drives the recommended rate below and the "Net savings on [date]" figures, exactly as before.
- The **horizon** is how far the chart runs:

```
horizon = max( addMonths(max(target date, latest dated future cost), 3),
               addMonths(today, 12) )
```

  Future costs dated before today are ignored for the horizon. Moving the target date inside `[today, latest cost]` does not move the horizon, and while the target-date slider is held the horizon is frozen; it is recomputed when the slider is released or the date is typed.
- If `future-date` is missing or in the past, the chart card shows a short placeholder.
- If no future cost is dated inside `[today, horizon]`, the chart is still drawn (a straight planned line) with an empty-state note under it.

**Required monthly savings (chart-derived, "Recommended"):**

```
floor = Total Debts + Total Provisions
in-window costs = future costs with today ≤ cost.date ≤ target date

For each in-window cost i (and for the target-date endpoint), let
  t_i      = months between today and this point
  cum_i    = sum of in-window cost amounts with date ≤ this point
  needed_i = max(0, (cum_i + floor + buffer − Current Savings) / t_i)

Required Monthly Savings = max over all such i of needed_i      (buffer = 0)
```

This rate is the smallest constant monthly contribution that keeps the running savings balance at or above the floor at every in-window cost date AND at the target date. Costs after the target date (but before the horizon) are drawn but do not count. It is computed by the chart and does **not** override §1.4's `Monthly Savings Target` — the two answer different questions. Pure helper: `requiredMonthlySavings({ startSavings, floor, costs, todayMs, endMs, buffer })`.

**Minimum buffer and "Save per month to stay above buffer":**
- `Minimum buffer (R)` is an amount input next to "Monthly savings (planned)", persisted as the private config key `budget_min_buffer` (default 0; leaving it blank removes the key).
- `Save per month to stay above buffer` = the same loop with `buffer = budget_min_buffer`, over **every dated cost up to the horizon**, with the **horizon** as the endpoint. It is the smallest monthly rate that keeps the trajectory at or above `floor + buffer` at every cost date and at the horizon.

**Lowest point ahead:**

```
lowest point = min over the planned trajectory points p in [today, horizon] of (p.y − floor)
```

reported with the date of that point (the earliest one on a tie). It is shown above the chart and turns amber when `lowest point < budget_min_buffer`. Pure helper: `lowestPoint(trajectory, floor)`.

**Planned vs recommended monthly savings:** there is a numeric input above the chart labelled "Monthly savings (planned)". The chart draws two trajectories: a solid **Planned** line using this input value (the *effective* monthly rate) and a dashed amber **Recommended** line always using the `Required Monthly Savings`. When the Planned line's lowest point dips below the floor (i.e. the chosen rate is too low), it turns from green to red, making the deficit visible against the always-present recommendation. The input is **persisted** to `db/config.private.json` under `budget_planned_monthly_savings` via the standard debounced auto-save; when blank it shows the recommended amount as a placeholder and the Planned line follows (overlaps) the Recommended line. The "Use recommended" button (and clearing the input) removes the saved override. The headline always reports the *required* rate.

**Series shown (single x-axis, single y-axis "Amount (R)"):**
- **Future-cost events** — one point per dated future cost in `[today, horizon]`, on the Planned line at its date (the balance just before the step-down), coloured like the Future-cost chip. Hover shows description, date and amount; clicking scrolls to that row in the Commitments ledger and highlights it for 1.5 s. Provisions are not drawn: they are already subtracted from today's figure.
- **Planned / Recommended trajectories** — piecewise-linear lines starting at `(today, Current Savings)`, sloping up by their monthly rate, stepping down by each cost amount on that cost's date, and extending to the horizon.
- **Debts + provisions floor** — slate dashed flat line at `Total Debts + Total Provisions`, drawn as a real line series. The per-row dates on debts and provisions are ignored. When a minimum buffer is set, a dashed amber "Floor + buffer" y-axis annotation is drawn at `floor + buffer`.
- **Target-date marker** — a vertical x-axis annotation at the target date.

**Headline:** above the chart, in plain words: `Save R X,XXX/month to keep above the R Y,YYY debts + provisions floor through R Z,ZZZ in future costs by DD MMM YYYY.` (without the "through … in future costs" part when no cost falls before the target date).

**Interaction:** pan/zoom enabled via the chart toolbar; the adjusted window is **not** persisted. The target date can be set by dragging the range slider under the chart (same range as the chart, today → horizon) or by typing in the date input; both write the same `future-date` value, so the summary card's "Net savings on [date]" follows.

### 1.5a Compare where money goes

In the Financial Summary card, `compareDestinations` (`src/calc/compare.js`) values one amount `A` after `n` years (1–30) in six places, after tax, in future rand, using only assumptions other tabs own: bond rate and balance (Debt), fund/TFSA/RA/crypto returns and retirement tax rate (Retirement params), marginal rate and money market fund yield `ut_yield_pct` (Investments, 7% until entered), RA refund headroom and refund rate (RA tax summary), and TFSA room this tax year.

```
bond          = A × (1 + bondRate/1200)^(12n)                    (omitted when no bond balance or rate)
afterCgt(x,r) = x·(1+r)^n − max(0, x·(1+r)^n − x) × 40% × marginal   (exclusion assumed used elsewhere)
RA            = A·(1+r_RA)^n·(1 − retirementTax) + refund·(1+r_TFSA)^n,
                refund = min(A, RA headroom) × (headroomRefund / headroom)
TFSA          = fits·(1+r_TFSA)^n + afterCgt(A − fits, r_TFSA),   fits = min(A, TFSA room)
Discretionary = afterCgt(A, r_disc)          Crypto = afterCgt(A, r_crypto)
Money market  = A × (1 + y × (1 − marginal))^n   (interest taxed as income every year; exemption ignored)
annual return = (value / A)^(1/n) − 1
TFSA room     = max(0, min(R 46,000 − this tax year's TFSA contributions, R 500,000 − lifetime))
```

Rows are sorted by value. Flags carry what the number hides: guaranteed vs assumed return, RA locked until 55, refund or "no refund: over this year's limit", TFSA room, CGT on sale, interest taxed yearly / cash within days, volatility. The amount defaults to R 10,000. It ranks the user's own assumptions and says it is not advice; it has no inputs of its own besides amount and horizon, and saves nothing.

---

## 2. Investment Tracker Module

### 2.1 Domain Concepts

Four fixed investment accounts:

| Account | Description |
|---|---|
| **Discretionary** | Standard brokerage / equity unit trust account (growth taxed as capital gains). |
| **TFSA** | Tax-Free Savings Account (South African vehicle). |
| **Crypto** | Cryptocurrency holdings. Also tracks total BTC held. |
| **Unit Trust** | A money market unit trust used to park cash (e.g. 10X Money Market Fund). The unit price stays at about R 1; all growth is **interest**, paid out and reinvested, taxed as income — never CGT (§2.2a). |

Each account has a **current market value** (entered manually) and a ledger of **transactions** (contributions made over time, each with a date, amount, and description).

### 2.2 Performance Metrics (per account)

#### Total Invested
```
Total Invested = sum of all transaction amounts for the account
```

#### Absolute Return
```
Absolute Return = Current Value − Total Invested
```

#### Percentage Return
```
Percentage Return = (Absolute Return / Total Invested) × 100
```

#### Annualized Return (XIRR)

Computed as the true cash-flow-weighted internal rate of return (XIRR) over the
account's actual contribution dates, so periodic and uneven contributions are
each weighted by how long they were invested:

```
Cash flows = [ −amount @ transaction.date for each contribution ]  +  [ +Current Value @ today ]

Annualized Return = xirr(cash flows) × 100   (Newton-Raphson, see §3.6)
```

A weighted-average holding period is still derived for display and for the
short-history guard:

```
Weighted Average Age (days) = sum(transaction.amount × transaction.age_in_days) / Total Invested
Years Held = Weighted Average Age / 365.25
```

- When `Years Held ≤ 0.1`, annualized return returns `N/A` (annualizing a few
  weeks of gain produces meaningless extremes).
- If XIRR fails to converge, fall back to the simple CAGR
  `((Current Value / Total Invested) ^ (1 / Years Held) − 1) × 100`.

Show "N/A" if:
- Years Held ≤ 0.1 (too short to be meaningful)
- Total Invested = 0
- Current Value / Total Invested ≤ 0 (cannot take logarithm)

#### 6% Savings Benchmark

Hypothetical gain if each transaction had instead been placed in a 6% p.a. savings account, compounded daily from the transaction date to today:

```
Savings Gain = sum over all transactions:
    transaction.amount × (1.06 ^ (transaction.age_in_days / 365.25) − 1)
```

#### Net vs Savings
```
Net vs Savings = Absolute Return − Savings Gain
```

A positive value means the investment outperformed a 6% savings account.

#### TFSA Lifetime Cap Usage (TFSA only)

Tracks how much of the SARS lifetime contribution allowance has been used. Withdrawals do not free up cap, but for parity with the existing `Total Invested` calculation, all signed transaction amounts are summed.

```
Lifetime Contributed = sum of all TFSA transaction amounts
% of Cap Used = min(100, max(0, Lifetime Contributed) / R 500,000 × 100)
Remaining = max(0, R 500,000 − max(0, Lifetime Contributed))
```

Displayed as a labelled progress bar on the TFSA card. Bar colour is emerald < 80%, amber 80–<100%, red ≥ 100%.

#### Estimated CGT (Discretionary only)

Estimates the South African Capital Gains Tax the user would owe if the Discretionary holdings were sold today. Treats the unrealized gain as if it were realized today. Not shown for TFSA (tax-free) or Crypto (separate treatment).

Inputs:
- `Marginal Rate` — user's marginal income tax rate as a percentage (default 41), persisted with the rest of the investments data.

Constants:
- `Annual Exclusion = CGT_ANNUAL_EXCLUSION = R 50,000` (SARS annual CGT exclusion for individuals from 2026/27; was R 40,000). Defined once in `src/calc/sa-tax.js` with `CGT_INCLUSION_RATE`; the Investments bar and help text use the same constant.
- `Inclusion Rate = 0.40` (SARS CGT inclusion rate for individuals).

```
Taxable Gain = max(0, Absolute Return − Annual Exclusion)
Estimated Tax = Taxable Gain × Inclusion Rate × (Marginal Rate / 100)
Net vs Savings (after tax) = Net vs Savings − Estimated Tax
```

`Estimated Tax = 0` when any of the following hold:
- `Absolute Return ≤ 0` (loss or break-even)
- `Marginal Rate ≤ 0` (or missing)
- `Absolute Return ≤ Annual Exclusion` (gain fully covered by the exclusion)

**CGT exclusion progress bar (Discretionary only):** a progress bar shown directly beneath the Estimated tax (CGT) line indicates how close the unrealized gain is to triggering CGT, mirroring the TFSA lifetime-cap bar.
```
Percent Used = (max(0, Absolute Return) / Annual Exclusion) × 100   // bar width clamped to 100%
Remaining    = max(0, Annual Exclusion − Absolute Return)            // labelled "R <remaining> before CGT"
```
Colour: emerald below 80%, amber at ≥ 80%, red at ≥ 100% (gain has crossed the exclusion and CGT now applies). The bar reflects the gain vs the R 50,000 exclusion only; it is independent of the marginal rate.

**Help popover:** an info icon button beside the "Estimated tax (CGT)" label explains, in an accessible toggle popover (button with `aria-expanded`, Escape/outside click closes), that the figure is the worst-case estimate (everything sold at once, single R 50,000 exclusion); that the exclusion resets each SA tax year and applies to the gain rather than the amount sold; and how **tax-gain harvesting** (keeping each year's realised gain under R 50,000, selling and rebuying to reset base cost) can reduce or avoid CGT. Includes a "general info, not tax advice" disclaimer.

### 2.2a Unit Trust (money market) metrics

The Unit Trust card reuses Total Invested, Absolute Return (labelled **Interest earned**), Percentage Return, Annualized Return, the 6% savings benchmark and Net vs Savings from §2.2. Reinvested distributions are never counted as invested: Total Invested is only the ledger's deposits (withdrawals negative). On top of that (`calculateUnitTrustPerformance`, `src/calc/unit-trust.js`):

```
window start        = year-start snapshot date, else the first deposit date
interest this year  = max(0, current value − snapshot value (0 if none) − deposits dated after the snapshot (all if none))
exemption available = max(0, INTEREST_EXEMPTION_UNDER_65 − other interest per year)
exemption left      = max(0, exemption available − interest this year)
interest tax        = max(0, interest this year − exemption available) × marginal rate
projection          = interest this year + current value × yield × days to tax-year end / 365   (only with a yield)
bond saving         = Σ deposit × ((1 + bondRate/1200)^(days held / 30.4375) − 1)            (only with a bond)
net vs bond         = interest earned − interest tax − bond saving
```

- `INTEREST_EXEMPTION_UNDER_65 = R 23,800` and `INTEREST_EXEMPTION_65_PLUS = R 34,500` live in `src/calc/sa-tax.js`. The exemption is shared with all of the user's interest, so "other interest per year" (bank savings) uses it first. Only the under-65 amount is applied today.
- **Year-start snapshot:** when a new Unit Trust value is entered and the previous value was entered in an earlier tax year (tax years end on the last day of February), the previous value and its date become the snapshot, unless a newer snapshot already exists (`rollYearStart`). The card labels the window "Interest since <date>".
- The bond line uses the Debt tab's `interest_rate` and `current_balance` (shown only when both are > 0); the bond saving is untaxed.
- The figures are estimates, not the IT3(b). Fees (TER) and the 10X Class C ↔ Class A fee-free switch are not modelled: the value the user enters already reflects them.
- Unit Trust is **not** part of the Retirement projection.

### 2.3 Crypto: Total BTC
For the Crypto account only, track the total Bitcoin quantity:
```
Total BTC = sum of btc_value across all Crypto transactions
```

### 2.4 Transaction Rules

- Each transaction belongs to exactly one account.
- Transactions are displayed sorted by date descending (most recent first), in a ledger (see **Ledger**, §1.1) filtered by account (All, Discretionary, TFSA, Crypto, Unit Trust), each filter showing its count and total contributed.
- BTC quantity is only relevant for Crypto transactions; it is not applicable to other account types. Moving a transaction away from Crypto clears its BTC quantity.
- Account colours are the same everywhere: the ledger's account chip uses the History donut colours (Discretionary indigo `#6366f1`, TFSA emerald `#10b981`, Crypto amber `#f59e0b`, Unit Trust teal `#14b8a6`).
- Quick-add: `tfsa`, `crypto`/`btc`, `disc`/`discretionary` and `ut`/`unit`/`unittrust`/`mmf` (Unit Trust) pick the account (default Discretionary); a number followed by `btc` is the BTC quantity, not the rand amount, and makes the row Crypto unless another account is named. A line without a date is dated today.
- The investments CSV gains the account type `Unit Trust` and one optional row `year_start_value,<account>,<value>,<ISO date>` (the snapshot, §2.2a). A Unit Trust `current_value` row is written only once a value or date exists, so older files round-trip byte-for-byte.

---

## 3. Debt (Mortgage) Module

### 3.1 Domain Concepts

| Field | Definition |
|---|---|
| **Total Loan Amount** | Original principal borrowed. |
| **Current Outstanding Balance** | Principal owed right now. |
| **Total Monthly Repayment** | Full payment made each month. |
| **Monthly Service Fee** | Fixed bank fee included in the repayment (not reducing principal). |
| **Interest Rate** | Annual interest rate (%). |
| **Loan Start Date** | When the loan originated. |
| **Original Term** | Agreed loan duration in months. |
| **Extra Repayments** | Additional voluntary payments made toward the principal, each with a date, description, and amount. Shown newest first in a ledger filtered by **calendar year** (the `YYYY` of the date, matching how History groups *Debt Repaid*), with the year's total in the footer. Quick-add (`5k bonus repayment`) dates a line without a date today. The debt CSV layout is unchanged. |

### 3.2 Interest Calculation

The interest rate is converted to a daily rate:
```
Daily Rate = (Annual Rate / 100) / 365
```

Interest compounds daily, but is applied monthly. The monthly interest factor for a given calendar month is:
```
Monthly Factor = (1 + Daily Rate) ^ (days in that month) − 1
```

The effective repayment (the portion that reduces the loan balance) is:
```
Effective Repayment = Total Monthly Repayment − Service Fee
```

### 3.3 Loan Simulation

Each month follows this sequence:
1. Apply monthly interest: `balance += balance × monthly factor`
2. Apply repayment (+ any extra repayments in that calendar month): `balance -= payment`
3. Stop when `balance ≤ 10` or after 1200 months (safety limit).

**Guard condition**: if the effective repayment does not exceed one month's interest on the current balance, the loan will never be paid off and results display "Never."

### 3.4 Two Scenarios

| Scenario | Description |
|---|---|
| **Baseline** | Regular repayments only, no extra payments. |
| **Actual** | Regular repayments plus all extra repayments applied in their respective months. |

Both simulations start from the same historical starting point — when the earliest extra repayment was made (or the next payment date if no extras predate it).

**Back-calculation**: if extra repayments predate the current outstanding balance date, the simulation back-calculates a starting balance by reversing the interest and repayment operations month by month:
```
For each month going backwards:
    balance = (current_balance + effective_repayment + monthly_extra) / (1 + monthly_factor)
```

### 3.5 Projection Outputs

| Output | Calculation |
|---|---|
| **Interest Saved** | (Baseline total interest + fees) − (Actual total interest + fees) |
| **Total Extra Paid** | Sum of all extra repayment amounts |
| **Net Return (Cash)** | Same as Interest Saved |
| **Time Reduced** | Baseline months − Actual months |
| **New End Date** | Date when loan is fully paid off with extra repayments |
| **Original End Date** | Loan Start Date + Original Term months (or baseline end date) |
| **Annualized Yield (XIRR)** | See §3.6 |

### 3.6 XIRR — Annualized Yield on Extra Repayments

The annualized return on extra repayments is computed as the internal rate of return (XIRR) of a cash flow series:

**Cash flows:**
- Extra repayments → **outflows** (negative), dated at their actual payment dates.
- After the actual loan pays off, the monthly repayments that would have been paid in the baseline (but are no longer needed) → **inflows** (positive), one per month until the baseline would have ended.

**Method**: Newton-Raphson iteration.

```
XNPV(rate) = sum over all cash flows:
    cash_flow.amount / (1 + rate) ^ (days_from_first_date / 365)

Iterate:
    rate_new = rate − XNPV(rate) / XNPV'(rate)

Stop when |rate_new − rate| < 0.0001 or |XNPV| < 1, up to 20 iterations.
```

Result is the annualized yield (as a decimal, e.g. 0.12 = 12%).

---

## 4. RA (Retirement Annuity) Module

### 4.1 Goal

Track contributions to a South African Retirement Annuity, hold the actual current fund value reported on the user's RA statement, apply the SARS deduction limit (the lower of R 430,000 and 27.5% of remuneration), estimate the refund for the current tax year both on actuals to date and projected to the end of February, show the headroom left under the limit, and report the RA's real position including the tax refund.

### 4.2 Domain Concepts

| Concept | Definition |
|---|---|
| **Contribution** | A single deposit into the RA. Has a date, description (default: "monthly repayment"), and ZAR amount. |
| **Current fund value** | The actual ZAR balance of the RA pot, taken from the user's latest RA statement. Stored as a `current_value,RA,<amount>,<as_of>` row in `db/transactions/ra.csv` (mirroring the Investments tab pattern); `<as_of>` is the ISO date the value was last entered (blank when unknown). Optional — when absent, downstream consumers fall back to the contributions-based estimate. |
| **Tax year (SA)** | Runs **1 March → 28/29 February**. A 2026/27 tax year covers 2026-03-01 → 2027-02-28. The pure `saTaxYear(isoDate) → '2026/27'` (`src/calc/ra.js`) reads the ISO date string itself (no time-zone shift): 28 Feb 2027 → `2026/27`, 29 Feb 2028 → `2027/28`, 1 Mar 2028 → `2028/29`; a missing or invalid date → `''`. Every RA grouping by tax year uses it: the contributions ledger filters, the current-tax-year total and the cap-hit check. |
| **Contributions ledger** | The RA contributions are shown newest first in a ledger (see **Ledger**, §1.1) filtered by **SA tax year** (one chip per tax year present, labelled `2026/27`), because the refund applies per tax year; the footer shows the total for the selected tax year. Quick-add (`monthly 5000`) dates a line without a date today. The RA CSV layout is unchanged. |
| **Annual gross remuneration** | Optional (`ra_annual_remuneration`, R, private config). When set, it drives the 27.5% limit and the bracket-based refund. 0 / blank = unknown. The same figure is applied to every tax year. Employer pension/provident contributions (which share the same limit) are not modelled. |
| **Tax refund rate** | Flat marginal rate (%) used only when no remuneration is entered. Default 41. |
| **Nominal return rate** | Assumed annual return on the RA pot (%). Default 10. |
| **SARS deduction limit** | Per tax year: `MIN(RA_DEDUCTION_CAP, RA_DEDUCTION_PCT% × remuneration)` = `MIN(R 430,000, 27.5% × remuneration)`; just R 430,000 when remuneration is unknown. Excess contributions carry forward (not modelled beyond the warning). |
| **SA tax constants** | `src/calc/sa-tax.js` is the single source for `RA_DEDUCTION_CAP` (430,000), `RA_DEDUCTION_PCT` (27.5), the income-tax tables per tax year (`SA_TAX_TABLES`, currently 2026/27; other years fall back to the latest) and the primary rebate. The Retirement module's `RETIREMENT_CONSTANTS.RA_DEDUCTION_CAP` imports it. Update this file after each Budget. |

### 4.3 Total Contributed and Expected Refund (Current Tax Year)

All figures come from the pure `calculateRaTaxSummary({transactions, remuneration, refundRatePct}, todayIso)` (`src/calc/ra.js`).

```
Total Contributed  = sum of all contribution amounts
Current Year Total = sum of contributions where saTaxYear(date) = saTaxYear(today)
Limit              = MIN(R 430,000, 27.5% × remuneration)      (R 430,000 when remuneration = 0)

Refund(d)          = incomeTax(remuneration) − incomeTax(remuneration − d)   when remuneration > 0
                   = d × Refund Rate / 100                                   otherwise
incomeTax(x)       = progressive SARS brackets for the tax year − primary rebate, floored at 0

Refund to date     = Refund(MIN(Current Year Total, Limit))
Typical monthly    = median of the last three contribution amounts
Months remaining   = months after this month up to February, + 1 if no contribution is dated in this month
Projected total    = Current Year Total + Typical monthly × Months remaining
                     (only when there are ≥ 3 contributions, the latest ≤ 62 days ago, and the
                      current tax year already has a contribution; otherwise Projected = Current Year Total)
Projected refund   = Refund(MIN(Projected total, Limit))
Headroom           = MAX(0, Limit − Projected total);  extra refund = Refund(Projected + Headroom) − Projected refund
Refund earned      = Σ over tax years of Refund(MIN(year total, Limit))
```

The bracket method prices a deduction that crosses into a lower bracket correctly; the flat rate does not.

### 4.4 Cap-Hit Detection

Each contribution is bucketed into the SA tax year of its date. If any tax year's bucketed total exceeds the **deduction limit** (§4.2), the RA Summary surfaces an "over the deduction limit in some year — excess carries forward" amber pill. No per-year breakdown is rendered.

### 4.4a Refund-limit progress bar

The RA Summary's tax column shows a progress bar of this tax year's contributions against the deduction limit (§4.2), like the TFSA lifetime bar. `raLimitProgress({ actual, projected, limit })` (pure, `src/calc/ra.js`) returns:

```
pctActual    = MIN(100, Actual this tax year / Limit × 100)
pctProjected = MIN(100, MAX(Actual, Projected total) / Limit × 100)
remaining    = MAX(0, Limit − Actual)
over         = MAX(0, Actual − Limit)
status       = 'over' if Projected > Limit, 'near' if Projected ≥ 80% of Limit, else 'ok'
```

A limit of 0 gives an empty bar. Contributions above the limit earn no refund in that tax year (the excess carries forward). Rules checked against the SARS Budget 2026 FAQ and the ITR12 guide (Dec 2026): from 1 March 2026 (2027 year of assessment) the cap is R 430,000 (was R 350,000) and the 27.5% stays. SARS applies the limit to the **combined** pension, provident and RA contributions, so any employer-fund contributions also use up this room; the app counts only the RA contributions entered here.

### 4.5 Performance Metrics

The RA Summary card mirrors the Investments tab's per-fund performance layout, taking the user-entered **Current fund value** and the contribution history and computing:

| Metric | Definition |
|---|---|
| **Invested** | `Σ contribution_amount` (sum of all contribution rows). |
| **Gain/Loss (R)** | `current_value − invested`. |
| **Gain/Loss %** | `(current_value − invested) / invested × 100`. |
| **Annualized %** | True cash-flow-weighted XIRR over the actual contribution dates (falls back to simple CAGR if XIRR fails to converge). Returns `N/A` when fewer than ~0.1 years of holding history exists. |
| **6% savings would be** | Hypothetical gain if each contribution had instead earned 6% p.a. with daily compounding from its date to today. |
| **Net vs savings** | `Gain/Loss − (6% savings)`. Market result only — excludes the tax refund. |
| **Tax refund earned** | `Refund earned` from §4.3 (all tax years, actual contributions). |
| **Real position (gain + refund)** | `Gain/Loss + Tax refund earned`. |
| **Real vs 6% savings** | `Net vs savings + Tax refund earned`. |

All formulas come from the shared `calculateInvestmentPerformance` helper (the same one used by the Investments tab); for RA it is invoked with `marginalRate=0` because RA withdrawals are taxed via the lump-sum / income-tax tables, not CGT, so the tax-adjusted "after tax" rows are not rendered.

### 4.6 Pot-Value Estimate (legacy, internal only)

The contributions × nominal-return estimate (`r_m = (1 + Nominal Return / 100)^(1/12) − 1; Pot = Σ amount × (1 + r_m)^months_between(date, today)`) is no longer surfaced in the RA tab UI. It is still computed inside the Retirement module as a fallback for `retRaPotToday()` when the user has not entered an actual current fund value; in that fallback path, future-dated contributions are treated as having grown 0 months.

---

## 5. Retirement Module

### 5.1 Goal

Project retirement wealth and monthly income from existing Investments + RA tab data, so the user sees a single-snapshot view of where they will be at age 55 and age 68 under both a "current" baseline (no optional scenarios) and a "projected" outlook (with all enabled scenarios + 1/3 RA commutation if toggled).

### 5.2 Domain Concepts

| Concept | Definition |
|---|---|
| **DOB** | User's date of birth, used to compute current age and months to each target age. |
| **Retirement age** | Configurable target age (default 65). |
| **Two-pot system** | RA balance is split into three components: vested (pre-Sep-2024), savings (33% of post-Sep-2024 contributions), retirement (67% of post-Sep-2024 contributions). |
| **Commutation** | At retirement, up to 1/3 of the RA pot may be taken as a lump sum (taxed via the SARS retirement lump-sum table); 2/3 must be annuitised. User toggle, default ON. |
| **De minimis** | RA pot below R 360,000 at retirement may be fully commuted; no annuity required. |
| **Living-annuity commutation threshold** | A living annuity that depletes below R 150,000 may be fully commuted to cash. |
| **Withdrawal rate** | Annual percentage drawn from the annuitised pot (default 4%). |
| **CPI** | Annual price-inflation rate; used for "today's money" deflation when toggled (default 5%). |
| **Effective retirement-income tax rate** | Single-rate proxy for marginal tax in retirement (default 18%). |
| **Dutch pension** | Optional monthly income paid in EUR. Default €900/month from age 68; both the start age and the EUR/month amount are user-configurable. ZAR conversion uses the user-supplied EUR/ZAR rate. Assumed to escalate with CPI, so it holds its real value over time (flat in today's money). |
| **Savings-pot withdrawal** | Optional pre-retirement annual withdrawal from the savings component, taxed at the effective rate, flowing into discretionary funds. Min R 2,000 per SARS. |

### 5.3 Hardcoded constants (SARS / SA Budget 2026/27)

| Constant | Value |
|---|---|
| RA accessibility age | 55 |
| Dutch pension start age | 68 (default; configurable via `opt_dutch_age`) |
| Dutch pension monthly EUR | 900 (default; configurable via `opt_dutch_eur_monthly`) |
| TFSA annual cap | R 46,000 |
| TFSA lifetime cap | R 500,000 |
| RA deduction cap | R 430,000/year |
| Retirement de minimis | R 360,000 |
| Living-annuity commutation threshold | R 150,000 |
| Lump-sum tax-free first slice | R 550,000 |
| Two-pot split (post-Sep-2024) | 33% savings / 67% retirement |
| Savings-pot minimum withdrawal | R 2,000 |

### 5.4 Future-Value formulas

**Monthly compounding**:
```
r_m = (1 + annualRate/100)^(1/12) − 1
FV  = pv × (1 + r_m)^months [+ contrib × ((1+r_m)^months − 1) / r_m]
```

**Real-terms deflation** (when "Show in today's money" is on, which is the default):
```
realValue = nominal / (1 + cpi/100)^years
```

**Two-pot future value**: vested grows passively; retirement grows with 67% of new contributions; savings grows with 33% of new contributions, less optional annual withdrawals applied at year boundaries (capped at available balance). After the components are summed, an offshore portion may be appreciated against ZAR using the depreciation rate.

**TFSA future value**: passive growth of the current value, plus optional annual contributions at R 46,000 starting from the current tax year (top-up first, then full years), bounded by the R 500,000 lifetime cap and the months remaining to retirement.

**Lump-sum tax (2026/27 retirement table)**:
```
≤ R 550,000:        0
R 550k – R 770k:    18% × (a − 550k)
R 770k – R 1.155m:  R 39,600 + 27% × (a − 770k)
> R 1.155m:         R 143,550 + 36% × (a − 1.155m)
```

**RA monthly income**:
```
if pot < R 360,000:     full commutation, drawdown = 0
else if commute 1/3:    annuitised = pot × 2/3
else:                   annuitised = pot
gross monthly = annuitised × (withdrawalRate / 100) / 12
net monthly   = gross × (1 − taxRate / 100)
```

**Living-annuity depletion check**: walk the annuitised pot forward month-by-month from retirement age; at any month where the pot drops below R 150,000, return the age-at-threshold (used for the depletion warning).

**Lump-sum monthly drawdown (PMT annuity)**: the at-retirement lump sum is amortised into a level monthly payment that depletes the pot exactly to zero by `life_expectancy`, assuming the residual continues to earn `lump_sum_drawdown_return_pct` (annual, compounded monthly).
```
N        = max(0, round((life_expectancy − retirement_age) × 12))
r_annual = lump_sum_drawdown_return_pct / 100
r        = (1 + r_annual)^(1/12) − 1
PV       = projected funds at retirement (post-tax-implied lump sum)

if N == 0 or PV ≤ 0:           PMT = 0
else if |r| < 1e-9:             PMT = PV / N             (zero-return fallback)
else:                           PMT = PV × r / (1 − (1 + r)^−N)
```
`life_expectancy` is bounded below by `retirement_age` (a life expectancy below retirement age collapses to PMT = 0).

### 5.5 Snapshot definitions

| Cell | Definition |
|---|---|
| **Current funds at 55** | Discretionary + TFSA (passive) + Crypto grown to age 55. Each component is gated by its `opt_include_*` flag — when unchecked, the fund contributes 0. |
| **Projected funds at 55** | Current funds + 1/3 RA commutation (if on) + savings-pot withdrawals (net) + house sale + inheritance − bond payoff. |
| **Projected funds at 68** | Same components projected forward to age 68 (Dutch-pension age). |
| **Current monthly at 55** | Full RA pot (no extras) × withdrawal rate / 12 × (1 − tax). |
| **Projected monthly at 55** | Annuitised RA pot (with optional contributions) × withdrawal rate / 12 × (1 − tax). |
| **Projected monthly at 68** | Projected drawdown at 68 + Dutch pension (ZAR, net), or Dutch pension only if pot has crossed the R 150k threshold and Dutch is enabled. |
| **Monthly from lump sum** | PMT annuity over `life_expectancy − retirement_age` years at `lump_sum_drawdown_return_pct` on the at-retirement lump sum (see §5.4). Same value displayed against both age columns. |
| **Max estimated monthly income (Age 55)** | `Projected monthly at 55` (RA drawdown net) + `Monthly from lump sum`. |
| **Max estimated monthly income (Age D)** | `Projected monthly at 68` (RA drawdown net + Dutch pension net) + `Monthly from lump sum`. |

### 5.5a Interactive retirement timeline (scenario)

A single interactive card (replacing the former 3-bar "Retirement at a glance" and auto-PMT timeline cards) produced by `buildRetirementScenarioTimeline` and returned as `snapshot.scenario`. It walks the projection **month-by-month from today** and samples one point per integer age over `[startAge, life_expectancy]`, where `startAge = min(55, retirement_age)` (RA becomes accessible at 55). Every value is net of tax and deflated to today's money when `show_real_terms` is on. The card draws a vertical line at the retirement age.

It exposes one user control, `ret_scenario_monthly_drawdown` (R/month, persisted in `db/config.private.json`), which **replaces** the previous automatic lump-sum PMT: from the retirement age the user's entered amount is drawn from liquid capital.

**Phases each month:**
- **Accumulation (`age < retirement_age`)** — liquid pools (discretionary/TFSA/crypto, each gated by its `opt_include_*` flag) grow at their own returns; the RA two-pot grows with optional extra contributions (`opt_ra_monthly_*`, split 33/67); max-TFSA top-ups (`opt_tfsa_enabled`) add the annual cap each 1 March until the lifetime cap; savings-pot withdrawals (`opt_savings_pot_withdrawal_*`) appear as RA savings-pot income. No annuity income and no manual drawdown yet.
- **At retirement age** — one-off lumps land in liquid capital: `+ house_sale + inheritance_zar − bond_payoff`. The manual monthly drawdown begins.
- **At RA-access age (`max(retirement_age, 55)`)** — the RA pot is annuitised (× 2/3 if commuting, full otherwise; a full pot below the R360,000 de minimis is fully commuted to liquid capital net of lump-sum tax, with no annuity). The commuted lump joins liquid capital. The living-annuity drawdown income begins: `gross = pot × withdrawal_rate/12`, net of tax, `pot = pot × (1 + monthly return) − gross`; a sub-R150,000 residual commutes into liquid capital and income stops.
- **Dutch pension** adds its net monthly amount from `opt_dutch_age` when enabled. It is assumed to escalate with CPI, so it holds its purchasing power: the nominal amount grows by `(1 + cpi/100)^years_from_today`, making it a flat line in real terms (and a rising one in nominal terms).

**Manual drawdown** is taken **proportionally** across the liquid pools (discretionary, TFSA, crypto, "RA lump + one-offs"), capped each month at the remaining liquid total so capital never goes negative; the first age the cap binds is reported as `drawdownExhaustedAge`. With nothing checked and no drawdown, it is simply current capital growing to retirement age and beyond.

**Output** (`snapshot.scenario`): `{ points: [{ age, income: { raAnnuity, raSavingsPot, dutch, manualDraw, total }, capital: { discretionary, tfsa, crypto, raLumpOneOff, raPot, total } }], startAge, retAge, dutchAge, lifeExp, realTerms, drawdownExhaustedAge }`.

Both charts re-render on the same triggers as Card 0 (R28).

### 5.5b Pinned scenarios

The user can pin up to **3** retirement parameter sets ("scenarios") and compare them with the current settings side by side.

- **Storage:** private config key `ret_scenarios` = array of `{ id, label, params }`. `params = retirementParamsDiff(current)`: only the retirement keys whose values differ from the defaults, excluding the display-only `show_real_terms`. Default label: `Retire at <retirement_age> · <withdrawal_rate_pct>% draw`.
- **Resolution:** `resolveScenarioParams(current, scenario.params) = { ...current, ...defaults, ...scenario.params }` with `show_real_terms` taken from the current params. Keys the scenario doesn't store therefore resolve to the defaults, not to the current values.
- **Headline numbers per card** come from `calculateRetirementSnapshot` with the resolved params: net monthly income at 55 (`monthly.projected55.net`), net monthly income at the Dutch-pension age (`monthly.projected68.net`), and capital at retirement (`lumpSum.atRetirement`). All follow the real-terms toggle (R26).
- **Apply** replaces the current params with the resolved set and is undoable (undo toast) back to the previous params; **Remove** is undoable too.

### 5.6 Out of scope (v1)

Aggregate lifetime lump-sum tax, inflation-indexed caps, multi-scenario projections beyond the pinned headline cards (§5.5b), sequence-of-returns risk, full DTA detail for Dutch pension, spouse/household joint projection, estate duty, marginal-rate brackets for savings-pot tax, multiple RAs at different providers. Months-to-age math is month-precision (ignores day-of-month) — known small boundary noise within ~30 days of a target age, acceptable for multi-decade projections.

---

## 6. History Module

### 6.1 Goal

Give the user a year-by-year view of capital deployed — how much went toward debt reduction, how much went into investments (broken down by investment type), and how much went into the RA — shown as a table plus a category breakdown and a timeline.

### 6.2 Data Sources

| Column | Source |
|---|---|
| **Year** | Derived from transaction/repayment dates |
| **Debt Repaid** | Sum of extra mortgage repayments for that year |
| **Investments Total** | Sum of all investment transaction amounts for that year (TFSA + Discretionary + Crypto + Unit Trust) |
| **TFSA** | Sum of TFSA-type investment transactions for that year |
| **Discretionary** | Sum of Discretionary-type investment transactions for that year |
| **Crypto** | Sum of Crypto-type investment transactions for that year |
| **Unit Trust** | Sum of Unit Trust-type investment transactions for that year |
| **RA** | Sum of RA contributions for that year, kept separate from the Investments Total |

### 6.3 Rules

- Rows are sorted by year ascending.
- A totals row at the bottom sums all columns.
- Years with no activity are omitted.
- Empty values (no activity for that column/year) display as a dash.

### 6.4 Charts

Two ApexCharts visualisations accompany the table. Both use one shared category list — **Debt Repaid, Discretionary, TFSA, RA, Crypto, Unit Trust** — so colours and labels are consistent across the table, the pie, and the timeline.

- **Total Allocated by Category** — a donut of all-years grand totals per category; zero-total categories are omitted and the centre shows the overall total.
- **Allocation Timeline** — a per-year stacked bar chart, stacked by the same six categories; categories with no positive year are omitted.

---

## 6a. Overview Module

### 6a.1 Goal

Answer the three questions no single tab answers: *where do I stand in total*, *am I on track*, and *what should I do next*. The Overview is the first tab. It shows only figures no other tab shows; it replaced the former header KPI strip (R35).

### 6a.2 Net worth

```
assets    = total Budget provisions (only when "Include provisions" is on)
            + Discretionary + TFSA + Crypto + Unit Trust (Investments current values; Unit Trust listed only when > 0)
            + RA (actual value, else the contributions estimate) + home value (optional)
owed      = bond balance (Debt current_balance)
net worth = assets − owed
```
Budget's savings balance and Budget debts are left out entirely: they are the day-to-day pot the Budget tab plans, not wealth. Provisions are money set aside that the user owns, so they can be counted as an asset; the per-browser "Include provisions" checkbox (on by default, shown only when provisions exist) decides. Future costs are never counted. The home value is the Overview's own input (`networth_home_value`); without it the home is left out but the bond is still owed.

Every balance carries the date it was last entered (`currentValueDates`, RA `currentValueDate`, `current_balance_asof`). A balance older than 45 days, or without a date, is **stale**. Provisions are a sum of Budget rows with no "as of" date (`undated`), so they are never stale.

### 6a.3 Mix lenses

`groupHoldings(sheet, lens)` regroups the same rands; a holding may split across groups. Home equity = max(0, home − bond), shown only when "Include home equity" is on.

| Lens | Groups |
|---|---|
| Asset type | Cash (provisions, money market) · Funds (Discretionary + TFSA) · Retirement annuity · Crypto · Home equity |
| Access | Within days (provisions, money market, Discretionary, crypto) · Within days but TFSA allowance lost (TFSA) · RA savings pot · RA from 55 · Home |
| Tax treatment | Taxable growth (provisions, money market, Discretionary, crypto) · Tax-free (TFSA) · Tax-deferred (RA) · Home |
| Currency | Rand · Offshore funds · Crypto (dollar-priced) · Home |

- RA savings pot = (RA − min(vested balance, RA)) × 33% (the two-pot split used by the Retirement module); the rest is "from 55".
- Offshore funds = Discretionary × `offshore_discretionary_pct` + TFSA × `offshore_tfsa_pct`. The RA's offshore share is not tracked and counts as rand.
- **Targets** (optional, Asset type lens, investable assets only): `mix_target_<cash|funds|ra|crypto>` in % (`cash` is the Provisions + money market group). Drift = share − target in points; a drift of ≥ 2 points is called out with the rand gap (`|drift| × investable total`).

### 6a.4 Next steps

`buildNextSteps` returns ranked steps from existing state; nothing is stored. Order: severity (Act now → deadline → tax idea → tidy-up), then days left, then rand impact.

| Step | Severity | Shown when | Content |
|---|---|---|---|
| Runway below buffer | Act now | the planned runway's lowest point is below the minimum buffer (§1.6) | date and size of the lowest point; raise = max(0, save-per-month-to-stay-above-buffer − planned) |
| RA refund headroom | Deadline | ≤ 120 days to tax-year end, headroom ≥ R 1,000 and a refund > 0 | refund on min(R 10,000, headroom) at `headroomRefund / headroom` (§4.3) |
| TFSA allowance unused | Deadline | ≤ 120 days to tax-year end and room ≥ R 1,000 | room = min(R 46,000 − this tax year, R 500,000 − lifetime); unused room does not carry over |
| CGT harvesting | Tax idea | ≤ 120 days to tax-year end, Discretionary gain ≥ R 1,000, marginal rate > 0 | realise min(gain, R 50,000) tax-free; tax avoided later = that × 40% × marginal |
| Past-due future costs | Tidy-up | any future cost is past due (§1.1a) | up to three names and dates; move to provisions or delete |
| Stale balances | Tidy-up | any non-zero balance is stale (§6a.2); RA estimates and provisions are skipped | each balance with its age or "date unknown" |

Every priced step carries its working (the formula lines) and the tab that fixes it.

### 6a.5 Retirement income and levers

```
projected income = snapshot.monthly.atRetirement.net + snapshot.monthly.lumpSumDrawdown   (today's money)
on track %       = projected income / overview_target_monthly_income × 100
```
The snapshot is `calculateRetirementSnapshot` with the current Retirement params and `show_real_terms = 1`. Levers each change one param and report the change in projected income: retirement age + 2 (if still below life expectancy); `opt_ra_monthly_enabled = 1`, `opt_ra_monthly_amount` + R 3,000; `opt_tfsa_enabled = 1` (only when off).

### 6a.6 Savings rate

```
saved (last 365 days) = investment transactions + RA contributions + Debt extra repayments
savings rate          = saved / ra_annual_remuneration × 100      (none without a remuneration figure)
```

---

## 7. Hard Requirements Summary

| # | Requirement |
|---|---|
| R1 | All monetary values are in South African Rand (R). |
| R2 | Current Net, Future Net, and Monthly Savings Target recalculate whenever any input changes. |
| R3 | Future Net only includes future costs whose date is on or before the selected target date. |
| R4 | Monthly savings target uses `ceil(days / 30)` months, minimum 1 month. |
| R5 | *(Removed with the Monthly Money Allocation, §1.5.)* |
| R6 | *(Removed with the Monthly Money Allocation, §1.5.)* |
| R7 | Investment annualized return uses true cash-flow-weighted XIRR over actual contribution dates (falls back to weighted-average-period CAGR if XIRR fails to converge). |
| R8 | Investment benchmark is 6% p.a. compounded daily from each transaction date to today. |
| R9 | Annualized return displays "N/A" when years held ≤ 0.1 or data is insufficient. |
| R9a | Discretionary card shows estimated SARS CGT and net-after-tax using `taxable = max(0, gain − R 40k)`, `tax = taxable × 0.40 × marginal_rate%`. Marginal rate is user-configurable (default 41) and persisted. Tax is zero on loss, when marginal rate is 0, or when the gain is fully under the R 40k annual exclusion. TFSA and Crypto cards are unaffected. |
| R10 | Mortgage interest compounds daily; monthly factor = `(1 + daily_rate)^days_in_month − 1`. |
| R11 | Service fee does not reduce principal — it is subtracted from repayment before the effective amount is applied. |
| R12 | Loan simulation stops at balance ≤ R 10 (not zero, to account for rounding). |
| R13 | If effective repayment ≤ one month's interest, the loan will never be paid off ("Never"). |
| R14 | XIRR uses Newton-Raphson with ≤ 20 iterations, convergence at |Δrate| < 0.0001 or |XNPV| < 1. |
| R15 | History is grouped by calendar year, sorted ascending, with a totals row. |
| R16 | All calculations update in real time on any data change (no manual "calculate" step required). |
| R17 | RA tax year runs 1 March → 28/29 February; bucketing label is `YYYY/YY` (e.g. `2026/27`). |
| R18 | RA per-tax-year deductible is capped at `MIN(R 430,000, 27.5% × remuneration)` (R 430,000 when remuneration is unknown); a warning shows when any year exceeds it. The cap and percentage live only in `src/calc/sa-tax.js`. |
| R19 | RA Summary shows the current-tax-year refund both on actual contributions to date and projected to 28/29 February (typical monthly × months remaining), plus headroom under the limit. With remuneration the refund uses the SARS brackets; without, the flat refund rate. |
| R20 | RA settings (refund rate, `ra_annual_remuneration`) are persisted as keys in `db/config.private.json` (a flat JSON object); RA contribution transactions are stored in `db/transactions/ra.csv`. The public param `nominal_return_pct` lives in `db/config.public.json`. |
| R21 | Retirement two-pot split: post-Sep-2024 RA balance is split 33% savings / 67% retirement; pre-Sep-2024 balance is "vested" and grows passively. |
| R22 | Retirement de minimis: RA pot < R 360,000 at retirement collapses to a full-commutation banner; monthly drawdown = 0. The same rule applies at age 55 — when the RA pot at 55 is below R 360,000 (and no 1/3 commutation is otherwise taken), the full pot net of lump-sum tax is added to the Age-55 lump sum, an amber note explains monthly RA drawdown is N/A, and `snapshot.lumpSum.ra55IsDeMinimis` is set. |
| R23 | Living-annuity threshold: annuitised pot < R 150,000 post-retirement triggers a commutation warning at age `ageAtThreshold`. |
| R24 | Retirement lump-sum tax follows the 2026/27 retirement table; first R 550,000 is tax-free. |
| R25 | TFSA cap is enforced when "Max TFSA contributions" is enabled: on top of the current TFSA value, top up to annual R 46,000 (current tax year + future March-start years) until the lifetime R 500,000 cap is reached. |
| R26 | Show in today's money toggle deflates all displayed retirement figures by `(1 + cpi/100)^years_from_today`. Defaults to on (`show_real_terms: 1`). |
| R27 | Retirement settings persist as keys in `db/config.public.json` (generic modelling assumptions such as `withdrawal_rate_pct`, `cpi_pct`) and `db/config.private.json` (personal data and personal assumptions such as `dob`, `retirement_age`, `effective_tax_rate_pct`, scenario toggles). There is no separate `db/retirement.csv`. |
| R28 | Retirement tab reads RA pot today live from RA tab state, preferring the user-entered actual fund value (the `current_value,RA,<amount>,` row in `db/transactions/ra.csv`); when no actual value is set, it falls back to `calculatePotValueToday(raTransactions, raParams.nominal_return_pct, today)`. TFSA / Discretionary / Crypto current values are read from the Investments tab; editing any of these current-value inputs re-renders the retirement snapshot live (no tab switch required). No shared state mutation. |
| R29 | TFSA card on the Investment Tracker shows lifetime-cap usage: lifetime-contributed amount, percent of R 500,000 used (clamped 0–100), remaining headroom, and a tri-coloured progress bar (emerald < 80%, amber 80–<100%, red ≥ 100%). |
| R30 | Dutch pension start age (`opt_dutch_age`, default 68) and monthly EUR amount (`opt_dutch_eur_monthly`, default 900) are user-configurable in the retirement sidebar, persisted in `db/config.private.json`, and applied throughout the snapshot — including the "Age D" snapshot column header and the "From age D" monthly-income phase title. |
| R31 | Each of Discretionary, TFSA, and Crypto can be excluded from the retirement projection via `opt_include_discretionary`, `opt_include_tfsa`, `opt_include_crypto` (each default 1). When a flag is 0 the fund's value at every snapshot age (`liquid.at55`, `liquid.at68`, `liquid.atRetirement`) is forced to 0 and disappears from the lump-sum totals; the fund's Investment-tab value is unaffected. These flags persist in `db/config.private.json` and are restored to the checkboxes on load. The "Max TFSA contributions" toggle (`opt_tfsa_enabled`) is dependent on TFSA inclusion: enabling it auto-enables `opt_include_tfsa`, and disabling `opt_include_tfsa` auto-disables `opt_tfsa_enabled`. |
| R32 | Snapshot card includes a "Monthly from lump sum" row computed as a PMT annuity that depletes the at-retirement lump sum to zero by age `life_expectancy` (default 95) at annual return `lump_sum_drawdown_return_pct` (default 6, monthly-compounded). Both params are user-configurable in the Core sidebar; `life_expectancy` and `lump_sum_drawdown_return_pct` are public params persisted in `db/config.public.json`. The Snapshot also shows a "Max estimated monthly income" row per age column = projected RA monthly net + lump-sum monthly. Real-terms toggle deflates each cell by years from today to its respective age. |
| R33 | The Budget Timeline chart draws two savings trajectories: a solid **Planned** line (the user's planned monthly rate) and a dashed **Recommended** line (always the `requiredMonthlySavings`). `buildBudgetTimelineSeries` returns both `savingsLine` (planned) and `recommendedLine`; they coincide when no planned override is set. The planned amount persists in `db/config.private.json` under `budget_planned_monthly_savings` (non-public; absent → follow the recommendation) and is restored to the input on load. |
| R34 | *(Superseded by R38.)* The Retirement tab previously rendered two stacked-bar "Retirement at a glance" charts (Age 55 / Age D / Retirement age) and an auto-PMT year-by-year timeline; both were replaced by the single interactive scenario timeline in R38. |
| R35 | *(Replaced by R44.)* Formerly: a header KPI strip showed four read-only figures above the tab bar — Net savings now, Net savings on the selected date, Portfolio value (sum of the three Investments current values), and Debt-free by (projected payoff month, or `Never`; `—`, like the Debt results card, while the balance, repayment or next payment date is missing, so no stale projection stays on screen). These are mirrors of values the tabs already compute; the strip introduces no calculations of its own and updates on the same triggers as its source tab. |
| R36 | A header save-status chip aggregates the state of all auto-save POSTs: `Saving…` while any save is in flight, `All changes saved` after the last in-flight save succeeds, `⚠ Save failed — Retry` on any error. A failure indication persists until a successful save, so a silent failed write cannot go unnoticed, and clicking the chip re-sends every save that failed since its last success (`retryFailedSaves`). Auto-save is the only save model: no per-tab Save buttons and no header Refresh button. The chip is a real `<button>` inside a wrapping `role="status"` / `aria-live="polite"` span. **Saves never cross data modes:** the sample-data toggle first dismisses the undo toast, sends every pending debounced save in the current mode (`flushPendingSaves`) and waits for all saves in flight; it refuses to switch while any save has failed (chip: `⚠ Save failed — Retry before switching data`); it drops saves while the new mode loads. Every Import CSV… also dismisses the undo toast, and an Undo clicked after the mode changed does nothing. Start-up and the toggle share `loadAll()`, which rejects when any dataset fails to load (loaders never keep the previous mode's data). A failed toggle reverts the flag and reloads the original mode; if that reload also fails, all saves are blocked and the chip reads `⚠ Data failed to load — reload the page`. |
| R37 | *(Removed with the Monthly Money Allocation, §1.5.)* |
| R38 | The Retirement tab renders one interactive scenario timeline (`snapshot.scenario`, from `buildRetirementScenarioTimeline`; §5.5a) below the Snapshot card, replacing the older chart cards. It walks the projection month-by-month from today and samples per integer age over `[min(55, retirement_age), life_expectancy]`, with a vertical line at the retirement age. Two stacked-area charts: monthly net income by source (RA annuity / RA savings-pot / Dutch pension / user capital drawdown) and available capital by pool (discretionary / TFSA / crypto / RA lump + one-offs / annuitised RA pot). A user-entered `ret_scenario_monthly_drawdown` (persisted, private) replaces the automatic PMT: from the retirement age it is drawn **proportionally** across the liquid pools, capped so capital never goes negative. RA annuitises at `max(retirement_age, 55)` (full commutation below the R360k de minimis; sub-R150k residual commutes to liquid capital mid-retirement). All ticked optional-scenario boxes (fund inclusion, max TFSA, extra RA, savings-pot, house, inheritance, bond, Dutch) fold into the projection. Respects the real-terms toggle (R26) and re-renders on the same triggers as Card 0 (R28). |
| R40 | The Budget tab lists debts, provisions and future costs in one **Commitments** ledger (Type chip · Description · Amount · Due · delete). Every row carries `data-id` (the item id). Debt rows have no editable due date. Filter chips (All / Debts / Provisions / Future costs, with counts, `aria-pressed`) narrow the table; the chosen filter is remembered per browser in `localStorage` only, not in config. The footer shows the total for the current filter, plus per-kind subtotals on All. The table is built on the shared ledger component (`createLedger`, `src/lib/ledger.js`). A quick-add field parses one line with `parseQuickAdd`, built on `parseQuickAddTokens` (kind keyword `debt`/`provision`, else future cost; `YYYY-MM-DD` or `<month> YYYY` date; first amount `parseAmount` accepts, a bare year only as a last resort; the rest is the description) and adds the row on Enter only when both a description and an amount were found. Enter on an empty quick-add field adds a blank Future cost row. There are no "+ Add" buttons. |
| R39 | Sample data mode is announced by a header pill ("Sample data") and a full-width amber banner under the header with a **Switch to my data** button. File paths are not shown in tab toolbars; they appear only as a muted footnote inside the per-tab `⋯` overflow menu, next to **Import CSV…** (Investments, Debt, RA, Retirement; Budget has no import and no menu). Explanatory help text (e.g. the CGT note) lives in toggle popovers built on one shared helper (`src/lib/popover.js`): a real `<button>` with `aria-expanded`, closing on Escape and outside click. |
| R41 | The Budget tab ends with the runway timeline (§1.6), full width below the Commitments ledger and Financial Summary. The chart runs from today to a horizon = max(target date, latest dated future cost) + 3 months, at least 12 months, and is drawn even when no cost falls in range. `buildBudgetTimelineSeries` takes `horizonDate` separately from `futureDate`; with `horizonDate === futureDate` its output is unchanged (regression-tested). The target date is set by a range slider under the chart (an x-axis annotation marks it) or by the date input; both write `future-date`. Each dated future cost is a point on the planned line that links to its ledger row. "Lowest point ahead" = min(planned trajectory − floor) with its date, amber below the minimum buffer; "Save per month to stay above buffer" = the required-savings loop with floor + buffer over every cost up to the horizon and at the horizon. The buffer is the private config key `budget_min_buffer` (default 0; blank removes it). |
| R42 | The Retirement tab has a **Pin scenario** button above the results that saves the current params as a scenario (max 3) in the private config key `ret_scenarios` (array of `{ id, label, params }`, `params` = only the keys that differ from the defaults; not in `PUBLIC_PARAMS`). A Current card and one card per scenario show net monthly income at 55 and at the Dutch-pension age and capital at retirement, recalculated live from `calculateRetirementSnapshot` and following the real-terms toggle. Each scenario card has an editable label, **Apply** (loads the params into the sidebar, undoable via the undo toast) and **Remove** (undoable). |
| R43 | Retirement sidebar assumptions people vary most (retirement age, life expectancy, lump-sum drawdown return, withdrawal rate, tax rate, CPI, per-fund returns, offshore %, ZAR depreciation, extra RA monthly amount) each have a range slider under the input, paired by `attachSlider` (`src/lib/slider.js`). The input remains the source of truth: dragging writes it and fires its `input` event (same save and re-render path as typing); typing and programmatic sets (Apply, Undo, Import, config load) move the slider. Values outside the slider's range stay valid in the input. Ranges are listed in functional §5.2. |
| R44 | The **Overview** tab is first and selected on load; there is no header KPI strip. It shows net worth (§6a.2: investments, RA, optional home and optional Budget provisions, less the bond; never Budget savings or debts) with a "Balances used" list giving each balance's age (amber when older than 45 days or undated), the mix under four lenses with optional targets and drift (§6a.3), ranked next steps with their working and a link to the fixing tab (§6a.4), retirement income vs a target with three levers (§6a.5), and the savings rate (§6a.6). It never repeats a figure another tab shows. Its own keys are `networth_home_value`, `overview_target_monthly_income` and `mix_target_*` (private); lens, include-home and include-provisions are per-browser `localStorage` conveniences. |
| R45 | The Budget tab's Financial Summary card has a **Compare where money goes** disclosure (§1.5a) that ranks bond / RA / TFSA / ETF / crypto by after-tax value for an amount (default R 10,000) and a 1–30 year horizon, reading every assumption live from the tab that owns it and naming each source. It adds no assumption inputs, saves nothing and states it is not advice. |
| R46 | Balances record when they were entered: the 4th column of the Investments and RA `current_value` rows and of the Budget `savings` row, and the private key `current_balance_asof` for the bond. Editing a value sets today's date. Files without dates load unchanged and round-trip byte-for-byte. |
| R47 | The CGT annual exclusion (R 50,000 from 2026/27), the 40% inclusion rate and the TFSA annual (R 46,000) and lifetime (R 500,000) caps are defined once in `src/calc/sa-tax.js`; the Investments CGT estimate, bar and help text, the Retirement constants, the Overview and the comparison all use them. |
| R48 | Opening the page with `?sample` starts it in sample-data mode before anything loads (functional §8). |
| R49 | The **Unit Trust** (money market) account's growth is interest income: its card shows interest earned, interest this tax year against the shared R 23,800 interest exemption, and interest tax at the marginal rate — never CGT. Reinvested interest never counts as invested. It counts as cash (within days, taxable, rand) on the Overview, has its own History column and comparison row, and is not part of the Retirement projection (§2.2a). Its private config keys are `ut_yield_pct` and `ut_other_interest_annual`. |
| R50 | The RA tab shows a refund-limit progress bar (§4.4a): this tax year's contributions against the deduction limit, with a lighter segment for the projected debit orders to end February. Green below 80% of the limit (projected), amber from 80%, red once the projection passes the limit. |

---

## 8. Data Files

### Data files

Live data lives under `db/`:

- `db/transactions/{budget,ra,investments,debt}.csv` — date-stamped rows and `current_value` snapshots. All gitignored.
- `db/config.public.json` — generic modelling assumptions (return rates, CPI, withdrawal rate, etc.). Tracked in git.
- `db/config.private.json` — personal data (DOB, balances) and personal assumptions (tax rates, scenario toggles). Gitignored. Values are scalars except `ret_scenarios`, an array of pinned retirement scenarios (§5.5b). Private keys added for the Overview (2026-11): `networth_home_value`, `overview_target_monthly_income`, `mix_target_cash`, `mix_target_funds`, `mix_target_ra`, `mix_target_crypto` (§6a) and `current_balance_asof` (R46). Private keys added in the 2026-10 UX redesign: `budget_min_buffer` (§1.6), `budget_alloc_available`, `budget_alloc_mortgage_pct`, `budget_alloc_etf_pct` (§1.5; no longer used since 2026-12) and `ret_scenarios` (§5.5b); for the Unit Trust card (2026-12): `ut_yield_pct` and `ut_other_interest_annual` (§2.2a); none of them is in `PUBLIC_PARAMS`.

Test mode mirrors the same layout under `db/test/`. Sample seed data lives under `db/examples/`.

A comma inside a free-text description would split its CSV row, so the budget, investments, debt and RA generators write it as `;`. Data without commas round-trips byte-for-byte.

The config map is shared by every tab and each tab writes back only its own keys; the Retirement tab loads and saves only the keys of `getDefaultRetirementParams()` (R27).

The visibility allowlist that decides which params go to `config.public.json` vs `config.private.json` lives in `src/calculations.js` as `PUBLIC_PARAMS`.
