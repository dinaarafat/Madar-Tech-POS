"use strict";

// ========================================
// CUSTOMERS - MADAR TECH
// Depends on script.js (showToast, emptyState, statusBadge, escapeHtml,
// formatCurrency, openDialog, closeDialog, RING_CIRCUMFERENCE) and
// catalog.js (MADAR_CATALOG, madarIsoDaysAgo).
// Wrapped in a function so its names never clash with script.js globals.
// ========================================

(() => {

const $ = id => document.getElementById(id);

const CUSTOMERS_KEY = "madarCustomers";
const SOON_DAYS = 3;
const HISTORY_SHOWN = 6;
const PHONE_PATTERN = /^05\d{8}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STORAGE_FULL = "مساحة التخزين في المتصفح ممتلئة. لم يُحفظ التغيير.";

// Subscription plans come from the catalog (sub-day / sub-week / sub-month).
const PLAN_DAYS = { "sub-day": 1, "sub-week": 7, "sub-month": 30 };
const PLAN_SHORT = { "sub-day": "يومي", "sub-week": "أسبوعي", "sub-month": "شهري" };
const plans = MADAR_CATALOG.filter(item => item.category === "subscriptions");
const planById = id => plans.find(plan => plan.id === id);
const catalogItem = id => MADAR_CATALOG.find(item => item.id === id);

// ========================================
// Dates (ISO yyyy-mm-dd, local time)
// ========================================

const today = () => madarIsoDaysAgo(0);

const toDate = iso => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
};

const toIso = date => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
].join("-");

const addDays = (iso, days) => {
    const date = toDate(iso);
    date.setDate(date.getDate() + days);
    return toIso(date);
};

const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);

// 2026-12-14 -> 14/12/2026, as on the dashboard.
const displayDate = iso => iso.split("-").reverse().join("/");
const monthYear = iso => iso.split("-").slice(0, 2).reverse().join("/");

// 0590000001 -> 059 000 0001
const displayPhone = phone => phone.replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3");

const daysWord = n => (n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يوماً`);

// ========================================
// Demo data: 8 customers, seeded once, every record isDemo
// ========================================

function buildDemoCustomers() {

    const sub = (planId, daysAgo, payment, invoice, renewal = false) => {
        const start = madarIsoDaysAgo(daysAgo);
        return {
            type: "subscription", planId, renewal, date: start, start,
            end: addDays(start, PLAN_DAYS[planId] - 1),
            amount: planById(planId).price, payment, invoice
        };
    };

    // items: [[catalog id, quantity], ...]
    const buy = (items, daysAgo, payment, invoice) => ({
        type: "purchase",
        date: madarIsoDaysAgo(daysAgo),
        title: items.map(([id, qty]) => `${catalogItem(id).name} × ${qty}`).join("، "),
        items: items.map(([id, qty]) => ({ id, qty })),
        amount: items.reduce((sum, [id, qty]) => sum + catalogItem(id).price * qty, 0),
        payment, invoice
    });

    const visit = (daysAgo, note) => ({ type: "visit", date: madarIsoDaysAgo(daysAgo), note });
    const join = daysAgo => ({ type: "join", date: madarIsoDaysAgo(daysAgo) });

    const people = [
        ["أحمد محمد", "0590000001", "ahmad@example.com", 75, [
            join(75),
            sub("sub-month", 45, "بنك فلسطين", "#0871"),
            sub("sub-month", 15, "جوال باي", "#0950", true),
            buy([["coffee", 3], ["chips-cheese", 2]], 2, "جوال باي", "#1001"),
            visit(1, "5 ساعات في مساحة العمل"),
            visit(3, "3 ساعات في مساحة العمل")
        ]],
        ["سارة خالد", "0590000002", "", 20, [
            join(20),
            sub("sub-week", 5, "بال باي", "#0990"),
            buy([["nescafe", 2], ["kinder", 1]], 5, "بال باي", "#0991"),
            visit(2, "4 ساعات في مساحة العمل")
        ]],
        ["محمد علي", "0590000003", "", 50, [
            join(50),
            sub("sub-day", 49, "جوال باي", "#0912"),
            sub("sub-day", 2, "نقداً", "#1003", true),
            buy([["tea", 2], ["noodles-hot", 2]], 2, "نقداً", "#1004")
        ]],
        ["نور أحمد", "0590000004", "nour@example.com", 9, [
            join(9),
            sub("sub-month", 9, "جوال باي", "#1005"),
            buy([["coffee", 1], ["milka-hazelnut", 1]], 1, "جوال باي", "#1012"),
            visit(0, "منذ الصباح")
        ]],
        ["ليان يوسف", "0591234567", "", 35, [
            join(35),
            sub("sub-week", 13, "بال باي", "#0960"),
            sub("sub-week", 6, "بنك فلسطين", "#0998", true),
            visit(1, "6 ساعات في مساحة العمل")
        ]],
        ["خالد عمر", "0597654321", "khaled@example.com", 70, [
            join(70),
            buy([["pringles-paprika", 1], ["coffee", 1]], 40, "نقداً", "#0902"),
            sub("sub-month", 32, "نقداً", "#0930")
        ]],
        ["رهف سمير", "0592223344", "", 3, [
            join(3),
            sub("sub-month", 3, "جوال باي", "#1010"),
            visit(0, "قاعة الاجتماعات، ساعتان")
        ]],
        ["يوسف حسن", "0598887766", "", 1, [
            join(1),
            buy([["coffee", 1], ["lavia", 2]], 1, "نقداً", "#1011")
        ]]
    ];

    return people.map(([name, phone, email, joinedAgo, history], index) => {
        const entries = history
            .map((entry, i) => ({ id: `demo-${index + 1}-${i + 1}`, isDemo: true, ...entry }))
            .reverse()
            .sort(byNewest);

        const current = entries.find(entry => entry.type === "subscription");

        return {
            id: `demo-customer-${index + 1}`,
            name,
            phone,
            email,
            joined: madarIsoDaysAgo(joinedAgo),
            cardNo: 140 + index * 67,
            planId: current?.planId ?? "",
            start: current?.start ?? "",
            end: current?.end ?? "",
            history: entries,
            isDemo: true
        };
    });
}

// Newest first; the same day keeps the order it was recorded in.
function byNewest(a, b) {
    return b.date.localeCompare(a.date);
}

function loadCustomers() {
    const saved = localStorage.getItem(CUSTOMERS_KEY);

    if (saved !== null) {
        try {
            const list = JSON.parse(saved);
            if (Array.isArray(list)) return list;
        } catch {
            // Damaged data: start again from the demo set below.
        }
    }

    const demo = buildDemoCustomers();
    try {
        localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(demo));
    } catch {
        // Storage refused: the page still works for this visit.
    }
    return demo;
}

let customers = loadCustomers();
let selectedId = null;
let editingId = null;
let renewingId = null;

// Returns false when the browser refuses (storage full), so callers can
// undo the change instead of losing it silently.
function saveCustomers() {
    try {
        localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers));
        return true;
    } catch {
        return false;
    }
}

// Applies a change, saves it, and undoes it when saving fails.
function commit(change) {
    const before = JSON.stringify(customers);
    change();

    if (saveCustomers()) return true;

    customers = JSON.parse(before);
    showToast(STORAGE_FULL, "error");
    return false;
}

const findCustomer = id => customers.find(customer => customer.id === id);

// ========================================
// Status
// ========================================

function getStatus(customer) {
    if (!customer.planId || !customer.end) {
        return { key: "none", label: "بدون اشتراك", tone: "", left: null };
    }

    const left = daysBetween(today(), customer.end);

    if (left < 0) return { key: "expired", label: "منتهٍ", tone: "danger", left };
    if (left <= SOON_DAYS) return { key: "soon", label: "قريب الانتهاء", tone: "warning", left };
    return { key: "active", label: "نشط", tone: "success", left };
}

// Status of one subscription record, for the subscriptions log.
function recordStatus(entry) {
    const now = today();
    if (entry.start > now) return { tone: "info", label: "يبدأ لاحقاً" };
    return getStatus({ planId: entry.planId, end: entry.end });
}

const isNewThisMonth = customer => customer.joined.slice(0, 7) === today().slice(0, 7);

const totalPaid = customer =>
    customer.history.reduce((sum, entry) => sum + (entry.amount || 0), 0);

const invoiceCount = customer =>
    customer.history.filter(entry => entry.invoice).length;

function nextInvoiceNumber() {
    const numbers = customers.flatMap(customer => customer.history)
        .map(entry => Number(String(entry.invoice || "").replace("#", "")))
        .filter(Number.isFinite);
    return `#${String(Math.max(1000, ...numbers) + 1).padStart(4, "0")}`;
}

const nextCardNo = () => Math.max(100, ...customers.map(customer => customer.cardNo || 0)) + 1;

const cardNumber = customer =>
    `MDR · ${String(customer.cardNo).padStart(4, "0")} · ${customer.joined.slice(0, 4)}`;

// A circle with the name's first letter.
const avatar = customer =>
    `<span class="thumb is-initial" aria-hidden="true">${escapeHtml(customer.name.trim().charAt(0))}</span>`;

const emptyRow = (columns, title, text) =>
    `<tr class="empty"><td colspan="${columns}">${emptyState(title, text)}</td></tr>`;

function refreshIcons() {
    window.lucide?.createIcons();
}

// ========================================
// Member card (the component lives in style.css)
// ========================================

function memberCard(customer) {
    const status = getStatus(customer);
    const plan = planById(customer.planId);

    let width = 0;
    let left = "لا يوجد اشتراك. جدّد لتفعيل البطاقة";

    if (plan) {
        const total = PLAN_DAYS[plan.id];
        // Days left including today, capped to the plan length.
        const remaining = Math.max(0, Math.min(total, status.left + 1));

        width = status.key === "expired" ? 100 : Math.max(4, Math.round((remaining / total) * 100));
        left = status.key === "expired"
            ? "انتهت الصلاحية، بحاجة إلى تجديد"
            : status.left === 0
                ? "ينتهي اليوم"
                : status.left + 1 > total
                    ? `متبقٍ ${daysWord(status.left + 1)}، يشمل التجديد القادم`
                    : `متبقٍ ${daysWord(remaining)} من ${total}`;
    }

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
            <div class="member-number" dir="ltr">${escapeHtml(cardNumber(customer))}</div>
            <div class="member-foot">
                <div class="member-meta">
                    <strong>${escapeHtml(customer.name)}</strong>
                    <span>${plan ? `صالحة حتى ${displayDate(customer.end)}` : `عضو منذ ${monthYear(customer.joined)}`}</span>
                </div>
                <div class="member-bar" aria-hidden="true"><span style="width: ${width}%"></span></div>
                <span class="member-left">${left}</span>
            </div>
        </article>`;
}

// ========================================
// Statistics
// ========================================

function countByStatus() {
    const counts = { active: 0, soon: 0, expired: 0, none: 0 };
    customers.forEach(customer => { counts[getStatus(customer).key] += 1; });
    return counts;
}

function renderStatistics() {
    const total = customers.length;
    const counts = countByStatus();
    const values = { total, new: customers.filter(isNewThisMonth).length, active: counts.active, soon: counts.soon };

    $("totalCustomers").textContent = total;
    $("newCustomers").textContent = values.new;
    $("activeCustomers").textContent = values.active;
    $("soonCustomers").textContent = values.soon;

    document.querySelectorAll("[data-status-count]").forEach(count => {
        const key = count.dataset.statusCount;
        count.textContent = key === "all" ? total : counts[key];
    });

    requestAnimationFrame(() => {
        document.querySelectorAll("[data-customer-ring]").forEach(ring => {
            const share = total ? values[ring.dataset.customerRing] / total : 0;
            const length = share * RING_CIRCUMFERENCE;
            ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
        });
    });

    $("clearDemoBtn").disabled = !customers.some(customer => customer.isDemo);
}

// ========================================
// Customers table
// ========================================

let statusFilter = "";

function customerRow(customer) {
    const status = getStatus(customer);
    const plan = planById(customer.planId);
    const id = escapeHtml(customer.id);
    const name = escapeHtml(customer.name);
    const selected = customer.id === selectedId ? "is-selected" : "";

    // Status badge over the plan and its end date: one column keeps the
    // table inside the card at 1366px.
    const planCell = `
        <div class="cell-plan">
            ${statusBadge(status.tone, status.label)}
            <small>${plan ? `${escapeHtml(PLAN_SHORT[plan.id] ?? plan.name)}، حتى ${displayDate(customer.end)}` : "لم يشترك بعد"}</small>
        </div>`;

    return `
        <tr data-id="${id}" class="${selected}">
            <td>
                <div class="cell-product">
                    ${avatar(customer)}
                    <span>
                        <strong>${name}</strong>
                        <small>مسجّل ${displayDate(customer.joined)}</small>
                    </span>
                </div>
            </td>
            <td class="cell-num"><span dir="ltr">${escapeHtml(displayPhone(customer.phone))}</span></td>
            <td>${planCell}</td>
            <td class="cell-num">${formatCurrency(totalPaid(customer))}</td>
            <td>
                <div class="menu">
                    <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                        aria-label="خيارات ${name}">
                        <i data-lucide="ellipsis"></i>
                    </button>
                    <div class="menu-list" role="menu" hidden>
                        <button type="button" class="menu-item" role="menuitem" data-action="view" data-id="${id}">
                            <i data-lucide="id-card"></i> عرض الملف
                        </button>
                        <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${id}">
                            <i data-lucide="pencil"></i> تعديل
                        </button>
                        <button type="button" class="menu-item" role="menuitem" data-action="renew" data-id="${id}">
                            <i data-lucide="refresh-cw"></i> تجديد الاشتراك
                        </button>
                        <span class="menu-sep" role="separator"></span>
                        <button type="button" class="menu-item danger" role="menuitem" data-action="delete" data-id="${id}">
                            <i data-lucide="trash-2"></i> حذف
                        </button>
                    </div>
                </div>
            </td>
        </tr>`;
}

function filteredCustomers() {
    const search = $("customerSearch").value.trim().toLowerCase();
    const digits = search.replace(/\D/g, "");
    const group = $("customerFilter").value;

    return customers.filter(customer => {
        const status = getStatus(customer).key;

        const matchesSearch = !search
            || customer.name.toLowerCase().includes(search)
            || (customer.email || "").toLowerCase().includes(search)
            || (digits && customer.phone.includes(digits));

        const matchesStatus = !statusFilter || status === statusFilter;

        const matchesGroup = !group
            || (group === "new" && isNewThisMonth(customer))
            || (group === "subscribed" && status !== "none")
            || (group === "none" && status === "none");

        return matchesSearch && matchesStatus && matchesGroup;
    });
}

function renderCustomers() {
    const tbody = $("customersTableBody");
    const list = filteredCustomers();

    $("displayedCustomers").textContent = list.length === customers.length
        ? `${customers.length} عميل`
        : `${list.length} من ${customers.length} عميل`;

    syncFilters();

    if (customers.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا يوجد عملاء بعد", "أضف أول عميل من زر \"عميل جديد\".");
    } else if (list.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا يوجد عملاء مطابقون", "غيّر كلمة البحث أو الحالة أو التصفية.");
    } else {
        tbody.innerHTML = list.map(customerRow).join("");
    }

    refreshIcons();
}

// Chips, the select and the status tiles show the same filter.
function syncFilters() {
    const group = $("customerFilter").value;

    document.querySelectorAll("[data-status-filter]").forEach(chip => {
        const active = chip.dataset.statusFilter === statusFilter;
        chip.classList.toggle("active", active);
        chip.setAttribute("aria-pressed", String(active));
    });

    const pressed = {
        total: !statusFilter && !group,
        new: group === "new",
        active: statusFilter === "active",
        soon: statusFilter === "soon"
    };

    document.querySelectorAll("[data-customer-tile]").forEach(tile => {
        tile.setAttribute("aria-pressed", String(pressed[tile.dataset.customerTile]));
    });
}

function setStatusFilter(value) {
    statusFilter = value;
    renderCustomers();
}

document.querySelectorAll("[data-status-filter]").forEach(chip => {
    chip.addEventListener("click", () => setStatusFilter(chip.dataset.statusFilter));
});

document.querySelectorAll("[data-customer-tile]").forEach(tile => {
    tile.addEventListener("click", () => {
        const key = tile.dataset.customerTile;
        $("customerFilter").value = key === "new" ? "new" : "";
        setStatusFilter(key === "active" || key === "soon" ? key : "");
    });
});

$("customerSearch").addEventListener("input", renderCustomers);
$("customerFilter").addEventListener("change", renderCustomers);

// ========================================
// Selected customer: profile and history
// ========================================

function selectCustomer(id, { reveal = false } = {}) {
    selectedId = id;

    document.querySelectorAll("#customersTableBody tr[data-id]").forEach(row => {
        row.classList.toggle("is-selected", row.dataset.id === id);
    });

    renderProfile();
    renderHistory();

    // Below 1280px the profile sits under the table.
    if (reveal && window.matchMedia("(max-width: 1280px)").matches) {
        $("customerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function renderProfile() {
    const customer = findCustomer(selectedId);

    if (!customer) {
        $("customerPanelTitle").innerHTML = `
            <div>
                <h2>ملف العميل</h2>
                <p>اختر عميلاً من القائمة لترى بطاقته.</p>
            </div>`;
        $("customerPanelBody").innerHTML = emptyState("لم تختر عميلاً", "اضغط على أي صف في قائمة العملاء.");
        refreshIcons();
        return;
    }

    const status = getStatus(customer);
    const contact = [
        `<span dir="ltr">${escapeHtml(displayPhone(customer.phone))}</span>`,
        customer.email ? `<span dir="ltr">${escapeHtml(customer.email)}</span>` : ""
    ].filter(Boolean).join("، ");

    $("customerPanelTitle").innerHTML = `
        ${avatar(customer)}
        <div>
            <h2>${escapeHtml(customer.name)}</h2>
            <p>${contact}</p>
        </div>`;

    $("customerPanelBody").innerHTML = `
        <div class="profile-body">
            ${memberCard(customer)}

            <dl class="kpi-grid is-three">
                <div class="kpi">
                    <dt>المدفوع</dt>
                    <dd>${formatCurrency(totalPaid(customer))}</dd>
                </div>
                <div class="kpi">
                    <dt>الفواتير</dt>
                    <dd>${invoiceCount(customer)}</dd>
                </div>
                <div class="kpi is-net">
                    <dt>عميل منذ</dt>
                    <dd>${monthYear(customer.joined)}</dd>
                </div>
            </dl>

            <div class="profile-actions">
                <button type="button" class="btn btn-secondary" data-action="renew" data-id="${escapeHtml(customer.id)}">
                    <i data-lucide="refresh-cw"></i>
                    ${status.key === "none" ? "اشتراك جديد" : "تجديد الاشتراك"}
                </button>
                <button type="button" class="btn btn-secondary" data-action="card" data-id="${escapeHtml(customer.id)}">
                    <i data-lucide="id-card"></i>
                    إصدار بطاقة
                </button>
            </div>
        </div>`;

    refreshIcons();
}

const HISTORY_TONES = { subscription: "success", purchase: "info", visit: "", join: "warning" };

function historyItem(entry) {
    let title;
    let detail;

    if (entry.type === "subscription") {
        const plan = planById(entry.planId);
        title = `${entry.renewal ? "تجديد " : ""}${plan?.name ?? "اشتراك"}`;
        detail = `${displayDate(entry.date)}، ${escapeHtml(entry.payment)}، فاتورة ${escapeHtml(entry.invoice)}`;
    } else if (entry.type === "purchase") {
        title = escapeHtml(entry.title);
        detail = `${displayDate(entry.date)}، ${escapeHtml(entry.payment)}، فاتورة ${escapeHtml(entry.invoice)}`;
    } else if (entry.type === "visit") {
        title = "زيارة";
        detail = `${displayDate(entry.date)}${entry.note ? `، ${escapeHtml(entry.note)}` : ""}`;
    } else {
        title = "تسجيل العميل";
        detail = displayDate(entry.date);
    }

    const end = entry.amount
        ? `<span class="qty-signed">${formatCurrency(entry.amount)}</span>
           ${entry.type === "subscription" ? `<small>حتى ${displayDate(entry.end)}</small>` : ""}`
        : "";

    return `
        <li class="timeline-item">
            <span class="timeline-dot ${HISTORY_TONES[entry.type] ?? ""}" aria-hidden="true"></span>
            <div class="timeline-body">
                <strong>${title}</strong>
                <small>${detail}</small>
            </div>
            <div class="timeline-end">${end}</div>
        </li>`;
}

function renderHistory() {
    const customer = findCustomer(selectedId);
    const container = $("customerHistory");

    if (!customer) {
        $("historyLead").textContent = "الزيارات والمدفوعات والتجديدات، الأحدث أولاً";
        container.innerHTML = emptyState("لا يوجد سجل", "اختر عميلاً لترى زياراته ومدفوعاته.");
        refreshIcons();
        return;
    }

    const history = [...customer.history].sort(byNewest);
    const shown = history.slice(0, HISTORY_SHOWN);

    $("historyLead").textContent = `${customer.name}، الأحدث أولاً`;

    container.innerHTML = `
        <ol class="timeline" aria-label="سجل ${escapeHtml(customer.name)}">${shown.map(historyItem).join("")}</ol>
        ${history.length > shown.length
            ? `<p class="field-hint" style="margin-top: var(--sp-3)">يظهر آخر ${shown.length} من ${history.length}. كل الاشتراكات والفواتير في السجلات أسفل الصفحة.</p>`
            : ""}`;

    refreshIcons();
}

// ========================================
// Records: subscriptions, payments, invoices of all customers
// ========================================

function allEntries(filter) {
    return customers
        .flatMap(customer => customer.history.filter(filter).map(entry => ({ entry, customer })))
        .sort((a, b) => byNewest(a.entry, b.entry));
}

function renderRecords() {
    const subscriptions = allEntries(entry => entry.type === "subscription");
    const payments = allEntries(entry => entry.amount > 0);

    $("subscriptionsCount").textContent = subscriptions.length;
    $("paymentsCount").textContent = payments.length;
    $("invoicesCount").textContent = payments.length;

    $("subscriptionsTableBody").innerHTML = subscriptions.length
        ? subscriptions.map(({ entry, customer }) => {
            const status = recordStatus(entry);
            return `
            <tr>
                <td class="cell-strong">${escapeHtml(customer.name)}</td>
                <td>${escapeHtml(planById(entry.planId)?.name ?? "اشتراك")}</td>
                <td>${displayDate(entry.start)}</td>
                <td>${displayDate(entry.end)}</td>
                <td>${statusBadge(status.tone, status.label)}</td>
            </tr>`;
        }).join("")
        : emptyRow(5, "لا توجد اشتراكات مسجلة بعد", "جدّد اشتراك أي عميل من ملفه ليظهر هنا.");

    $("paymentsTableBody").innerHTML = payments.length
        ? payments.map(({ entry, customer }) => `
            <tr>
                <td class="cell-strong">${escapeHtml(customer.name)}</td>
                <td class="cell-num">${formatCurrency(entry.amount)}</td>
                <td>${escapeHtml(entry.payment)}</td>
                <td>${displayDate(entry.date)}</td>
                <td>${statusBadge("success", "مؤكد")}</td>
            </tr>`).join("")
        : emptyRow(5, "لا توجد مدفوعات مسجلة بعد", "تظهر هنا مدفوعات الاشتراكات والمشتريات.");

    $("customerInvoicesBody").innerHTML = payments.length
        ? payments.map(({ entry, customer }) => `
            <tr>
                <td class="cell-num">${escapeHtml(entry.invoice)}</td>
                <td class="cell-strong">${escapeHtml(customer.name)}</td>
                <td class="cell-num">${formatCurrency(entry.amount)}</td>
                <td>${displayDate(entry.date)}</td>
                <td>${escapeHtml(entry.payment)}</td>
            </tr>`).join("")
        : emptyRow(5, "لا توجد فواتير مسجلة بعد", "كل اشتراك أو شراء يصدر فاتورة تظهر هنا.");

    refreshIcons();
}

const RECORD_TITLES = {
    subscriptionsPanel: ["سجل الاشتراكات", "اشتراكات كل العملاء وتواريخ انتهائها"],
    paymentsPanel: ["سجل المدفوعات", "العمليات المالية الخاصة بالعملاء"],
    invoicesPanel: ["فواتير العملاء", "الفواتير المرتبطة بكل عميل"]
};

function showTab(panelId) {
    document.querySelectorAll("[data-tab]").forEach(tab => {
        const active = tab.dataset.tab === panelId;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        $(tab.dataset.tab).hidden = !active;
    });

    const [title, lead] = RECORD_TITLES[panelId];
    $("recordsTitle").textContent = title;
    $("recordsLead").textContent = lead;
}

const tabs = [...document.querySelectorAll("[data-tab]")];

tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => showTab(tab.dataset.tab));

    // Arrow keys move between tabs (RTL: left is next).
    tab.addEventListener("keydown", event => {
        const step = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
        if (!step) return;
        const next = tabs[(index + step + tabs.length) % tabs.length];
        showTab(next.dataset.tab);
        next.focus();
    });
});

// ========================================
// Add / edit customer
// ========================================

function setFieldError(fieldId, errorId, message) {
    $(fieldId).classList.toggle("is-invalid", Boolean(message));
    $(errorId).textContent = message;
    $(errorId).hidden = !message;
}

function clearFormErrors() {
    setFieldError("nameField", "nameError", "");
    setFieldError("phoneField", "phoneError", "");
    setFieldError("emailField", "emailError", "");
}

function renderPlanOptions() {
    $("customerPlan").innerHTML = '<option value="">بدون اشتراك الآن</option>' + plans
        .map(plan => `<option value="${plan.id}">${escapeHtml(plan.name)}، ${formatCurrency(plan.price)}</option>`)
        .join("");
}

function openCustomerDialog(id = null) {
    const customer = id ? findCustomer(id) : null;
    editingId = customer ? customer.id : null;

    $("customerForm").reset();
    clearFormErrors();

    $("customerModalTitle").textContent = customer ? "تعديل بيانات العميل" : "عميل جديد";
    $("customerModalLead").textContent = customer
        ? "الاسم ووسائل التواصل وتاريخ التسجيل."
        : "يظهر في قائمة العملاء فور حفظه، ومعه بطاقة عضوية.";
    $("customerSubmitText").textContent = customer ? "حفظ التعديلات" : "إضافة العميل";

    document.querySelectorAll("[data-plan-field]").forEach(field => { field.hidden = Boolean(customer); });
    $("planEditHint").hidden = !customer;

    $("customerName").value = customer?.name ?? "";
    $("customerPhone").value = customer?.phone ?? "";
    $("customerEmail").value = customer?.email ?? "";
    $("customerJoined").value = customer?.joined ?? today();
    $("customerJoined").max = today();
    syncPaymentField();

    openDialog("customerModal");
}

function syncPaymentField() {
    $("paymentField").hidden = Boolean(editingId) || !$("customerPlan").value;
}

$("customerPlan").addEventListener("change", syncPaymentField);

$("newCustomerBtn").addEventListener("click", () => openCustomerDialog());

// Errors clear as the field is corrected.
[["customerName", "nameField", "nameError"], ["customerPhone", "phoneField", "phoneError"],
 ["customerEmail", "emailField", "emailError"]].forEach(([input, field, error]) => {
    $(input).addEventListener("input", () => setFieldError(field, error, ""));
});

function validateCustomer({ name, phone, email }) {
    let valid = true;

    if (!name) {
        setFieldError("nameField", "nameError", "اكتب اسم العميل.");
        valid = false;
    }

    if (!PHONE_PATTERN.test(phone)) {
        setFieldError("phoneField", "phoneError", "رقم الجوال 10 أرقام ويبدأ بـ 05.");
        valid = false;
    } else if (customers.some(customer => customer.phone === phone && customer.id !== editingId)) {
        setFieldError("phoneField", "phoneError", "هذا الرقم مسجل لعميل آخر.");
        valid = false;
    }

    if (email && !EMAIL_PATTERN.test(email)) {
        setFieldError("emailField", "emailError", "اكتب بريداً صحيحاً مثل name@example.com أو اتركه فارغاً.");
        valid = false;
    }

    return valid;
}

$("customerForm").addEventListener("submit", event => {
    event.preventDefault();

    const values = {
        name: $("customerName").value.trim().replace(/\s+/g, " "),
        phone: $("customerPhone").value.replace(/[\s-]/g, ""),
        email: $("customerEmail").value.trim(),
        joined: $("customerJoined").value || today()
    };

    clearFormErrors();

    if (!validateCustomer(values)) {
        $("customerForm").querySelector(".is-invalid .input")?.focus();
        return;
    }

    let saved;

    if (editingId) {
        const ok = commit(() => {
            saved = findCustomer(editingId);
            Object.assign(saved, values);
            const joinEntry = saved.history.find(entry => entry.type === "join");
            if (joinEntry) joinEntry.date = values.joined;
        });
        if (!ok) return;
        showToast(`تم حفظ بيانات ${values.name}.`);
    } else {
        const planId = $("customerPlan").value;
        const id = `c${Date.now()}`;

        const ok = commit(() => {
            saved = {
                id, ...values,
                cardNo: nextCardNo(),
                planId: "", start: "", end: "",
                history: [{ id: `${id}-join`, type: "join", date: values.joined }]
            };
            if (planId) addSubscription(saved, planId, $("customerPayment").value);
            customers.unshift(saved);
        });
        if (!ok) return;
        showToast(planId
            ? `تمت إضافة ${values.name} مع ${planById(planId).name}.`
            : `تمت إضافة ${values.name}.`);
    }

    selectedId = saved.id;
    closeDialog("customerModal");
    renderAll();
});

$("customerModal").addEventListener("dialog:close", () => { editingId = null; });

// ========================================
// Subscriptions: new and renewal
// ========================================

// The new period starts the day after the current one ends, or today
// when it has already ended.
function renewalStart(customer) {
    const now = today();
    return customer.end && customer.end >= now ? addDays(customer.end, 1) : now;
}

function addSubscription(customer, planId, payment) {
    const plan = planById(planId);
    const start = renewalStart(customer);
    const end = addDays(start, PLAN_DAYS[planId] - 1);
    const renewal = customer.history.some(entry => entry.type === "subscription");

    customer.history.unshift({
        id: `${customer.id}-${Date.now()}`,
        type: "subscription",
        planId,
        renewal,
        date: today(),
        start,
        end,
        amount: plan.price,
        payment,
        invoice: nextInvoiceNumber()
    });

    customer.planId = planId;
    customer.start = start;
    customer.end = end;
}

function renderRenewPlans(selected) {
    $("renewPlans").innerHTML = plans.map(plan => `
        <label>
            <input type="radio" name="renewPlan" value="${plan.id}" ${plan.id === selected ? "checked" : ""}>
            <span>${PLAN_SHORT[plan.id] ?? escapeHtml(plan.name)} <small>${formatCurrency(plan.price)}</small></span>
        </label>`).join("");
}

const chosenPlan = () => $("renewForm").querySelector('input[name="renewPlan"]:checked')?.value;

function updateRenewSummary() {
    const customer = findCustomer(renewingId);
    const planId = chosenPlan();
    if (!customer || !planId) return;

    const plan = planById(planId);
    const start = renewalStart(customer);
    const end = addDays(start, PLAN_DAYS[planId] - 1);

    $("renewSummary").innerHTML =
        `من <strong>${displayDate(start)}</strong> حتى <strong>${displayDate(end)}</strong>، ` +
        `المبلغ <strong>${formatCurrency(plan.price)}</strong>`;
    $("renewSubmitText").textContent = `تجديد وتحصيل ${formatCurrency(plan.price)}`;
}

function openRenewDialog(id) {
    const customer = findCustomer(id);
    if (!customer) return;

    renewingId = id;
    const status = getStatus(customer);

    $("renewModalTitle").textContent = status.key === "none" ? "اشتراك جديد" : "تجديد الاشتراك";
    $("renewLead").textContent = status.key === "none"
        ? `${customer.name} بلا اشتراك. اختر الاشتراك ووسيلة الدفع.`
        : status.key === "expired"
            ? `اشتراك ${customer.name} انتهى في ${displayDate(customer.end)}. يبدأ الجديد اليوم.`
            : `اشتراك ${customer.name} ينتهي في ${displayDate(customer.end)}. يبدأ الجديد في اليوم التالي.`;

    renderRenewPlans(customer.planId || "sub-month");
    $("renewPayment").value = "نقداً";
    updateRenewSummary();
    openDialog("renewModal");
}

$("renewPlans").addEventListener("change", updateRenewSummary);

$("renewForm").addEventListener("submit", event => {
    event.preventDefault();

    const customer = findCustomer(renewingId);
    const planId = chosenPlan();
    if (!customer || !planId) return;

    const ok = commit(() => addSubscription(findCustomer(renewingId), planId, $("renewPayment").value));
    if (!ok) return;

    const updated = findCustomer(renewingId);
    selectedId = updated.id;
    closeDialog("renewModal");
    renderAll();
    showToast(`تم تجديد ${planById(planId).name} لـ ${updated.name} حتى ${displayDate(updated.end)}.`);
});

$("renewModal").addEventListener("dialog:close", () => { renewingId = null; });

// ========================================
// Member card: preview and print
// ========================================

function openCardDialog(id) {
    const customer = findCustomer(id);
    if (!customer) return;

    $("cardPreview").innerHTML = memberCard(customer);
    openDialog("cardModal");
}

$("printCardBtn").addEventListener("click", () => {
    document.body.classList.add("is-printing-card");
    window.print();
});

window.addEventListener("afterprint", () => document.body.classList.remove("is-printing-card"));

// ========================================
// Delete (with undo)
// ========================================

function deleteCustomer(id) {
    const index = customers.findIndex(customer => customer.id === id);
    if (index === -1) return;

    const customer = customers[index];
    const confirmed = confirm(
        `سيُحذف ${customer.name} مع اشتراكاته ومدفوعاته من صفحة العملاء.\nهل تريد المتابعة؟`
    );
    if (!confirmed) return;

    if (!commit(() => customers.splice(index, 1))) return;

    if (selectedId === id) selectedId = null;
    renderAll();

    showToast(`تم حذف ${customer.name}.`, "success", {
        label: "تراجع",
        onClick: () => {
            if (!commit(() => customers.splice(Math.min(index, customers.length), 0, customer))) return;
            selectedId = customer.id;
            renderAll();
        }
    });
}

// ========================================
// Actions: table rows, row menus, profile buttons
// ========================================

function runAction(action, id) {
    if (action === "view") selectCustomer(id, { reveal: true });
    else if (action === "edit") openCustomerDialog(id);
    else if (action === "renew") openRenewDialog(id);
    else if (action === "card") openCardDialog(id);
    else if (action === "delete") deleteCustomer(id);
}

$("customersTableBody").addEventListener("click", event => {
    const button = event.target.closest("[data-action]");

    if (button) {
        runAction(button.dataset.action, button.dataset.id);
        return;
    }

    // A click anywhere else on a row selects it (the menu toggle aside).
    const row = event.target.closest("tr[data-id]");
    if (row && !event.target.closest(".menu")) selectCustomer(row.dataset.id, { reveal: true });
});

$("customerPanelBody").addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (button) runAction(button.dataset.action, button.dataset.id);
});

// ========================================
// Clear demo data
// ========================================

$("clearDemoBtn").addEventListener("click", () => {
    const demo = customers.filter(customer => customer.isDemo).length;
    if (!demo) return;

    const confirmed = confirm(
        `سيُحذف ${demo} عملاء تجريبيين مع سجلاتهم.\n` +
        "العملاء الذين أضفتهم أنت يبقون كما هم. هل تريد المتابعة؟"
    );
    if (!confirmed) return;

    if (!commit(() => { customers = customers.filter(customer => !customer.isDemo); })) return;

    if (!findCustomer(selectedId)) selectedId = null;
    renderAll();
    showToast("تم مسح البيانات التجريبية.");
});

// ========================================
// Render all
// ========================================

function renderAll() {
    // Start on the customer who most needs attention.
    if (!findCustomer(selectedId)) {
        const order = { soon: 0, expired: 1, active: 2, none: 3 };
        const sorted = [...customers].sort((a, b) => {
            const sa = getStatus(a);
            const sb = getStatus(b);
            return order[sa.key] - order[sb.key] || (sa.left ?? 0) - (sb.left ?? 0);
        });
        selectedId = sorted[0]?.id ?? null;
    }

    renderStatistics();
    renderCustomers();
    renderProfile();
    renderHistory();
    renderRecords();
}

// Another tab changed the customers.
window.addEventListener("storage", event => {
    if (event.key !== CUSTOMERS_KEY) return;
    customers = loadCustomers();
    renderAll();
});

renderPlanOptions();
renderAll();

})();
