# Madar Tech — Luxury UI Spec (reference for implementation)

This folder holds the approved redesign. The `screens/*.dc.html` files are design
mockups written for a design tool: they are NOT runnable pages. Read them for
exact layout, spacing, colors, sizes and copy (every style is inline), then
rebuild each screen in the project's own stack: plain HTML + CSS + JS.

Ignore these mockup-only parts:
- `<x-dc>`, `<helmet>`, `<sc-for>`, `<sc-if>`, `<dc-import>`, `{{...}}` holes, and the
  `<script type="text/x-dc">` class. The data and logic in `renderVals()` show what
  each list contains and how state changes.
- `/_blob/<id>` image URLs. Map them to repo assets (table below).

## Design tokens (put these in :root in css/style.css)

| Token | Value | Use |
|---|---|---|
| --bg | #021627 | page background |
| --surface | #062640 | cards and panels |
| --surface-2 | #05213A | card inner column, table header |
| --surface-deep | #031B31 | sidebar, cart, side panels, inputs inside cards |
| --surface-raised | #0B3152 | selected row, icon tiles |
| --line | #12365A | 1px card borders |
| --line-soft | #0F2F4D | row dividers, progress track |
| --line-strong | #1C4468 | outline buttons, chips |
| --text | #EEF3F8 | main text |
| --text-2 | #C3D1DE | secondary text, nav links |
| --muted | #9AAFC3 | labels |
| --muted-2 | #7F96AC | captions, table headers |
| --primary | #03213D | brand navy (text on lime, member card) |
| --accent | #D5E159 | lime: primary button, active nav, key number only |
| --accent-soft | rgba(213,225,89,.12) | success badge background |
| --warning | #F7B955 (bg rgba(247,185,85,.12)) | low stock, pending |
| --danger | #FF8A8A, text #FF9C9C (bg rgba(255,138,138,.12)) | out of stock, logout |
| --info | #7FA3C4 | purchases, secondary series |

Radius: inputs/buttons 14px, cards 22-24px, hero/cart 28px, badges 20px.
Lime glow on the primary button: `box-shadow: 0 12px 30px -12px rgba(213,225,89,.6)`.
No gradients and no heavy shadows. Use 1px borders.

## Typography
- Google Fonts: `IBM Plex Sans Arabic` (400-700) for body, `Readex Pro` (300-700) for headings and ALL numbers.
- Page title 32px/500 Readex. Dashboard greeting 36px. Hero revenue 64px/500.
- KPI numbers 26-32px/500 Readex. Body 13-15px. Captions 11-12px.
- Numbers: `font-variant-numeric: tabular-nums`. Negative quantities: wrap in `dir="ltr"`.

## Layout shell (all pages except login)
- Body padding 16px. A flex row with `flex-wrap: wrap; gap: 16px`.
- Sidebar: a floating card (`--surface-deep`, 1px `--line`, radius 24px, padding 22px 16px), about 260px wide.
  Logo 48px plus "مدار تك" / "MADAR TECH · POS". Grouped nav (الرئيسية / العمليات / الإدارة).
  Active item: lime background, navy text, radius 14px, lime glow. Count badges are lime pills
  (الاشتراكات 12, المخزون 5). At the bottom: a user card ("مدير النظام · الوردية مفتوحة منذ 8:00"
  with a lime dot), then the logout link in --danger.
- Content: `flex: 999 1 560px`, padding 10px 14px 30px, vertical gap 20-22px.
- Below 900px: the sidebar stacks above the content. Grids use
  `repeat(auto-fit, minmax(min(100%, Xpx), 1fr))`. Wide tables go inside `overflow-x: auto`.

## Shared components
- Primary button: lime bg, navy text, 46px high, radius 14, weight 700.
- Secondary button: `--surface` bg, 1px `--line-strong`, white text.
- Segmented control: container `--surface` + border, radius 16, padding 5. Active segment is lime.
- Card: `--surface`, 1px `--line`, radius 24, padding 24. Card title 17px Readex 500.
- Status badge: 12px text on a 12%-tint background, radius 20, `white-space: nowrap`.
- Progress bar: 4-6px track `--line-soft`, fill lime / warning / danger.
- Table: `border-collapse: separate; border-spacing: 0`. Header 500 weight `--muted-2`.
  Rows divided by `--line-soft`. Hover row `#072A47`.

## Screens (file → target page)
| Mockup | Target | Key elements |
|---|---|---|
| screens/Login.dc.html | new: login.html | Navy art panel with concentric lime orbit circles, headline "كل اشتراك، كل فنجان، في مدار واحد.", form on the other side |
| screens/Dashboard.dc.html | index.html | Breadcrumb + search (Ctrl K) + bell + lime "فاتورة جديدة"; greeting + period segmented control; hero card: revenue 64px + delta pill + weekly bars (last bar lime) and a side column of 4 KPIs; 4 ring tiles; recent invoices table; "تحتاج انتباهك" stock list |
| screens/POS.dc.html | html/pos.html | Search with barcode icon; category chips with counts; 3 subscription cards; product grid with photo, name, price and a lime "+"; "كمية منخفضة" tag; right cart panel: customer, line items with −/+, payment method tiles with logos, lime total block with navy "تأكيد الدفع وإصدار الإيصال" |
| screens/Inventory.dc.html | html/inventory.html | 4 summary cards; tabs (المنتجات/الحركات/الموردون) + search + category select; table with thumb, SKU, price, qty/min bar, status, ⋯ menu; side panel: product movement timeline |
| screens/Customers.dc.html | html/customers.html + html/subscriptions.html | Customer list with status badges; profile card (stats + "تجديد الاشتراك" / "إصدار بطاقة"); navy member card with orbit lines, plan, card number, validity bar, days left; history list |
| screens/Invoices.dc.html | html/invoices.html | Filter chips; invoices table with the selected row highlighted; white thermal-receipt preview with dashed dividers and barcode; reprint / PDF buttons |
| screens/Reports.dc.html | html/reports.html | Weekly revenue bars; financial summary table (tfoot net in lime); revenue-source bars; 8 export report cards |
| screens/Sidebar.dc.html | shared sidebar markup in every page | see Layout shell |

## Image mapping (/_blob id → repo file)
- 1363d218… → assets/images/logo/logo-icon2.png
- f1013dca… → Products/Coffee.jpeg · a6174d9a… → Products/Nescafe.jpeg · e14cd04b… → Products/tea.jpeg
- 2de67f98… → Products/milka 1.jpeg · 7c740b93… → Products/Kinder.jpeg · 27f537b4… → Products/Pringles 1.jpeg
- 382601b8… → Products/doritos 1.jpeg · 8cbd8378… → Products/Noodles 1.jpeg · c63d3bd4… → Products/Cadbury Milk.jpeg
- d89adad5… → Products/m&m 1.jpeg · b43a05e6… → Products/laviva.jpeg
- 6d9cc67d… → Payment/PALPAY.jpg · eaced50c… → Payment/bank-palestine.jpg · b25bb116… → Payment/jawwalPay.png

## Known bug to fix first
In js/pos.js several products have `price` ≠ `priceLabel` (قهوة, نسكافيه, برنجلز, إندومي, Cadbury,
Kinder, Lavia). The cart charges `price` while the card shows `priceLabel`. Keep a single
numeric `price` and build the label from it with a formatter.
