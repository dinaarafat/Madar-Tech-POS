"use strict";

// Customers screen: the customers on the server (api/customers.php), add and
// edit, and the selected customer's file with their subscriptions, cards and
// invoices. A customer is never deleted, because their invoices stay. Renewing
// opens the form of the subscriptions screen.
// Depends on api.js, auth.js, catalog.js (madarDisplayDate, madarMonthYear,
// madarIsoDaysAgo, MADAR_INVOICE_STATUS) and script.js ($, showToast,
// emptyState, statusBadge, escapeHtml, formatCurrency, paymentCell,
// openDialog, closeDialog, madarInvoiceWhen, RING_CIRCUMFERENCE) and cards.js.

(() => {

    const HISTORY_SHOWN = 6;
    const HISTORY_STEP = 20;
    const SEARCH_DELAY_MS = 250;

    const STATUS = MADAR_SUBSCRIPTION_STATUS;
    const cardDialog = madarCardDialog({ onPrinted: () => loadFile() });

    let customers = [];
    let matched = 0;
    let counts = null;
    let hasMore = false;
    let loadError = "";
    let listTurn = 0;

    let statusFilter = "";
    let selectedId = Number(new URLSearchParams(location.search).get("customer")) || null;
    let file = null;            // The selected customer with invoices and subscriptions.
    let fileError = "";
    let fileTurn = 0;
    let historyShown = HISTORY_SHOWN;
    let editingId = null;

    const customerWord = n => (n === 1 ? "عميل واحد" : n === 2 ? "عميلان" : n <= 10 ? `${n} عملاء` : `${n} عميل`);

    // 0590000001 -> 059 000 0001
    const displayPhone = phone => phone.replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3");

    // A circle with the name's first letter.
    const avatar = customer =>
        `<span class="thumb is-initial" aria-hidden="true">${escapeHtml(customer.name.trim().charAt(0))}</span>`;

    const emptyRow = (columns, title, text) =>
        `<tr class="empty"><td colspan="${columns}">${emptyState(title, text)}</td></tr>`;

    const refreshIcons = () => window.lucide?.createIcons();

    // ========================================
    // Loading
    // ========================================

    async function loadCustomers({ more = false } = {}) {
        const turn = ++listTurn;
        const query = new URLSearchParams({
            action: "list",
            q: $("customerSearch").value.trim(),
            status: statusFilter || ($("customerFilter").value === "none" ? "none" : ""),
            group: $("customerFilter").value === "none" ? "" : $("customerFilter").value
        });
        if (more) query.set("before", customers.at(-1).id);

        $("moreCustomers").disabled = true;
        try {
            const data = await madarApi(`customers.php?${query}`, { quiet: true });
            if (turn !== listTurn) return;   // The filters changed meanwhile.
            customers = more ? [...customers, ...data.items] : data.items;
            ({ matched, counts, more: hasMore } = data);
            loadError = "";
        } catch (error) {
            if (turn !== listTurn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                customers = [];
                hasMore = false;
                loadError = error.message;
            }
        }
        $("moreCustomers").disabled = false;

        renderStatistics();
        renderCustomers();
        if (!selectedId && customers.length) selectCustomer(customers[0].id);
    }

    async function loadFile() {
        const turn = ++fileTurn;
        const id = selectedId;
        let loaded = null;

        fileError = "";
        if (id) {
            try {
                loaded = await madarApi(`customers.php?action=get&id=${id}`, { quiet: true });
            } catch (error) {
                if (turn === fileTurn) fileError = error.message;
            }
        }
        if (turn !== fileTurn) return;
        if (loaded?.id !== file?.id) historyShown = HISTORY_SHOWN;
        file = loaded && { ...loaded, historyInvoices: loaded.invoices };
        renderFile();
    }

    // ========================================
    // Tiles, chips and table
    // ========================================

    function renderStatistics() {
        if (!counts) return;

        $("totalCustomers").textContent = counts.total;
        $("newCustomers").textContent = counts.new;
        $("activeCustomers").textContent = counts.active;
        $("soonCustomers").textContent = counts.soon;

        document.querySelectorAll("[data-status-count]").forEach(count => {
            const key = count.dataset.statusCount;
            count.textContent = counts[key === "all" ? "total" : key];
        });
        document.querySelectorAll("[data-customer-ring]").forEach(ring => {
            const share = counts.total ? counts[ring.dataset.customerRing] / counts.total : 0;
            ring.style.strokeDasharray = `${(share * RING_CIRCUMFERENCE).toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
        });
    }

    function customerRow(customer) {
        const status = STATUS[customer.status];
        const name = escapeHtml(customer.name);

        return `
            <tr data-id="${customer.id}" tabindex="0" class="${customer.id === selectedId ? "is-selected" : ""}">
                <td>
                    <div class="cell-product">
                        ${avatar(customer)}
                        <span>
                            <strong>${name}</strong>
                            <small>مسجّل ${madarDisplayDate(customer.joined)}</small>
                        </span>
                    </div>
                </td>
                <td class="cell-num"><span dir="ltr">${escapeHtml(displayPhone(customer.phone))}</span></td>
                <td>
                    <div class="cell-plan">
                        ${statusBadge(status.tone, status.label)}
                        ${customer.ends ? `<small>حتى ${madarDisplayDate(customer.ends)}</small>` : ""}
                    </div>
                </td>
                <td class="cell-num">${formatCurrency(customer.paid)}</td>
                <td>
                    <div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات ${name}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            <button type="button" class="menu-item" role="menuitem" data-action="view" data-id="${customer.id}">
                                <i data-lucide="id-card"></i> عرض الملف
                            </button>
                            ${madarCan("customers.manage") ? `
                            <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${customer.id}">
                                <i data-lucide="pencil"></i> تعديل
                            </button>` : ""}
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderCustomers() {
        const total = counts?.total ?? 0;

        $("displayedCustomers").textContent = matched === total
            ? customerWord(total)
            : `${matched} من ${customerWord(total)}`;
        $("moreCustomers").hidden = !hasMore;

        if (customers.length) $("customersTableBody").innerHTML = customers.map(customerRow).join("");
        else if (loadError) $("customersTableBody").innerHTML = emptyRow(5, "تعذّر تحميل العملاء", escapeHtml(loadError));
        else if (!total) $("customersTableBody").innerHTML = emptyRow(5, "لا يوجد عملاء بعد", "أضف أول عميل من زر «عميل جديد»، أو من الكاشير عند البيع.");
        else $("customersTableBody").innerHTML = emptyRow(5, "لا يوجد عملاء مطابقون", "غيّر كلمة البحث أو الحالة أو التصفية.");

        syncFilters();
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

    // ========================================
    // Selected customer: profile, history and invoices
    // ========================================

    function selectCustomer(id, { reveal = false } = {}) {
        selectedId = id;
        document.querySelectorAll("#customersTableBody tr[data-id]").forEach(row => {
            row.classList.toggle("is-selected", Number(row.dataset.id) === id);
        });
        loadFile();

        // Below 1280px the profile sits under the table.
        if (reveal && window.matchMedia("(max-width: 1280px)").matches) {
            $("customerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    function renderFile() {
        renderProfile();
        renderHistory();
        renderSubscriptions();
        renderInvoices();
        refreshIcons();
    }

    function renderProfile() {
        if (!file) {
            $("customerPanelTitle").innerHTML = `
                <div>
                    <h2>ملف العميل</h2>
                    <p>اختر عميلاً من القائمة لترى ملفه.</p>
                </div>`;
            $("customerPanelBody").innerHTML = fileError
                ? emptyState("تعذّر فتح الملف", escapeHtml(fileError))
                : emptyState("لم تختر عميلاً", "اضغط على أي صف في قائمة العملاء.");
            return;
        }

        const status = STATUS[file.status];
        const contact = [displayPhone(file.phone), file.email].filter(Boolean)
            .map(text => `<span dir="ltr">${escapeHtml(text)}</span>`)
            .concat(file.member_no ? `عضوية ${String(file.member_no).padStart(4, "0")}` : [])
            .join("، ");

        $("customerPanelTitle").innerHTML = `
            ${avatar(file)}
            <div>
                <h2>${escapeHtml(file.name)}</h2>
                <p>${contact}</p>
            </div>`;

        $("customerPanelBody").innerHTML = `
            <div class="profile-body">
                <div class="cell-plan">
                    ${statusBadge(status.tone, status.label)}
                    ${file.ends ? `<small>حتى ${madarDisplayDate(file.ends)}</small>` : ""}
                </div>

                <dl class="kpi-grid is-three">
                    <div class="kpi">
                        <dt>المدفوع</dt>
                        <dd>${formatCurrency(file.paid)}</dd>
                    </div>
                    <div class="kpi">
                        <dt>الفواتير</dt>
                        <dd>${file.invoice_count}</dd>
                    </div>
                    <div class="kpi is-net">
                        <dt>عميل منذ</dt>
                        <dd>${madarMonthYear(file.joined)}</dd>
                    </div>
                </dl>

                <div class="profile-actions">
                    ${subscriptionActions()}
                    ${madarCan("customers.manage") ? `
                    <button type="button" class="btn btn-secondary" data-action="edit" data-id="${file.id}">
                        <i data-lucide="pencil"></i>
                        تعديل البيانات
                    </button>` : ""}
                </div>
            </div>`;
    }

    // The valid subscriptions without a renewal: the nearest to end first.
    const currentSubscriptions = () => file.subscriptions
        .filter(entry => entry.status !== "voided" && !entry.is_renewed)
        .sort((a, b) => (a.status === "expired") - (b.status === "expired") ||
            (a.status === "expired" ? b.ends.localeCompare(a.ends) : a.ends.localeCompare(b.ends)));

    // Renew the subscription and print its cards, or sell the first one.
    function subscriptionActions() {
        const [current] = currentSubscriptions();
        const canSell = madarCan("subscriptions.manage");

        return [
            canSell ? `
                <a class="btn btn-primary" href="subscriptions.html?${current ? `renew=${current.id}` : `customer=${file.id}`}">
                    <i data-lucide="${current ? "refresh-cw" : "plus"}"></i>
                    ${current ? "تجديد الاشتراك" : "اشتراك جديد"}
                </a>` : "",
            current ? `
                <button type="button" class="btn btn-secondary" data-action="cards" data-id="${current.id}">
                    <i data-lucide="id-card"></i>
                    إصدار البطاقة
                </button>` : ""
        ].join("");
    }

    const itemsSummary = invoice =>
        invoice.items.map(item => (item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name)).join("، ");

    function historyItem({ tone, title, detail, period = "", end = "" }) {
        return `
            <li class="timeline-item">
                <span class="timeline-dot ${tone}" aria-hidden="true"></span>
                <div class="timeline-body">
                    <strong>${escapeHtml(title)}</strong>
                    <small>${escapeHtml(detail).replace(/[CS]-\d+/, '<bdi class="no-wrap">$&</bdi>')}</small>
                    ${period ? `<small>${escapeHtml(period)}</small>` : ""}
                </div>
                <div class="timeline-end">${end}</div>
            </li>`;
    }

    // Purchases and subscriptions by the time of their invoice, newest first.
    function historyEntries() {
        const entries = [
            // A subscription's invoice is in its own entry.
            ...file.historyInvoices.filter(invoice => invoice.type === "cafe" || !file.subscriptions.length).map(invoice => ({
                at: invoice.createdAt,
                tone: invoice.status === "cancelled" ? "danger" : "info",
                title: itemsSummary(invoice),
                detail: `${madarInvoiceWhen(invoice)}، فاتورة ${invoice.number}${invoice.status === "cancelled" ? "، ملغاة" : ""}`,
                end: `<span class="qty-signed">${formatCurrency(invoice.total)}</span>`
            })),
            ...file.subscriptions.map(entry => ({
                at: entry.createdAt,
                tone: entry.status === "voided" ? "danger" : "success",
                title: `${entry.is_renewal ? "تجديد " : ""}${entry.plan}${entry.status === "voided" ? "، لاغٍ" : ""}`,
                detail: `${madarInvoiceWhen(entry)}، فاتورة ${entry.invoice}`,
                period: `من ${madarDisplayDate(entry.starts)} حتى ${madarDisplayDate(entry.ends)}`,
                end: `<span class="qty-signed">${formatCurrency(entry.total)}</span>`
            }))
        ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

        // While older invoices are not loaded, what is older than the last loaded one waits for them.
        const oldest = file.more_invoices ? Date.parse(file.historyInvoices.at(-1).createdAt) : -Infinity;
        return entries.filter(entry => Date.parse(entry.at) >= oldest);
    }

    // The newest entries, and with "more" the older ones, down to the registration.
    function renderHistory() {
        if (!file) {
            $("historyLead").textContent = "المشتريات والاشتراكات، الأحدث أولاً";
            $("customerHistory").innerHTML = emptyState("لا يوجد سجل", "اختر عميلاً لترى مشترياته.");
            $("moreHistory").hidden = true;
            return;
        }

        const entries = historyEntries();
        const hasOlder = entries.length > historyShown || file.more_invoices;
        const shown = entries.slice(0, historyShown);
        if (!hasOlder) {
            shown.push({ tone: "warning", title: "تسجيل العميل", detail: madarDisplayDate(file.joined) });
        }

        $("historyLead").textContent = `${file.name}، الأحدث أولاً`;
        $("customerHistory").innerHTML =
            `<ol class="timeline" aria-label="سجل ${escapeHtml(file.name)}">${shown.map(historyItem).join("")}</ol>`;
        $("moreHistory").hidden = !hasOlder;
    }

    async function showMoreHistory() {
        const current = file;
        const wanted = historyShown + HISTORY_STEP;

        $("moreHistory").disabled = true;
        try {
            while (current.more_invoices && historyEntries().length < wanted) {
                const before = current.historyInvoices.at(-1).id;
                const older = await madarApi(`customers.php?action=invoices&id=${current.id}&before=${before}`, { quiet: true });
                if (file !== current) return;   // Another customer was chosen meanwhile.
                current.historyInvoices = [...current.historyInvoices, ...older.invoices];
                current.more_invoices = older.more_invoices;
            }
            historyShown = wanted;
            renderHistory();
        } catch (error) {
            if (file === current) showToast(error.message, "error");
        } finally {
            $("moreHistory").disabled = false;
        }
    }

    function subscriptionRow(entry) {
        const { label, tone } = STATUS[entry.status];
        const canRenew = entry.status !== "voided" && !entry.is_renewed && madarCan("subscriptions.manage");
        const numbers = entry.cards.map(card =>
            `<small><bdi>${escapeHtml(card.number)}</bdi>${card.holder ? ` ${escapeHtml(card.holder)}` : ""}</small>`).join("");

        return `
            <tr>
                <td>
                    <div class="cell-plan">
                        <span class="cell-strong">${escapeHtml(entry.plan)}</span>
                        <small>${entry.is_renewal ? "تجديد، " : ""}فاتورة <bdi>${escapeHtml(entry.invoice)}</bdi></small>
                    </div>
                </td>
                <td>
                    <div class="cell-plan">
                        <span class="cell-num">${madarDisplayDate(entry.starts)}</span>
                        <small>حتى ${madarDisplayDate(entry.ends)}</small>
                    </div>
                </td>
                <td>
                    <div class="cell-plan">
                        ${statusBadge(tone, label)}
                        <small>${entry.is_renewed ? "جُدِّد" : escapeHtml(madarSubscriptionLeft(entry).text)}</small>
                    </div>
                </td>
                <td><div class="cell-plan">${numbers}</div></td>
                <td class="cell-num">${formatCurrency(entry.total)}</td>
                <td>
                    <div class="row-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-action="cards" data-id="${entry.id}">البطاقات</button>
                        ${canRenew ? `<a class="btn btn-secondary btn-sm" href="subscriptions.html?renew=${entry.id}">تجديد</a>` : ""}
                    </div>
                </td>
            </tr>`;
    }

    // Only for who follows the subscriptions; the server sends them to no one else.
    function renderSubscriptions() {
        const entries = file?.subscriptions ?? [];

        $("fileSubscriptions").hidden = !madarCan("subscriptions.read");
        $("fileSubscriptionsLead").textContent = file ? file.name : "اختر عميلاً لترى اشتراكاته";
        $("customerSubscriptionsBody").innerHTML = entries.length
            ? entries.map(subscriptionRow).join("")
            : emptyRow(6, "لا توجد اشتراكات", file ? "يظهر هنا كل اشتراك يُباع لهذا العميل." : "اضغط على أي صف في قائمة العملاء.");
    }

    function renderInvoices() {
        const invoices = file?.invoices ?? [];

        $("fileInvoicesLead").textContent = !file
            ? "اختر عميلاً لترى فواتيره"
            : invoices.length === 100 ? `${file.name}، آخر 100 فاتورة` : file.name;

        $("customerInvoicesBody").innerHTML = invoices.length
            ? invoices.map(invoice => {
                const status = MADAR_INVOICE_STATUS[invoice.status];
                const summary = escapeHtml(itemsSummary(invoice));
                return `
                <tr>
                    <td class="cell-num"><a class="cell-link" href="invoices.html?q=${encodeURIComponent(invoice.number)}"><bdi>${escapeHtml(invoice.number)}</bdi></a></td>
                    <td><bdi>${escapeHtml(madarInvoiceWhen(invoice))}</bdi></td>
                    <td><span class="cell-items" title="${summary}">${summary}</span></td>
                    <td class="cell-num">${formatCurrency(invoice.total)}</td>
                    <td>${paymentCell(invoice.payment)}</td>
                    <td>${statusBadge(status.tone, status.label)}</td>
                </tr>`;
            }).join("")
            : emptyRow(6, "لا توجد فواتير", file ? "تظهر هنا كل فاتورة تصدر باسم هذا العميل." : "اضغط على أي صف في قائمة العملاء.");
    }

    // ========================================
    // Add / edit customer
    // ========================================

    // The server's error code -> the field it is about.
    const FIELDS = {
        name: ["nameField", "nameError", "customerName"],
        phone: ["phoneField", "phoneError", "customerPhone"],
        phone_taken: ["phoneField", "phoneError", "customerPhone"],
        email: ["emailField", "emailError", "customerEmail"],
        joined: ["joinedField", "joinedError", "customerJoined"]
    };

    function setFieldError([fieldId, errorId], message) {
        $(fieldId).classList.toggle("is-invalid", Boolean(message));
        $(errorId).textContent = message;
        $(errorId).hidden = !message;
    }

    function openCustomerDialog(id = null) {
        const customer = id ? [file, ...customers].find(item => item?.id === id) : null;
        editingId = customer?.id ?? null;

        $("customerForm").reset();
        Object.values(FIELDS).forEach(field => setFieldError(field, ""));

        $("customerModalTitle").textContent = customer ? "تعديل بيانات العميل" : "عميل جديد";
        $("customerModalLead").textContent = customer
            ? "الاسم ووسائل التواصل وتاريخ التسجيل."
            : "يظهر في الكاشير وفي قائمة العملاء فور حفظه.";
        $("customerSubmitText").textContent = customer ? "حفظ التعديلات" : "إضافة العميل";

        $("customerName").value = customer?.name ?? "";
        $("customerPhone").value = customer?.phone ?? "";
        $("customerEmail").value = customer?.email ?? "";
        $("customerJoined").value = customer?.joined ?? madarIsoDaysAgo(0);
        $("customerJoined").max = madarIsoDaysAgo(0);

        openDialog("customerModal");
    }

    async function submitCustomer(event) {
        event.preventDefault();
        const button = $("customerSubmit");
        if (button.disabled) return;

        Object.values(FIELDS).forEach(field => setFieldError(field, ""));
        const isNew = !editingId;
        const body = {
            name: $("customerName").value,
            phone: $("customerPhone").value,
            email: $("customerEmail").value,
            joined: $("customerJoined").value
        };

        button.disabled = true;
        try {
            const saved = await madarApi(`customers.php?action=${isNew ? "create" : "update"}`, {
                body: isNew ? body : { id: editingId, ...body },
                quiet: true
            });
            closeDialog("customerModal");
            showToast(isNew ? `تمت إضافة ${saved.name}.` : `تم حفظ بيانات ${saved.name}.`);
            selectedId = saved.id;
            await Promise.all([loadCustomers(), loadFile()]);
        } catch (error) {
            const field = FIELDS[error.code];
            if (field) {
                setFieldError(field, error.message);
                $(field[2]).focus();
            } else {
                showToast(error.message, "error");
            }
        } finally {
            button.disabled = false;
        }
    }

    // ========================================
    // Events
    // ========================================

    function onAction(event) {
        const button = event.target.closest("[data-action]");
        if (!button) return false;
        const id = Number(button.dataset.id);
        if (button.dataset.action === "view") selectCustomer(id, { reveal: true });
        if (button.dataset.action === "edit") openCustomerDialog(id);
        if (button.dataset.action === "cards") cardDialog.open(file.subscriptions.find(entry => entry.id === id));
        return true;
    }

    function bindEvents() {
        document.querySelectorAll("[data-status-filter]").forEach(chip => {
            chip.addEventListener("click", () => {
                statusFilter = chip.dataset.statusFilter;
                loadCustomers();
            });
        });

        document.querySelectorAll("[data-customer-tile]").forEach(tile => {
            tile.addEventListener("click", () => {
                const key = tile.dataset.customerTile;
                $("customerFilter").value = key === "new" ? "new" : "";
                statusFilter = key === "active" || key === "soon" ? key : "";
                loadCustomers();
            });
        });

        let searchTimer = 0;
        $("customerSearch").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadCustomers, SEARCH_DELAY_MS);
        });
        $("customerFilter").addEventListener("change", () => {
            // "بدون اشتراك" is a status too: not together with a chip.
            if ($("customerFilter").value === "none") statusFilter = "";
            loadCustomers();
        });
        $("moreCustomers").addEventListener("click", () => loadCustomers({ more: true }));
        $("moreHistory").addEventListener("click", showMoreHistory);

        $("customersTableBody").addEventListener("click", event => {
            if (onAction(event)) return;
            // A click anywhere else on a row selects it (the menu toggle aside).
            const row = event.target.closest("tr[data-id]");
            if (row && !event.target.closest(".menu")) selectCustomer(Number(row.dataset.id), { reveal: true });
        });
        $("customersTableBody").addEventListener("keydown", event => {
            if (!event.target.matches("tr[data-id]") || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            selectCustomer(Number(event.target.dataset.id), { reveal: true });
        });
        $("customerPanelBody").addEventListener("click", onAction);
        $("customerSubscriptionsBody").addEventListener("click", onAction);

        $("newCustomerBtn").addEventListener("click", () => openCustomerDialog());
        $("customerForm").addEventListener("submit", submitCustomer);
        // An error clears as its field is corrected.
        Object.values(FIELDS).forEach(field => {
            $(field[2]).addEventListener("input", () => setFieldError(field, ""));
        });
        $("customerModal").addEventListener("dialog:close", () => { editingId = null; });
    }

    bindEvents();
    renderFile();
    madarUserReady.then(() => {
        $("newCustomerBtn").hidden = !madarCan("customers.create");
        loadCustomers();
        if (selectedId) loadFile();
    });

})();
