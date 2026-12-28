"use strict";

// Shared by the pages: dates, the state of a stock item, the status of an
// invoice, and the settings of the place. The data itself is on the server.

// ========================================
// Dates: ISO yyyy-mm-dd in local time
// ========================================

function madarToDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function madarToIso(date) {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function madarAddDays(iso, days) {
    const date = madarToDate(iso);
    date.setDate(date.getDate() + days);
    return madarToIso(date);
}

const madarIsoDaysAgo = days => madarAddDays(madarToIso(new Date()), -days);

// ISO date of a day in the month `monthsAgo` months before this one.
function madarIsoInMonth(monthsAgo, day) {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, last));
    return madarToIso(date);
}

const madarDaysBetween = (from, to) => Math.round((madarToDate(to) - madarToDate(from)) / 86400000);

// 2026-12-14 -> 14/12/2026
const madarDisplayDate = iso => iso.split("-").reverse().join("/");
const madarMonthYear = iso => iso.split("-").slice(0, 2).reverse().join("/");

const madarDaysWord = n => (n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يوماً`);

// ========================================
// Stock and invoices
// ========================================

// "out" at zero, "low" at or under the minimum, otherwise "available".
function madarStockState(product) {
    if (product.quantity === 0) return "out";
    if (product.quantity <= product.minimum) return "low";
    return "available";
}

// Items at or under their minimum, the emptiest first.
function madarStockAlerts(products) {
    return products
        .filter(product => madarStockState(product) !== "available")
        .sort((a, b) => a.quantity - b.quantity);
}

const MADAR_INVOICE_STATUS = {
    paid: { label: "مدفوعة", tone: "success" },
    cancelled: { label: "ملغاة", tone: "danger" }
};

// ========================================
// Settings: they live on the server; the business details and the payment
// accounts are also kept here for the receipts and the sign-in page
// (madarFetchSettings).
// ========================================

const MADAR_SETTINGS_KEY = "madarSettings";

const MADAR_DEFAULT_SETTINGS = {
    business: {
        name: "مدار تك",
        tagline: "مساحة عمل وكافيه",
        phone: "0599000000",
        address: "غزة، شارع الثلاثيني",
        receiptNote: "شكراً لزيارتكم"
    },
    payments: {
        "جوال باي": { account: "0599000000", holder: "مدار تك" },
        "بال باي": { account: "0599000000", holder: "مدار تك" },
        "بنك فلسطين": { account: "PS92 PALS 0000 0000 0000 0000 000", holder: "شركة مدار تك" }
    }
};

function madarLoadSettings() {
    let saved = {};
    try {
        saved = JSON.parse(localStorage.getItem(MADAR_SETTINGS_KEY) || "{}") || {};
    } catch {
        saved = {};
    }
    return {
        business: { ...MADAR_DEFAULT_SETTINGS.business, ...saved.business },
        payments: { ...MADAR_DEFAULT_SETTINGS.payments, ...saved.payments }
    };
}

// The business details, payment methods and plans from the server; the first two
// are kept in this browser too. Returns {business, payments: [{code, name,
// account, holder, logo}], plans: [{code, name, days, price}]}.
async function madarFetchSettings(options) {
    const data = await madarApi("settings.php?action=get", options);
    madarKeepSettings(data);
    return data;
}

function madarKeepSettings({ business, payments }) {
    const accounts = payments.filter(method => method.code !== "CASH")
        .map(({ name, account, holder }) => [name, { account, holder }]);
    try {
        localStorage.setItem(MADAR_SETTINGS_KEY, JSON.stringify({ ...madarLoadSettings(), business, payments: Object.fromEntries(accounts) }));
    } catch {
        // Read from the server again next time.
    }
}
