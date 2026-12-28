"use strict";

// Settings screen: business details (with a live receipt), plan prices,
// payment accounts (api/settings.php), users and roles (api/users.php), and the
// operations log (api/audit.php).
// Depends on api.js (madarApi), auth.js (MADAR_SCREENS, madarCanOpen,
// madarCurrentUser), catalog.js (madarLoadSettings,
// madarFetchSettings, madarKeepSettings) and script.js
// ($, showToast, emptyState, statusBadge, escapeHtml, formatCurrency,
// openDialog, closeDialog, madarReceipt). madarAssetUrl is in api.js.

(() => {

    let settings = madarLoadSettings();
    let methods = [];       // [{code, name, account, holder, logo}] from the server.
    let plans = [];         // [{code, name, days, price}] from the server.
    let users = [];
    let roles = [];
    let editingUserId = null;

    // ========================================
    // Tabs (the URL hash opens one: settings.html#users)
    // ========================================

    const tabs = [...document.querySelectorAll('.settings-tabs [role="tab"]')];

    let openTab = "";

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
        openTab = tab.dataset.tab;
        // Read again at each visit: it changes with every operation.
        if (openTab === "log") loadLog();
    }

    // ========================================
    // Settings on the server
    // ========================================

    async function saveOnServer(button, action, body, message) {
        if (button) button.disabled = true;
        try {
            useServerSettings(await madarApi(`settings.php?action=${action}`, { body }));
            // Only the saved form: the other may hold unsaved typing.
            ({ save_business: fillBusiness, save_payments: renderPayments, save_plans: renderPrices })[action]();
            showToast(message);
        } catch {
            // madarApi showed the message; what was typed stays.
        } finally {
            if (button) button.disabled = false;
        }
    }

    function useServerSettings(data) {
        madarKeepSettings(data);
        settings = madarLoadSettings();
        methods = data.payments;
        plans = data.plans;
    }

    async function loadServerSettings() {
        const forms = ["businessForm", "pricesForm", "paymentsForm"].map(id => $(id).querySelector('[type="submit"]'));
        try {
            useServerSettings(await madarFetchSettings());
            fillBusiness();
            renderPrices();
            renderPayments();
            forms.forEach(button => { button.disabled = false; });
        } catch {
            // Nothing is saved over values that were not read.
            forms.forEach(button => { button.disabled = true; });
        }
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
        number: "C-00024",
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

        saveOnServer(event.submitter, "save_business", business, "تم حفظ بيانات المكان. تظهر على الإيصالات من الآن.");
    }

    // ========================================
    // Plan prices
    // ========================================

    function renderPrices() {
        $("priceFields").innerHTML = plans.map(plan => `
            <div class="price-row">
                <span class="plan-mark" aria-hidden="true">${plan.days}</span>
                <label for="price-${escapeHtml(plan.code)}">
                    <strong>${escapeHtml(plan.name)}</strong>
                    <small>${madarDaysWord(plan.days)}</small>
                </label>
                <span class="price-input">
                    <input class="input" type="number" id="price-${escapeHtml(plan.code)}" data-plan="${escapeHtml(plan.code)}"
                        min="0.01" max="99999" step="0.01" inputmode="decimal" value="${plan.price}" required>
                    <span aria-hidden="true">₪</span>
                </span>
            </div>`).join("");
    }

    function submitPrices(event) {
        event.preventDefault();
        const inputs = [...document.querySelectorAll("[data-plan]")];
        const prices = Object.fromEntries(inputs.map(input => [input.dataset.plan, Number(input.value)]));

        if (Object.values(prices).some(price => !(price > 0))) return showToast("كل سعر أكبر من صفر.", "error");
        if (plans.every(plan => prices[plan.code] === plan.price)) return showToast("لا تغييرات لحفظها.", "info");

        saveOnServer(event.submitter, "save_plans", { prices }, "تم حفظ الأسعار. تُطبَّق على الاشتراكات الجديدة والتجديدات.");
    }

    // ========================================
    // Payment accounts (cash has none)
    // ========================================

    function renderPayments() {
        $("paymentFields").innerHTML = methods.filter(method => method.code !== "CASH").map((method, index) => {
            return `
                <fieldset class="payment-account" data-method="${escapeHtml(method.code)}">
                    <legend class="sr-only">${escapeHtml(method.name)}</legend>
                    <div class="payment-account-head" aria-hidden="true">
                        ${method.logo ? `<img src="${escapeHtml(madarAssetUrl(method.logo))}" alt="">` : ""}
                        ${escapeHtml(method.name)}
                    </div>
                    <label class="field" for="pay-account-${index}">
                        <span>${method.code === "BANK_OF_PALESTINE" ? "رقم الحساب أو IBAN" : "رقم المحفظة"}</span>
                        <input class="input" type="text" id="pay-account-${index}" data-field="account" dir="ltr"
                            value="${escapeHtml(method.account)}" maxlength="40">
                    </label>
                    <label class="field" for="pay-holder-${index}">
                        <span>باسم</span>
                        <input class="input" type="text" id="pay-holder-${index}" data-field="holder"
                            value="${escapeHtml(method.holder)}" maxlength="40">
                    </label>
                </fieldset>`;
        }).join("");
    }

    function submitPayments(event) {
        event.preventDefault();
        const accounts = [...document.querySelectorAll("[data-method]")].map(group => ({
            code: group.dataset.method,
            account: group.querySelector('[data-field="account"]').value.trim(),
            holder: group.querySelector('[data-field="holder"]').value.trim()
        }));
        const isChanged = accounts.some(({ code, account, holder }) => {
            const method = methods.find(item => item.code === code);
            return account !== method.account || holder !== method.holder;
        });

        if (!isChanged) return showToast("لا تغييرات لحفظها.", "info");
        saveOnServer(event.submitter, "save_payments", { accounts }, "تم حفظ حسابات الدفع. تظهر في الكاشير من الآن.");
    }

    // ========================================
    // Users and roles
    // ========================================

    async function loadUsers() {
        try {
            ({ users, roles } = await madarApi("users.php?action=list"));
        } catch {
            $("usersLead").textContent = "تعذّر تحميل المستخدمين. حدّث الصفحة للمحاولة من جديد.";
            $("newUserBtn").disabled = true;
            return;
        }
        $("newUserBtn").disabled = false;
        $("userRole").innerHTML = roles
            .map(role => `<option value="${escapeHtml(role.code)}">${escapeHtml(role.label)}</option>`).join("");
        renderUsers();
        renderRoleMatrix();
        window.lucide?.createIcons();
    }

    const roleLabel = code => roles.find(role => role.code === code)?.label ?? code;
    const isSelf = user => user.id === madarCurrentUser()?.id;

    function renderUsers() {
        const active = users.filter(user => user.active).length;
        $("usersLead").textContent = `${users.length} مستخدمين، ${active} منهم مفعّل`;

        $("usersTableBody").innerHTML = users.map(user => `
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
                    <td>${escapeHtml(roleLabel(user.role))}</td>
                    <td>
                        ${user.active ? statusBadge("success", "مفعّل") : statusBadge("", "موقوف")}
                        ${user.must_change_password ? statusBadge("warning", "كلمة مرور مؤقتة") : ""}
                    </td>
                    <td>
                        <div class="menu">
                            <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                                aria-label="خيارات ${escapeHtml(user.name)}">
                                <i data-lucide="ellipsis"></i>
                            </button>
                            <div class="menu-list" role="menu" hidden>
                                <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${user.id}">
                                    <i data-lucide="pencil"></i>
                                    ${isSelf(user) ? "تعديل الاسم" : "تعديل وكلمة مرور مؤقتة"}
                                </button>
                                ${isSelf(user) ? `
                                <a class="menu-item" role="menuitem" href="../change-password.html">
                                    <i data-lucide="key-round"></i>
                                    تغيير كلمة مروري
                                </a>` : `
                                <button type="button" class="menu-item${user.active ? " danger" : ""}" role="menuitem" data-action="toggle" data-id="${user.id}">
                                    <i data-lucide="${user.active ? "user-x" : "user-check"}"></i>
                                    ${user.active ? "إيقاف الحساب" : "تفعيل الحساب"}
                                </button>`}
                            </div>
                        </div>
                    </td>
                </tr>`).join("");

        window.lucide?.createIcons();
    }

    function renderRoleMatrix() {
        $("roleMatrix").innerHTML = `
            <thead>
                <tr>
                    <th scope="col">الشاشة</th>
                    ${roles.map(role => `<th scope="col">${escapeHtml(role.label)}</th>`).join("")}
                </tr>
            </thead>
            <tbody>
                ${Object.entries(MADAR_SCREENS).map(([key, screen]) => `
                    <tr>
                        <th scope="row">${screen.label}</th>
                        ${roles.map(role => madarCanOpen(key, role.permissions)
                            ? '<td><span class="role-yes"><i data-lucide="check"></i><span class="sr-only">نعم</span></span></td>'
                            : '<td><span class="role-no"><i data-lucide="minus"></i><span class="sr-only">لا</span></span></td>').join("")}
                    </tr>`).join("")}
            </tbody>`;
    }

    function openUserDialog(id = null) {
        editingUserId = id;
        const user = id ? users.find(item => item.id === id) : null;
        const self = Boolean(user) && isSelf(user);

        $("userForm").reset();
        $("userModalTitle").textContent = user ? `تعديل ${user.name}` : "مستخدم جديد";
        $("userModalLead").textContent = self
            ? "لا يمكنك تغيير دورك أو إيقاف حسابك."
            : "سلّم الموظف كلمة المرور المؤقتة، وسيُطلب منه تغييرها عند الدخول.";
        $("userSubmit").querySelector("span").textContent = user ? "حفظ التعديلات" : "إضافة المستخدم";
        $("userPasswordHint").textContent = user ? "اتركها فارغة لتبقى كلمة المرور كما هي" : "8 أحرف على الأقل";
        $("userPassword").required = !user;

        // The username is the employee's sign-in name: fixed once created.
        $("userUsername").disabled = Boolean(user);
        $("userUsernameHint").textContent = user ? "لا يتغير بعد الإضافة" : "3 إلى 20 حرفاً إنجليزياً أو رقماً";
        $("userPassword").disabled = self;
        $("userRole").disabled = self;
        $("userActive").disabled = self;

        if (user) {
            $("userName").value = user.name;
            $("userUsername").value = user.username;
            $("userRole").value = user.role;
            $("userActive").checked = user.active;
        }

        openDialog("userModal");
    }

    async function submitUser(event) {
        event.preventDefault();

        const id = editingUserId;
        const name = $("userName").value.trim();
        const username = $("userUsername").value.trim().toLowerCase();
        const password = $("userPassword").value;
        const role = $("userRole").value;
        const active = $("userActive").checked;

        if (!name) return showToast("اكتب اسم المستخدم.", "error");
        if (!id && !/^[a-z0-9._-]{3,20}$/.test(username)) return showToast("اسم المستخدم 3 إلى 20 حرفاً إنجليزياً أو رقماً.", "error");
        if ((!id || password) && [...password].length < 8) return showToast("كلمة المرور 8 أحرف على الأقل.", "error");

        $("userSubmit").disabled = true;
        try {
            await madarApi(`users.php?action=${id ? "update" : "create"}`, {
                body: id ? { id, name, role, active, password } : { name, username, role, active, password }
            });
        } catch {
            return;   // The toast says why; the form stays open.
        } finally {
            $("userSubmit").disabled = false;
        }

        closeDialog("userModal");
        showToast(!id ? `تمت إضافة ${name}. يدخل بـ ${username}`
            : password ? `تم حفظ ${name}. سيغيّر كلمة المرور المؤقتة عند الدخول` : `تم حفظ ${name}`);
        await loadUsers();
    }

    async function toggleUser(id) {
        const user = users.find(item => item.id === id);
        if (!user) return;
        const active = !user.active;
        try {
            await madarApi("users.php?action=set_active", { body: { id, active } });
        } catch {
            return;
        }
        showToast(active ? `تم تفعيل ${user.name}` : `تم إيقاف ${user.name}`);
        await loadUsers();
    }

    // ========================================
    // Operations log. The server describes each operation: no passwords,
    // phone numbers or account numbers reach this page.
    // ========================================

    let isReady = false;    // The session is confirmed.
    let log = [];
    let logTurn = 0;
    let hasLogChoices = false;

    async function loadLogChoices() {
        if (hasLogChoices) return;
        const { users: people, groups } = await madarApi("audit.php?action=filters", { quiet: true });
        $("logUser").append(...people.map(({ id, name }) => new Option(name, id)));
        $("logType").append(...groups.map(({ code, label, actions }) => {
            const group = document.createElement("optgroup");
            group.label = label;
            group.append(new Option(`كل ${label}`, code), ...actions.map(action => new Option(action.label, action.code)));
            return group;
        }));
        hasLogChoices = true;
    }

    async function loadLog({ more = false } = {}) {
        if (!isReady) return;
        const current = ++logTurn;
        const query = new URLSearchParams({ action: "list" });
        const chosen = { from: $("logFrom").value, to: $("logTo").value, user: $("logUser").value, type: $("logType").value };
        for (const [key, value] of Object.entries(chosen)) if (value) query.set(key, value);
        if (more) query.set("before", log.at(-1).id);

        $("moreLog").disabled = true;
        try {
            await loadLogChoices();
            const reply = await madarApi(`audit.php?${query}`, { quiet: true });
            if (current !== logTurn) return;
            log = more ? [...log, ...reply.items] : reply.items;
            $("logLead").textContent = `${formatNumber(reply.total)} عملية، الأحدث أولاً`;
            $("moreLog").hidden = !reply.more;
            renderLog(Object.values(chosen).some(Boolean)
                ? ["لا عمليات مطابقة", "غيّر الفترة أو الموظف أو نوع العملية."]
                : ["لا عمليات بعد", "تظهر هنا كل عملية مع اسم من نفّذها ووقتها."]);
        } catch (error) {
            if (current !== logTurn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                log = [];
                $("moreLog").hidden = true;
                renderLog(["تعذّر تحميل السجل", error.message]);
            }
        }
        $("moreLog").disabled = false;
    }

    function renderLog(empty) {
        $("logTableBody").innerHTML = log.length ? log.map(entry => {
            const at = new Date(entry.at);
            const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
            return `
                <tr>
                    <td class="cell-muted"><bdi>${madarDisplayDate(madarToIso(at))} · ${time}</bdi></td>
                    <td>${escapeHtml(entry.employee)}</td>
                    <td>${statusBadge(entry.tone, entry.operation)}</td>
                    <td class="log-details">${escapeHtml(entry.details)}</td>
                </tr>`;
        }).join("") : `<tr class="empty"><td colspan="4">${emptyState(...empty)}</td></tr>`;
        window.lucide?.createIcons();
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
            const id = Number(button.dataset.id);
            if (button.dataset.action === "edit") openUserDialog(id);
            if (button.dataset.action === "toggle") toggleUser(id);
        });

        $("logFilters").addEventListener("change", () => loadLog());
        $("logFilters").addEventListener("reset", () => setTimeout(loadLog));   // After the fields are emptied.
        $("logFilters").addEventListener("submit", event => event.preventDefault());
        $("moreLog").addEventListener("click", () => loadLog({ more: true }));
    }

    function init() {
        bindEvents();
        fillBusiness();
        showTab(location.hash.slice(1));

        // Once the session is confirmed, and only for who may see them.
        document.addEventListener("madar:user", () => {
            if (!madarCanOpen("settings")) return;
            isReady = true;
            loadUsers();
            loadServerSettings();
            if (openTab === "log") loadLog();
        });
        window.lucide?.createIcons();
    }

    init();

})();
