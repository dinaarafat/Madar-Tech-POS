"use strict";

// ========================================
// SUBSCRIPTIONS - MADAR TECH
// Reads and writes the same customers as customers.js (madarCustomers,
// through the shared functions in catalog.js), so a subscription added
// or renewed here shows in the customer's profile and the other way round.
// Depends on script.js (showToast, emptyState, statusBadge, escapeHtml,
// formatCurrency, openDialog, closeDialog, RING_CIRCUMFERENCE,
// madarMemberCard, refreshSubscriptionIndicators) and pages.js (endDate).
// Wrapped in a function so its names never clash with script.js globals.
// ========================================

(() => {

const $ = id => document.getElementById(id);

const EXPIRING_SHOWN = 5;
const STORAGE_FULL = "مساحة التخزين في المتصفح ممتلئة. لم يُحفظ التغيير.";

const plans = madarPlans();
const today = () => madarIsoDaysAgo(0);
const displayDate = madarDisplayDate;
const getStatus = madarSubscriptionStatus;

// pages.js names the plans in Arabic: endDate(start, "شهري").
const PLAN_KIND = MADAR_PLAN_SHORT;

// 0590000001 -> 059 000 0001
const displayPhone = phone => (phone || "").replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3");

let customers = madarLoadCustomers();
let renewingId = null;

const findCustomer = id => customers.find(customer => customer.id === id);

// Applies a change, saves it, and undoes it when saving fails.
function commit(change) {
    const before = JSON.stringify(customers);
    change();

    if (madarSaveCustomers(customers)) {
        refreshSubscriptionIndicators(customers);
        return true;
    }

    customers = JSON.parse(before);
    showToast(STORAGE_FULL, "error");
    return false;
}

// The record behind the customer's current period: the newest
// subscription that is not cancelled.
const currentRecord = customer => customer.history
    .filter(entry => entry.type === "subscription" && !entry.cancelled)
    .sort(madarByNewest)[0];

// Customers with a subscription (current, ending or ended).
const subscribers = () => customers.filter(customer => customer.planId && customer.end);

const avatar = customer =>
    `<span class="thumb is-initial" aria-hidden="true">${escapeHtml(customer.name.trim().charAt(0))}</span>`;

const emptyRow = (columns, title, text) =>
    `<tr class="empty"><td colspan="${columns}">${emptyState(title, text)}</td></tr>`;

function refreshIcons() {
    window.lucide?.createIcons();
}

// Days left including today, and the share of the plan still to use.
function remaining(customer) {
    const status = getStatus(customer);
    const total = MADAR_PLAN_DAYS[customer.planId] ?? 1;
    const days = Math.max(0, status.left + 1);
    const share = status.key === "expired" ? 0 : Math.min(1, days / total);
    return { status, total, days, share };
}

function leftText({ status, days }) {
    if (status.key === "expired") {
        const ago = -status.left;
        return ago === 1 ? "انتهى أمس" : ago === 2 ? "انتهى منذ يومين" : `انتهى منذ ${madarDaysWord(ago)}`;
    }
    if (status.left === 0) return "ينتهي اليوم";
    return `متبقٍ ${madarDaysWord(days)}`;
}

// Most urgent first: ending soon, then ended (latest first), then active.
const STATUS_ORDER = { soon: 0, expired: 1, active: 2 };

function byUrgency(a, b) {
    const sa = getStatus(a);
    const sb = getStatus(b);
    if (sa.key !== sb.key) return STATUS_ORDER[sa.key] - STATUS_ORDER[sb.key];
    return sa.key === "expired" ? sb.left - sa.left : sa.left - sb.left;
}

// ========================================
// Statistics
// ========================================

function countByStatus() {
    const counts = { all: 0, active: 0, soon: 0, expired: 0 };
    subscribers().forEach(customer => {
        counts.all += 1;
        counts[getStatus(customer).key] += 1;
    });
    return counts;
}

// Subscription payments by month (the payment date, yyyy-mm).
function revenueIn(month) {
    return customers
        .flatMap(customer => customer.history)
        .filter(entry => entry.type === "subscription" && entry.date.slice(0, 7) === month)
        .reduce((sum, entry) => sum + (entry.amount || 0), 0);
}

function previousMonth() {
    const date = madarToDate(`${today().slice(0, 7)}-01`);
    date.setMonth(date.getMonth() - 1);
    return madarToIso(date).slice(0, 7);
}

function setRing(key, share) {
    const ring = document.querySelector(`[data-sub-ring="${key}"]`);
    if (!ring) return;
    const length = Math.max(0, Math.min(1, share)) * RING_CIRCUMFERENCE;
    ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
}

function renderStatistics() {
    const counts = countByStatus();
    const thisMonth = revenueIn(today().slice(0, 7));
    const lastMonth = revenueIn(previousMonth());

    $("activeSubs").textContent = counts.active;
    $("soonSubs").textContent = counts.soon;
    $("expiredSubs").textContent = counts.expired;
    $("monthRevenue").textContent = formatCurrency(thisMonth);
    $("lastMonthRevenue").textContent = `الشهر الماضي ${formatCurrency(lastMonth)}`;

    document.querySelectorAll("[data-sub-count]").forEach(count => {
        count.textContent = counts[count.dataset.subCount];
    });

    requestAnimationFrame(() => {
        ["active", "soon", "expired"].forEach(key => setRing(key, counts.all ? counts[key] / counts.all : 0));
        // This month against the larger of the two months.
        setRing("revenue", Math.max(thisMonth, lastMonth) ? thisMonth / Math.max(thisMonth, lastMonth) : 0);
    });
}

// ========================================
// Subscriptions table
// ========================================

let statusFilter = "";

function subscriptionRow(customer) {
    const left = remaining(customer);
    const { status } = left;
    const plan = madarPlanById(customer.planId);
    const record = currentRecord(customer);
    const id = escapeHtml(customer.id);
    const name = escapeHtml(customer.name);

    const quantity = record?.quantity ?? 1;
    const unitPrice = record?.unitPrice ?? record?.amount ?? plan?.price ?? 0;
    const amount = record?.amount ?? unitPrice * quantity;

    const planLine = [
        quantity > 1 ? `${quantity} بطاقات` : "",
        record?.services ? escapeHtml(record.services) : ""
    ].filter(Boolean).join("، ");

    const barTone = status.key === "active" ? "" : status.tone;

    return `
        <tr data-id="${id}">
            <td>
                <div class="cell-product">
                    ${avatar(customer)}
                    <span>
                        <strong>${name}</strong>
                        <small dir="ltr">${escapeHtml(displayPhone(customer.phone)) || "&nbsp;"}</small>
                    </span>
                </div>
            </td>
            <td>
                <div class="cell-plan">
                    <span class="cell-strong">${escapeHtml(PLAN_KIND[customer.planId] ?? plan?.name ?? "اشتراك")}</span>
                    ${planLine ? `<small>${planLine}</small>` : ""}
                </div>
            </td>
            <td>
                <div class="cell-plan">
                    <span class="cell-num">${displayDate(customer.start)}</span>
                    <small>حتى ${displayDate(customer.end)}</small>
                </div>
            </td>
            <td>
                <div class="cell-left">
                    ${statusBadge(status.tone, status.label)}
                    <div class="progress ${barTone}" role="img" aria-label="${leftText(left)}">
                        <span style="width: ${Math.round(left.share * 100)}%"></span>
                    </div>
                    <small>${leftText(left)}</small>
                </div>
            </td>
            <td class="cell-num">
                <div class="cell-plan">
                    <span>${formatCurrency(amount)}</span>
                    ${quantity > 1 ? `<small>${quantity} × ${formatCurrency(unitPrice)}</small>` : ""}
                </div>
            </td>
            <td>
                <div class="menu">
                    <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                        aria-label="خيارات اشتراك ${name}">
                        <i data-lucide="ellipsis"></i>
                    </button>
                    <div class="menu-list" role="menu" hidden>
                        <button type="button" class="menu-item" role="menuitem" data-action="renew" data-id="${id}">
                            <i data-lucide="refresh-cw"></i> تجديد
                        </button>
                        <button type="button" class="menu-item" role="menuitem" data-action="card" data-id="${id}">
                            <i data-lucide="id-card"></i> عرض بطاقة العضوية
                        </button>
                        <a class="menu-item" role="menuitem" href="customers.html?customer=${encodeURIComponent(customer.id)}">
                            <i data-lucide="user-round"></i> فتح ملف العميل
                        </a>
                        <span class="menu-sep" role="separator"></span>
                        <button type="button" class="menu-item danger" role="menuitem" data-action="cancel" data-id="${id}">
                            <i data-lucide="circle-x"></i> إلغاء الاشتراك
                        </button>
                    </div>
                </div>
            </td>
        </tr>`;
}

function filteredSubscribers() {
    const search = $("subSearch").value.trim().toLowerCase();
    const digits = search.replace(/\D/g, "");
    const planId = $("planFilter").value;

    return subscribers().filter(customer => {
        const matchesSearch = !search
            || customer.name.toLowerCase().includes(search)
            || (digits && (customer.phone || "").includes(digits));
        const matchesStatus = !statusFilter || getStatus(customer).key === statusFilter;
        const matchesPlan = !planId || customer.planId === planId;
        return matchesSearch && matchesStatus && matchesPlan;
    }).sort(byUrgency);
}

function renderTable() {
    const tbody = $("subsTableBody");
    const all = subscribers().length;
    const list = filteredSubscribers();

    $("displayedSubs").textContent = list.length === all
        ? `${all} اشتراك، الأقرب انتهاءً أولاً`
        : `${list.length} من ${all} اشتراك`;

    syncFilters();

    if (all === 0) {
        tbody.innerHTML = emptyRow(6, "لا توجد اشتراكات بعد", "أضف أول اشتراك من زر \"اشتراك جديد\".");
    } else if (list.length === 0) {
        tbody.innerHTML = emptyRow(6, "لا توجد اشتراكات مطابقة", "غيّر كلمة البحث أو الحالة أو نوع الاشتراك.");
    } else {
        tbody.innerHTML = list.map(subscriptionRow).join("");
    }

    refreshIcons();
}

// Chips and status tiles show the same filter.
function syncFilters() {
    document.querySelectorAll("[data-sub-filter]").forEach(chip => {
        const active = chip.dataset.subFilter === statusFilter;
        chip.classList.toggle("active", active);
        chip.setAttribute("aria-pressed", String(active));
    });

    document.querySelectorAll("[data-sub-tile]").forEach(tile => {
        tile.setAttribute("aria-pressed", String(tile.dataset.subTile === statusFilter));
    });
}

function setStatusFilter(value) {
    statusFilter = value;
    renderTable();
}

document.querySelectorAll("[data-sub-filter]").forEach(chip => {
    chip.addEventListener("click", () => setStatusFilter(chip.dataset.subFilter));
});

// A pressed tile filters; pressing it again shows all.
document.querySelectorAll("[data-sub-tile]").forEach(tile => {
    tile.addEventListener("click", () => {
        const key = tile.dataset.subTile;
        setStatusFilter(statusFilter === key ? "" : key);
    });
});

$("subSearch").addEventListener("input", renderTable);
$("planFilter").addEventListener("change", renderTable);

// ========================================
// Side column: plans, and subscriptions ending soon
// ========================================

function renderPlans() {
    const live = subscribers().filter(customer => getStatus(customer).key !== "expired");

    $("planCards").innerHTML = plans.map(plan => {
        const members = live.filter(customer => customer.planId === plan.id).length;
        const share = live.length ? members / live.length : 0;

        return `
        <div class="plan-card">
            <span class="plan-mark" aria-hidden="true">${escapeHtml(plan.short ?? plan.name.charAt(0))}</span>
            <div>
                <h3>${escapeHtml(plan.name)}</h3>
                <small>${escapeHtml(plan.period ?? "")}</small>
            </div>
            <span class="plan-price">${formatCurrency(plan.price)}</span>
            <div class="plan-share">
                <div class="attention-row">
                    <small>${members === 0 ? "لا مشتركين الآن" : members === 1 ? "مشترك واحد الآن" : `${members} مشتركين الآن`}</small>
                    <small>${Math.round(share * 100)}%</small>
                </div>
                <div class="progress" role="img" aria-label="${members} من ${live.length} مشتركاً">
                    <span style="width: ${Math.round(share * 100)}%"></span>
                </div>
            </div>
        </div>`;
    }).join("");
}

function renderExpiring() {
    const alerts = madarSubscriptionAlerts(customers);
    const container = $("expiringList");

    if (alerts.length === 0) {
        container.innerHTML = emptyState("لا اشتراكات تنتهي قريباً", "كل الاشتراكات متبقٍ لها أكثر من 3 أيام.");
        refreshIcons();
        return;
    }

    const shown = alerts.slice(0, EXPIRING_SHOWN);

    container.innerHTML = shown.map(({ customer, status }) => {
        const left = remaining(customer);
        const box = status.key === "expired" ? "!" : left.days;

        return `
        <div class="attention-item has-action">
            <span class="qty-box ${status.tone}" aria-hidden="true">${box}</span>
            <div>
                <div class="attention-row">
                    <h3>${escapeHtml(customer.name)}</h3>
                </div>
                <small class="attention-note">${escapeHtml(PLAN_KIND[customer.planId] ?? "")}، ${leftText(left)}</small>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-action="renew" data-id="${escapeHtml(customer.id)}"
                aria-label="تجديد اشتراك ${escapeHtml(customer.name)}">
                <i data-lucide="refresh-cw"></i>
                تجديد
            </button>
        </div>`;
    }).join("") + (alerts.length > shown.length
        ? `<button type="button" class="btn btn-ghost btn-sm" id="showAllExpiring">عرض الـ${alerts.length} في القائمة</button>`
        : "");

    refreshIcons();
}

$("expiringList").addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (button) runAction(button.dataset.action, button.dataset.id);

    if (event.target.closest("#showAllExpiring")) {
        setStatusFilter("soon");
        $("subsTableBody").closest(".card").scrollIntoView({ behavior: "smooth", block: "start" });
    }
});

// ========================================
// New subscription (the old pages.js form: customer, plan, services,
// cards, card price, start date; total = cards × price, end date by
// pages.js endDate)
// ========================================

let priceEdited = false;

const chosen = (formId, name) => $(formId).querySelector(`input[name="${name}"]:checked`)?.value;

function renderPlanChoices(containerId, name, selected) {
    $(containerId).innerHTML = plans.map(plan => `
        <label>
            <input type="radio" name="${name}" value="${plan.id}" ${plan.id === selected ? "checked" : ""}>
            <span>${PLAN_KIND[plan.id] ?? escapeHtml(plan.name)} <small>${formatCurrency(plan.price)}</small></span>
        </label>`).join("");
}

function setFieldError(fieldId, errorId, message) {
    $(fieldId).classList.toggle("is-invalid", Boolean(message));
    $(errorId).textContent = message;
    $(errorId).hidden = !message;
}

const SUB_FIELDS = [
    ["subCustomer", "subCustomerField", "subCustomerError"],
    ["subServices", "subServicesField", "subServicesError"],
    ["subQuantity", "subQuantityField", "subQuantityError"],
    ["subPrice", "subPriceField", "subPriceError"]
];

function clearSubErrors() {
    SUB_FIELDS.forEach(([, field, error]) => setFieldError(field, error, ""));
}

const normalName = value => value.trim().replace(/\s+/g, " ");
const customerByName = name => customers.find(customer => customer.name === normalName(name));

function readSubForm() {
    const planId = chosen("subscriptionForm", "subPlan");
    const quantity = Number($("subQuantity").value);
    const unitPrice = Number($("subPrice").value);
    const start = $("subStart").value || today();
    return {
        name: normalName($("subCustomer").value),
        planId,
        services: $("subServices").value.trim(),
        quantity,
        unitPrice,
        start,
        payment: $("subPayment").value,
        total: quantity * unitPrice,
        end: planId ? endDate(start, PLAN_KIND[planId]) : start
    };
}

function updateSubSummary() {
    const values = readSubForm();
    const valid = values.quantity > 0 && values.unitPrice >= 0 && $("subPrice").value !== "";

    $("subSummary").innerHTML = valid
        ? `من <strong>${displayDate(values.start)}</strong> حتى <strong>${displayDate(values.end)}</strong>، ` +
          `الإجمالي <strong>${formatCurrency(values.total)}</strong>` +
          (values.quantity > 1 ? ` (${values.quantity} × ${formatCurrency(values.unitPrice)})` : "")
        : "اكتب عدد البطاقات وسعر البطاقة لحساب الإجمالي.";

    $("subSubmitText").textContent = valid ? `إضافة وتحصيل ${formatCurrency(values.total)}` : "إضافة الاشتراك";
}

// A known customer's subscription starts the day after the current one ends.
function suggestStart() {
    const customer = customerByName($("subCustomer").value);
    $("subStart").value = customer ? madarRenewalStart(customer) : today();
}

function openSubscriptionDialog() {
    $("subscriptionForm").reset();
    clearSubErrors();
    madarClearInternetFields("subNetUser", "subNetPass");
    priceEdited = false;

    $("customerOptions").innerHTML = customers
        .map(customer => `<option value="${escapeHtml(customer.name)}"></option>`).join("");

    renderPlanChoices("subPlans", "subPlan", "sub-month");
    $("subPrice").value = madarPlanById("sub-month").price;
    $("subStart").value = today();
    updateSubSummary();
    openDialog("subscriptionModal");
}

$("newSubscriptionBtn").addEventListener("click", openSubscriptionDialog);

// The card price follows the plan until it is typed by hand.
$("subPlans").addEventListener("change", () => {
    if (!priceEdited) $("subPrice").value = madarPlanById(chosen("subscriptionForm", "subPlan")).price;
    updateSubSummary();
});

$("subPrice").addEventListener("input", () => { priceEdited = true; });
$("subCustomer").addEventListener("change", () => { suggestStart(); updateSubSummary(); });

["subQuantity", "subPrice", "subStart"].forEach(id => $(id).addEventListener("input", updateSubSummary));

SUB_FIELDS.forEach(([input, field, error]) => {
    $(input).addEventListener("input", () => setFieldError(field, error, ""));
});

function validateSub(values) {
    let valid = true;

    if (!values.name) {
        setFieldError("subCustomerField", "subCustomerError", "اكتب اسم العميل أو اختره من القائمة.");
        valid = false;
    }
    if (!values.services) {
        setFieldError("subServicesField", "subServicesError", "اكتب الخدمات المشمولة، مثل مساحة العمل.");
        valid = false;
    }
    if (!Number.isInteger(values.quantity) || values.quantity < 1) {
        setFieldError("subQuantityField", "subQuantityError", "عدد البطاقات رقم صحيح من 1 فأكثر.");
        valid = false;
    }
    if ($("subPrice").value === "" || !(values.unitPrice >= 0)) {
        setFieldError("subPriceField", "subPriceError", "اكتب سعر البطاقة، 0 أو أكثر.");
        valid = false;
    }

    return valid;
}

$("subscriptionForm").addEventListener("submit", event => {
    event.preventDefault();
    clearSubErrors();

    const values = readSubForm();
    if (!values.planId) return;

    // Both run, so every empty field shows its error at once.
    const formValid = validateSub(values);
    const internet = madarReadInternetFields("subNetUser", "subNetPass");

    if (!formValid || !internet) {
        $("subscriptionForm").querySelector(".is-invalid .input")?.focus();
        return;
    }

    let customer;
    let isNewCustomer = false;

    const ok = commit(() => {
        customer = customerByName(values.name);

        // A name not in the customers list becomes a new customer.
        if (!customer) {
            isNewCustomer = true;
            const id = `c${Date.now()}`;
            customer = {
                id, name: values.name, phone: "", email: "",
                joined: today(),
                cardNo: madarNextCardNo(customers),
                planId: "", start: "", end: "",
                history: [{ id: `${id}-join`, type: "join", date: today() }]
            };
            customers.unshift(customer);
        }

        customer.history.unshift({
            id: `${customer.id}-${Date.now()}`,
            type: "subscription",
            planId: values.planId,
            renewal: customer.history.some(entry => entry.type === "subscription"),
            date: today(),
            start: values.start,
            end: values.end,
            amount: values.total,
            quantity: values.quantity,
            unitPrice: values.unitPrice,
            services: values.services,
            payment: values.payment,
            invoice: madarNextInvoiceNumber(customers),
            ...internet
        });

        // The card shows the period that ends last.
        if (!customer.end || values.end >= customer.end) {
            customer.planId = values.planId;
            customer.start = values.start;
            customer.end = values.end;
            Object.assign(customer, internet);
        }
    });

    if (!ok) return;

    closeDialog("subscriptionModal");
    statusFilter = "";
    renderAll();
    showToast(`تمت إضافة ${madarPlanById(values.planId).name} لـ ${customer.name} حتى ${displayDate(values.end)}` +
        (isNewCustomer ? "، وأُضيف إلى العملاء." : "."));
});

// ========================================
// Renew (as in customers.js: the plan's length, starting after the current period)
// ========================================

function updateRenewSummary() {
    const customer = findCustomer(renewingId);
    const planId = chosen("renewForm", "renewPlan");
    if (!customer || !planId) return;

    const plan = madarPlanById(planId);
    const start = madarRenewalStart(customer);
    const end = madarAddDays(start, MADAR_PLAN_DAYS[planId] - 1);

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

    renderPlanChoices("renewPlans", "renewPlan", customer.planId || "sub-month");
    $("renewPayment").value = "نقداً";
    madarClearInternetFields("renewNetUser", "renewNetPass");
    updateRenewSummary();
    openDialog("renewModal");
}

$("renewPlans").addEventListener("change", updateRenewSummary);

$("renewForm").addEventListener("submit", event => {
    event.preventDefault();

    const planId = chosen("renewForm", "renewPlan");
    if (!findCustomer(renewingId) || !planId) return;

    const internet = madarReadInternetFields("renewNetUser", "renewNetPass");
    if (!internet) {
        $("renewForm").querySelector(".is-invalid .input")?.focus();
        return;
    }

    const ok = commit(() => madarAddSubscription(customers, findCustomer(renewingId), planId, $("renewPayment").value, internet));
    if (!ok) return;

    const updated = findCustomer(renewingId);
    closeDialog("renewModal");
    renderAll();
    showToast(`تم تجديد ${madarPlanById(planId).name} لـ ${updated.name} حتى ${displayDate(updated.end)}.`);
});

$("renewModal").addEventListener("dialog:close", () => { renewingId = null; });

// ========================================
// Member card: preview and print
// ========================================

function openCardDialog(id) {
    const customer = findCustomer(id);
    if (!customer) return;

    $("cardPreview").innerHTML = madarMemberCard(customer);
    openDialog("cardModal");
}

$("printCardBtn").addEventListener("click", () => {
    document.body.classList.add("is-printing-card");
    window.print();
});

window.addEventListener("afterprint", () => document.body.classList.remove("is-printing-card"));

// ========================================
// Cancel (with undo): the current and upcoming periods are marked
// cancelled; payments stay in the customer's records.
// ========================================

function cancelSubscription(id) {
    const customer = findCustomer(id);
    if (!customer) return;

    const plan = madarPlanById(customer.planId);
    const confirmed = confirm(
        `سيُلغى ${plan?.name ?? "اشتراك"} ${customer.name} ويختفي من قائمة الاشتراكات.\n` +
        "المبالغ المدفوعة تبقى في سجل العميل. هل تريد المتابعة؟"
    );
    if (!confirmed) return;

    const before = JSON.parse(JSON.stringify(customer));
    const now = today();

    const ok = commit(() => {
        customer.history
            .filter(entry => entry.type === "subscription" && !entry.cancelled && entry.end >= now)
            .forEach(entry => { entry.cancelled = now; });
        customer.planId = "";
        customer.start = "";
        customer.end = "";
    });
    if (!ok) return;

    renderAll();

    showToast(`تم إلغاء اشتراك ${customer.name}.`, "success", {
        label: "تراجع",
        onClick: () => {
            if (!commit(() => {
                const index = customers.findIndex(entry => entry.id === id);
                if (index !== -1) customers[index] = before;
            })) return;
            renderAll();
        }
    });
}

// ========================================
// Actions: row menus, quick renew buttons
// ========================================

function runAction(action, id) {
    if (action === "renew") openRenewDialog(id);
    else if (action === "card") openCardDialog(id);
    else if (action === "cancel") cancelSubscription(id);
}

$("subsTableBody").addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (button) runAction(button.dataset.action, button.dataset.id);
});

// ========================================
// Render all
// ========================================

function renderAll() {
    renderStatistics();
    renderTable();
    renderPlans();
    renderExpiring();
}

// Another tab changed the customers.
window.addEventListener("storage", event => {
    if (event.key !== MADAR_CUSTOMERS_KEY) return;
    customers = madarLoadCustomers();
    renderAll();
});

renderAll();

})();
