"use strict";

// Settings screen: business details (with a live receipt), plan prices,
// payment accounts, users and roles, the change log, backup and restore.
// Depends on catalog.js (madarLoadSettings, madarLoadUsers, madarHashPassword,
// madarLogChange, madarSaveAll, madarReadJSON, madarPlans, MADAR_* keys,
// MADAR_ROLES, MADAR_ROLE_SCREENS, MADAR_PAYMENT_METHODS) and script.js
// ($, showToast, emptyState, statusBadge, escapeHtml, formatCurrency,
// openDialog, closeDialog, madarReceipt, PAYMENT_LOGOS, ASSET_PREFIX).

(() => {

    let settings = madarLoadSettings();
    let users = [];
    let editingUserId = null;

    // Catalog prices before the settings changed them.
    const BASE_PRICES = { "sub-day": 17, "sub-week": 120, "sub-month": 400 };

    function saveSettings(next, action) {
        if (!madarSaveAll([[MADAR_SETTINGS_KEY, next]])) {
            showToast("تعذّر الحفظ. قد تكون مساحة التخزين ممتلئة.", "error");
            return false;
        }
        settings = madarLoadSettings();
        madarLogChange(action);
        renderLog();
        return true;
    }

    // ========================================
    // Tabs (the URL hash opens one: settings.html#users)
    // ========================================

    const tabs = [...document.querySelectorAll('.settings-tabs [role="tab"]')];

    function showTab(id, { focus = false } = {}) {
        const tab = tabs.find(item => item.dataset.tab === id) ?? tabs[0];
        tabs.forEach(item => {
            const active = item === tab;
            item.classList.toggle("active", active);
            item.setAttribute("aria-selected", String(active));
            item.tabIndex = active ? 0 : -1;
            $(`panel-${item.dataset.tab}`).hidden = !active;
        });
        if (focus) tab.focus();
        history.replaceState(null, "", `#${tab.dataset.tab}`);
    }

    // ========================================
    // Business and receipt preview
    // ========================================

    const BUSINESS_FIELDS = { name: "bizName", tagline: "bizTagline", phone: "bizPhone", address: "bizAddress", receiptNote: "bizNote" };

    function fillBusiness() {
        for (const [key, id] of Object.entries(BUSINESS_FIELDS)) $(id).value = settings.business[key] ?? "";
        renderPreview();
    }

    function readBusiness() {
        return Object.fromEntries(Object.entries(BUSINESS_FIELDS).map(([key, id]) => [key, $(id).value.trim()]));
    }

    const SAMPLE_INVOICE = {
        number: "#1024",
        customer: "نور أحمد",
        createdAt: new Date().toISOString(),
        items: [
            { name: "قهوة", price: 10, quantity: 2 },
            { name: "Kinder", price: 4, quantity: 1 }
        ],
        subtotal: 24,
        discount: 0,
        total: 24,
        payment: "جوال باي",
        status: "paid",
        cashier: "موظف الكاشير"
    };

    // The preview shows what is typed, before it is saved.
    function renderPreview() {
        const typed = readBusiness();
        $("settingsReceipt").innerHTML = madarReceipt(SAMPLE_INVOICE, { ...typed, name: typed.name || "اسم المكان" });
    }

    function submitBusiness(event) {
        event.preventDefault();
        const business = readBusiness();
        if (!business.name) return showToast("اكتب اسم المكان.", "error");

        const changed = Object.keys(BUSINESS_FIELDS).filter(key => (settings.business[key] ?? "") !== business[key]);
        if (!changed.length) return showToast("لا تغييرات لحفظها.", "info");

        const labels = { name: "الاسم", tagline: "الوصف", phone: "الهاتف", address: "العنوان", receiptNote: "رسالة الإيصال" };
        if (saveSettings({ ...settings, business }, `بيانات المكان: ${changed.map(key => labels[key]).join("، ")}`)) {
            showToast("تم حفظ بيانات المكان. تظهر على الإيصالات من الآن.");
        }
    }

    // ========================================
    // Plan prices
    // ========================================

    function renderPrices() {
        $("priceFields").innerHTML = madarPlans().map(plan => `
            <div class="price-row">
                <span class="plan-mark" aria-hidden="true">${escapeHtml(plan.short)}</span>
                <label for="price-${plan.id}">
                    <strong>${escapeHtml(plan.name)}</strong>
                    <small>${escapeHtml(plan.period)}${plan.price !== BASE_PRICES[plan.id] ? `، السعر الأصلي ${formatCurrency(BASE_PRICES[plan.id])}` : ""}</small>
                </label>
                <span class="price-input">
                    <input class="input" type="number" id="price-${plan.id}" data-plan="${plan.id}"
                        min="1" step="0.5" inputmode="decimal" value="${plan.price}" required>
                    <span aria-hidden="true">₪</span>
                </span>
            </div>`).join("");
    }

    function submitPrices(event) {
        event.preventDefault();
        const prices = { ...settings.prices };
        const changes = [];

        for (const input of document.querySelectorAll("[data-plan]")) {
            const value = Number(input.value);
            if (!(value > 0)) return showToast("كل سعر أكبر من صفر.", "error");
            const plan = madarPlans().find(item => item.id === input.dataset.plan);
            if (value !== plan.price) changes.push(`${plan.name} من ${formatCurrency(plan.price)} إلى ${formatCurrency(value)}`);
            prices[plan.id] = value;
        }

        if (!changes.length) return showToast("لا تغييرات لحفظها.", "info");

        if (saveSettings({ ...settings, prices }, `الأسعار: ${changes.join("، ")}`)) {
            madarPlans().forEach(plan => { plan.price = prices[plan.id] ?? plan.price; });
            renderPrices();
            showToast("تم حفظ الأسعار. تُطبَّق على الاشتراكات الجديدة والتجديدات.");
        }
    }

    // ========================================
    // Payment accounts (cash has none)
    // ========================================

    function renderPayments() {
        $("paymentFields").innerHTML = MADAR_PAYMENT_METHODS.filter(method => method !== "نقداً").map((method, index) => {
            const account = settings.payments[method] ?? {};
            const logo = PAYMENT_LOGOS[method];
            return `
                <fieldset class="payment-account" data-method="${escapeHtml(method)}">
                    <legend class="sr-only">${escapeHtml(method)}</legend>
                    <div class="payment-account-head" aria-hidden="true">
                        ${logo ? `<img src="${ASSET_PREFIX}${logo}" alt="">` : ""}
                        ${escapeHtml(method)}
                    </div>
                    <label class="field" for="pay-account-${index}">
                        <span>${method === "بنك فلسطين" ? "رقم الحساب أو IBAN" : "رقم المحفظة"}</span>
                        <input class="input" type="text" id="pay-account-${index}" data-field="account" dir="ltr"
                            value="${escapeHtml(account.account ?? "")}" maxlength="40">
                    </label>
                    <label class="field" for="pay-holder-${index}">
                        <span>باسم</span>
                        <input class="input" type="text" id="pay-holder-${index}" data-field="holder"
                            value="${escapeHtml(account.holder ?? "")}" maxlength="40">
                    </label>
                </fieldset>`;
        }).join("");
    }

    function submitPayments(event) {
        event.preventDefault();
        const payments = { ...settings.payments };
        const changed = [];

        document.querySelectorAll("[data-method]").forEach(group => {
            const method = group.dataset.method;
            const next = {
                account: group.querySelector('[data-field="account"]').value.trim(),
                holder: group.querySelector('[data-field="holder"]').value.trim()
            };
            const before = payments[method] ?? {};
            if (next.account !== (before.account ?? "") || next.holder !== (before.holder ?? "")) changed.push(method);
            payments[method] = next;
        });

        if (!changed.length) return showToast("لا تغييرات لحفظها.", "info");
        if (saveSettings({ ...settings, payments }, `حسابات الدفع: ${changed.join("، ")}`)) {
            showToast("تم حفظ حسابات الدفع");
        }
    }

    // ========================================
    // Users and roles
    // ========================================

    function renderUsers() {
        const active = users.filter(user => user.active).length;
        $("usersLead").textContent = `${users.length} مستخدمين، ${active} منهم مفعّل`;

        $("usersTableBody").innerHTML = users.map(user => {
            const id = escapeHtml(user.id);
            const role = MADAR_ROLES[user.role] ?? MADAR_ROLES.cashier;
            return `
                <tr>
                    <td>
                        <div class="cell-product">
                            <span class="thumb is-initial" aria-hidden="true">${escapeHtml(user.name.trim().charAt(0))}</span>
                            <span>
                                <strong>${escapeHtml(user.name)}</strong>
                                <small dir="ltr">${escapeHtml(user.username)}</small>
                            </span>
                        </div>
                    </td>
                    <td>${role.label}</td>
                    <td>${user.active ? statusBadge("success", "مفعّل") : statusBadge("", "موقوف")}</td>
                    <td>
                        <div class="menu">
                            <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                                aria-label="خيارات ${escapeHtml(user.name)}">
                                <i data-lucide="ellipsis"></i>
                            </button>
                            <div class="menu-list" role="menu" hidden>
                                <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${id}">
                                    <i data-lucide="pencil"></i>
                                    تعديل وتغيير كلمة المرور
                                </button>
                                <button type="button" class="menu-item${user.active ? " danger" : ""}" role="menuitem" data-action="toggle" data-id="${id}">
                                    <i data-lucide="${user.active ? "user-x" : "user-check"}"></i>
                                    ${user.active ? "إيقاف الحساب" : "تفعيل الحساب"}
                                </button>
                            </div>
                        </div>
                    </td>
                </tr>`;
        }).join("");

        window.lucide?.createIcons();
    }

    function renderRoleMatrix() {
        const screens = [
            ["index", "لوحة التحكم"], ["pos", "الكاشير"], ["customers", "العملاء"], ["subscriptions", "الاشتراكات"],
            ["inventory", "المخزون"], ["purchases", "المشتريات"], ["expenses", "المصروفات"], ["invoices", "الفواتير"],
            ["reports", "التقارير"], ["settings", "الإعدادات"]
        ];
        const roles = Object.entries(MADAR_ROLES);

        $("roleMatrix").innerHTML = `
            <thead>
                <tr>
                    <th scope="col">الشاشة</th>
                    ${roles.map(([, role]) => `<th scope="col">${role.label}</th>`).join("")}
                </tr>
            </thead>
            <tbody>
                ${screens.map(([key, label]) => `
                    <tr>
                        <th scope="row">${label}</th>
                        ${roles.map(([roleKey]) => MADAR_ROLE_SCREENS[roleKey].includes(key)
                            ? '<td><span class="role-yes"><i data-lucide="check"></i><span class="sr-only">نعم</span></span></td>'
                            : '<td><span class="role-no"><i data-lucide="minus"></i><span class="sr-only">لا</span></span></td>').join("")}
                    </tr>`).join("")}
            </tbody>`;
    }

    function openUserDialog(id = null) {
        editingUserId = id;
        const user = id ? users.find(item => item.id === id) : null;

        $("userForm").reset();
        $("userModalTitle").textContent = user ? `تعديل ${user.name}` : "مستخدم جديد";
        $("userSubmit").querySelector("span").textContent = user ? "حفظ التعديلات" : "إضافة المستخدم";
        $("userPasswordLabel").textContent = user ? "كلمة مرور جديدة" : "كلمة المرور";
        $("userPasswordHint").textContent = user ? "اتركها فارغة لتبقى كما هي" : "4 أحرف على الأقل";
        $("userPassword").required = !user;

        if (user) {
            $("userName").value = user.name;
            $("userUsername").value = user.username;
            $("userRole").value = user.role;
            $("userActive").checked = user.active;
        }

        openDialog("userModal");
    }

    // At least one active admin must remain, or nobody could open the settings.
    function keepsAnAdmin(list) {
        return list.some(user => user.active && user.role === "admin");
    }

    function saveUsers(list, action) {
        if (!keepsAnAdmin(list)) {
            showToast("يجب أن يبقى مدير نظام واحد مفعّل على الأقل.", "error");
            return false;
        }
        if (!madarSaveAll([[MADAR_USERS_KEY, list]])) {
            showToast("تعذّر الحفظ. قد تكون مساحة التخزين ممتلئة.", "error");
            return false;
        }
        users = list;
        madarLogChange(action);
        renderUsers();
        renderLog();
        return true;
    }

    async function submitUser(event) {
        event.preventDefault();

        const name = $("userName").value.trim();
        const username = $("userUsername").value.trim().toLowerCase();
        const password = $("userPassword").value;
        const role = $("userRole").value;
        const active = $("userActive").checked;

        if (!name) return showToast("اكتب اسم المستخدم.", "error");
        if (!/^[a-z0-9._-]{3,20}$/.test(username)) return showToast("اسم المستخدم 3 إلى 20 حرفاً إنجليزياً أو رقماً.", "error");
        if (users.some(user => user.id !== editingUserId && user.username === username)) return showToast("اسم المستخدم مستخدم من قبل.", "error");
        if ((!editingUserId || password) && password.length < 4) return showToast("كلمة المرور 4 أحرف على الأقل.", "error");
        if (!MADAR_ROLES[role]) return showToast("اختر الصلاحية.", "error");

        const list = users.map(user => ({ ...user }));
        let action;

        if (editingUserId) {
            const user = list.find(item => item.id === editingUserId);
            const notes = [];
            if (user.role !== role) notes.push(`الصلاحية إلى ${MADAR_ROLES[role].label}`);
            if (user.active !== active) notes.push(active ? "تفعيل" : "إيقاف");
            if (password) notes.push("كلمة مرور جديدة");
            if (user.name !== name || user.username !== username) notes.push("الاسم");
            Object.assign(user, { name, username, role, active });
            if (password) user.password = await madarHashPassword(password);
            action = `تعديل المستخدم ${name}${notes.length ? `: ${notes.join("، ")}` : ""}`;
        } else {
            list.push({ id: `user-${Date.now()}`, name, username, role, active, password: await madarHashPassword(password) });
            action = `إضافة المستخدم ${name} (${MADAR_ROLES[role].label})`;
        }

        if (!saveUsers(list, action)) return;
        closeDialog("userModal");
        showToast(editingUserId ? `تم حفظ ${name}` : `تمت إضافة ${name}. يدخل بـ ${username}`);
    }

    function toggleUser(id) {
        const list = users.map(user => ({ ...user }));
        const user = list.find(item => item.id === id);
        if (!user) return;
        user.active = !user.active;
        if (saveUsers(list, `${user.active ? "تفعيل" : "إيقاف"} حساب ${user.name}`)) {
            showToast(user.active ? `تم تفعيل ${user.name}` : `تم إيقاف ${user.name}`);
        }
    }

    // ========================================
    // Change log
    // ========================================

    function renderLog() {
        const log = madarReadJSON(MADAR_SETTINGS_LOG_KEY);
        $("logLead").textContent = log.length ? `${log.length} تعديل، الأحدث أولاً` : "كل تغيير في الإعدادات، الأحدث أولاً";

        if (!log.length) {
            $("logTableBody").innerHTML = `<tr class="empty"><td colspan="3">${emptyState("لا تعديلات بعد", "كل ما تحفظه في هذه الصفحة يُسجَّل هنا مع اسم من غيّره ووقته.")}</td></tr>`;
            return;
        }

        $("logTableBody").innerHTML = log.map(entry => {
            const at = new Date(entry.at);
            const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
            return `
                <tr>
                    <td class="cell-muted"><bdi>${madarDisplayDate(madarToIso(at))} · ${time}</bdi></td>
                    <td>${escapeHtml(entry.user)}</td>
                    <td>${escapeHtml(entry.action)}</td>
                </tr>`;
        }).join("");
    }

    // ========================================
    // Backup and restore: every "madar..." key in this browser
    // ========================================

    const madarKeys = () => Object.keys(localStorage).filter(key => key.startsWith("madar"));

    function renderUsage() {
        const bytes = madarKeys().reduce((total, key) => total + (localStorage.getItem(key)?.length ?? 0) * 2, 0);
        $("storageUsage").textContent = `الحجم الحالي تقريباً ${(bytes / 1024).toFixed(0)} كيلوبايت، والمتصفح يسمح بنحو 5 ميغابايت.`;
    }

    function backup() {
        const data = Object.fromEntries(madarKeys().map(key => [key, localStorage.getItem(key)]));
        const file = { app: "madar-pos", version: 1, createdAt: new Date().toISOString(), data };
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
        link.download = `نسخة مدار تك ${madarToIso(new Date())}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        madarLogChange("تنزيل نسخة احتياطية");
        renderLog();
        showToast("تم تنزيل النسخة الاحتياطية");
    }

    async function restore(file) {
        let parsed;
        try {
            parsed = JSON.parse(await file.text());
        } catch {
            return showToast("الملف ليس نسخة احتياطية صالحة.", "error");
        }
        if (parsed?.app !== "madar-pos" || typeof parsed.data !== "object") {
            return showToast("هذا الملف ليس نسخة احتياطية من مدار تك.", "error");
        }

        const entries = Object.entries(parsed.data)
            .filter(([key, value]) => key.startsWith("madar") && typeof value === "string");
        const when = parsed.createdAt ? madarDisplayDate(madarToIso(new Date(parsed.createdAt))) : "تاريخ غير معروف";
        if (!confirm(`استعادة نسخة ${when}؟\nستُستبدل كل البيانات الحالية في هذا المتصفح.`)) return;

        const before = Object.fromEntries(madarKeys().map(key => [key, localStorage.getItem(key)]));
        try {
            madarKeys().forEach(key => localStorage.removeItem(key));
            entries.forEach(([key, value]) => localStorage.setItem(key, value));
        } catch {
            madarKeys().forEach(key => localStorage.removeItem(key));
            Object.entries(before).forEach(([key, value]) => localStorage.setItem(key, value));
            return showToast("تعذّرت الاستعادة: الملف أكبر من مساحة التخزين. بقيت بياناتك كما هي.", "error");
        }

        madarLogChange(`استعادة نسخة احتياطية من ${when}`);
        showToast("تمت الاستعادة. يُعاد تحميل الصفحة…");
        setTimeout(() => location.reload(), 900);
    }

    // ========================================
    // Events
    // ========================================

    function bindEvents() {
        tabs.forEach((tab, index) => {
            tab.addEventListener("click", () => showTab(tab.dataset.tab));
            tab.addEventListener("keydown", event => {
                // RTL: the left arrow moves to the next tab.
                const step = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
                if (event.key === "Home") showTab(tabs[0].dataset.tab, { focus: true });
                if (event.key === "End") showTab(tabs.at(-1).dataset.tab, { focus: true });
                if (step) showTab(tabs[(index + step + tabs.length) % tabs.length].dataset.tab, { focus: true });
            });
        });

        $("businessForm").addEventListener("input", renderPreview);
        $("businessForm").addEventListener("submit", submitBusiness);
        $("businessReset").addEventListener("click", fillBusiness);

        $("pricesForm").addEventListener("submit", submitPrices);
        $("paymentsForm").addEventListener("submit", submitPayments);

        $("newUserBtn").addEventListener("click", () => openUserDialog());
        $("userForm").addEventListener("submit", submitUser);
        $("usersTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            if (!button) return;
            if (button.dataset.action === "edit") openUserDialog(button.dataset.id);
            if (button.dataset.action === "toggle") toggleUser(button.dataset.id);
        });

        $("backupBtn").addEventListener("click", backup);
        $("restoreFile").addEventListener("change", event => {
            const [file] = event.target.files;
            if (file) restore(file);
            event.target.value = "";
        });
    }

    async function init() {
        $("userRole").innerHTML = Object.entries(MADAR_ROLES)
            .map(([key, role]) => `<option value="${key}">${role.label}، ${role.note}</option>`).join("");

        bindEvents();
        fillBusiness();
        renderPrices();
        renderPayments();
        renderRoleMatrix();
        renderLog();
        renderUsage();
        showTab(location.hash.slice(1));

        users = await madarLoadUsers();
        renderUsers();
        window.lucide?.createIcons();
    }

    init();

})();
