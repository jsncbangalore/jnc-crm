# Projects, products and business types: plan

12 December 2026. Nothing in this plan is built yet.

## 1. The idea

1. A company adds a **project** or a **product**, and arranges its components under it.
2. Every bill, stock entry, order, invoice and work log can say which project it belongs to.
3. The CRM works for three kinds of company, not only product companies:
   - **Product companies:** make or sell goods
   - **IT companies:** software, websites, installation, yearly support
   - **Digital marketing companies:** monthly clients, campaigns, posts, ads

All three use the same Projects page. Each one sees only the parts it needs.

## 2. What the CRM has today

| Part | Today | Problem |
|---|---|---|
| Projects | Made in Daily Activities, with people and hours | Has no customer, dates, budget or components |
| Project name in Inventory | Typed as plain text | Not connected to the real project. "Metro Hub" and "Metro-Hub" become two projects |
| Products | A table exists in the database | No page in use, and no list of components |
| Quotation, order, invoice | Work well | Cannot be linked to a project |
| Deleting a project | Removes the project | **Also deletes all its work hours** |
| Kind of company | Not asked at sign-up | Everyone sees the same menu, such as Shipments and Inventory |
| Monthly invoices | Not there | IT support and marketing clients need them |

## 3. Project and product: the difference

- A **product** is something you make or sell again and again. Example: "8 Camera CCTV Kit". Its component list is for **one piece**.
- A **project** is one job for one customer. Example: "Smart Campus Phase 1". Its component list is for **the whole job**.

They work together: add "8 Camera CCTV Kit" × 3 to a project, and the CRM fills in all components for 3 kits. You can then change the list for that project only. The product stays the same.

## 4. The Projects page

**List:** name, customer, type, person in charge, due date, progress, and status: planned, active, on hold, done, cancelled. Filters, search, Excel and phone cards, as on the new Bills and Inventory pages.

**Inside one project:**

| Tab | What it shows | Product | IT | Marketing |
|---|---|---|---|---|
| Overview | Customer, dates, team, budget, progress | Yes | Yes | Yes |
| Components | Parts list and what is missing | Yes | If used | No |
| Tasks | Work, person, due date, status | Yes | Yes | Yes |
| Hours | From Daily Activities | Yes | Yes | Yes |
| Money | Quotations, orders, invoices, bills, profit | Yes | Yes | Yes |
| Support | Yearly contracts, customer problems, renewals | If used | Yes | No |
| Content | Post calendar and customer approval | No | No | Yes |
| Campaigns | Ad budget, spend and results | No | No | Yes |
| Files | Drawings, agreements, designs | Yes | Yes | Yes |

### Components tab

| Component | Needed | Set aside | Used | In stock | Missing |
|---|---|---|---|---|---|
| 4MP IP Dome Camera | 24 | 10 | 8 | 4 | 2 |

Missing = needed − set aside − used − free stock.

Buttons: **Add component, Add from product, Copy from another project, Set aside, Use, Put missing on buying list, Excel import**.

Components can be put in groups, such as "Ground floor" or "Control room".

### Products page

Product name, photo, component list for one piece, cost and selling price. It also shows **how many you can make now** from your stock. The **Make** button takes the components out of stock and adds the finished product.

## 5. Choose the project everywhere

A "Project" box on leads, quotations, orders, invoices, bills, stock in / out and daily work. It is optional. When a quotation becomes an order and then an invoice, the project goes with it.

**Add new project** is inside the box, so nobody has to leave the form.

## 6. Kind of company

At sign-up and in Settings, ask: **"What does your company do?"** You can tick more than one: Products, IT services, Digital marketing.

| | Products | IT services | Digital marketing |
|---|---|---|---|
| Inventory, Suppliers, Shipments | Shown | Off, can turn on | Off, can turn on |
| Projects, Leads, Invoices, Ledger | Shown | Shown | Shown |
| Word for a project | Project | Project | Client work |
| Ready templates | CCTV, panel assembly | Website, app, network setup, yearly support | SEO, social media, Google and Meta ads, website |

This only changes what is shown. No data is deleted, and everything can be turned on later. **Companies that use the CRM today keep every page they have now.**

## 7. For IT companies

- Project steps with money, such as 30% start, 40% demo, 30% go live. One click makes the invoice for a finished step.
- Hours for each person and project, marked as chargeable or not.
- Yearly support contracts (AMC), with a reminder 60, 30 and 7 days before the end.
- Domain, hosting, SSL and licence list with end dates. Passwords are **not** stored here.
- Support requests: problem, priority, person, time taken.
- Monthly or yearly invoices made automatically as drafts.

## 8. For digital marketing companies

- Monthly packages: for example 12 posts, 4 reels and 1 report. Shows how many are done this month.
- Monthly invoices made as drafts.
- Content calendar: idea, design, customer approval, posted.
- Approval link: the customer opens it and clicks Approve or Change. No login needed.
- Campaigns: platform, budget, spend, leads and cost for each lead. Numbers are typed or imported from Excel at first.
- Ad money paid for the customer is shown apart from your own fee.
- Monthly report for the customer as PDF.

Direct connection to Google Ads, Meta and Instagram is **not** in this plan. Those companies must approve the app first, so it should be its own plan later.

## 9. Profit for each project

Invoices (without GST) − components used − direct bills − hours × cost per hour = **profit**.

- Components used are counted at average buying cost. A bill for stock items is not counted a second time.
- Cost per hour is set for each person. Only admin and accountant can see costs and profit.

## 10. What other systems have

From their own pages and articles, so treat these as the sellers' claims.

| Feature | Seen in | Phase |
|---|---|---|
| Profit with expected, invoiced and billed amounts | Odoo | 3 |
| Invoice by fixed price, finished step or hours | Odoo | 4 |
| Make a project from an order | Odoo | 1 |
| Item made of other items and services | Zoho Inventory | 2 |
| Making it lowers component stock and raises product stock | Zoho Inventory | 2 |
| Contracts that renew and invoice by themselves | Pulseway, Kaseya, Acronis | 4 |
| Content calendar, customer approval without a full login | Planable | 5 |

## 11. Phases

**Phase 1: one real project.** Projects page, Overview, Tasks and Hours tabs, project box on all forms, and kind of company. Old typed names are joined to real projects. Where two names look the same, you choose. Deleting a project with work or money in it is stopped; you archive it instead.

**Phase 2: components and products.** Components tab, Products page with component lists, what is missing, buying list, Make button, copy and templates.

**Phase 3: money.** Money tab, cost per hour, budget and profit for each project.

**Phase 4: IT and repeat invoices.** Steps with invoices, monthly and yearly invoices, support contracts, reminders, domain and licence list, support requests.

**Phase 5: digital marketing.** Monthly packages, content calendar, approval link, campaigns, monthly report.

Phase 4 comes before 5 because marketing clients also need the monthly invoices.

**Where it stands (12 December 2026):** Phases 1 to 5 are built and tested on the local test CRM. None of them is live yet. Invoices to make are shown under Projects, "To do". They open filled in and get their number only when a person saves them, so the GST numbers stay in order.

## 12. Decisions (my suggestion first)

1. **More than one kind of company:** yes, tick as many as you need. The other way is only one.
2. **Project on forms:** optional. The other way is to force it, which slows down small sales.
3. **Component missing:** warn, and allow work to continue. The other way is to block.
4. **Monthly invoices:** made as a draft, and a person checks and sends. The other way is to send automatically.
5. **Who can see a project:** admin sees all, staff see only the projects they are in. The other way is everyone sees all.
6. **Product inside another product:** not in the first version. Say so if you need it.

## 13. Order of work

The new Bills and Inventory pages are not live yet, and Phases 1 and 2 use the same files. Finish testing those and put them live first, then start Phase 1.

This replaces "parts lists for each project" in Phase 4 of the Inventory plan. The other Inventory phases stay the same.

## Sources

- Odoo: https://www.odoo.com/documentation/18.0/applications/services/project/project_management/project_profitability.html and https://odoo.com/app/project-features
- Zoho Inventory: https://www.zoho.com/us/inventory/kb/composite-items/composite-about.md and https://www.zoho.com/inventory/kb/composite-items/bundling-about.html
- Pulseway: https://intercom.help/pulseway/en/articles/7236568-psa-contracts-recurring-services
- Kaseya: https://help.bms.kaseya.com/help/Content/Finance/bms-contracts-recurring-services.html
- Acronis: https://www.acronis.com/en/support/documentation/AcronisCyberCloud/psa-create-contract.html
- Planable: https://planable.io/blog/marketing-agency-software/
