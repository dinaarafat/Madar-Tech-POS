"use strict";

// Invoices screen: the invoices the user may see (api/invoices.php), filters,
// totals, the selected invoice's receipt, and cancelling for the admin.
// Depends on api.js, auth.js, catalog.js (MADAR_INVOICE_STATUS, madarIsoDaysAgo,
// madarFetchSettings) and script.js ($, showToast, emptyState, statusBadge,
// escapeHtml, formatCurrency, paymentCell, openDialog, closeDialog,
// madarReceipt, madarInvoiceWhen, madarPrintReceipt, RING_CIRCUMFERENCE).

(() => {

    let invoices = [];
    let statusFilter = "";
    let selectedId = null;
    let counts = { all: 0, paid: 0, cancelled: 0 };
    let amount = 0;
    let hasMore = false;
    let loadError = "";
    let turn = 0;
    let cancellingId = null;

    const SEARCH_DELAY_MS = 250;
    const TYPE_LABELS = { cafe: "كافيه", subscription: "اشتراك" };

    const REVEAL_QUERY = window.matchMedia("(max-width: 1280px)");

    const invoiceWord = n => (n === 1 ? "فاتورة واحدة" : n === 2 ? "فاتورتان" : n <= 10 ? `${n} فواتير` : `${n} فاتورة`);

    // ========================================
    // Loading
    // ========================================

    // The dates of the chosen period; the week starts on Saturday.
    function dateRange() {
        const now = new Date();
        switch ($("dateFilter").value) {
            case "today": return { from: madarIsoDaysAgo(0) };
            case "week": return { from: madarIsoDaysAgo((now.getDay() + 1) % 7) };
            case "month": return { from: madarIsoDaysAgo(now.getDate() - 1) };
            case "custom": return { from: $("dateFrom").value, to: $("dateTo").value };
            default: return {};
        }
    }

    const filters = () => ({
        ...dateRange(),
        status: statusFilter,
        type: $("typeFilter").value,
        payment: $("paymentFilter").value,
        user: $("employeeFilter").value,
        q: $("invoiceSearch").value.trim()
    });

    async function loadInvoices({ more = false } = {}) {
        const current = ++turn;
        const query = new URLSearchParams({ action: "list" });
        for (const [key, value] of Object.entries(filters())) if (value) query.set(key, value);
        if (more) query.set("before", invoices.at(-1).id);

        $("moreInvoices").disabled = true;
        try {
            const data = await madarApi(`invoices.php?${query}`, { quiet: true });
            if (current !== turn) return;   // The filters changed meanwhile.
            invoices = more ? [...invoices, ...data.items] : data.items;
            counts = data.counts;
            amount = data.amount;
            hasMore = data.more;
            loadError = "";
        } catch (error) {
            if (current !== turn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                invoices = [];
                hasMore = false;
                loadError = error.message;
            }
        }
        $("moreInvoices").disabled = false;
        renderTable();
    }

    async function loadSummary() {
        try {
            const summary = await madarApi("invoices.php?action=summary", { quiet: true });
            renderTiles(summary);
            fillChoices("paymentFilter", summary.payments.map(({ code, name }) => [code, name]));
            // null: this employee only sees their own invoices.
            $("employeeFilter").hidden = !summary.employees;
            fillChoices("employeeFilter", (summary.employees ?? []).map(({ id, name }) => [id, name]));
        } catch {
            // The list shows the error.
        }
    }

    // Keeps the first option ("الكل") and the current choice.
    function fillChoices(id, choices) {
        const select = $(id);
        const chosen = select.value;
        select.length = 1;
        choices.forEach(([value, label]) => select.add(new Option(label, value)));
        select.value = chosen;
        if (select.selectedIndex < 0) select.value = "";
    }

    function reload() {
        loadSummary();
        return loadInvoices();
    }

    // ========================================
    // Status tiles
    // ========================================

    function setRing(key, share) {
        const ring = document.querySelector(`[data-invoice-ring="${key}"]`);
        if (!ring) return;
        const length = Math.max(0, Math.min(1, share || 0)) * RING_CIRCUMFERENCE;
        ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
    }

    function renderTiles({ today, week, month, cancelled, total }) {
        const average = month.count ? month.amount / month.count : 0;

        $("todayTotal").textContent = formatCurrency(today.amount);
        $("todayCaption").textContent = today.count ? `${invoiceWord(today.count)} مدفوعة` : "لا فواتير مدفوعة بعد";

        $("weekTotal").textContent = formatCurrency(week.amount);
        $("weekCaption").textContent = `${invoiceWord(week.count)} منذ السبت`;

        $("averageInvoice").textContent = formatCurrency(Math.round(average * 100) / 100);
        $("averageCaption").textContent = month.count ? `أكبر فاتورة هذا الشهر ${formatCurrency(month.largest)}` : "لا فواتير هذا الشهر";

        $("cancelledCount").textContent = cancelled.count;
        $("cancelledCaption").textContent = cancelled.count ? `بقيمة ${formatCurrency(cancelled.amount)}` : "لا فواتير ملغاة";

        setRing("today", week.amount ? today.amount / week.amount : 0);
        setRing("week", month.amount ? week.amount / month.amount : 0);
        setRing("average", month.largest ? average / month.largest : 0);
        setRing("cancelled", total ? cancelled.count / total : 0);
    }

    // ========================================
    // Table
    // ========================================

    // "قهوة ×2، Kinder"
    const itemsSummary = invoice =>
        invoice.items.map(item => (item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name)).join("، ");

    const canCancel = invoice =>
        invoice.status === "paid" && madarCan("invoices.cancel");

    function invoiceRow(invoice) {
        const status = MADAR_INVOICE_STATUS[invoice.status];
        const number = escapeHtml(invoice.number);
        const summary = escapeHtml(itemsSummary(invoice));
        const selected = invoice.id === selectedId;
        const canPrint = madarCan("invoices.reprint");

        const actions = [
            ["view", "receipt-text", "عرض الإيصال"],
            canPrint ? ["print", "printer", "إعادة الطباعة"] : null,
            canPrint ? ["pdf", "file-down", "تحميل PDF"] : null,
            canCancel(invoice) ? ["cancel", "ban", "إلغاء الفاتورة", "danger"] : null
        ].filter(Boolean);

        return `
            <tr data-id="${invoice.id}" tabindex="0" class="${selected ? "is-selected" : ""}"${selected ? ' aria-current="true"' : ""}>
                <td>
                    <div class="cell-product">
                        <span>
                            <strong><bdi>${number}</bdi></strong>
                            <small><bdi>${escapeHtml(madarInvoiceWhen(invoice))}</bdi></small>
                            <small>${TYPE_LABELS[invoice.type]}، ${escapeHtml(invoice.cashier)}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-product">
                        <span>
                            <strong>${escapeHtml(invoice.customer)}</strong>
                            <small class="cell-items" title="${summary}">${summary}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-amount">
                        ${statusBadge(status.tone, status.label)}
                        <span class="cell-num">${formatCurrency(invoice.total)}${invoice.discount
                            ? ` <small class="cell-muted">بعد خصم ${formatCurrency(invoice.discount)}</small>` : ""}</span>
                    </div>
                </td>
                <td>${paymentCell(invoice.payment)}</td>
                <td>
                    <div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات الفاتورة ${number}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            ${actions.map(([action, icon, label, tone]) => `
                                <button type="button" class="menu-item${tone ? ` ${tone}` : ""}" role="menuitem"
                                    data-action="${action}" data-id="${invoice.id}">
                                    <i data-lucide="${icon}"></i>
                                    ${label}
                                </button>`).join("")}
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderChips() {
        document.querySelectorAll("[data-invoice-count]").forEach(count => {
            count.textContent = counts[count.dataset.invoiceCount];
        });

        document.querySelectorAll("[data-invoice-filter]").forEach(chip => {
            const active = chip.dataset.invoiceFilter === statusFilter;
            chip.classList.toggle("active", active);
            chip.setAttribute("aria-pressed", String(active));
        });

        $("cancelledTile").setAttribute("aria-pressed", String(statusFilter === "cancelled"));
    }

    function renderTable() {
        const body = $("invoicesTableBody");

        // Keep a receipt on screen: the selected invoice, or the newest shown.
        if (!selectedInvoice()) selectedId = invoices[0]?.id ?? null;

        if (invoices.length) {
            body.innerHTML = invoices.map(invoiceRow).join("");
        } else {
            const isFiltered = Object.values(filters()).some(Boolean);
            const message = loadError
                ? emptyState("تعذّر تحميل الفواتير", escapeHtml(loadError))
                : isFiltered
                    ? emptyState("لا توجد فاتورة مطابقة", "جرّب رقماً أو اسماً آخر، أو غيّر الفلاتر.")
                    : emptyState("لا توجد فواتير بعد", madarCan("invoices.cafe.read")
                        ? "ستظهر هنا كل فاتورة تصدر من الكاشير أو الاشتراكات."
                        : "ستظهر هنا كل فاتورة اشتراك تصدرها.");
            body.innerHTML = `<tr class="empty"><td colspan="5">${message}</td></tr>`;
        }

        const shown = statusFilter ? counts[statusFilter] : counts.all;
        $("displayedInvoices").textContent = !invoices.length
            ? "لا توجد نتائج"
            : statusFilter === "cancelled"
                ? `${invoiceWord(shown)} ملغاة`
                : `${invoiceWord(shown)} · المحصّل ${formatCurrency(amount)}`;
        $("moreInvoices").hidden = !hasMore;

        renderChips();
        renderReceipt();
        window.lucide?.createIcons();
    }

    // ========================================
    // Receipt
    // ========================================

    const selectedInvoice = () => invoices.find(invoice => invoice.id === selectedId);

    function renderReceipt() {
        const invoice = selectedInvoice();

        const canPrint = Boolean(invoice) && madarCan("invoices.reprint");

        $("reprintBtn").disabled = !canPrint;
        $("pdfBtn").disabled = !canPrint;
        renderNotes(invoice);

        if (!invoice) {
            $("receiptLead").textContent = "اختر فاتورة من الجدول لعرض إيصالها.";
            $("receiptPreview").innerHTML = emptyState("لا يوجد إيصال لعرضه", "اختر فاتورة من الجدول، أو غيّر الفلاتر.");
            $("receiptPrint").innerHTML = "";
            return;
        }

        $("receiptLead").textContent = `${invoice.number} · ${invoice.customer}`;
        $("receiptPreview").innerHTML = madarReceipt(invoice);
        $("receiptPrint").innerHTML = madarReceipt(invoice);
    }

    // What the receipt leaves out: the reasons, and who gave them.
    function renderNotes(invoice) {
        const notes = [
            invoice?.discount ? ["سبب الخصم", `${invoice.discount_reason}، منحه ${invoice.discount_by}`] : null,
            invoice?.status === "cancelled" ? ["سبب الإلغاء", invoice.cancel_reason] : null,
            invoice?.status === "cancelled"
                ? ["ألغاها", `${invoice.cancelled_by}، ${madarInvoiceWhen({ createdAt: invoice.cancelledAt })}`] : null
        ].filter(Boolean);

        $("invoiceNotes").hidden = !notes.length;
        $("invoiceNotes").innerHTML = notes
            .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
    }

    function selectInvoice(id, { reveal = false } = {}) {
        selectedId = id;

        document.querySelectorAll("#invoicesTableBody tr[data-id]").forEach(row => {
            const active = Number(row.dataset.id) === id;
            row.classList.toggle("is-selected", active);
            if (active) row.setAttribute("aria-current", "true");
            else row.removeAttribute("aria-current");
        });

        renderReceipt();

        // Below 1280px the receipt sits under the table.
        if (reveal && REVEAL_QUERY.matches) {
            $("receiptPanel").scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    function printSelected(asPdf = false) {
        const invoice = selectedInvoice();
        if (!invoice) return;

        if (asPdf) showToast("اختر «حفظ بصيغة PDF» في نافذة الطباعة لتحميل الإيصال.", "info");
        madarPrintReceipt(`فاتورة ${invoice.number}`);
    }

    // ========================================
    // Cancelling (admin)
    // ========================================

    function openCancel(id) {
        const invoice = invoices.find(item => item.id === id);
        if (!invoice) return;

        cancellingId = id;
        $("cancelForm").reset();
        showCancelError("");
        $("cancelTitle").textContent = `إلغاء الفاتورة ${invoice.number}`;
        const effect = invoice.type === "subscription"
            ? "يصبح الاشتراك وبطاقاته لاغية."
            : "ترجع كميات أصنافها إلى المخزون.";
        $("cancelLead").textContent = `${effect} أعد ${formatCurrency(invoice.total)} إلى ${invoice.customer} (${invoice.payment}) بنفسك. لا تراجع بعد الإلغاء.`;
        openDialog("cancelModal");
    }

    function showCancelError(message) {
        $("cancelReasonField").classList.toggle("is-invalid", Boolean(message));
        $("cancelError").textContent = message;
        $("cancelError").hidden = !message;
    }

    async function submitCancel(event) {
        event.preventDefault();
        if ($("cancelSubmit").disabled) return;

        const reason = $("cancelReason").value.trim();
        if (!reason) {
            showCancelError("اكتب سبب الإلغاء.");
            $("cancelReason").focus();
            return;
        }

        $("cancelSubmit").disabled = true;
        try {
            const invoice = await madarApi("invoices.php?action=cancel", { body: { id: cancellingId, reason }, quiet: true });
            closeDialog("cancelModal");
            selectedId = invoice.id;
            showToast(`أُلغيت الفاتورة ${invoice.number}${invoice.type === "subscription"
                ? "، والاشتراك وبطاقاته لاغية" : " ورجعت الكميات إلى المخزون"}`);
            if (invoice.type === "subscription") refreshSubscriptionIndicators();
            await reload();
        } catch (error) {
            showCancelError(error.message);
        } finally {
            $("cancelSubmit").disabled = false;
        }
    }

    // ========================================
    // Events
    // ========================================

    function bindEvents() {
        $("invoicesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");

            if (!button) {
                const row = event.target.closest("tr[data-id]");
                if (row && !event.target.closest(".menu")) selectInvoice(Number(row.dataset.id), { reveal: true });
                return;
            }

            const { action } = button.dataset;
            const id = Number(button.dataset.id);

            if (action === "view") selectInvoice(id, { reveal: true });
            if (action === "print" || action === "pdf") {
                selectInvoice(id);
                printSelected(action === "pdf");
            }
            if (action === "cancel") openCancel(id);
        });

        $("invoicesTableBody").addEventListener("keydown", event => {
            const row = event.target.closest?.("tr[data-id]");
            if (!row || event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            selectInvoice(Number(row.dataset.id), { reveal: true });
        });

        document.querySelectorAll("[data-invoice-filter]").forEach(chip => {
            chip.addEventListener("click", () => {
                statusFilter = chip.dataset.invoiceFilter;
                loadInvoices();
            });
        });

        $("cancelledTile").addEventListener("click", () => {
            statusFilter = statusFilter === "cancelled" ? "" : "cancelled";
            loadInvoices();
        });

        let searchTimer = 0;
        $("invoiceSearch").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadInvoices, SEARCH_DELAY_MS);
        });
        ["paymentFilter", "typeFilter", "employeeFilter", "dateFilter", "dateFrom", "dateTo"].forEach(id => {
            $(id).addEventListener("change", () => {
                $("dateRange").hidden = $("dateFilter").value !== "custom";
                loadInvoices();
            });
        });
        $("moreInvoices").addEventListener("click", () => loadInvoices({ more: true }));

        $("reprintBtn").addEventListener("click", () => printSelected(false));
        $("pdfBtn").addEventListener("click", () => printSelected(true));

        $("cancelForm").addEventListener("submit", submitCancel);

        // Another employee may have sold meanwhile.
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && invoices.length <= 50) reload();
        });
    }

    // invoices.html?q=C-00001 opens on that invoice (the customers screen links here).
    $("invoiceSearch").value = new URLSearchParams(location.search).get("q") ?? "";
    bindEvents();
    madarUserReady.then(async () => {
        // The clerk sells subscriptions, and sees only one type of invoice.
        const isClerk = !madarCanOpen("pos") && madarCan("subscriptions.manage");
        if (isClerk) {
            $("newInvoiceBtn").href = "subscriptions.html";
            $("newInvoiceBtn").querySelector("span").textContent = "اشتراك جديد";
        }
        $("newInvoiceBtn").hidden = !madarCanOpen("pos") && !isClerk;
        $("typeFilter").hidden = !madarCan("invoices.cafe.read") || !madarCan("invoices.subscription.read");
        // The receipt carries the business details of now.
        await madarFetchSettings({ quiet: true }).catch(() => {});
        reload();
    });

})();
