"use strict";

// =========================
// Constants
// =========================

const MOBILE_QUERY = window.matchMedia("(max-width: 900px)");
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
const TOAST_DURATION = 3200;
const RING_CIRCUMFERENCE = 2 * Math.PI * 23;

const $ = id => document.getElementById(id);

const PAYMENT_LOGOS = {
    "جوال باي": "assets/images/Payment/jawwalPay.png",
    "بال باي": "assets/images/Payment/PALPAY.jpg",
    "بنك فلسطين": "assets/images/Payment/bank-palestine.jpg"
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
const menuCloseBtn = $("menuCloseBtn");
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
// stock alerts first, then the subscriptions ending within 3 days. Both come from the server (api/products.php and
// api/subscriptions.php); inventory.js calls refreshStockIndicators after each
// change, and the subscriptions and customers screens refreshSubscriptionIndicators.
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

// alerts: the items at or under their minimum; read from the server when missing.
async function refreshStockIndicators(alerts) {
    if (!alerts) {
        if (!madarCan("inventory.read")) return;
        try {
            alerts = await madarApi("products.php?action=alerts", { quiet: true });
        } catch {
            return; // The bell keeps what it shows.
        }
    }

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

// Only for those who follow the subscriptions: the clerk and the admin.
async function refreshSubscriptionIndicators() {
    if (!madarCan("subscriptions.read")) return;

    let alerts;
    try {
        alerts = await madarApi("subscriptions.php?action=alerts", { quiet: true });
    } catch {
        return; // The bell keeps what it shows.
    }

    const count = alerts.length;
    const navLink = setNavCount('.nav-link[href$="subscriptions.html"]', count, "الاشتراكات",
        `${count} تنتهي قريباً`);
    const href = navLink?.getAttribute("href") ?? "#";

    notificationState.subscriptions = alerts.map(({ id, customer, ends }) => {
        const left = madarDaysBetween(madarIsoDaysAgo(0), ends);
        return {
            href: `${href}?subscription=${id}`,
            tone: "warning",
            icon: "calendar-clock",
            title: `اشتراك ${customer}`,
            detail: left === 0
                ? "ينتهي اليوم"
                : `متبقٍ ${madarDaysWord(left + 1)}، ينتهي في ${madarDisplayDate(ends)}`
        };
    });

    renderNotifications();
}

function renderNotifications() {
    // Only what the user's role can open (auth.js).
    const items = [
        ...(madarCanOpen("inventory") ? notificationState.stock : []),
        ...(madarCanOpen("subscriptions") ? notificationState.subscriptions : [])
    ];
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
function madarReceipt(invoice, business = madarLoadSettings().business) {
    const status = MADAR_INVOICE_STATUS[invoice.status] ?? MADAR_INVOICE_STATUS.paid;
    const lines = invoice.items.map(item => `
        <li>
            <span class="rp-name">${escapeHtml(item.name)}</span>
            <span class="rp-line">${formatCurrency(item.price * item.quantity)}</span>
            <small class="rp-qty">${item.quantity} × ${formatCurrency(item.price)}</small>
        </li>`).join("");

    const row = (label, value, className = "") =>
        `<div${className ? ` class="${className}"` : ""}><dt>${label}</dt><dd>${value}</dd></div>`;

    const isVoid = invoice.status === "cancelled";

    return `
        <article class="receipt-paper${isVoid ? " is-refunded" : ""}"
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
                ${row(invoice.type === "subscription" ? "الموظف" : "الكاشير", escapeHtml(invoice.cashier || "—"))}
                ${row("العميل", escapeHtml(invoice.customer || "—"))}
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

            ${isVoid ? `<p class="rp-stamp">${status.label}</p>` : ""}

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

// Each open dialog and where the focus goes back to: one may open over another.
const dialogReturnFocus = new Map();

function openDialog(id) {
    const overlay = $(id);
    if (!overlay) return;

    dialogReturnFocus.set(overlay, document.activeElement);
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
    dialogReturnFocus.get(overlay)?.focus?.();
    dialogReturnFocus.delete(overlay);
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
            // Opens only: the drawer has its own close button.
            classList.add("mobile-menu-open");
            persistSidebarState("madarSidebarMobileOpen", true);
            menuCloseBtn.focus();
        } else {
            classList.toggle("sidebar-collapsed");
            persistSidebarState("madarSidebarCollapsed", classList.contains("sidebar-collapsed"));
        }

        syncMenuState();
    });

    menuCloseBtn.addEventListener("click", () => {
        closeMobileMenu();
        menuBtn.focus();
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
        document.dispatchEvent(new CustomEvent("madar:theme"));
    });

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;

        const openMenu = document.querySelector(".menu-toggle[aria-expanded='true']");
        const openOverlay = [...document.querySelectorAll(".modal-overlay[data-dialog].show")].at(-1);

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

    $("logoutBtn").addEventListener("click", madarSignOut);
}

// =========================
// Session (auth.js): the signed-in user in the sidebar.
// =========================

function renderSignedInUser() {
    const user = madarCurrentUser();
    if (!user) return;

    const card = document.querySelector(".shift-card");
    card.querySelector(".avatar").textContent = user.name.trim().charAt(0);
    card.querySelector(".shift-info strong").textContent = user.name;
    card.querySelector(".shift-info small").textContent = user.role_label;

    const greetingName = document.querySelector("#greeting .name");
    if (greetingName) greetingName.textContent = user.name;
}

// =========================
// Initialize
// =========================

function init() {
    bindEvents();
    renderSignedInUser();
    // The server's answer may arrive after this, or change the saved role.
    document.addEventListener("madar:user", () => {
        renderSignedInUser();
        renderNotifications();
    });
    syncMenuState();
    syncThemeToggle();
    // The inventory screen loads the products itself and sends the alerts.
    if (madarScreenOf(madarPagePath()) !== "inventory") {
        madarUserReady.then(() => refreshStockIndicators());
    }
    madarUserReady.then(refreshSubscriptionIndicators);

    $("currentDate").textContent = new Date().toLocaleDateString("ar-PS-u-nu-latn", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });

    window.lucide?.createIcons();
}

init();
