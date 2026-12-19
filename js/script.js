"use strict";

// =========================
// Constants
// =========================

const MOBILE_QUERY = window.matchMedia("(max-width: 900px)");
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
const TOAST_DURATION = 3000;
const COLORS = {
    primary: "#03213D",
    accent: "#D5E159",
    neutral: "#94A3B8",
    muted: "#64748B",
    border: "#E2E8F0",
    white: "#FFFFFF"
};

const $ = id => document.getElementById(id);

// =========================
// Demo Data
// =========================

const dashboardData = {
    today: {
        revenue: 1850, sales: 650, purchases: 400, expenses: 150,
        labels: ["8 صباحاً", "10 صباحاً", "12 ظهراً", "2 مساءً", "4 مساءً", "6 مساءً"],
        chart: [150, 250, 300, 400, 350, 400],
        distribution: [1200, 450, 200]
    },
    week: {
        revenue: 6850, sales: 2150, purchases: 1600, expenses: 700,
        labels: ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"],
        chart: [800, 1100, 950, 1300, 1000, 1100, 600],
        distribution: [4700, 1500, 650]
    },
    month: {
        revenue: 12450, sales: 1850, purchases: 3200, expenses: 1450,
        labels: ["الأسبوع الأول", "الأسبوع الثاني", "الأسبوع الثالث", "الأسبوع الرابع"],
        chart: [2200, 2800, 3250, 4200],
        distribution: [10600, 1200, 650]
    }
};

const invoices = [
    { id: "#1001", customer: "أحمد محمد", amount: 150, payment: "جوال باي", status: "مؤكد" },
    { id: "#1002", customer: "سارة خالد", amount: 80, payment: "بال باي", status: "مؤكد" },
    { id: "#1003", customer: "محمد علي", amount: 200, payment: "بنك فلسطين", status: "مؤكد" },
    { id: "#1004", customer: "نور أحمد", amount: 45, payment: "جوال باي", status: "قيد الانتظار" }
];

const lowStockProducts = [
    { name: "المياه المعدنية", quantity: 5, minimum: 15 },
    { name: "القهوة", quantity: 3, minimum: 10 },
    { name: "الأكواب الورقية", quantity: 8, minimum: 20 },
    { name: "العصير", quantity: 0, minimum: 10 },
    { name: "الشاي", quantity: 4, minimum: 10 }
];

const movements = [
    { product: "المياه المعدنية", type: "شراء", quantity: 50, remaining: 50, date: "10/12/2026" },
    { product: "المياه المعدنية", type: "بيع", quantity: -12, remaining: 38, date: "11/12/2026" },
    { product: "المياه المعدنية", type: "استهلاك داخلي", quantity: -3, remaining: 35, date: "12/12/2026" },
    { product: "الأكواب الورقية", type: "تالف", quantity: -2, remaining: 8, date: "12/12/2026" },
    { product: "المياه المعدنية", type: "بيع", quantity: -30, remaining: 5, date: "14/12/2026" }
];

// Current status does not change with the financial period.
const currentStatus = {
    activeSubscriptions: 84,
    expiredSubscriptions: 12,
    products: 56,
    lowStock: lowStockProducts.length
};

// =========================
// Helpers
// =========================

const numberFormatter = new Intl.NumberFormat("en-US");
const formatCurrency = value => `${numberFormatter.format(value)} ₪`;

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = value =>
    String(value).replace(/[&<>"']/g, char => HTML_ESCAPES[char]);

const statusBadge = (tone, text) =>
    `<span class="status ${tone}">${escapeHtml(text)}</span>`;

function renderList(containerId, items, template) {
    $(containerId).innerHTML = items.map(template).join("");
}

// =========================
// Templates
// =========================

const invoiceRow = ({ id, customer, amount, payment, status }) => `
    <tr>
        <td>${escapeHtml(id)}</td>
        <td>${escapeHtml(customer)}</td>
        <td>${formatCurrency(amount)}</td>
        <td>${escapeHtml(payment)}</td>
        <td>${statusBadge(status === "مؤكد" ? "success" : "warning", status)}</td>
    </tr>`;

const stockAlert = ({ name, quantity, minimum }) => {
    const isOut = quantity === 0;

    return `
    <div class="stock-item">
        <div class="stock-info">
            <div class="stock-icon"><i data-lucide="package"></i></div>
            <div>
                <h4>${escapeHtml(name)}</h4>
                <p>المتبقي: ${escapeHtml(quantity)} | الحد الأدنى: ${escapeHtml(minimum)}</p>
            </div>
        </div>
        ${statusBadge(isOut ? "danger" : "warning", isOut ? "نافد" : "منخفض")}
    </div>`;
};

const movementRow = ({ product, type, quantity, remaining, date }) => `
    <tr>
        <td>${escapeHtml(product)}</td>
        <td>${escapeHtml(type)}</td>
        <td>${statusBadge(quantity > 0 ? "success" : "danger", quantity > 0 ? `+${quantity}` : quantity)}</td>
        <td>${escapeHtml(remaining)}</td>
        <td>${escapeHtml(date)}</td>
    </tr>`;

// =========================
// Charts
// =========================

function createCharts(data) {
    if (!window.Chart) return [null, null];

    Chart.defaults.font.family = "Cairo";
    Chart.defaults.color = COLORS.muted;
    Chart.defaults.animation = { duration: REDUCED_MOTION.matches ? 0 : 300 };

    const baseOptions = { responsive: true, maintainAspectRatio: false };

    const sales = new Chart($("salesChart"), {
        type: "line",
        data: {
            labels: data.labels,
            datasets: [{
                label: "الإيرادات",
                data: data.chart,
                borderColor: COLORS.primary,
                backgroundColor: "rgba(213,225,89,0.25)",
                fill: true,
                tension: 0.35,
                borderWidth: 3,
                pointBackgroundColor: COLORS.accent,
                pointBorderColor: COLORS.primary,
                pointRadius: 4
            }]
        },
        options: {
            ...baseOptions,
            plugins: { legend: { display: false } },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: COLORS.border },
                    ticks: { callback: value => `${value} ₪` }
                },
                x: { grid: { display: false } }
            }
        }
    });

    const distribution = new Chart($("revenueChart"), {
        type: "doughnut",
        data: {
            labels: ["الاشتراكات", "المنتجات", "الخدمات"],
            datasets: [{
                data: data.distribution,
                backgroundColor: [COLORS.primary, COLORS.accent, COLORS.neutral],
                borderWidth: 4,
                borderColor: COLORS.white,
                hoverOffset: 5
            }]
        },
        options: {
            ...baseOptions,
            cutout: "72%",
            plugins: {
                legend: {
                    position: "bottom",
                    rtl: true,
                    labels: { usePointStyle: true, padding: 18 }
                }
            }
        }
    });

    return [sales, distribution];
}

// =========================
// Dashboard
// =========================

const periodFilter = $("periodFilter");
let salesChart = null;
let revenueChart = null;

const getPeriodData = () => dashboardData[periodFilter.value] ?? dashboardData.month;

function renderFinancials(data) {
    for (const key of ["revenue", "sales", "purchases", "expenses"]) {
        $(key).textContent = formatCurrency(data[key]);
    }
}

function updateCharts(data) {
    if (salesChart) {
        salesChart.data.labels = data.labels;
        salesChart.data.datasets[0].data = data.chart;
        salesChart.update();
    }

    if (revenueChart) {
        revenueChart.data.datasets[0].data = data.distribution;
        revenueChart.update();
    }
}

// =========================
// UI Controls
// =========================

let toastTimer;

function showToast(message) {
    const toast = $("toast");

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), TOAST_DURATION);
}

const menuBtn = $("menuBtn");
const notificationBtn = $("notificationBtn");
const notificationPanel = $("notificationPanel");

function syncMenuState() {
    const { classList } = document.documentElement;
    const expanded = MOBILE_QUERY.matches
        ? classList.contains("mobile-menu-open")
        : !classList.contains("sidebar-collapsed");

    menuBtn.setAttribute("aria-expanded", String(expanded));
}

function persistSidebarState(key, isOpen) {
    try {
        localStorage.setItem(key, String(isOpen));
    } catch (error) {
        console.error("Unable to save sidebar state to localStorage.", error);
    }
}

function setNotificationsOpen(isOpen) {
    notificationPanel.hidden = !isOpen;
    notificationBtn.setAttribute("aria-expanded", String(isOpen));
}

function bindEvents() {
    menuBtn.addEventListener("click", () => {
        const { classList } = document.documentElement;

        if (MOBILE_QUERY.matches) {
            classList.toggle("mobile-menu-open");
            persistSidebarState(
                "madarSidebarMobileOpen",
                classList.contains("mobile-menu-open")
            );
        } else {
            classList.toggle("sidebar-collapsed");
            persistSidebarState(
                "madarSidebarCollapsed",
                classList.contains("sidebar-collapsed")
            );
        }

        syncMenuState();
    });

    $("overlay")?.addEventListener("click", () => {
        if (!MOBILE_QUERY.matches) return;

        document.documentElement.classList.remove("mobile-menu-open");
        persistSidebarState("madarSidebarMobileOpen", false);
        syncMenuState();
    });

    // Fires only when the breakpoint is crossed, not on every resize.
    MOBILE_QUERY.addEventListener("change", syncMenuState);

    notificationBtn.addEventListener("click", () => {
        setNotificationsOpen(notificationPanel.hidden);
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            setNotificationsOpen(false);

            if (MOBILE_QUERY.matches) {
                document.documentElement.classList.remove("mobile-menu-open");
                persistSidebarState("madarSidebarMobileOpen", false);
                syncMenuState();
            }
        }
    });

    // One delegated listener for all document clicks.
    document.addEventListener("click", event => {
        if (!event.target.closest(".notification-wrapper")) {
            setNotificationsOpen(false);
        }
    });

    periodFilter?.addEventListener("change", () => {
        const data = getPeriodData();

        renderFinancials(data);
        updateCharts(data);
        showToast("تم تحديث المؤشرات المالية");
    });

    $("logoutBtn").addEventListener("click", () => {
        showToast("سيتم تفعيل تسجيل الخروج بعد ربط نظام المصادقة");
    });
}

// =========================
// Initialize
// =========================

function init() {
    bindEvents();
    syncMenuState();

    $("currentDate").textContent = new Date().toLocaleDateString("ar-PS", {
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

    // The browser may restore the select value after a reload.
    const data = getPeriodData();

    renderFinancials(data);

    for (const [id, value] of Object.entries(currentStatus)) {
        $(id).textContent = value;
    }

    renderList("invoicesTable", invoices, invoiceRow);
    renderList("stockAlerts", lowStockProducts, stockAlert);
    renderList("stockMovements", movements, movementRow);

    // Once, after all dynamic markup is in the DOM.
    window.lucide?.createIcons();

    [salesChart, revenueChart] = createCharts(data);

    // Redraw the canvas text once the web font has arrived.
    document.fonts?.load('12px "Cairo"', "أ")
        .then(() => {
            salesChart?.update();
            revenueChart?.update();
        })
        .catch(() => {});
}

init();
