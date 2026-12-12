# Inventory page, new version: plan

12 December 2026. Nothing in this plan is built yet. Page looked at on the local test copy with demo data.

## 1. The main problem: two stock numbers

The CRM keeps stock in two places that do not talk to each other.

| | Project stock | Warehouse stock |
|---|---|---|
| Shown on the Inventory page | Yes, whenever an item has a project row | Only for items with no project row |
| Goes down when an order is dispatched | **No** | Yes |
| Goes up when you click Restock | Yes | **No** |
| Goes up when you save a bill (new bill form) | Yes | Yes |

So you can sell 10 cameras, and the Inventory page still shows the old number. New features on top of this would show wrong figures. This must be fixed first.

## 2. Other problems found

1. **Restock leaves no proper record.** It writes a line of text in the notes, with no user name and no stock movement. Two people restocking at once can lose one entry.
2. **Restock changes the selling price.** It sets the selling price equal to the buying price.
3. **Services count as stock.** "Installation & Commissioning Service" shows a shortage of 15.
4. **Same item, many rows.** An item used in two projects appears twice, with no total.
5. **Made-up values.** An item with no price shows ₹5, no package shows "0805", and no plan shows 50 needed.
6. **Low stock has two rules.** Project items are low at 10 or less; other items use their own reorder level. Saved "shortage" figures can also be out of date: one row shows "Deficit: 0".
7. **Overselling is hidden.** If an order sends out more than you have, stock is set to 0 and no warning is shown.
8. **Stock adjustment ignores the warehouse.** It changes whichever warehouse is found first, and it can go below zero.
9. **An invoice without an order does not reduce stock.**
10. **The buying list lives in one browser.** Other staff cannot see it, and clearing the browser deletes it.
11. **Built but not reachable:** warehouse transfers, stock movement history and the project stock sheet exist in the code, but no page opens them.
12. **"Wipe Data" sits beside everyday buttons.** It should move to Settings.
13. **The whole list loads at once.** It will be slow with thousands of items.

## 3. What other systems have

From their own product pages, so treat these as the sellers' claims.

| Feature | Seen in | Us today | Plan |
|---|---|---|---|
| One stock figure with full history | All | No | Phase 1 |
| Available = in stock minus reserved | Zoho, Odoo, Katana | Partly | Phase 1 |
| Stock adjustment with a reason | Zoho | Hidden | Phase 1 |
| Low stock list and alerts | Vyapar, myBillBook, Tally | Basic | Phase 2 |
| Several warehouses and transfers | Zoho, Tally, Odoo | Code only | Phase 2 |
| Reorder rules that make a purchase order | Odoo | No | Phase 3 |
| Stock count (physical check) | Odoo | No | Phase 3 |
| Barcode labels and scanning | Zoho, Odoo, Vyapar | No | Phase 4 |
| Serial numbers | Zoho | No | Phase 4 |
| Batch and expiry | Tally, Zoho | Fields only | Phase 4 |
| Parts list (BOM) and kits | Tally, Zoho, Katana | Partly | Phase 4 |
| Stock value and ageing | Tally | No | Phase 5 |
| Profit for each item | Vyapar | No | Phase 5 |

## 4. The new page

**Cards (click to filter):** Stock value, Low stock, Out of stock, On order, Not moved in 90 days.

**Tabs:** Items, Low stock, Movements, Transfers, Buying list, Stock count.

**Items list:** one row for each item: photo, name, code, category, in stock, reserved, available, on order, value, status. Open the row to see the split by warehouse and project.

**Filters:** category, warehouse, project, supplier, status, search. They stay in the link, as on the new Bills page. Pages of 25, Excel export, phone cards.

**Item panel (click a row):**
- Stock by warehouse and by project
- Every movement: date, in or out, quantity, who, and a link to the bill or order
- Last buying prices by supplier, linked to the bill
- Who bought it, and at what price
- Photo and datasheet
- Buttons: Add stock, Issue to project, Adjust, Transfer, New bill

**One "Stock in / out" form** replaces Restock:
- **Stock in with a bill** opens the new bill form
- **Stock in without a bill**, with a reason: opening stock, return, found
- **Issue to project or site**
- **Adjust**, with a reason: damaged, lost, count correction

## 5. Phases

**Phase 1: make stock correct.** One stock figure built from movements. Bills, orders, dispatch, returns, adjustments and transfers all use one path. Decimals allowed, so cable can be 2.5 metres. Goods and services kept apart. Warn before stock goes below zero. Tests for each path. A check list shows where the two old numbers differ, so you can choose the right one.

**Phase 2: the new page.** Everything in section 4 except stock count: list, item panel, stock form, movements, transfers, warehouses, low stock alerts, and a shared buying list.

**Phase 3: buying.** Suggested quantities, purchase orders to suppliers, receive goods against a purchase order (part deliveries too), match the purchase order with the bill, and stock count.

**Phase 4: tracking.** Barcode or QR labels and phone camera scanning, serial numbers with warranty dates (useful for cameras, recorders and UPS), batch and expiry, and parts lists for each project with a "what is missing" check.

**Phase 5: reports.** Stock value, ageing, fast and slow items, profit for each item, use by project, and a monthly stock statement for the accountant.

## 6. Decisions (my suggestion first)

1. **Two old numbers differ:** show both in a check list and let you choose. The page starts with the number you see today.
2. **Project stock:** one total, with part of it marked for a project. The other way is fully separate stock for each project.
3. **Below zero:** warn and allow only an admin to continue. The other way is always to block.
4. **Invoice without an order:** ask "Reduce stock?" on the invoice, ticked by default for goods.
5. **Stock value method:** weighted average cost, because it is simple to check. Please confirm this with your accountant.

## 7. Order of work

The new Bills page is not live yet, and Inventory uses the same files. Finish testing Bills and put it live first, then start Inventory. This keeps each change small and easy to undo.

## Sources

- Zoho Inventory: https://www.zoho.com/inventory/kb/general-overview/zom-feature-list.html
- Odoo Inventory: https://odoo.com/app/inventory-features and https://www.g2.com/products/odoo-inventory/features
- TallyPrime: https://help.tallysolutions.com/tally-prime/inventory/inventory-tally/ and https://tallysolutions.com/features/inventory-management
- Katana: https://www.g2.com/products/katana-cloud-inventory/features
- Vyapar: https://vyaparapp.in/use-cases/low-stock-alerts
- myBillBook: https://mybillbook.in/s/best-inventory-management-software/
