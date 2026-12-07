# Paluwagan Management System — User Journey & Business Rules

> **For Claude Code:** This is the functional spec for the web app. Rules have IDs (e.g. `R-PAY-03`) so code, tests and commits can reference them. Values written as `CONSTANT_NAME` are configurable limits; anything marked **TBD** has no decided value yet — do not invent one, keep it as a named constant. Items under [Open Questions](#16-open-questions) are undecided; ask before implementing them. Items marked *(assumption)* were inferred, not explicitly decided — implement them, but keep them easy to change.

---

## 1. Overview

A paluwagan is a rotating savings group. Every member contributes a fixed amount each period, and each period one member receives the whole pot. The cycle ends when every member has received the pot once.

**The system is a ledger, not a payment processor.** Money moves outside the app (cash, GCash, bank transfer). The app records contributions, payouts, refunds and debts, and makes the record transparent to every member.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Organizer** | The user who creates and manages a paluwagan. Always occupies one slot. Reviews all submissions. |
| **Member** | A registered user occupying a slot. The organizer is also a member. |
| **Placeholder** | A slot held by a non-user entity managed entirely by the organizer. Can later be claimed by a real user. |
| **Slot** | One position in the paluwagan. Number of slots = number of rounds. |
| **Contribution** | The fixed amount each member owes per period. |
| **Pot** | Contribution × number of slots. The full payout amount. |
| **Contribution Period _k_** | The window during which contributions for Payout _k_ are collected. |
| **Payout _k_** | The pot handed to the member at position _k_ of the payout order, on payout date _k_. |
| **Round _k_** | Contribution Period _k_ plus Payout _k_. |
| **Submission** | A member's (or organizer-on-behalf-of-placeholder's) report of a payment. Requires organizer review. |
| **Dispute** | A request to change an already-approved contribution (refund or correction). |
| **Shortfall** | The unpaid part of a member's contribution when a period closes. |
| **Debt** | A shortfall the organizer covered, owed by the member to the organizer, plus interest. |
| **Shortfall interest** | Optional percentage charged on debt, per period. |
| **Invite link** | Reusable link to join a specific paluwagan's lobby. |
| **Claim link** | Single-use link to take over a specific placeholder. |
| **Payout order** | The sequence in which members receive payouts. |
| **Swap** | Two unpaid members exchanging positions in the payout order. |

---

## 3. Lifecycle States

```
            (setup form submitted)
                      │
                      ▼
   ┌──────────────► LOBBY ──────────────► CANCELLED
   │                  │   (organizer cancels)
   │                  │ all slots filled + payout order set + launch confirmed
   │                  ▼
   │              LAUNCHED  (waiting; settings locked)
   │                  │ start date reached
   │                  ▼
   │               ACTIVE   (contribution periods + payouts)
   │                  │ last round closed + every payout confirmed
   │                  ▼
   │     COMPLETED  or  COMPLETED_WITH_OUTSTANDING_DEBT
```

- **LOBBY:** invitations, placeholders, edits, payout ordering.
- **LAUNCHED:** everything locked; waiting for the start date.
- **ACTIVE:** start date reached; contributions are being collected, then the last payouts are confirmed (R-DEC-45).
- **COMPLETED:** every payout confirmed, no outstanding debt.
- **COMPLETED_WITH_OUTSTANDING_DEBT:** every payout confirmed, at least one member still owes the organizer. Debt records stay open until settled.
- **CANCELLED:** only reachable from LOBBY (R-DEC-03).

---

## 4. Setup (Organizer Creates a Paluwagan)

Submitting the setup form creates the paluwagan in **LOBBY** with the organizer occupying one slot.

### 4.1 Fields and validation

| ID | Field | Rules |
|---|---|---|
| R-SET-01 | Name | Required. Length ≤ `MAX_NAME_LENGTH` (250, R-DEC-35). Must be unique **among the same organizer's paluwagans** (not globally). |
| R-SET-02 | Number of slots | Integer. `MIN_SLOTS` (2, *assumption*) ≤ slots ≤ `MAX_SLOTS` (30, R-DEC-35). |
| R-SET-03 | Amount mode | Organizer enters **either** the total pot **or** the contribution per member. The mode is stored, because it determines recalculation when slots change (R-LOB-10). |
| R-SET-04 | Frequency | One of `WEEKLY`, `BI_WEEKLY`, `TWICE_MONTHLY`, `MONTHLY`, `CUSTOM`. See §4.3. |
| R-SET-05 | Start date | Must be ≥ today + `MIN_START_LEAD_DAYS` (7). |
| R-SET-06 | Shortfall interest | Optional. Percentage. 0 < value ≤ `MAX_INTEREST_PERCENT` (100, R-DEC-34). At most `INTEREST_DECIMAL_PLACES` (2, *assumption*) decimal places. |
| R-SET-07 | Terms | The terms members agree to before joining or claiming a slot (R-INV-08, R-CLM-07). For now every paluwagan gets the standard terms and they can't be edited; the review step shows them (R-DEC-38). |

### 4.2 Amount calculation

| ID | Rule |
|---|---|
| R-AMT-01 | **Contribution mode:** pot = contribution × slots. |
| R-AMT-02 | **Pot mode:** contribution = ceil(pot ÷ slots) to the **whole peso**. The displayed and stored pot is then **contribution × slots**, which may exceed the entered pot. Example: entered 10,000 with 3 slots → contribution 3,334, pot 10,002. Show this adjustment to the organizer. |
| R-AMT-03 | Contribution is always a whole-peso amount. Other amounts (partial payments, interest, debt) may have centavos. Store money as integer centavos *(assumption)*. |
| R-AMT-04 | Interest amounts are rounded to the nearest centavo, half up *(assumption)*. |

### 4.3 Frequency and schedule

Let `start` = start date and `N` = number of slots. Payout date _k_ (for k = 1…N) is the _k_-th schedule date after `start`. Contribution Period _k_ runs from payout date _k−1_ (or `start` for k = 1) up to payout date _k_.

| ID | Frequency | Next date rule |
|---|---|---|
| R-FRQ-01 | `WEEKLY` | +7 days |
| R-FRQ-02 | `BI_WEEKLY` | +14 days (every two weeks, not twice a month) |
| R-FRQ-03 | `TWICE_MONTHLY` ("kinsenas") | The 15th and the last day of each month. The first payout is the first 15th or month-end at least `MIN_HALF_MONTH_DAYS` (15) days after `start` (R-DEC-02). |
| R-FRQ-04 | `MONTHLY` | Same day-of-month as `start`, **clamped to the last day of the month** when that day doesn't exist. The anchor day is kept: Jan 31 → Feb 28 (Feb 29 in leap years) → Mar 31 → Apr 30 → May 31. |
| R-FRQ-05 | `CUSTOM` | Every N days, with N ≥ `MIN_CUSTOM_INTERVAL_DAYS` (7). |

**Example (monthly, start Nov 1, 2026, 5 slots):**

| Round | Contribution period | Payout date |
|---|---|---|
| 1 | Nov 1, 2026 – Dec 1, 2026 | Dec 1, 2026 |
| 2 | Dec 1, 2026 – Jan 1, 2027 | Jan 1, 2027 |
| 3 | Jan 1 – Feb 1, 2027 | Feb 1, 2027 |
| 4 | Feb 1 – Mar 1, 2027 | Mar 1, 2027 |
| 5 | Mar 1 – Apr 1, 2027 | Apr 1, 2027 (final payout → completion) |

No payout happens on the start date itself.

---

## 5. Lobby

### 5.1 Organizer capabilities

| ID | Rule |
|---|---|
| R-LOB-01 | The organizer can generate an **invite link** for the paluwagan. The link is permanent: it can't be replaced or turned off. |
| R-LOB-02 | The organizer can **add a placeholder** to an empty slot. |
| R-LOB-03 | The organizer can generate a **claim link** for a specific placeholder. The link is permanent until claimed: it can't be replaced or turned off. |
| R-LOB-04 | The organizer can **delete a placeholder**. |
| R-LOB-05 | The organizer can **kick a joined member**. A kicked member may rejoin through the same invite link. |
| R-LOB-06 | The organizer can **cancel** the paluwagan → `CANCELLED`. |
| R-LOB-07 | Members can **leave** the lobby. Their slot becomes empty. |
| R-LOB-08 | The organizer may run the paluwagan entirely with placeholders (organizer + N−1 placeholders). |

### 5.2 Editing details in the lobby

| ID | Rule |
|---|---|
| R-LOB-09 | Any setup field may be edited while in LOBBY, subject to the same validation as §4. All members are notified of every change, including before/after values. |
| R-LOB-10 | Slot count cannot go below the number of occupied slots (members + placeholders). When slot count changes, recalculate based on the stored amount mode: contribution mode → pot changes; pot mode → contribution changes (with R-AMT-02 rounding). |
| R-LOB-11 | Any slot-count change resets the payout order. |
| R-LOB-12 | Any member leaving, being kicked, or a placeholder being deleted after the payout order is set also resets it *(assumption)*. |

### 5.3 Invite link flows

| ID | Situation | Behavior |
|---|---|---|
| R-INV-01 | Anyone opens the link | Show a landing page with the paluwagan's details (name, slots, contribution, pot, frequency, start date, shortfall interest, organizer). |
| R-INV-02 | Not logged in | Show **Log in to join** and **Register to join**. Preserve the invite token through login or registration; on success, add the user to the lobby and redirect there. |
| R-INV-03 | Logged in, not a member | Show a **Join** button. |
| R-INV-04 | Already a member | Tell them they've already joined and redirect to the lobby. |
| R-INV-05 | Paluwagan is full | Tell them it's full. The link stays valid; if a slot opens later, the link works again. |
| R-INV-06 | Paluwagan is no longer in LOBBY | Tell them it's no longer accepting members *(assumption)*. |
| R-INV-07 | One user can hold only **one** slot per paluwagan. Multiple slots per user is not supported. |
| R-INV-08 | Logged in, not a member | Show the paluwagan's terms (R-SET-07) with an "I agree to the terms" checkbox; **Join** stays disabled until it's ticked. Guests don't see the terms until they log in. After logging in or registering through the link, the visitor returns to the invite page to agree instead of joining straight away (refines R-INV-02). |

### 5.4 Claim link flows (placeholders)

| ID | Rule |
|---|---|
| R-CLM-01 | A claim link is the **only** way to take over a placeholder. |
| R-CLM-02 | A claim link is single-use and **expires once claimed**. |
| R-CLM-03 | Claiming is allowed in LOBBY, LAUNCHED and ACTIVE. |
| R-CLM-04 | The claimer must be logged in (same login/register token flow as R-INV-02) and must not already be a member of this paluwagan. |
| R-CLM-05 | Before confirming, show the placeholder's full record: payout position, contributions so far, shortfalls, outstanding debt, payouts received. |
| R-CLM-06 | On claim, the user **inherits everything** tied to the placeholder: position, contribution history, debts, payouts. History stays labeled as inherited. |
| R-CLM-07 | The claimer agrees to the terms the same way as a joining member (R-INV-08) before claiming. |

### 5.5 Payout order and launch

| ID | Rule |
|---|---|
| R-ORD-01 | Payout ordering becomes available only when **all slots are filled**. |
| R-ORD-02 | The organizer can arrange the order manually or use **random shuffle**, as many times as they like. |
| R-ORD-03 | **Launching** makes the order final; there is no separate lock step (R-DEC-27). |
| R-LCH-01 | Before launching, the organizer sees a **launch summary**: all details, schedule with every payout date and recipient, member list. The lobby page itself is that summary; launching asks for one confirmation (R-DEC-28). |
| R-LCH-02 | Launch requires: all slots filled, payout order set, start date still valid per R-SET-05 *(assumption; otherwise the organizer must edit the start date)*. |
| R-LCH-03 | On launch → `LAUNCHED`. All settings are locked from this point onward. |
| R-LCH-04 | When the start date is reached → `ACTIVE`, Contribution Period 1 opens, all members are notified. |

---

## 6. Contributions (Active Phase)

### 6.1 Submissions

| ID | Rule |
|---|---|
| R-SUB-01 | A member submits a payment report: amount, type (`CONTRIBUTION` or `DEBT_PAYMENT`), proof attachment (image, required: R-DEC-37). |
| R-SUB-02 | The organizer submits on behalf of **placeholders**, and for themselves. |
| R-SUB-03 | Every submission starts as `PENDING` and requires the organizer's review — including the organizer's own. |
| R-SUB-04 | Review outcome: `APPROVED` (counts toward the ledger) or `DENIED` (discarded). The submitter can `CANCEL` while pending. |
| R-SUB-05 | Submissions can be **stacked**: multiple pending partial submissions for the same member and period are allowed and reviewed individually, in submission order. |
| R-SUB-06 | **Cap:** a new contribution submission's amount must be ≤ contribution − approved − pending for that member and period. Same cap for debt payments against outstanding debt. |
| R-SUB-07 | Only approved amounts count. A member's period status: `PAID` (approved = contribution), `PARTIAL`, `UNPAID`, plus a `PENDING_REVIEW` indicator. |
| R-SUB-08 | Proof of payment is **required** (R-DEC-37; it was optional before). Older submissions without proof show a "No proof attached" badge in the review queue and the audit log. |
| R-SUB-09 | Self-approved submissions (organizer approving their own) are flagged in the audit log. |

### 6.2 Disputes (refunds and corrections)

| ID | Rule |
|---|---|
| R-DSP-01 | A member can dispute an **approved** contribution, proposing a corrected amount. Used both to fix mistakes and to request a refund (e.g. the member needs the money back). |
| R-DSP-02 | Disputes are reviewed by the organizer: approved → the contribution amount is updated; denied → no change. |
| R-DSP-03 | An approved reduction is recorded as a **refund** from organizer to member. |
| R-DSP-04 | Disputes for a period must be filed **and resolved** before that period's payout date. |
| R-DSP-05 | As an alternative, a member with a partial approved amount may simply submit another partial payment instead of disputing. |

---

## 7. Payout Processing

On payout date _k_, in this order:

| Step | ID | Rule |
|---|---|---|
| 1 | R-PAY-01 | Contribution Period _k_ closes. |
| 2 | R-PAY-02 | For every **non-recipient** member with a shortfall: the organizer covers it, so the pot stays complete. The shortfall becomes **debt** to the organizer (§8). |
| 3 | R-PAY-03 | For the **recipient**: net payout = pot − recipient's own shortfall this period − recipient's **total accumulated debt** (principal + accrued interest). The accumulated debt portion is settled to the organizer. |
| 4 | R-PAY-04 | If deductions exceed the pot, the net payout is 0 and the remainder stays as debt. |
| 5 | R-PAY-05 | The organizer records the payout as handed over, with proof (R-DEC-37). The recipient confirms receipt. For a placeholder recipient, the organizer records and confirms on its behalf. |
| 6 | R-PAY-06 | If _k_ < N, Contribution Period _k+1_ opens and members are notified. If _k_ = N, the paluwagan completes once every payout is confirmed (§10, R-DEC-45). |

A recipient's payout is **never reduced by other members' shortfalls** — only by their own.

---

## 8. Debt System

| ID | Rule |
|---|---|
| R-DBT-01 | Debt is created when the organizer covers a non-recipient member's shortfall (R-PAY-02). |
| R-DBT-02 | If shortfall interest is set, an interest charge of rate × principal is added when the debt is created (e.g. 1,000 shortfall at 1.25% → 1,012.50 owed). |
| R-DBT-03 | At every **later** payout date while principal remains unpaid, another charge of rate × **remaining unpaid principal** is added. **No interest on interest** (simple, not compounding). |
| R-DBT-04 | Members repay through submissions of type `DEBT_PAYMENT` (same review flow, proof required: R-DEC-37). |
| R-DBT-05 | Repayments are applied to **accrued interest first**, then principal. Partial repayments reduce the principal on which future interest is charged. |
| R-DBT-06 | Late payments for a closed period are treated as debt repayments. |
| R-DBT-07 | Interest stops when the debt is fully paid, when it is deducted from the member's payout (R-PAY-03), or when the paluwagan completes. |
| R-DBT-08 | A member who clears their debt before their payout date receives the full pot (minus any current-period shortfall). |
| R-DBT-09 | Shortfalls after a member's payout can only be tracked as debt. |
| R-DBT-10 | Without interest, total deductions can never exceed the pot. With interest, they can (R-PAY-04). |
| R-DBT-11 | Debt payments are still accepted after completion. |

### 8.1 Worked example

5 slots, contribution 2,000, pot 10,000, interest 1.25%, monthly from Nov 1, 2026. Member C is 4th in the order. Everyone else always pays in full. No new interest is charged on the debtor's own payout date (R-DEC-05).

| Payout date | Recipient | C paid | Effect on C |
|---|---|---|---|
| Dec 1 (P1) | A | 1,000 | Debt: principal 1,000 + interest 12.50 |
| Jan 1 (P2) | B | 2,000 | Interest on 1,000 → +12.50 (accrued 25.00) |
| Feb 1 (P3) | D | 500 | Interest on 1,000 → +12.50; new debt 1,500 + 18.75. Principal 2,500, accrued interest 56.25 |
| Mar 1 (P4) | **C** | 800 | Net payout = 10,000 − 1,200 (own shortfall) − 2,556.25 (debt) = **6,243.75**. Debt cleared. |
| Apr 1 (P5) | E | 0 | Debt: principal 2,000 + interest 25.00. Paluwagan completes → `COMPLETED_WITH_OUTSTANDING_DEBT`; C owes 2,025.00, interest stops. |

Test cases worth covering: the first recipient (all debt is post-payout), the last recipient (all debt is deducted), a member who pays nothing (deductions exceed the pot when interest is set), and early repayment before payout.

---

## 9. Payout Order Swaps

| ID | Rule |
|---|---|
| R-SWP-01 | A member can request to swap payout positions with another member. Both must not have received their payout yet. |
| R-SWP-02 | Flow: requester sends → target accepts or declines → organizer approves or denies → positions and payout dates update. |
| R-SWP-03 | Swaps involving the current period's recipient are blocked within `SWAP_LOCK_DAYS` (3) of the payout date. |
| R-SWP-04 | Pending swap requests expire after `SWAP_REQUEST_EXPIRY_DAYS` (7, R-DEC-35). |
| R-SWP-05 | Every step is logged and both members are notified. |

### 9.1 Leaving with a replacement (R-DEC-40)

| ID | Rule |
|---|---|
| R-WDR-01 | After launch (LAUNCHED or ACTIVE), a member can leave only by handing their slot to a replacement who takes it over at once. A slot is never left empty or turned into a placeholder. The organizer can't leave (§11: no role transfer). Placeholders change hands only through claim links (R-CLM-01). |
| R-WDR-02 | A member whose payout has happened can't leave. Neither can the open round's recipient within `SWAP_LOCK_DAYS` (3) of its payout date (as R-SWP-03). |
| R-WDR-03 | Leaving starts from an overview of the member's standing: payout turn and date, contributed so far, this round, payments made ahead, debt. Then a to-do list that must be finished before the request can be sent: no payments waiting for review, no problem report waiting, no turn swap in progress, and a decision on every approved payment for the open round or a later round: **leave it to the replacement**, or **ask for it back** with a problem report to ₱0 (R-WDR-04) that the organizer decides first. Closed rounds' money is already in their pots and can't be asked back. |
| R-WDR-04 | A problem report filed to get a payment back before leaving needs a proof photo (unlike other problem reports, R-DEC-37). An approved one records the refund as usual (R-DSP-03). |
| R-WDR-05 | **Debt doesn't block leaving.** The replacement inherits it, and the invitation shows the exact amount (principal and interest) before they accept. |
| R-WDR-06 | The request has a reason and a proof photo, both required, seen only by the leaver and the organizer (R-DEC-17). Sending it creates a single-use replacement link. One open request per slot. While it's open, the slot can't be in a swap and can't raise problem reports; the leaver still pays as usual, and what they pay stays with the slot. |
| R-WDR-07 | The replacement opens the link and may log in or register through it (R-INV-02). They see the slot's turn and payout date, its payment history, this round's unpaid part, payments left to them, the debt they'd inherit, and the terms. They must not hold a slot in this paluwagan, must not be in debt anywhere (R-DEC-39), and must not be the replacement in another open request in it. They agree to the terms and accept, or decline. |
| R-WDR-08 | Declining, or backing out after accepting but before approval, puts the request back to waiting for a replacement with a new link; the old link stops working. |
| R-WDR-09 | After acceptance, the organizer approves or rejects (with a reason). Approval re-checks every rule above. The hand-over is one transaction: the replacement takes the slot with everything tied to it (turn, payout date, history, payments ahead, debt), as in a claim (R-CLM-06), and the leaver loses access. |
| R-WDR-10 | If the slot's debt grows after the replacement accepted (a round closed short), their acceptance is reset and they must accept again. Payments the leaver makes in the meantime only help the replacement, so they don't reset it. |
| R-WDR-11 | The leaver can cancel any time before approval. A request expires `WITHDRAWAL_REQUEST_EXPIRY_DAYS` (7, as R-SWP-04) after it was sent, or when the slot's payout happens. |
| R-WDR-12 | History stays traceable: records from before the hand-over are labeled inherited and name the member who held the slot then, and every step is in the audit log. The leaver can download their member statement until the request is approved. |

---

## 10. Completion

| ID | Rule |
|---|---|
| R-CMP-01 | Once the last round has closed and every payout is confirmed (R-DEC-45): `COMPLETED` if no debt remains, otherwise `COMPLETED_WITH_OUTSTANDING_DEBT`. |
| R-CMP-02 | A **completion summary** is generated: per member, total contributed, total received, refunds, debt incurred, debt settled, debt outstanding. |
| R-CMP-03 | When all outstanding debt is settled, the state moves to `COMPLETED` *(assumption)*. |

---

## 11. Constraints (Not Supported in This Version)

- Multiple slots per user.
- Members leaving after launch without a replacement (§9.1). Kicking members after launch *(assumption, consistent with no leaving)*.
- Transferring the organizer role (possible future update).
- Editing settings after launch.
- Processing actual payments.

---

## 12. Notifications

| Event | Recipients |
|---|---|
| Lobby detail edited (with before/after) | All members |
| Member joined / left / kicked; placeholder claimed | Organizer (and all members, *assumption*) |
| Paluwagan launched; paluwagan cancelled | All members |
| Contribution period opens | All members |
| Reminder: `REMINDER_DAYS_BEFORE` (3, *assumption*) days before payout date, and on payout day, for anyone not fully paid | Affected members (organizer for placeholders) |
| Submission or dispute pending review | Organizer |
| Submission / dispute approved or denied | Submitter |
| Payout processed; confirm receipt | Recipient |
| Debt created or interest charged | Debtor |
| Swap requested / accepted / approved / expired | Involved members, organizer |
| Leaving request: accepted, declined, reset (R-WDR-10), rejected, cancelled, expired | Leaver, replacement, organizer (whoever didn't act) |
| Leaving request approved | Leaver, replacement, all members |
| Paluwagan completed | All members |
| Rate your members / rate the organizer (R-DEC-43) | Organizer / other members, on completion |

---

## 13. Audit Log

| ID | Rule |
|---|---|
| R-AUD-01 | Every action and transaction is recorded: setup, edits, joins, kicks, claims, submissions, reviews, disputes, refunds, payouts, debts, interest charges, swaps, leaving requests and hand-overs, state changes. |
| R-AUD-02 | Entries are **immutable**: never edited or deleted. Corrections appear as new entries. |
| R-AUD-03 | The audit log is **public to all members** of the paluwagan. |
| R-AUD-04 | Each entry includes: timestamp, actor, action, target member/placeholder, amounts, before/after values where applicable, proof-attached flag, self-approved flag. |

---

## 14. Exports

- **Member statement** (PDF and CSV): that member's contributions, submissions, refunds, debts, payouts.
- **Organizer ledger** (PDF and CSV): the whole paluwagan, all members and periods.
- **Completion summary** (R-CMP-02), exportable in the same formats.

---

## 15. Dashboards

### 15.1 Organizer dashboard (per active paluwagan)

- **At a glance:** current round ("Round 3 of 10"), period dates, countdown to payout, next recipient and projected payout, collection progress (collected vs. expected), health indicator (on track / at risk / short).
- **Action items:** pending-reviews queue (oldest first, with counts of submissions, disputes, swap requests), placeholders needing input, members with no submission yet with a "send reminder" action.
- **Member grid:** per member: slot position, paid this period, remaining, status, proof attached; placeholders labeled, with "copy claim link".
- **Money overview:** total collected, total paid out, remaining to pay out, shortfall covered by the organizer, debt owed per member, refunds this period.
- **History and trends:** payout timeline (past with amounts and confirmation status, upcoming with dates), collection rate per period chart, per-member reliability (on time / partial / missed).
- **Shortcuts:** exports, audit log, settings (read-only after launch).

### 15.2 Member home dashboard (across all paluwagans)

- **Due soon:** all amounts owed across every paluwagan, soonest first, each with a "submit payment" action.
- **Paluwagan cards:** name, current round, my status this period, my payout position, countdown to my payout.
- **My payouts:** received (with amounts) and upcoming (with dates).
- **Totals:** contributed, received, outstanding debt.
- **Activity feed:** approvals, denials, swap requests, reminders, organizer changes.
- **Pending:** invitations and swap requests awaiting a response.

### 15.3 Member view (inside one paluwagan)

- **My slot:** payout position, expected date, projected amount (noting deductions from my shortfalls/debt), this period's due/paid/remaining/days left; actions: submit payment, file dispute (until cutoff), request swap.
- **My history:** every submission with amount, date, review status, proof thumbnail, denial reason; per-period owed/paid/shortfall; debt with principal and accrued interest; inherited records labeled.
- **The group (read-only):** payout order with paid/upcoming status, group collection progress, audit log, paluwagan details.

---

## 16. Open Questions

All questions below are decided; see §16.1. New open questions get the next `R-OQ-*` ID.

| ID | Question |
|---|---|
| R-OQ-01 | Values for `MAX_NAME_LENGTH`, `MAX_SLOTS`, `MAX_INTEREST_PERCENT`, `SWAP_REQUEST_EXPIRY_DAYS`. Decided: R-DEC-34, R-DEC-35. |
| R-OQ-02 | `TWICE_MONTHLY`: must the start date fall on a 15th or a month-end, or is the first payout the first 15th/month-end at least one full half-month after the start? Decided: R-DEC-02. |
| R-OQ-03 | Can a paluwagan be cancelled after launch (in LAUNCHED or ACTIVE)? Decided: R-DEC-03. |
| R-OQ-04 | What happens to submissions or disputes still `PENDING` when a payout date arrives? (Options: block payout until resolved; auto-expire; convert pending contributions into debt payments after the debt is created.) Decided: R-DEC-04. |
| R-OQ-05 | On the debtor's own payout date, is the period's interest charged before the deduction? The worked example assumes **no** charge on that date. Decided: R-DEC-05. |
| R-OQ-06 | Can members see each other's individual payment status, or only group totals? Possibly an organizer setting at setup. Decided: R-DEC-06. |
| R-OQ-07 | What if a recipient never confirms receipt of a payout? Decided: R-DEC-07. |

### 16.1 Decisions (2026-10-16)

| ID | Decision |
|---|---|
| R-DEC-02 | (R-OQ-02) The first `TWICE_MONTHLY` payout is the first 15th or month-end at least `MIN_HALF_MONTH_DAYS` (15) days after the start date; later payouts alternate 15th / month-end. |
| R-DEC-03 | (R-OQ-03) Cancellation is allowed **only in LOBBY**, as §3 says. |
| R-DEC-04 | (R-OQ-04) Pending items do not block a payout. When the period closes, the shortfall is computed from approved amounts only and becomes debt as usual. Pending contribution submissions for that period stay in the review queue; if approved later they apply as **debt repayments** (R-DBT-06). |
| R-DEC-05 | (R-OQ-05) **No** interest charge on the debtor's own payout date; the debt is deducted as it stands (matches §8.1). |
| R-DEC-06 | (R-OQ-06) Full transparency: every member sees every member's payment status and debts. |
| R-DEC-07 | (R-OQ-07) An unconfirmed payout auto-confirms after `RECEIPT_AUTO_CONFIRM_DAYS` (7, R-DEC-35), after reminders; the audit log marks it auto-confirmed. |
| R-DEC-08 | Proof attachments are stored in a private Supabase Storage bucket, uploaded via signed URLs and readable only by members of that paluwagan. |
| R-DEC-09 | The rewrite starts from an empty database: the migration drops all existing data, including user accounts. |
| R-DEC-10 | (R-PAY-04) When deductions exceed the pot, the pot covers the recipient's own shortfall first, then accrued debt interest, then debt principal. What the pot can't cover stays as the recipient's existing debt; a payout never creates new debt. |
| R-DEC-11 | The organizer covers their own shortfall and never owes themselves: no debt or interest is created for the organizer. |
| R-DEC-12 | (R-OQ-01) Until values are decided, `MAX_NAME_LENGTH`, `MAX_SLOTS`, `MAX_INTEREST_PERCENT`, `SWAP_REQUEST_EXPIRY_DAYS` and `RECEIPT_AUTO_CONFIRM_DAYS` stay named constants with no value, and their rules are not enforced. |
| R-DEC-13 | (R-DSP-01) A dispute targets one approved contribution submission. The corrected amount may be lower or higher; higher is capped so the period's approved total doesn't exceed the contribution. Only a decrease creates a refund. |
| R-DEC-14 | (R-DSP-03) Refunds are recorded only; no handover or receipt confirmation. |
| R-DEC-15 | (R-SET-01) Name uniqueness is case-insensitive and ignores the organizer's cancelled paluwagans. |
| R-DEC-16 | (§9) Swaps are allowed only while ACTIVE. |
| R-DEC-17 | Proof photos are visible only to the submitter's slot and the organizer; amounts, statuses and the proof-attached flag stay visible to everyone. GCash screenshots can show account details. |
| R-DEC-18 | A contribution period stays open through the whole payout date, so members can still pay that day (§12 reminds them on payout day). It closes, and the payout is computed, just after midnight Manila time. |
| R-DEC-19 | A late contribution or debt payment can't be approved for more than the debt it would pay off (for example, the recipient's own shortfall was already taken out of their payout). The organizer denies it instead. |
| R-DEC-20 | A payout with a net amount of zero has nothing to hand over, so it is marked received straight away. |
| R-DEC-21 | (R-DSP-04) A dispute still pending when its period closes expires: the approved amount stands, the member is notified, and any missing amount can still be paid as a debt payment (R-DSP-05). One unreviewed dispute never delays a payout. |
| R-DEC-22 | (§9) The organizer acts for placeholders in swaps, as with payments (R-SUB-02). When the organizer is a party to a swap, or acts for one, their agreement is the approval: there is no separate organizer step. |
| R-DEC-23 | (§9) A slot can be in only one swap at a time (requested or awaiting approval), so two pending swaps never conflict over the same turn. |
| R-DEC-24 | (R-SWP-01, R-SWP-03) A pending swap expires when either party's payout happens. The lock window and "already paid out" are re-checked when the swap is accepted and approved. |
| R-DEC-25 | (R-SWP-04, R-DEC-12) Until `SWAP_REQUEST_EXPIRY_DAYS` has a value, pending swaps don't expire with time. |
| R-DEC-26 | (§15.1) Round health compares the share of the pot collected (approved money) with the share of the period that has passed: **at risk** when collection is more than 10 points behind the calendar, **short** when the reminder window (`REMINDER_DAYS_BEFORE`) has started and the pot isn't full, otherwise **on track**. |
| R-DEC-27 | (R-ORD-03, 2026-10-16) Locking and launching are one step. The organizer can shuffle or arrange the order until launch; launching makes the order final along with the settings. |
| R-DEC-28 | (R-LCH-01, 2026-10-17) No separate review screen before launch: once the order is set, the lobby page (details, schedule, members) is the summary, and Launch asks for one confirmation. |
| R-DEC-29 | (R-SUB-06, R-DEC-13, 2026-10-17) **Room rule.** For each member and open period, approved contributions + pending contributions + the increases asked for in pending corrections never exceed the contribution. It is checked whenever money is asked for: sending a contribution (R-SUB-06 also counts pending correction increases) and raising a correction (R-DEC-13 also counts pending contributions and other pending increases). A decrease frees nothing until it is approved. So every pending item can be approved in any order without passing the contribution. When pending payments block a correction, the form says how much is waiting and that the member can withdraw those payments (R-SUB-04) if the correction includes them. Approving a contribution or a correction is re-checked against the contribution as a safety net; if it fails, the organizer denies it instead. |
| R-DEC-30 | (R-SUB-05, 2026-10-17) Several pending payments from one member and period form a stack, reviewed in order. They are numbered ("1 of 6") so they can be told apart; the review queue lists only the next of each stack, and deciding one opens the next. |
| R-DEC-31 | (R-SUB-01, R-SUB-06, R-DEC-29, 2026-10-17) **Paying ahead.** A contribution fills what's left of the open round first, then later rounds in order (paying ahead), into any remaining round (no limit, R-DEC-36). Paying ahead needs the slot's debt covered (owed − pending debt payments = 0); until then a contribution can't go past the open round. The room rule applies to each round on its own, and rounds already covered are skipped. Approved money counts toward its round when that round closes, so the member starts that round paid. The organizer pays ahead for placeholders as for other payments (R-SUB-02), each slot judged on its own. Known limit, left as is: if an open-round payment is denied or withdrawn after paying ahead, the advance stays on its round; the organizer can deny the advance instead. |
| R-DEC-32 | (R-DSP-01, R-DSP-04, R-DEC-21, 2026-10-17) A payment made ahead can be corrected (a problem report) while its round is upcoming or open; the report still expires at that round's payout. |
| R-DEC-33 | (R-SUB-05, R-DEC-30, R-DEC-31, 2026-10-17) **One payment across rounds.** A contribution bigger than what's left this round is split by R-DEC-31's order into one part per round (e.g. ₱1,000 left this round + ₱6,000 → rounds 1–4), linked as one payment. It is reviewed, approved or denied, and withdrawn as one, and counts as one in the review queue; approval re-checks every part and fails whole if one fails. Once approved, each part is its round's own contribution and can be corrected on its own (R-DEC-32). A part whose round closes before review applies to debt like any late contribution (R-DEC-04). |
| R-DEC-34 | (R-SET-06, R-DEC-12, 2026-10-19) `MAX_INTEREST_PERCENT` is **100**: shortfall interest can be at most 100% per period. Without a cap any number was accepted (e.g. 999,999.99%). Checked as you type and on the server, on create and edit. |
| R-DEC-35 | (R-OQ-01, R-SET-01, R-SET-02, R-SWP-04, R-DEC-07, R-DEC-12, 2026-10-19) `MAX_NAME_LENGTH` is **250** characters, `MAX_SLOTS` is **30**, `SWAP_REQUEST_EXPIRY_DAYS` is **7** and `RECEIPT_AUTO_CONFIRM_DAYS` is **7**. Names and slots are checked as you type and on the server, on create and edit. A swap requested from now on expires 7 days after it was asked for (swaps already pending keep no expiry, R-DEC-25). A payout handed over and not confirmed within 7 days is marked received automatically by the daily job; the payout sheet and the activity log say so. |
| R-DEC-36 | (R-DEC-31, 2026-10-19) Paying ahead has **no limit**: once the slot's debt is covered, a member can pay every remaining round ahead. `PAY_AHEAD_MAX_ROUNDS` is removed. |
| R-DEC-37 | (R-SUB-01, R-SUB-08, R-DBT-04, R-PAY-05, 2026-10-29) **Proof is required.** Every payment needs a proof photo: contributions, debt payments and the payments the organizer records for placeholders (R-SUB-02). So does a payout handover, the organizer's own payout included (R-DEC-44). Problem reports stay without proof. Checked in the form and on the server. Payments and handovers recorded before this keep their "No proof attached" badge. |
| R-DEC-38 | (R-SET-07, R-INV-02, R-INV-08, R-CLM-07, R-AUD-01, 2026-10-29) **Terms and conditions.** Before joining or claiming a slot, a member agrees to the paluwagan's terms, to cover the legal side. The terms are text only: nothing in the app enforces them or penalizes breaking them. For now every paluwagan uses one standard text (`STANDARD_TERMS`), which the organizer can't edit; each group keeps its own copy, so changing the standard text never changes terms someone already agreed to. Existing paluwagans got the standard terms in the migration. The server refuses a join or claim without agreement, and the audit entry for the join or claim records the agreement and the text agreed to. Members already in a group (including the organizer) aren't asked again. Members can read the terms in the group's Details. When organizer editing comes, the terms lock once the first member joins. Lost in a merge and restored on 2026-10-30, with a new migration that gives every paluwagan the standard terms again. |
| R-DEC-39 | (R-INV-03, R-CLM-04, R-DBT-04, R-DBT-11, R-CLM-06, 2026-11-02) **No new paluwagan while in debt.** A user whose slot owes the organizer in any paluwagan (§8 debt: principal + accrued interest, inherited debt included, active or completed) can't start a paluwagan, join through an invite or claim a placeholder. An unpaid share of a round that's still open isn't debt and doesn't block. Only approved repayments count: a debt payment waiting for review doesn't lift the block. Debt that will come off the user's own payout (R-PAY-03) still blocks until that payout. The block lifts by itself once every balance is ₱0. The invite, claim and create pages say how much is owed in which paluwagan, with a Pay link; the server refuses with `IN_DEBT`. Paluwagans the user is already in are unaffected. Known limit, left as is: the check doesn't lock the other paluwagans, so a join at the very moment a round closes elsewhere can slip through. |
| R-DEC-40 | (§11, R-CLM-06, R-DSP-01, R-DEC-37, R-DEC-39, R-SWP-03, R-SWP-04, 2026-11-02) **Leaving with a replacement** (§9.1, R-WDR-01…12). A member may leave a launched or running paluwagan if a registered user takes over their slot at once, with the replacement's consent and the organizer's approval. Decided: debt doesn't block leaving (the replacement is shown it and inherits it); payments for the open and later rounds are either left to the replacement or asked back with problem reports to ₱0, which need proof and are decided before the request is sent; the leaver loses access but can download their statement first; the replacement sees the slot's proof photos like any holder (R-DEC-17); the swap lock window and expiry apply; the organizer can't leave. |
| R-DEC-42 | (R-SUB-01, R-SUB-06, R-DBT-04, R-DBT-05, R-DEC-19, R-DEC-31, R-DEC-33, 2026-11-02) **One payment for the debt and this round.** While a slot owes, a contribution pays the debt first, then what's left of the open round, and the form defaults to both (debt left + round left, e.g. ₱500 + ₱1,000 = ₱1,500); the amount can be changed and nothing is sent until the member sends it. Debt left is what's owed (principal + interest, approved repayments only) less pending payments toward debt; round left is R-SUB-06's cap. So the cap is debt left + round left: paying ahead still needs the debt covered before the payment is sent (R-DEC-31). A payment no bigger than the debt is a plain debt payment; one that reaches the round is stored as one batch (R-DEC-33) of a `DEBT_PAYMENT` part and a `CONTRIBUTION` part, with one proof, reviewed, approved, denied and withdrawn as one, and waits for the slot's earlier debt payments and earlier payments for that round (R-SUB-05). On approval the debt part is applied first, interest then principal (R-DBT-05), and every part is re-checked: if the debt has gone down meanwhile (e.g. taken from the slot's payout, R-PAY-03), the whole payment fails (R-DEC-19) and the organizer denies it. The debt part can't be corrected by a problem report, like any debt payment. The separate debt payment form is unchanged. |
| R-DEC-43 | (§10, R-WDR-09, R-AUD-01, R-AUD-03, R-DEC-06, R-DEC-40, 2026-11-02) **Ratings and profiles.** Users rate each other with whole stars, 1 to 5 (`MAX_STARS`). Once a paluwagan is completed (`COMPLETED` or `COMPLETED_WITH_OUTSTANDING_DEBT`), the organizer must rate every registered member holding a slot, all at once (never themselves, never placeholders): a to-do stays on the group page until it's done, and nothing else is blocked. Each member may rate the organizer (optional). The one exception to "after completion": approving a hand-over, the organizer may rate the member leaving (optional), since they lose access then; leavers can also be rated or re-rated after completion, optionally. A leaver can't rate the organizer. One rating per paluwagan, reviewer, recipient and role (member or organizer); ratings can be changed any time after, which updates it, and the audit log records every rating and change, stars included (public to members, R-AUD-03). Profiles are open to any signed-in user: name, when they joined, and two averages with their counts, the **Member rating** (from organizers) and the **Organizer rating** (from members), rounded to one decimal and drawn as five gold stars filled to the exact fraction (4.7 → four full and 70% of the fifth). No ratings in a role shows "Not Yet Rated (0 ratings)", never zero stars. Profiles never show email, contact or money. Members are linked to their profiles from the group's member lists, the organizer from the group details and from invite, claim and replacement links (signed in). |
| R-DEC-44 | (R-PAY-05, R-DEC-37, 2026-11-06) **Proof for the organizer's own payout.** Taking their own payout needs a proof photo too, checked in the form and on the server, which drops R-DEC-37's exception. It stays one step: the organizer is the only one who could confirm it, so recording it with proof is the receipt. A payout with nothing to hand over needs no proof (R-DEC-20). Own payouts recorded before this keep having no proof. |
| R-DEC-45 | (R-PAY-05, R-PAY-06, R-CMP-01, R-DBT-07, R-DEC-07, R-DEC-20, 2026-11-06) **Completion waits for every payout.** A paluwagan completes only when its last round has closed and every payout, in any round, is confirmed: by the recipient, by the organizer's record for a placeholder or their own payout (R-DEC-44), automatically (R-DEC-07), or because there was nothing to hand over (R-DEC-20). Until then it stays `ACTIVE` with no open round: no contributions, swaps, leaving or problem reports, as for any paid-out slot; debt payments still work, and no new interest is charged, since interest is only charged when a round closes. The organizer gets a daily reminder for every payout not handed over, in any round, while the paluwagan is `ACTIVE`. An organizer who never hands over keeps the paluwagan open, on purpose: that's what's true. Paluwagans completed before this stay completed, and aren't reminded. |
| R-DEC-46 | (R-PAY-05, R-DEC-07, R-DEC-17, R-DEC-37, 2026-11-06) **"I didn't get it."** A recipient asked to confirm a payout can say it never came. The handover is taken back: the payout returns to "not handed over", the auto-confirm stops, the organizer is told, and the activity log shows it. The organizer records it again with a new photo, which restarts the 7 days. The earlier photo's path stays in the audit entry, not shown to members. It only works before the payout is confirmed. Known limit, left as is: a recipient can say this every time, even if they were paid, which keeps the paluwagan open; the log shows each time, and the proof photos are the organizer's answer. |
| R-DEC-47 | (R-DEC-43, R-DEC-45, 2026-11-06) **Rating an organizer who hasn't paid out.** Members may rate the organizer from when the last round closes, without waiting for completion, or an organizer who never pays out could never be rated. They're asked then. The organizer's required rating of members still waits for completion. |
| R-DEC-48 | (R-DEC-31, R-DEC-42, R-SUB-05, 2026-12-04) **Approval keeps debt first.** A payment counts for a round that hasn't closed only if the slot owes nothing once the payment's own debt part is applied; otherwise it can't be approved and the organizer denies it, so the member sends it again and it pays the debt first. A payment for a round also waits for the slot's earlier debt payments to be reviewed (R-SUB-05). Found in QA: sending a debt payment, then a payment, then withdrawing the debt payment let the payment skip the debt (R-DEC-42) or go ahead while owing (R-DEC-31). Known effect: a payment made ahead while debt-free can't be approved if the slot runs short before it's reviewed. |
| R-DEC-49 | (R-DEC-06, R-DEC-11, R-DEC-14, R-DSP-03, R-DEC-17, 2026-12-07) **The organizer's side of the ledger is public.** Every member sees, in Debts, what the organizer owes or didn't pay in: each round the organizer didn't fully pay in and covered themselves (still never debt or interest, R-DEC-11), and every refund the organizer owes any member from an approved correction (R-DSP-03, recorded only, R-DEC-14), with the round and the amounts before and after. Amounts only: the problem report's reason and proof stay with its slot and the organizer (R-DEC-17). The Full ledger download stays organizer-only. |
| R-DEC-50 | (§15.1, R-DEC-06, 2026-12-07) **Money & records numbers for every member.** The money overview (while the paluwagan runs), "Collected by each payout" and "Each member's rounds" show to every member, not only the organizer. The overview has a sixth tile, refunds the organizer owes (R-DEC-49), and all six tiles always show, ₱0 included, so the grid stays even and a ₱0 says nothing's owed (an exception to hiding zero-value cards). The organizer's tiles read "Shortfalls you covered" / "Owed to you" / "Refunds you owe"; members see "Covered by the organizer" / "Owed to the organizer" / "Refunds owed by the organizer". |
| R-DEC-51 | (R-AUD-03, §15.3, 2026-12-07) **Filtering by date.** Activity and Your history can show what happened on one date, a Philippine calendar day (midnight to midnight, UTC+8), alongside the kind filter. History filters by kind too: payments, debt, payouts, refunds. Activity filters on the server (`?on=YYYY-MM-DD`, refused unless a real date); history, one slot's records loaded at once, filters in the browser. |
| R-DEC-52 | (§15.2, 2026-12-07) **Home order.** Your paluwagans list running ones first (Active, then Launched, then Lobby), then finished ones: a finished paluwagan where you still owe comes before settled ones. Newest first within each. Home shows them under two headings, "In progress" and "Finished", each only when it has a paluwagan; "Start a paluwagan" sits by the first. |
