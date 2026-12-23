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

const CUSTOMERS_KEY = MADAR_CUSTOMERS_KEY;
const HISTORY_SHOWN = 6;
const PHONE_PATTERN = /^05\d{8}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STORAGE_FULL = "مساحة التخزين في المتصفح ممتلئة. لم يُحفظ التغيير.";

// Plans, dates, demo data, loading, status and renewal are shared with
// the subscriptions screen and the bell: they live in catalog.js. The
// member card builder lives in script.js.
const PLAN_DAYS = MADAR_PLAN_DAYS;
const PLAN_SHORT = MADAR_PLAN_SHORT;
const plans = madarPlans();
const planById = madarPlanById;

const today = () => madarIsoDaysAgo(0);

const addDays = madarAddDays;
const displayDate = madarDisplayDate;
const monthYear = madarMonthYear;

// 0590000001 -> 059 000 0001
const displayPhone = phone => phone.replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3");

const byNewest = madarByNewest;
const loadCustomers = madarLoadCustomers;

let customers = loadCustomers();
let selectedId = null;
let editingId = null;
let renewingId = null;

// Returns false when the browser refuses (storage full), so callers can
// undo the change instead of losing it silently.
function saveCustomers() {
    return madarSaveCustomers(customers);
}

// Applies a change, saves it, and undoes it when saving fails.
function commit(change) {
    const before = JSON.stringify(customers);
    change();

    if (saveCustomers()) {
        refreshSubscriptionIndicators(customers);
        return true;
    }

    customers = JSON.parse(before);
    showToast(STORAGE_FULL, "error");
    return false;
}

const findCustomer = id => customers.find(customer => customer.id === id);

// ========================================
// Status
// ========================================

const getStatus = madarSubscriptionStatus;

// Status of one subscription record, for the subscriptions log.
function recordStatus(entry) {
    const now = today();
    if (entry.cancelled) return { tone: "", label: "ملغى" };
    if (entry.start > now) return { tone: "info", label: "يبدأ لاحقاً" };
    return getStatus({ planId: entry.planId, end: entry.end });
}

const isNewThisMonth = customer => customer.joined.slice(0, 7) === today().slice(0, 7);

const totalPaid = customer =>
    customer.history.reduce((sum, entry) => sum + (entry.amount || 0), 0);

const invoiceCount = customer =>
    customer.history.filter(entry => entry.invoice).length;

const nextCardNo = () => madarNextCardNo(customers);

// A circle with the name's first letter.
const avatar = customer =>
    `<span class="thumb is-initial" aria-hidden="true">${escapeHtml(customer.name.trim().charAt(0))}</span>`;

const emptyRow = (columns, title, text) =>
    `<tr class="empty"><td colspan="${columns}">${emptyState(title, text)}</td></tr>`;

function refreshIcons() {
    window.lucide?.createIcons();
}

const memberCard = madarMemberCard;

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
        title = `${entry.renewal ? "تجديد " : ""}${plan?.name ?? "اشتراك"}${entry.cancelled ? "، أُلغي" : ""}`;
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
    madarClearInternetFields("customerNetUser", "customerNetPass");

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
    const hidden = Boolean(editingId) || !$("customerPlan").value;
    $("paymentField").hidden = hidden;
    document.querySelectorAll("[data-internet-group]").forEach(field => { field.hidden = hidden; });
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

    // A new customer with a plan needs the internet sign-in for the card.
    const withPlan = !editingId && $("customerPlan").value;
    const formValid = validateCustomer(values);
    const internet = withPlan ? madarReadInternetFields("customerNetUser", "customerNetPass") : null;

    if (!formValid || (withPlan && !internet)) {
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
            if (planId) addSubscription(saved, planId, $("customerPayment").value, internet);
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

const renewalStart = madarRenewalStart;

function addSubscription(customer, planId, payment, internet) {
    madarAddSubscription(customers, customer, planId, payment, internet);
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
    madarClearInternetFields("renewNetUser", "renewNetPass");
    updateRenewSummary();
    openDialog("renewModal");
}

$("renewPlans").addEventListener("change", updateRenewSummary);

$("renewForm").addEventListener("submit", event => {
    event.preventDefault();

    const customer = findCustomer(renewingId);
    const planId = chosenPlan();
    if (!customer || !planId) return;

    const internet = madarReadInternetFields("renewNetUser", "renewNetPass");
    if (!internet) {
        $("renewForm").querySelector(".is-invalid .input")?.focus();
        return;
    }

    const ok = commit(() => addSubscription(findCustomer(renewingId), planId, $("renewPayment").value, internet));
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

// customers.html?customer=<id> opens that customer's profile
// (the subscriptions screen links here).
const linked = new URLSearchParams(location.search).get("customer");
if (linked && findCustomer(linked)) selectedId = linked;

renderPlanOptions();
renderAll();

})();
