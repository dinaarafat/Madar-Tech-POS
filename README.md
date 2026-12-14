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

1. Open the project folder in Visual Studio Code.
2. Start a static web server from the project root, such as the VS Code Live Server extension.
3. Open `index.html` through the local server.

No build step is required. The Cairo font, Lucide icons, and Chart.js are loaded from external CDNs, so an internet connection is needed for those resources.
