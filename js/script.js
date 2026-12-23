"use strict";

// =========================
// Constants
// =========================

const MOBILE_QUERY = window.matchMedia("(max-width: 900px)");
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
const TOAST_DURATION = 3200;
const RING_CIRCUMFERENCE = 2 * Math.PI * 23;

const $ = id => document.getElementById(id);

// =========================
// Demo Data
// =========================

const dashboardData = {
    today: {
        label: "اليوم",
        comparison: "آخر ساعتين مقارنة بما قبلهما",
        revenue: 1850, sales: 650, purchases: 400, expenses: 150,
        labels: ["8 صباحاً", "10 صباحاً", "12 ظهراً", "2 مساءً", "4 مساءً", "6 مساءً"],
        chart: [150, 250, 300, 400, 350, 400],
        distribution: [1200, 450, 200]
    },
    week: {
        label: "هذا الأسبوع",
        comparison: "الجمعة مقارنة بالخميس",
        revenue: 6850, sales: 2150, purchases: 1600, expenses: 700,
        labels: ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"],
        chart: [800, 1100, 950, 1300, 1000, 1100, 600],
        distribution: [4700, 1500, 650]
    },
    month: {
        label: "هذا الشهر",
        comparison: "الأسبوع الرابع مقارنة بالثالث",
        revenue: 12450, sales: 1850, purchases: 3200, expenses: 1450,
        labels: ["الأسبوع الأول", "الأسبوع الثاني", "الأسبوع الثالث", "الأسبوع الرابع"],
        chart: [2200, 2800, 3250, 4200],
        distribution: [10600, 1200, 650]
    }
};

const REVENUE_SOURCES = ["الاشتراكات", "المنتجات", "الخدمات"];

const invoices = [
    { id: "#1004", customer: "نور أحمد", amount: 45, payment: "جوال باي", status: "قيد الانتظار" },
    { id: "#1003", customer: "محمد علي", amount: 200, payment: "بنك فلسطين", status: "مؤكد" },
    { id: "#1002", customer: "سارة خالد", amount: 80, payment: "بال باي", status: "مؤكد" },
    { id: "#1001", customer: "أحمد محمد", amount: 150, payment: "جوال باي", status: "مؤكد" }
];

const PAYMENT_LOGOS = {
    "جوال باي": "assets/images/Payment/jawwalPay.png",
    "بال باي": "assets/images/Payment/PALPAY.jpg",
    "بنك فلسطين": "assets/images/Payment/bank-palestine.jpg"
};

// Stock comes from the inventory (catalog.js), the same data on every page.
const stock = typeof madarLoadStock === "function"
    ? madarLoadStock()
    : { products: [], movements: [] };

const lowStockProducts = typeof madarStockAlerts === "function"
    ? madarStockAlerts(stock.products)
    : [];

const STOCK_MOVEMENT_NAMES = {
    purchase: "شراء", sale: "بيع", return: "مرتجع", damaged: "تالف", internal: "استهلاك داخلي"
};

const STOCK_INCOMING = ["purchase", "return"];

// The latest five, in the shape of the dashboard's table.
const movements = stock.movements.slice(0, 5).map(movement => ({
    product: movement.productName,
    type: STOCK_MOVEMENT_NAMES[movement.type] ?? movement.type,
    quantity: STOCK_INCOMING.includes(movement.type) ? movement.quantity : -movement.quantity,
    remaining: movement.balance,
    date: String(movement.date).split("-").reverse().join("/")
}));

// Current status does not change with the financial period.
const currentStatus = {
    activeSubscriptions: 84,
    expiredSubscriptions: 12,
    products: stock.products.length - lowStockProducts.length,
    lowStock: lowStockProducts.length
};

// Each ring shows its value as a share of this total.
const ringTotals = {
    activeSubscriptions: currentStatus.activeSubscriptions + currentStatus.expiredSubscriptions,
    expiredSubscriptions: currentStatus.activeSubscriptions + currentStatus.expiredSubscriptions,
    products: currentStatus.products + currentStatus.lowStock,
    lowStock: currentStatus.products + currentStatus.lowStock
};

// =========================
// Helpers
// =========================

const numberFormatter = new Intl.NumberFormat("en-US");
const formatNumber = value => numberFormatter.format(value);
const formatCurrency = value => `${formatNumber(value)} ₪`;

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = value =>
    String(value).replace(/[&<>"']/g, char => HTML_ESCAPES[char]);

const statusBadge = (tone, text) =>
    `<span class="status ${tone}">${escapeHtml(text)}</span>`;

const cssVar = name =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const emptyState = (title, text) => `
    <div class="empty-state">
        <span class="orbit-icon"><i data-lucide="inbox"></i></span>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(text)}</p>
    </div>`;

// Renders a list, or a designed empty state when there is nothing to show.
function renderList(containerId, items, template, empty) {
    const container = $(containerId);
    if (!container) return;

    if (items.length > 0) {
        container.innerHTML = items.map(template).join("");
        return;
    }

    const message = emptyState(empty?.title ?? "لا توجد بيانات بعد", empty?.text ?? "");
    container.innerHTML = container.tagName === "TBODY"
        ? `<tr><td colspan="${container.closest("table").tHead.rows[0].cells.length}">${message}</td></tr>`
        : message;
}

// =========================
// Templates
// =========================

// Logo paths are relative to the project root; pages in html/ go one level up.
const ASSET_PREFIX = /\/html\/[^/]*$/.test(location.pathname) ? "../" : "";

// A payment method with its logo; cash gets a banknote icon.
const paymentCell = payment => {
    const logo = PAYMENT_LOGOS[payment];
    const image = logo
        ? `<img src="${ASSET_PREFIX}${logo}" alt="" loading="lazy">`
        : '<span class="pay-icon" aria-hidden="true"><i data-lucide="banknote"></i></span>';
    return `<span class="pay-method">${image}${escapeHtml(payment)}</span>`;
};

const invoiceRow = ({ id, customer, amount, payment, status }) => `
    <tr>
        <td class="cell-num">${escapeHtml(id)}</td>
        <td class="cell-strong">${escapeHtml(customer)}</td>
        <td class="cell-num">${formatCurrency(amount)}</td>
        <td>${paymentCell(payment)}</td>
        <td>${statusBadge(status === "مؤكد" ? "success" : "warning", status)}</td>
    </tr>`;

const stockAlert = ({ name, quantity, minimum }) => {
    const isOut = quantity === 0;
    const tone = isOut ? "danger" : "warning";
    const percent = Math.max(4, Math.round((quantity / minimum) * 100));

    return `
    <div class="attention-item">
        <span class="qty-box ${tone}">${escapeHtml(quantity)}</span>
        <div>
            <div class="attention-row">
                <h3>${escapeHtml(name)}</h3>
                <small>${isOut ? "نافد" : `الحد الأدنى ${escapeHtml(minimum)}`}</small>
            </div>
            <div class="progress ${tone}" role="img" aria-label="المتبقي ${escapeHtml(quantity)} من ${escapeHtml(minimum)}">
                <span style="width: ${percent}%"></span>
            </div>
        </div>
    </div>`;
};

const MOVEMENT_TONES = { "شراء": "success", "مرتجع": "success", "بيع": "info", "استهلاك داخلي": "", "تالف": "danger" };

const movementRow = ({ product, type, quantity, remaining, date }) => `
    <tr>
        <td class="cell-strong">${escapeHtml(product)}</td>
        <td>${statusBadge(MOVEMENT_TONES[type] ?? "", type)}</td>
        <td><span class="qty-signed ${quantity > 0 ? "in" : "out"}">${quantity > 0 ? `+${quantity}` : escapeHtml(quantity)}</span></td>
        <td class="cell-num">${escapeHtml(remaining)}</td>
        <td class="cell-muted">${escapeHtml(date)}</td>
    </tr>`;

// =========================
// Charts
// =========================

function chartTheme() {
    return {
        text: cssVar("--muted"),
        grid: cssVar("--chart-grid"),
        surface: cssVar("--surface"),
        bar: cssVar("--chart-bar"),
        barActive: cssVar("--chart-bar-active"),
        series: [cssVar("--chart-1"), cssVar("--chart-2"), cssVar("--chart-3")],
        tooltipBg: "#03213D"
    };
}

// The latest period is highlighted; earlier ones recede.
const barColors = (data, theme) =>
    data.chart.map((_, i) => (i === data.chart.length - 1 ? theme.barActive : theme.bar));

function createCharts(data) {
    if (!window.Chart) return [null, null];

    const theme = chartTheme();

    Chart.defaults.font.family = '"IBM Plex Sans Arabic", sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = theme.text;
    // Change the duration only: replacing the whole object breaks Chart.js animations.
    Chart.defaults.animation.duration = REDUCED_MOTION.matches ? 0 : 500;

    const tooltip = {
        rtl: true,
        backgroundColor: theme.tooltipBg,
        titleColor: "#C3D1DE",
        bodyColor: "#FFFFFF",
        titleFont: { weight: "500" },
        bodyFont: { family: '"Readex Pro", sans-serif', size: 13, weight: "500" },
        padding: 10,
        cornerRadius: 10,
        displayColors: false,
        callbacks: { label: context => formatCurrency(context.parsed.y ?? context.parsed) }
    };

    const sales = new Chart($("salesChart"), {
        type: "bar",
        data: {
            labels: data.labels,
            datasets: [{
                label: "الإيرادات",
                data: data.chart,
                backgroundColor: barColors(data, theme),
                hoverBackgroundColor: theme.barActive,
                borderRadius: { topLeft: 8, topRight: 8, bottomLeft: 4, bottomRight: 4 },
                borderSkipped: false,
                maxBarThickness: 44,
                categoryPercentage: .7
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip },
            scales: {
                y: {
                    beginAtZero: true,
                    position: "right",
                    border: { display: false },
                    grid: { color: theme.grid },
                    ticks: { maxTicksLimit: 4, callback: value => formatNumber(value) }
                },
                x: {
                    reverse: true,
                    border: { display: false },
                    grid: { display: false },
                    ticks: { maxRotation: 0, autoSkipPadding: 10 }
                }
            }
        }
    });

    const distribution = new Chart($("revenueChart"), {
        type: "doughnut",
        data: {
            labels: REVENUE_SOURCES,
            datasets: [{
                data: data.distribution,
                backgroundColor: theme.series,
                borderWidth: 2,
                borderColor: theme.surface,
                hoverOffset: 4,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "74%",
            plugins: {
                legend: { display: false },
                tooltip: { ...tooltip, callbacks: { label: context => formatCurrency(context.parsed) } }
            }
        }
    });

    document.querySelectorAll(".chart-container.is-loading")
        .forEach(container => container.classList.remove("is-loading"));

    return [sales, distribution];
}

function applyChartTheme() {
    const theme = chartTheme();
    const data = getPeriodData();

    if (salesChart) {
        salesChart.options.scales.y.grid.color = theme.grid;
        salesChart.options.scales.y.ticks.color = theme.text;
        salesChart.options.scales.x.ticks.color = theme.text;
        salesChart.data.datasets[0].backgroundColor = barColors(data, theme);
        salesChart.data.datasets[0].hoverBackgroundColor = theme.barActive;
        salesChart.update("none");
    }

    if (revenueChart) {
        revenueChart.data.datasets[0].backgroundColor = theme.series;
        revenueChart.data.datasets[0].borderColor = theme.surface;
        revenueChart.update("none");
    }

    renderRevenueLegend(data);
}

// =========================
// Dashboard
// =========================

const periodFilter = $("periodFilter");
let salesChart = null;
let revenueChart = null;

const selectedPeriod = () =>
    periodFilter?.querySelector("input:checked")?.value ?? periodFilter?.value ?? "month";

const getPeriodData = () => dashboardData[selectedPeriod()] ?? dashboardData.month;

function renderFinancials(data) {
    $("revenue").textContent = formatNumber(data.revenue);

    for (const key of ["sales", "purchases", "expenses"]) {
        $(key).textContent = formatCurrency(data[key]);
    }

    const net = $("netIncome");
    if (net) net.textContent = formatCurrency(data.revenue - data.purchases - data.expenses);

    const label = $("periodLabel");
    if (label) label.textContent = data.label;

    renderTrend(data);
    renderRevenueLegend(data);
}

function renderTrend(data) {
    const trend = $("revenueTrend");
    if (!trend) return;

    const [previous, latest] = data.chart.slice(-2);
    const change = Math.round(((latest - previous) / previous) * 100);
    const direction = change >= 0 ? "up" : "down";

    trend.innerHTML = `
        <span class="trend-pill ${direction}">${change >= 0 ? "+" : ""}${change}%</span>
        <span>${escapeHtml(data.comparison)}</span>`;
}

function renderRevenueLegend(data) {
    const legend = $("revenueLegend");
    if (!legend) return;

    const series = chartTheme().series;
    const total = data.distribution.reduce((sum, value) => sum + value, 0);
    const share = value => Math.round((value / total) * 100);

    legend.innerHTML = REVENUE_SOURCES.map((name, i) => `
        <li>
            <span class="swatch" style="background: ${series[i]}"></span>
            <span>${escapeHtml(name)}</span>
            <span class="value">${formatCurrency(data.distribution[i])}</span>
            <span class="share">${share(data.distribution[i])}%</span>
        </li>`).join("");

    $("donutShare").textContent = `${share(data.distribution[0])}%`;
}

function renderStatus() {
    for (const [id, value] of Object.entries(currentStatus)) {
        $(id).textContent = value;
    }

    // Let the rings draw in from zero on the next frame.
    requestAnimationFrame(() => {
        document.querySelectorAll("[data-ring]").forEach(ring => {
            const key = ring.dataset.ring;
            const length = ringTotals[key] ? (currentStatus[key] / ringTotals[key]) * RING_CIRCUMFERENCE : 0;
            ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
        });
    });

    document.querySelectorAll("[data-ring-caption]").forEach(caption => {
        caption.textContent = `من أصل ${ringTotals[caption.dataset.ringCaption]}`;
    });
}

function updateCharts(data) {
    const theme = chartTheme();

    if (salesChart) {
        salesChart.data.labels = data.labels;
        salesChart.data.datasets[0].data = data.chart;
        salesChart.data.datasets[0].backgroundColor = barColors(data, theme);
        salesChart.update();
    }

    if (revenueChart) {
        revenueChart.data.datasets[0].data = data.distribution;
        revenueChart.update();
    }
}

function greetingFor(date) {
    const hour = date.getHours();
    if (hour < 12) return "صباح الخير";
    if (hour < 18) return "نهارك سعيد";
    return "مساء الخير";
}

// =========================
// UI Controls
// =========================

let toastTimer;

const TOAST_ICONS = {
    success: '<path d="M20 6 9 17l-5-5"/>',
    error: '<path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/>',
    info: '<path d="M12 11v5M12 7.5V8"/><circle cx="12" cy="12" r="9"/>'
};

// tone: "success" (default), "error" or "info".
// action (optional): { label, onClick } adds one button, e.g. an undo.
function showToast(message, tone = "success", action) {
    const toast = $("toast");
    if (!toast) return;

    toast.classList.remove("is-success", "is-error", "is-info");
    toast.classList.add(`is-${tone}`);
    toast.innerHTML = `
        <span class="toast-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${TOAST_ICONS[tone] ?? TOAST_ICONS.success}</svg>
        </span>
        <span class="toast-text">${escapeHtml(message)}</span>`;

    if (action) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "toast-action";
        button.textContent = action.label;
        button.addEventListener("click", () => {
            action.onClick();
            toast.classList.remove("show");
        }, { once: true });
        toast.append(button);
    }

    toast.classList.add("show");

    clearTimeout(toastTimer);
    // Leave more time to reach an action button.
    toastTimer = setTimeout(() => toast.classList.remove("show"), action ? TOAST_DURATION * 2 : TOAST_DURATION);
}

const menuBtn = $("menuBtn");
const notificationBtn = $("notificationBtn");
const notificationPanel = $("notificationPanel");
const themeToggle = $("themeToggle");

function syncMenuState() {
    const { classList } = document.documentElement;
    const expanded = MOBILE_QUERY.matches
        ? classList.contains("mobile-menu-open")
        : !classList.contains("sidebar-collapsed");

    menuBtn.setAttribute("aria-expanded", String(expanded));
}

function persist(key, value) {
    try {
        localStorage.setItem(key, String(value));
    } catch (error) {
        console.error(`Unable to save "${key}" to localStorage.`, error);
    }
}

const persistSidebarState = persist;

function setNotificationsOpen(isOpen) {
    notificationPanel.hidden = !isOpen;
    notificationBtn.setAttribute("aria-expanded", String(isOpen));
}

function syncThemeToggle() {
    if (!themeToggle) return;

    const isDark = document.documentElement.dataset.theme === "dark";
    themeToggle.setAttribute("aria-pressed", String(isDark));
    themeToggle.setAttribute("aria-label", isDark ? "الوضع الفاتح" : "الوضع الداكن");
}

// =========================
// Indicators on every page: the sidebar counters next to
// "المنتجات والمخزون" and "الاشتراكات", and the bell, which lists the
// stock alerts first, then the subscriptions ending within 3 days or
// ended. inventory.js calls refreshStockIndicators after each change;
// customers.js and subscriptions.js call refreshSubscriptionIndicators.
// =========================

const NOTIFICATION_LIMIT = 5;
const notificationState = { stock: [], subscriptions: [] };

// Sets the counter of one sidebar link; hidden at zero.
function setNavCount(selector, count, label, countLabel) {
    const navLink = document.querySelector(selector);
    if (!navLink) return null;

    let badge = navLink.querySelector(".nav-count");
    if (!badge) {
        badge = document.createElement("span");
        badge.className = "nav-count";
        badge.setAttribute("aria-hidden", "true");
        navLink.append(badge);
    }
    badge.textContent = count;
    badge.hidden = count === 0;
    navLink.setAttribute("aria-label", count ? `${label}، ${countLabel}` : label);
    return navLink;
}

function refreshStockIndicators(products) {
    if (typeof madarStockAlerts !== "function") return;

    const alerts = madarStockAlerts(products ?? madarLoadStock().products);
    const count = alerts.length;
    const navLink = setNavCount('.nav-link[href$="inventory.html"]', count, "المنتجات والمخزون",
        `${count} ${count === 1 ? "تنبيه" : "تنبيهات"}`);
    const href = navLink?.getAttribute("href") ?? "#";

    notificationState.stock = alerts.map(product => {
        const isOut = product.quantity === 0;
        return {
            href,
            tone: isOut ? "danger" : "warning",
            icon: isOut ? "package-x" : "package",
            title: product.name,
            detail: isOut
                ? `نفد من المخزون، الحد الأدنى ${product.minimum}`
                : `قارب على النفاد، المتبقي ${product.quantity} من حد أدنى ${product.minimum}`
        };
    });

    renderNotifications();
}

function refreshSubscriptionIndicators(customers) {
    if (typeof madarSubscriptionAlerts !== "function") return;

    const alerts = madarSubscriptionAlerts(customers ?? madarLoadCustomers());
    const count = alerts.length;
    const navLink = setNavCount('.nav-link[href$="subscriptions.html"]', count, "الاشتراكات",
        `${count} تحتاج تجديداً`);
    const href = navLink?.getAttribute("href") ?? "#";

    notificationState.subscriptions = alerts.map(({ customer, status }) => ({
        href,
        tone: status.key === "expired" ? "danger" : "warning",
        icon: status.key === "expired" ? "calendar-x" : "calendar-clock",
        title: `اشتراك ${customer.name}`,
        detail: status.key === "expired"
            ? `انتهى في ${madarDisplayDate(customer.end)}، بحاجة إلى تجديد`
            : status.left === 0
                ? "ينتهي اليوم"
                : `متبقٍ ${madarDaysWord(status.left + 1)}، ينتهي في ${madarDisplayDate(customer.end)}`
    }));

    renderNotifications();
}

function renderNotifications() {
    const items = [...notificationState.stock, ...notificationState.subscriptions];
    const count = items.length;

    const bellCount = document.querySelector("#notificationBtn .notification-count");
    if (bellCount) {
        bellCount.textContent = count;
        bellCount.hidden = count === 0;
    }
    notificationBtn?.setAttribute("aria-label", count ? `الإشعارات، ${count} جديدة` : "الإشعارات، لا جديد");

    const headBadge = notificationPanel?.querySelector(".notification-head .badge");
    if (headBadge) headBadge.textContent = count ? `${count} جديدة` : "لا جديد";

    const list = notificationPanel?.querySelector("ul");
    if (!list) return;

    if (count === 0) {
        list.innerHTML = '<li class="notification-empty">لا تنبيهات الآن. ستظهر هنا الأصناف التي تقارب على النفاد والاشتراكات التي تنتهي خلال 3 أيام.</li>';
        return;
    }

    list.innerHTML = items.slice(0, NOTIFICATION_LIMIT).map(item => `
        <li>
            <a class="notification-item" href="${escapeHtml(item.href)}">
                <span class="n-icon ${item.tone}"><i data-lucide="${item.icon}"></i></span>
                <div>
                    <p>${escapeHtml(item.title)}</p>
                    <small>${escapeHtml(item.detail)}</small>
                </div>
            </a>
        </li>`).join("") + (count > NOTIFICATION_LIMIT
        ? `<li class="notification-empty">و${count - NOTIFICATION_LIMIT} تنبيهات أخرى في صفحتي المخزون والاشتراكات.</li>`
        : "");

    window.lucide?.createIcons();
}

// =========================
// Thermal receipt (the .receipt-paper component lives in style.css).
// Used by the cashier's printed receipt and the invoices screen.
// =========================

// "21/12/2026 · 14:20" from an invoice's createdAt, or its stored date text.
function madarInvoiceWhen(invoice) {
    const date = invoice.createdAt ? new Date(invoice.createdAt) : null;
    if (!date || Number.isNaN(date.getTime())) return invoice.date || "";

    const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    return `${madarDisplayDate(madarToIso(date))} · ${time}`;
}

// business (optional): name, tagline, phone and receiptNote; the saved settings by default.
function madarReceipt(invoice, business = typeof madarLoadSettings === "function"
    ? madarLoadSettings().business
    : { name: "مدار تك", tagline: "مساحة عمل وكافيه", receiptNote: "شكراً لزيارتكم" }) {
    const status = MADAR_INVOICE_STATUS[invoice.status] ?? MADAR_INVOICE_STATUS.paid;
    const lines = invoice.items.map(item => `
        <li>
            <span class="rp-name">${escapeHtml(item.name)}</span>
            <span class="rp-line">${formatCurrency(item.price * item.quantity)}</span>
            <small class="rp-qty">${item.quantity} × ${formatCurrency(item.price)}</small>
        </li>`).join("");

    const row = (label, value, className = "") =>
        `<div${className ? ` class="${className}"` : ""}><dt>${label}</dt><dd>${value}</dd></div>`;

    return `
        <article class="receipt-paper${invoice.status === "refunded" ? " is-refunded" : ""}"
            aria-label="إيصال الفاتورة ${escapeHtml(invoice.number)}">
            <header class="rp-head">
                <span class="rp-logo" aria-hidden="true"></span>
                <strong>${escapeHtml(business.name)}</strong>
                ${business.tagline ? `<small>${escapeHtml(business.tagline)}</small>` : ""}
                ${business.phone ? `<small><bdi>${escapeHtml(business.phone)}</bdi></small>` : ""}
            </header>

            <dl class="rp-meta">
                ${row("رقم الفاتورة", `<bdi>${escapeHtml(invoice.number)}</bdi>`)}
                ${row("التاريخ", `<bdi>${escapeHtml(madarInvoiceWhen(invoice))}</bdi>`)}
                ${row("الكاشير", escapeHtml(invoice.cashier || "مدير النظام"))}
                ${row("العميل", escapeHtml(invoice.customer || "عميل نقدي"))}
                ${invoice.phone ? row("الجوال", `<bdi>${escapeHtml(invoice.phone)}</bdi>`) : ""}
            </dl>

            <ul class="rp-items">${lines}</ul>

            <dl class="rp-totals">
                ${row("المجموع الفرعي", formatCurrency(invoice.subtotal))}
                ${invoice.discount ? row("الخصم", `− ${formatCurrency(invoice.discount)}`) : ""}
                ${row("الإجمالي", formatCurrency(invoice.total), "rp-total")}
            </dl>

            <dl class="rp-meta">
                ${row("طريقة الدفع", escapeHtml(invoice.payment))}
                ${row("الحالة", status.label)}
            </dl>

            ${invoice.status === "refunded" ? '<p class="rp-stamp">مستردة</p>' : ""}

            <div class="rp-barcode" aria-hidden="true"></div>
            <p class="rp-code" dir="ltr">${escapeHtml(invoice.number)}</p>
            ${business.receiptNote ? `<p class="rp-foot">${escapeHtml(business.receiptNote)}</p>` : ""}
        </article>`;
}

// Prints the receipt held in <section class="receipt-print" id="receiptPrint">
// on an 80mm roll whose length fits the receipt. pdfName (optional) becomes
// the suggested file name when the user saves it as PDF.
function madarPrintReceipt(pdfName) {
    const area = $("receiptPrint");
    if (!area?.firstElementChild) return;

    area.classList.add("is-measuring");
    const heightMm = Math.ceil(area.offsetHeight * 25.4 / 96) + 10;
    area.classList.remove("is-measuring");

    let pageSize = $("receiptPageSize");
    if (!pageSize) {
        pageSize = document.createElement("style");
        pageSize.id = "receiptPageSize";
        document.head.append(pageSize);
    }
    pageSize.textContent = `@page receipt { size: 80mm ${Math.max(80, heightMm)}mm; margin: 4mm; }`;

    const title = document.title;
    if (pdfName) document.title = pdfName;
    window.print();
    document.title = title;
}

// =========================
// Member card (the component lives in style.css). Used by the customers
// and subscriptions screens.
// =========================

// Internet sign-in on the member card. Saved on the customer as
// internet_username and internet_password (the database column names).
const MEMBER_ICONS = {
    copy: '<path d="M8 10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2z"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M10.73 5.08a10.74 10.74 0 0 1 11.2 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/><path d="M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/>'
};

const memberIcon = (name, extra = "") =>
    `<svg class="member-icon ${extra}" viewBox="0 0 24 24" aria-hidden="true">${MEMBER_ICONS[name]}</svg>`;

function madarMemberCredentials(customer) {
    const username = customer.internet_username;
    const password = customer.internet_password;
    if (!username && !password) return "";

    const copyButton = (label, value) => `
        <button type="button" class="member-tool" data-member-copy="${escapeHtml(value)}"
            data-copy-label="${label}" aria-label="نسخ ${label}" title="نسخ ${label}">
            ${memberIcon("copy", "is-copy")}${memberIcon("check", "is-done")}
        </button>`;

    return `
        <div class="member-creds">
            <div class="member-cred">
                <span class="member-cred-label">اسم المستخدم</span>
                <div class="member-cred-row">
                    <span class="member-cred-value" dir="ltr">${escapeHtml(username || "")}</span>
                    ${copyButton("اسم المستخدم", username || "")}
                </div>
            </div>
            <div class="member-cred is-secret">
                <span class="member-cred-label">كلمة المرور</span>
                <div class="member-cred-row">
                    <span class="member-cred-value member-cred-mask" aria-label="كلمة المرور مخفية">••••••••</span>
                    <span class="member-cred-value member-cred-real" dir="ltr">${escapeHtml(password || "")}</span>
                    <button type="button" class="member-tool" data-member-reveal aria-pressed="false"
                        aria-label="إظهار كلمة المرور" title="إظهار كلمة المرور">
                        ${memberIcon("eye", "is-eye")}${memberIcon("eyeOff", "is-eye-off")}
                    </button>
                    ${copyButton("كلمة المرور", password || "")}
                </div>
            </div>
        </div>`;
}

async function madarCopyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        // No clipboard API (an insecure page): copy through a hidden field.
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.cssText = "position:fixed;opacity:0;pointer-events:none";
        document.body.append(field);
        field.select();
        const ok = document.execCommand("copy");
        field.remove();
        return ok;
    }
}

// Reveal and copy on any member card on the page.
document.addEventListener("click", async event => {
    const reveal = event.target.closest("[data-member-reveal]");
    if (reveal) {
        const secret = reveal.closest(".member-cred");
        const shown = secret.classList.toggle("is-revealed");
        const label = shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور";
        reveal.setAttribute("aria-pressed", String(shown));
        reveal.setAttribute("aria-label", label);
        reveal.title = label;
        return;
    }

    const copy = event.target.closest("[data-member-copy]");
    if (!copy) return;

    const label = copy.dataset.copyLabel;
    if (!(await madarCopyText(copy.dataset.memberCopy))) {
        showToast(`تعذّر نسخ ${label}. حدّده وانسخه يدوياً.`, "error");
        return;
    }

    copy.classList.add("is-copied");
    clearTimeout(copy.copiedTimer);
    copy.copiedTimer = setTimeout(() => copy.classList.remove("is-copied"), 1600);
    showToast(`تم نسخ ${label}.`);
});

// Reads the two internet fields of a subscription form: trims them, marks
// an empty one with its .field-error, and returns the values, or null.
// Each input #id has a wrapping #idField and an #idError.
function madarReadInternetFields(usernameId, passwordId) {
    const read = (id, message) => {
        const value = $(id).value.trim();
        $(id).value = value;
        $(`${id}Field`).classList.toggle("is-invalid", !value);
        $(`${id}Error`).textContent = value ? "" : message;
        $(`${id}Error`).hidden = Boolean(value);
        return value;
    };

    const internet_username = read(usernameId, "اكتب اسم مستخدم الإنترنت.");
    const internet_password = read(passwordId, "اكتب كلمة مرور الإنترنت.");
    return internet_username && internet_password ? { internet_username, internet_password } : null;
}

function madarClearInternetFields(...ids) {
    ids.forEach(id => {
        $(id).value = "";
        $(`${id}Field`).classList.remove("is-invalid");
        $(`${id}Error`).hidden = true;
    });
}

// An error clears as soon as the field is typed in.
document.addEventListener("input", event => {
    const input = event.target.closest("[data-internet-field]");
    if (!input) return;
    $(`${input.id}Field`)?.classList.remove("is-invalid");
    const error = $(`${input.id}Error`);
    if (error) error.hidden = true;
});

function madarMemberCard(customer) {
    const status = madarSubscriptionStatus(customer);
    const plan = madarPlanById(customer.planId);

    let width = 0;
    let left = "لا يوجد اشتراك. جدّد لتفعيل البطاقة";

    if (plan) {
        const total = MADAR_PLAN_DAYS[plan.id];
        // Days left including today, capped to the plan length.
        const remaining = Math.max(0, Math.min(total, status.left + 1));

        width = status.key === "expired" ? 100 : Math.max(4, Math.round((remaining / total) * 100));
        left = status.key === "expired"
            ? "انتهت الصلاحية، بحاجة إلى تجديد"
            : status.left === 0
                ? "ينتهي اليوم"
                : status.left + 1 > total
                    ? `متبقٍ ${madarDaysWord(status.left + 1)}، يشمل التجديد القادم`
                    : `متبقٍ ${madarDaysWord(remaining)} من ${total}`;
    }

    const cardNumber = `MDR · ${String(customer.cardNo).padStart(4, "0")} · ${customer.joined.slice(0, 4)}`;

    return `
        <article class="member-card is-${status.key}" aria-label="بطاقة عضوية ${escapeHtml(customer.name)}">
            <span class="member-orbit" aria-hidden="true"></span>
            <div class="member-card-top">
                <div>
                    <span class="member-eyebrow" dir="ltr">MADAR TECH · MEMBER</span>
                    <strong class="member-plan">${plan ? escapeHtml(plan.name) : "بدون اشتراك"}</strong>
                </div>
                <span class="member-logo" aria-hidden="true"></span>
            </div>
            <div class="member-number" dir="ltr">${escapeHtml(cardNumber)}</div>
            ${plan ? madarMemberCredentials(customer) : ""}
            <div class="member-foot">
                <div class="member-meta">
                    <strong>${escapeHtml(customer.name)}</strong>
                    <span>${plan ? `صالحة حتى ${madarDisplayDate(customer.end)}` : `عضو منذ ${madarMonthYear(customer.joined)}`}</span>
                </div>
                <div class="member-bar" aria-hidden="true"><span style="width: ${width}%"></span></div>
                <span class="member-left">${left}</span>
            </div>
        </article>`;
}

function closeMobileMenu() {
    document.documentElement.classList.remove("mobile-menu-open");
    persistSidebarState("madarSidebarMobileOpen", false);
    syncMenuState();
}

// =========================
// Dialogs: <div class="modal-overlay" data-dialog id="..."> with a .modal inside.
// Open with openDialog(id) or [data-dialog-open="id"]; close with
// closeDialog(id), [data-dialog-close], Escape or a click on the backdrop.
// =========================

let dialogReturnFocus = null;

function openDialog(id) {
    const overlay = $(id);
    if (!overlay) return;

    dialogReturnFocus = document.activeElement;
    closeMenus();
    overlay.classList.add("show");
    overlay.setAttribute("aria-hidden", "false");

    // Focus the first field once the dialog is visible.
    requestAnimationFrame(() => {
        overlay.querySelector("input:not([type=hidden]):not([readonly]), select, textarea, button:not(.modal-close)")?.focus();
    });
}

function closeDialog(id) {
    const overlay = typeof id === "string" ? $(id) : id;
    if (!overlay?.classList.contains("show")) return;

    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
    overlay.dispatchEvent(new CustomEvent("dialog:close"));
    dialogReturnFocus?.focus?.();
    dialogReturnFocus = null;
}

// =========================
// Row menus (⋯): <div class="menu"><button class="menu-toggle">…</button>
// <div class="menu-list" hidden>…</div></div>. The list is positioned
// fixed, so a table's horizontal scroll container never clips it.
// =========================

function closeMenus(except) {
    document.querySelectorAll(".menu-toggle[aria-expanded='true']").forEach(toggle => {
        if (toggle === except) return;
        toggle.setAttribute("aria-expanded", "false");
        toggle.nextElementSibling.hidden = true;
    });
}

function toggleMenu(toggle) {
    const list = toggle.nextElementSibling;
    const willOpen = list.hidden;

    closeMenus(toggle);
    list.hidden = !willOpen;
    toggle.setAttribute("aria-expanded", String(willOpen));
    if (!willOpen) return;

    positionMenu(toggle);
    list.querySelector("button, a")?.focus({ preventScroll: true });
}

function positionMenu(toggle) {
    const list = toggle.nextElementSibling;
    const rect = toggle.getBoundingClientRect();
    const width = list.offsetWidth;
    const height = list.offsetHeight;
    const below = rect.bottom + 6 + height <= window.innerHeight;

    // RTL: the list grows from the toggle's left edge into the row.
    list.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
    list.style.top = `${below ? rect.bottom + 6 : Math.max(8, rect.top - height - 6)}px`;
}

// A fixed list follows its toggle on scroll, and closes once the toggle
// has left the screen.
function followOpenMenu() {
    const toggle = document.querySelector(".menu-toggle[aria-expanded='true']");
    if (!toggle) return;

    const rect = toggle.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
        closeMenus();
        return;
    }

    positionMenu(toggle);
}

function bindEvents() {
    menuBtn.addEventListener("click", () => {
        const { classList } = document.documentElement;

        if (MOBILE_QUERY.matches) {
            classList.toggle("mobile-menu-open");
            persistSidebarState("madarSidebarMobileOpen", classList.contains("mobile-menu-open"));
        } else {
            classList.toggle("sidebar-collapsed");
            persistSidebarState("madarSidebarCollapsed", classList.contains("sidebar-collapsed"));
        }

        syncMenuState();
    });

    $("overlay")?.addEventListener("click", () => {
        if (MOBILE_QUERY.matches) closeMobileMenu();
    });

    // Fires only when the breakpoint is crossed, not on every resize.
    MOBILE_QUERY.addEventListener("change", syncMenuState);

    notificationBtn.addEventListener("click", () => {
        setNotificationsOpen(notificationPanel.hidden);
    });

    themeToggle?.addEventListener("click", () => {
        const root = document.documentElement;
        const next = root.dataset.theme === "dark" ? "light" : "dark";

        root.dataset.theme = next;
        persist("madarTheme", next);
        syncThemeToggle();
        applyChartTheme();
    });

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;

        const openMenu = document.querySelector(".menu-toggle[aria-expanded='true']");
        const openOverlay = document.querySelector(".modal-overlay[data-dialog].show");

        // Close the innermost layer first.
        if (openMenu) {
            closeMenus();
            openMenu.focus();
            return;
        }

        if (openOverlay) {
            closeDialog(openOverlay);
            return;
        }

        setNotificationsOpen(false);
        if (MOBILE_QUERY.matches) closeMobileMenu();
    });

    // One delegated listener for all document clicks.
    document.addEventListener("click", event => {
        const { target } = event;

        if (!target.closest(".notification-wrapper")) {
            setNotificationsOpen(false);
        }

        const menuToggle = target.closest(".menu-toggle");
        if (menuToggle) {
            toggleMenu(menuToggle);
        } else {
            // A choice in the list, or a click anywhere else, closes it.
            closeMenus();
        }

        const opener = target.closest("[data-dialog-open]");
        if (opener) openDialog(opener.dataset.dialogOpen);

        if (target.closest("[data-dialog-close]")) {
            closeDialog(target.closest(".modal-overlay"));
        } else if (target.matches(".modal-overlay[data-dialog]")) {
            closeDialog(target);
        }
    });

    // A fixed menu would drift away from its row.
    window.addEventListener("scroll", followOpenMenu, { passive: true });
    window.addEventListener("resize", () => closeMenus());

    periodFilter?.addEventListener("change", () => {
        const data = getPeriodData();

        renderFinancials(data);
        updateCharts(data);
        showToast(`تم عرض مؤشرات ${data.label}`);
    });

    $("logoutBtn").addEventListener("click", signOut);
}

// =========================
// Session (login.html): the signed-in user in the sidebar, and sign out.
// Pages do not require a session yet.
// =========================

function renderSignedInUser() {
    const user = typeof madarCurrentUser === "function" ? madarCurrentUser() : null;
    const card = document.querySelector(".shift-card");
    if (!user || !card) return;

    const at = new Date(user.at);
    const hours = at.getHours();
    const time = `${hours % 12 || 12}:${String(at.getMinutes()).padStart(2, "0")} ${hours < 12 ? "ص" : "م"}`;
    const role = typeof MADAR_ROLES === "object" ? MADAR_ROLES[user.role]?.label : "";

    card.querySelector(".avatar").textContent = user.name.trim().charAt(0);
    card.querySelector(".shift-info strong").textContent = user.name;
    card.querySelector(".shift-info small").textContent =
        Number.isNaN(at.getTime()) ? role : `${role ? `${role}، ` : ""}الوردية منذ ${time}`;
}

function signOut() {
    try {
        sessionStorage.removeItem("madarSession");
        localStorage.removeItem("madarSession");
    } catch {
        // Nothing saved to clear.
    }
    location.href = `${ASSET_PREFIX}login.html?signedOut=1`;
}

// =========================
// Initialize
// =========================

function init() {
    bindEvents();
    renderSignedInUser();
    syncMenuState();
    syncThemeToggle();
    refreshStockIndicators(stock.products);
    refreshSubscriptionIndicators();

    // Another tab changed the stock or the customers.
    window.addEventListener("storage", event => {
        if (event.key === "madarProducts") refreshStockIndicators();
        if (event.key === "madarCustomers") refreshSubscriptionIndicators();
    });

    const now = new Date();

    $("currentDate").textContent = now.toLocaleDateString("ar-PS-u-nu-latn", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });

    // Other pages only need the shared shell.
    if (!periodFilter) {
        window.lucide?.createIcons();
        return;
    }

    const greeting = $("greeting");
    if (greeting) greeting.firstChild.textContent = `${greetingFor(now)}، `;

    // The browser may restore the selected period after a reload.
    const data = getPeriodData();

    renderFinancials(data);
    renderStatus();

    renderList("invoicesTable", invoices, invoiceRow,
        { title: "لا توجد فواتير بعد", text: "ستظهر هنا أول فاتورة تصدرها من الكاشير." });
    renderList("stockAlerts", lowStockProducts, stockAlert,
        { title: "المخزون بخير", text: "كل الأصناف فوق الحد الأدنى." });
    renderList("stockMovements", movements, movementRow,
        { title: "لا توجد حركات مخزون", text: "سجّل عملية شراء أو بيع لتظهر هنا." });

    // Once, after all dynamic markup is in the DOM.
    window.lucide?.createIcons();

    [salesChart, revenueChart] = createCharts(data);

    // Redraw the canvas text once the web fonts have arrived.
    Promise.all([
        document.fonts?.load('12px "IBM Plex Sans Arabic"', "أ"),
        document.fonts?.load('13px "Readex Pro"', "1")
    ])
        .then(() => {
            salesChart?.update("none");
            revenueChart?.update("none");
        })
        .catch(() => {});
}

init();
