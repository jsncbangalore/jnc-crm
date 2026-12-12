# Bills page, new version: plan

Date: 12 Dec 2026. Status: for review, nothing built yet.
Based on the live page (admin.jsnc.co.in/bills) and the code behind it.

## Goal

Today the page is a list of saved bills. The new version should answer three questions:

1. What do we owe, to whom, and by when?
2. Is every bill correct: right supplier, right GST, scan attached, stock added once?
3. How much input GST can we claim this month?

## What the page has today

- 4 number cards, a search box, a table, "Courier Bill", "Record Purchase", view scan, soft copy, delete.
- No filters, sorting, pages, export, edit, due date, payment status or pay button.

## Problems to fix first

Found by reading the code. They affect money, GST and stock, so they come before new features.

| # | Problem | Effect |
|---|---|---|
| 1 | The scan attached in Record Purchase is sent but never saved | The bill always shows "No scan" |
| 2 | Record Purchase always saves the bill as **paid** | Money you owe is hidden |
| 3 | Record Purchase and Supplier Purchase do not post to the ledger when saved | Supplier balance can be wrong |
| 4 | Record Purchase saves the supplier as plain text, with no link to the Suppliers page and no GSTIN | Payments cannot be matched to the bill |
| 5 | The form has no bill date and no due date | Bills land in the wrong month; no reminders possible |
| 6 | Choosing 0% GST is saved as 18% | Wrong GST and total |
| 7 | GST is always split CGST + SGST, even for a supplier in another state | Wrong input credit type (should be IGST) |
| 8 | One bill can hold only one item | A 10-item bill needs 10 entries |
| 9 | Deleting a bill does not take its stock back, and does not check for payments | Stock too high; payments left on a deleted bill |
| 10 | No duplicate warning. Supplier Purchase does check the number, but across all suppliers: a match adds the stock and skips the bill | Paid twice, or bill missing |
| 11 | There are 4 ways to record a purchase, and each updates stock, bill and ledger differently. "Project purchase" makes no bill at all | Numbers do not agree between pages |
| 12 | PDF scans do not open in the viewer | Only images work |
| 13 | If loading fails on the server, the page shows "No bills" | Looks like data is lost |
| 14 | The bill form allows GST only up to 28% | The 40% rate is refused |

## New version: features

### A. Page layout

- **Cards you can click:** To pay, Overdue, Due in 7 days, Input GST this month. Each one filters the list.
- **Tabs:** All, Draft, To pay, Overdue, Paid, Courier.
- **Filters:** supplier, date range, amount, GST rate, project, "no scan", "no GSTIN". Saved views.
- **Table:** bill no, date, supplier, due date, total, paid, balance, status. Choose columns, sort, load in pages.
- **Side panel:** click a bill to see the scan on one side and details on the other, with items, payments and history.
- **Phone view:** cards instead of a wide table, and a camera button to photograph a bill.
- **Export:** Excel and PDF of what is filtered.

### B. One new bill form (replaces the four)

- Pick a supplier (GSTIN and state fill in), or add one without leaving the form.
- Many items per bill, each with HSN, quantity, rate, discount and its own GST rate.
- CGST/SGST or IGST chosen from the two states.
- Freight, other charges, round-off and TDS.
- Bill date and due date. Due date fills from the supplier's payment terms.
- Bill type: goods (adds stock), service or expense (no stock), courier.
- Warehouse and project per item.
- Save as draft, or save and post. Stock, bill and ledger are saved together or not at all.
- **Duplicate warning:** same supplier, same bill number, same financial year.
- **Total check:** warns if the typed total differs from the calculated total.

### C. Payments

- Pay button on each bill, using the existing payment form; part payment supported.
- Pay several bills of one supplier together.
- Due-date reminders by notification and email (the hourly check already in the API can run these).
- "What you owe" by age: 0-30, 31-60, 61-90, over 90 days.

### D. GST

- Input GST report by month: CGST, SGST, IGST, by rate and by supplier, with Excel export.
- Flags for bills that may lose credit: no GSTIN, no scan, or unpaid near 180 days.
- **GSTR-2B match:** upload the file from the GST portal and see matched, missing and different bills.
- Debit note for goods returned to a supplier.

Your accountant should confirm the GST rules before section D is built.

### E. Control

- Edit a bill with full history: who changed what, and when.
- Cancel instead of delete: reverses stock and ledger, keeps the record. Blocked while payments are attached.
- Approval above an amount you set, for example ₹50,000.
- Separate permissions: view, add, approve, pay, cancel.

### F. Smart features (later)

- **Read the bill from a photo or PDF** and fill the form for a person to check. Needs a paid outside service, and bills would be sent to it.
- Purchase orders, and matching: ordered, received, billed.
- Price alert when an item costs more than last time.
- Repeating bills such as rent or internet.
- Import many bills from Excel.

## Build order

| Phase | What | Size |
|---|---|---|
| 1 | Fix problems 1 to 14; one save path for stock, bill and ledger; tests | Medium to large |
| 2 | New layout (A) and new form (B) | Large |
| 3 | Payments (C) and control (E) | Medium |
| 4 | GST reports and GSTR-2B match (D) | Medium |
| 5 | Smart features (F), chosen one by one | Each is separate |

Each phase can go live by itself. My suggestion is phases 1 and 2 first.

## Data changes

- **Bill:** status (draft, posted, cancelled), paid amount, TDS, round-off, other charges, approved by and when.
- **New bill items table** in place of the items stored inside the bill. Old bills are copied across and still open.
- **Supplier:** payment terms in days, state, MSME yes/no.
- **Amounts** move to exact decimals; they are stored as approximate numbers today.

**Old bills:** those saved by Record Purchase are marked paid without any payment behind them. They will be listed for you to confirm as paid or unpaid. Nothing is changed automatically.

## Decisions needed

1. Start with phases 1 and 2? (Suggested: yes)
2. Approval above an amount: wanted, and what amount? (Suggested: build it, switched off at first)
3. Reading bills from photos: is sending bills to an outside paid service acceptable? (Suggested: decide after phase 3)
4. Do you use purchase orders? If not, they stay out.

## How we will know it works

- A 10-item bill with mixed GST rates saves in one entry; stock, ledger and bill agree.
- A supplier in another state gives IGST; 0% GST stays 0%.
- The attached scan opens, image or PDF.
- The same bill number from the same supplier is warned about.
- Cancelling a bill takes back its stock and ledger entry.
- Total "To pay" equals the supplier total on the Ledger page.
