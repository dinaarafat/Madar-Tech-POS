# Madar Tech POS & Inventory

## Overview

Madar Tech POS & Inventory is an Arabic, right-to-left point-of-sale and business-management interface. It brings the cashier, customer, subscription, inventory, purchasing, expense, invoice, reporting, and settings screens into one responsive web application.

## Implemented Features

- **Dashboard:** View sample sales and revenue figures, filter dashboard data by day, week, or month, and review charts, recent invoices, stock alerts, and inventory movements.
- **Cashier:** Add subscription, product, or service line items; calculate invoice totals; select a payment method; and print the invoice.
- **Customers:** Add customer names and phone numbers to the customer table.
- **Subscriptions:** Add subscription details and calculate the subscription total and end date.
- **Inventory:** Add products and record inventory movements.
- **Purchases and suppliers:** Record purchases and add supplier details.
- **Expenses:** Record expenses with a category, amount, and date.
- **Invoices, reports, and settings:** View the corresponding invoice, report, and configuration screens and their tables and forms.
- **Navigation:** Use the responsive sidebar across screens. Its collapsed desktop state and mobile drawer state are saved in LocalStorage.
- **Notifications:** Open and dismiss the notifications panel.

Form submissions add entries to their corresponding on-screen tables. Dashboard charts and sample records use in-project demonstration data.

## Technologies

- HTML5
- CSS3
- Vanilla JavaScript
- [Lucide](https://lucide.dev/) icons
- [Chart.js](https://www.chartjs.org/) charts
- Cairo typeface from Google Fonts
- LocalStorage for sidebar state

## Project Structure

```text
MadarPOS/
├── index.html
├── assets/
│   └── images/
│       ├── logo-icon1.png
│       ├── logo-icon2.png
│       └── logo-icon3.png
├── css/
│   └── style.css
├── html/
│   ├── customers.html
│   ├── expenses.html
│   ├── inventory.html
│   ├── invoices.html
│   ├── pos.html
│   ├── purchases.html
│   ├── reports.html
│   ├── settings.html
│   └── subscriptions.html
└── js/
    ├── pages.js
    ├── script.js
    └── sidebar-state.js
```

## Run Locally

Needs Apache with PHP 8.2 or later (XAMPP) and MySQL Server 8. A static server such as Live Server is not enough: every page checks the session with PHP.

1. Put the project in `C:\xampp\htdocs\madarpos` and start Apache.
2. Import `database/schema.sql`, then `database/seed.sql` (see [docs/DATABASE.md](docs/DATABASE.md)).
3. Copy `api/config.example.php` to `api/config.local.php` and write the database user's password there.
4. Open `http://localhost/madarpos`.

No build step is required. The fonts, Lucide icons, and Chart.js are loaded from external CDNs, so an internet connection is needed for those resources.
