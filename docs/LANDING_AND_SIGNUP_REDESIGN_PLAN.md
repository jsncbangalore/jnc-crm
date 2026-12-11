# Plan: new index (landing) page, one sign-in / sign-up flow, feature search and new design

Status: plan only, nothing built yet. Written 2026-12-11.

## 0. Decisions (2026-12-11)

| # | Decision | Effect on the plan |
|---|---|---|
| D1 | Public sign-up works as a **demo / trial**: anyone can sign up and gets a trial company. **Confirmed 2026-12-11.** | Sign-up creates the company with status `trial`; it ends after 7 days unless the platform owner activates it. The existing demo-request form stays for people who prefer a call. |
| D2 | **Yes, the email step tells the visitor** whether the email has an account. An email that already has an account cannot sign up again; it goes to sign-in. | Option b in section 3: identify step answers `existing` / `new`, protected by strict rate limits (per IP and per email). |
| D3 | **7-day free trial.** Prices are not fixed yet. | Index page shows the plans without prices ("Pricing coming soon / Contact us"); every "Get started" button says "Start 7-day free trial". Trial end date stored on the company; reminder emails on day 5 and day 7; after day 7 the company can sign in only to see a "trial ended, contact us" page until activated. |
| D4 | **Chosen (2026-12-11): Direction B layout, with both themes.** Dark is the default; a Light/Dark switch sits in the header (and on the sign-in card). The choice is remembered in the browser (localStorage) and the first visit follows the device setting (`prefers-color-scheme`). Light mode uses Direction A's colours. | Mockups: https://claude.ai/artifact/MXMucWP7UfLkvtDm74sBvo. Build with CSS variables (one set per theme) so every section and the sign-in card switch together. |
| D5 | Decided for you: **no CAPTCHA at launch.** | Rate limits + email code + a hidden "honeypot" field that bots fill in. If fake sign-ups appear, add Cloudflare Turnstile (free, the site is already behind Cloudflare). |


## 1. What exists today

| Area | Today | Where |
|---|---|---|
| Index page | `/`, `/index`, `/home` show `LandingPage` to visitors and send signed-in users to their home page | `apps/web/src/App.tsx` (`RootIndexRoute`), `apps/web/src/pages/LandingPage.tsx` (877 lines) |
| Landing content | Navbar, hero with an email box, 3 feature cards, product showcase tabs, highlights, pricing (Starter / Professional / Enterprise), final call to action | `LandingPage.tsx` |
| "Get started" | The hero email box and every "Get started" button only open `/login`. The typed email is thrown away. | `LandingPage.tsx` `handleStart` |
| Login | Email + password, optional company code, "keep me signed in", company picker for people in several companies, 2FA (authenticator app or email code), 2FA setup | `LoginPage.tsx`, `components/auth/AuthLoginForm.tsx` (966 lines) |
| Sign-up | **Does not exist.** Companies are created only by the platform owner (Platform → Client Companies), which creates the company and its first admin. | `api/src/platform/platform.service.ts` `createTenant` |
| Other public pages | Features, Solutions, Pricing, Help, Contact, Privacy, Terms, Cookies, public inquiry form, demo request | `pages/*Page.tsx`, `api/src/webhooks/demo-request.controller.ts` |
| Email codes | `OtpChallenge` table already stores hashed one-time codes with expiry, attempt limits and resend delay (used for password reset) | `prisma/schema.prisma` |
| In-app search | The top bar has a search box over modules and records (signed-in users only) | `components/layout/Navbar.tsx` |

## 2. Goal

1. A new index page that shows everything the CRM can do, with a search box so visitors can find a feature.
2. One entry point, "Continue with email": if the email already has an account, the user signs in; if not, they sign up and create their company.
3. A new visual design across the index, sign-in and sign-up pages (and the other public pages, so they match).

## 3. The sign-in / sign-up flow

### Recommended: email first, verified by a code

```
Index page / Sign in button
        |
  [ Enter work email ]  -> Continue
        |
  Server checks the email (always answers the same way, see "Security")
        |
   +----+-------------------------------+
   | account exists                     | no account
   v                                    v
 Password step (today's form)      We email a 6-digit code
   -> company picker if needed        -> enter code (verifies the email)
   -> 2FA (app or email code)         -> "Create your company" form
   -> home page                       -> 2FA setup (company requires it)
                                      -> Start Setup wizard (/start-setup)
```

- The email typed on the index page carries over (`/login?email=...` is **not** used; pass it in app state so it never lands in a URL or server log).
- `/login` keeps working (bookmarks, emails, password-reset links). `/signup` and `/get-started` open the same page on the sign-up side.
- The platform owner keeps its own page (`/platform/login`).

### Security rules for the flow
- **No account guessing:** the "does this email exist?" step must not let strangers test which emails are customers. Options (decision D2):
  - a) Always go to the password step; on that screen offer "New here? Create an account" which sends the code. Safest, one extra click for new users.
  - b) Tell the visitor which way to go, with strict rate limits per IP and per email. Smoother, but reveals whether an email is registered.
- Codes: reuse `OtpChallenge` with `purpose = "signup"`; 6 digits, 10-minute expiry, 5 attempts, 60-second resend delay (same as password reset).
- Rate limits on every new public route (existing `@nestjs/throttler`), e.g. 5 code requests per email per hour, 20 per IP per hour.
- Passwords: same strength rules as today's password reset; never stored in browser storage.
- Terms and privacy must be accepted on the sign-up form (link to `/terms`, `/privacy`); store the acceptance time.
- No CAPTCHA is planned; if bots become a problem, add one later (decision D5).

## 4. Sign-up: what the user fills in

| Field | Required | Notes |
|---|---|---|
| Work email | yes | already verified by the code |
| Your name | yes | becomes the first Administrator |
| Mobile number | yes | Indian format check (shared-validation package) |
| Password + confirm | yes | today's strength rules |
| Company name | yes | |
| Company code | auto | made from the company name (e.g. `JNC`), editable, must be unique; used in sign-in when someone belongs to several companies |
| State | yes | needed for GST (CGST/SGST vs IGST) |
| GSTIN | no | can be added later in Branding & GST Profile |
| Plan | no | defaults to the trial / Starter plan (decision D3) |
| Accept terms & privacy | yes | |

After submit the server:
1. Re-checks the code was verified for this email (short-lived sign-up token from the code step).
2. Calls the same logic as `platform.service.createTenant` (company, first admin, default pages and roles, document series), inside one database transaction. Move that logic into a shared service so the platform page and public sign-up use one code path.
3. Sets the company status to `trial` (decision D1), with a trial end date 7 days ahead.
4. Writes an audit log entry (`TENANT_SELF_SIGNUP`) and emails the platform owner.
5. Signs the new admin in (or sends them to 2FA setup if the company requires 2FA) and opens `/start-setup`.

## 5. The new index page

### Sections, top to bottom
1. **Top bar:** logo, Features, Solutions, Pricing, Help, Contact, **Sign in**, **Get started** (primary). Theme switch (light/dark). Mobile menu.
2. **Hero:** one clear sentence about the product (GST-ready CRM, sales to invoice to dispatch), the email box ("Continue with email") feeding the flow in section 3, and a product screenshot or animated mock of the dashboard.
3. **Feature search:** a search box ("Search features: GST invoice, courier, stock...") with category chips. Results update as you type, no server call.
4. **Feature catalogue** (what the search filters), grouped:
   - **Sales:** Leads (import from Excel/CSV, lead forms for your website, public inquiry page, shared cart link), Quotations, Sales orders, Customers.
   - **GST billing:** Tax invoice, SEZ invoice (LUT/bond), Bill of supply, Proforma invoice, Delivery challan, Credit notes, Purchase orders, manual or automatic document numbers, per-type print formats (A4/A5, original/duplicate copies), PDF and email to customer, payments and advance adjustment, receivables and overdue tracking.
   - **Dispatch:** Shipments, courier charges and bills, tracking numbers on invoices, shipment documents.
   - **Inventory & purchase:** Stock, SKUs, stock transfers, project stock position, Suppliers, Purchase bills, bulk Excel import.
   - **Accounts:** Party ledger (customer and supplier statements as PDF), payments, bank accounts.
   - **Insight:** Dashboard and analytics (leads, quotes, orders, receivables, overdue, activity).
   - **Team:** Users and roles (Administrator, Sub-Administrator, Project Manager, Developer Lead, Store / Inventory Manager, Finance Specialist, Accountant, Sales Representative, Developer), Access teams with per-page permissions, Daily activities and logs, Notifications.
   - **Security:** Two-step sign-in (authenticator app or email code), session timeout, audit logs, each company's data kept separate.
   - **Your brand:** Company logo, stamp and signatory on documents, GST profile, company mail accounts for sending documents.
   Each card: icon, name, one line, a "Learn more" link to the matching part of `/features`.
5. **How it works:** 3 steps (create your company, add your team and products, send your first GST invoice).
6. **Solutions by business type:** trading, manufacturing, service companies (reuse `SolutionsPage` content).
7. **Security & trust:** 2FA, audit trail, data separation, backups.
8. **Pricing:** the three plans, with the trial note (decision D3).
9. **FAQ** (accordion), **Contact / book a demo** (existing demo-request endpoint).
10. **Footer:** product links, legal pages, contact, social links.

### Feature search: how it works
- One data file, e.g. `apps/web/src/content/featureCatalog.ts`: `{ id, title, category, summary, keywords[], href }` for each feature above. The index page, `/features` and the search all read it, so a new feature is added in one place.
- Search matches title, summary and keywords, ignores case, ranks title matches first; category chips filter; "no results" shows a link to Contact.
- Keyboard: `/` focuses the box, arrow keys move through results, Enter opens.
- The list is part of the page HTML, so search engines can read it (works with `build:marketing` and `verify:seo`).

## 6. New design

- **Design tokens first:** one colour palette (brand blue plus neutrals, light and dark), type scale, spacing, corner radius and shadows, in `tailwind.config` and CSS variables. The sign-in pages, the index page and later the app use the same tokens.
- **Shared components:** `PublicLayout` (top bar + footer), `Section`, `FeatureCard`, `SearchBox`, `PlanCard`, `FaqItem`, `AuthCard`. Split the current 877-line `LandingPage.tsx` into these.
- **Sign-in / sign-up page:** two columns on desktop (form on one side, product picture and three short benefits on the other); single column on mobile. Keep the current glass step animation only if it stays under ~300 ms.
- **Mockups first:** before building, produce 2 design directions for the index page and the sign-in card (desktop + mobile) for you to choose from (decision D4).
- **Quality bar:** works on phones (375 px) to wide screens, light and dark, keyboard and screen-reader friendly, page loads fast (images compressed, sections below the first screen load lazily), honours the "reduce motion" setting.

## 7. Work breakdown

| # | Step | Where | Size |
|---|---|---|---|
| 1 | Decisions D1-D5 (section 9) and design direction | you | - |
| 2 | Design tokens + shared public components | web | M |
| 3 | Feature catalogue data file + search component | web | M |
| 4 | New index page built from the components | web | L |
| 5 | Re-skin Features, Solutions, Pricing, Help, Contact, legal pages with the same layout | web | M |
| 6 | Move company creation into a shared service (platform page keeps working) | api | M |
| 7 | Public endpoints: `POST /auth/identify` (email step), `POST /auth/signup/request-code`, `POST /auth/signup/verify-code`, `POST /auth/signup` - with rate limits and audit logs | api | L |
| 8 | Unified sign-in / sign-up page; email carried over from the index page; `/signup` and `/get-started` routes | web | L |
| 9 | Platform owner: list of self-signed-up companies, with trial end dates; extend, activate or remove a trial | web + api | M |
| 10 | Tests: API tests for each new endpoint (happy path, wrong code, expired code, rate limit, duplicate email / company code, no account guessing); browser tests for sign-in, sign-up and search; existing auth and tenant-isolation tests still pass | both | M |
| 11 | Release: API to Render (push to `main`), web as a new `jnc-crm-web-dist.zip`; check live sign-in, sign-up with a test email, then remove the test company | both | S |

Steps 2-5 (index and design) and 6-7 (sign-up backend) can be done in parallel; step 8 needs both.

## 8. Risks

- **Fake sign-ups / spam companies:** rate limits, email verification, optional approval (D1), and a platform view to remove them.
- **Account guessing** through the email step: see D2.
- **Breaking today's sign-in:** keep `AuthLoginForm` logic (company picker, 2FA, session rules) and only change its look and first step; run the existing session test suite (`npm run test:session:suite`, `test:auth-security`).
- **Mail limits:** sign-up codes go through the same provider as password reset (Brevo/Resend); check the daily sending limit.
- **Render free plan wake-up:** the first request after idle can take several seconds; show a "connecting..." state on the email step so users don't click twice.

## 9. Decisions needed from you

- **D1 - Who can create a company?** a) Anyone, instantly active (true self-service). b) Anyone can sign up, but the company stays *pending* until the platform owner approves. c) No public sign-up: "Get started" sends a demo / access request instead.
- **D2 - Email step:** a) never reveal whether an email has an account (safer), or b) tell the visitor and go straight to sign-in or sign-up (smoother).
- **D3 - Plans:** free trial length (e.g. 14 days) and which plan new companies start on; are prices shown on the index page?
- **D4 - Design:** pick from 2 mockups; any brand colours, fonts or reference sites you like.
- **D5 - Bot protection:** start without CAPTCHA (rate limits only), or add one from day one.
