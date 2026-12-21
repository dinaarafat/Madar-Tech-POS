"use strict";

// Invoices screen: the cashier's invoices and the demo set (catalog.js),
// filters, totals, and the selected invoice's thermal receipt.
// Depends on catalog.js (madarLoadInvoices, madarSetInvoiceStatus,
// madarClearDemoInvoices, MADAR_INVOICE_STATUS) and script.js ($, showToast,
// emptyState, statusBadge, escapeHtml, formatCurrency, paymentCell,
// madarReceipt, madarInvoiceWhen, madarPrintReceipt, RING_CIRCUMFERENCE).

(() => {

    let invoices = [];
    let statusFilter = "";
    let selectedNumber = null;

    const REVEAL_QUERY = window.matchMedia("(max-width: 1280px)");

    const invoiceWord = n => (n === 1 ? "فاتورة واحدة" : n === 2 ? "فاتورتان" : n <= 10 ? `${n} فواتير` : `${n} فاتورة`);

    // ========================================
    // Periods (the week starts on Saturday, as on the dashboard)
    // ========================================

    function periodStart(period) {
        const start = new Date();
        start.setHours(0, 0, 0, 0);

        if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
        if (period === "month") start.setDate(1);

        return start;
    }

    const createdTime = invoice => (invoice.createdAt ? new Date(invoice.createdAt).getTime() : NaN);

    function inPeriod(invoice, period) {
        if (period === "all") return true;
        const time = createdTime(invoice);
        return Number.isFinite(time) && time >= periodStart(period).getTime();
    }

    // Money that came in: refunded and pending invoices are left out.
    const collected = list => list.filter(invoice => invoice.status === "paid");
    const sum = list => list.reduce((total, invoice) => total + invoice.total, 0);

    // ========================================
    // Status tiles
    // ========================================

    function setRing(key, share) {
        const ring = document.querySelector(`[data-invoice-ring="${key}"]`);
        if (!ring) return;
        const length = Math.max(0, Math.min(1, share || 0)) * RING_CIRCUMFERENCE;
        ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
    }

    function renderTiles() {
        const paid = collected(invoices);
        const today = paid.filter(invoice => inPeriod(invoice, "today"));
        const week = paid.filter(invoice => inPeriod(invoice, "week"));
        const month = paid.filter(invoice => inPeriod(invoice, "month"));
        const pending = invoices.filter(invoice => invoice.status === "pending");

        const todayTotal = sum(today);
        const weekTotal = sum(week);
        const monthTotal = sum(month);
        const average = month.length ? monthTotal / month.length : 0;
        const largest = Math.max(0, ...month.map(invoice => invoice.total));

        $("todayTotal").textContent = formatCurrency(todayTotal);
        $("todayCaption").textContent = today.length ? `${invoiceWord(today.length)} مدفوعة` : "لا فواتير مدفوعة بعد";

        $("weekTotal").textContent = formatCurrency(weekTotal);
        $("weekCaption").textContent = `${invoiceWord(week.length)} منذ السبت`;

        $("averageInvoice").textContent = formatCurrency(Math.round(average * 100) / 100);
        $("averageCaption").textContent = month.length ? `أكبر فاتورة هذا الشهر ${formatCurrency(largest)}` : "لا فواتير هذا الشهر";

        $("pendingCount").textContent = pending.length;
        $("pendingCaption").textContent = pending.length ? `${formatCurrency(sum(pending))} لم تُحصَّل بعد` : "كل الفواتير محصّلة";

        setRing("today", weekTotal ? todayTotal / weekTotal : 0);
        setRing("week", monthTotal ? weekTotal / monthTotal : 0);
        setRing("average", largest ? average / largest : 0);
        setRing("pending", invoices.length ? pending.length / invoices.length : 0);

        $("clearDemoInvoicesBtn").disabled = !invoices.some(invoice => invoice.isDemo);
    }

    // ========================================
    // Table
    // ========================================

    function filtered({ ignoreStatus = false } = {}) {
        const search = $("invoiceSearch").value.trim().toLocaleLowerCase("ar");
        const payment = $("paymentFilter").value;
        const period = $("dateFilter").value;

        return invoices.filter(invoice =>
            (ignoreStatus || !statusFilter || invoice.status === statusFilter) &&
            (!payment || invoice.payment === payment) &&
            inPeriod(invoice, period) &&
            `${invoice.number} ${invoice.customer || "عميل نقدي"} ${invoice.phone || ""}`
                .toLocaleLowerCase("ar").includes(search));
    }

    // "قهوة ×2، Kinder"
    const itemsSummary = invoice =>
        invoice.items.map(item => (item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name)).join("، ");

    function invoiceRow(invoice) {
        const status = MADAR_INVOICE_STATUS[invoice.status];
        const number = escapeHtml(invoice.number);
        const summary = escapeHtml(itemsSummary(invoice));
        const selected = invoice.number === selectedNumber;

        const actions = [
            ["view", "receipt-text", "عرض الإيصال"],
            ["print", "printer", "إعادة الطباعة"],
            ["pdf", "file-down", "تحميل PDF"],
            invoice.status === "pending" ? ["paid", "circle-check", "تحديد كمدفوعة"] : null,
            invoice.status === "paid" ? ["refund", "undo-2", "تحديد كمستردة", "danger"] : null
        ].filter(Boolean);

        return `
            <tr data-number="${number}" tabindex="0" class="${selected ? "is-selected" : ""}"${selected ? ' aria-current="true"' : ""}>
                <td>
                    <div class="cell-product">
                        <span>
                            <strong><bdi>${number}</bdi></strong>
                            <small><bdi>${escapeHtml(madarInvoiceWhen(invoice))}</bdi></small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-product">
                        <span>
                            <strong>${invoice.customer ? escapeHtml(invoice.customer) : '<span class="cell-muted">عميل نقدي</span>'}</strong>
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
                                    data-action="${action}" data-number="${number}">
                                    <i data-lucide="${icon}"></i>
                                    ${label}
                                </button>`).join("")}
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderChips() {
        const scope = filtered({ ignoreStatus: true });

        document.querySelectorAll("[data-invoice-count]").forEach(count => {
            const key = count.dataset.invoiceCount;
            count.textContent = key === "all" ? scope.length : scope.filter(invoice => invoice.status === key).length;
        });

        document.querySelectorAll("[data-invoice-filter]").forEach(chip => {
            const active = chip.dataset.invoiceFilter === statusFilter;
            chip.classList.toggle("active", active);
            chip.setAttribute("aria-pressed", String(active));
        });

        $("pendingTile").setAttribute("aria-pressed", String(statusFilter === "pending"));
    }

    function renderTable() {
        const list = filtered();
        const body = $("invoicesTableBody");

        // Keep a receipt on screen: the selected invoice, or the newest shown.
        if (!list.some(invoice => invoice.number === selectedNumber)) {
            selectedNumber = list[0]?.number ?? null;
        }

        if (list.length) {
            body.innerHTML = list.map(invoiceRow).join("");
        } else {
            const message = invoices.length
                ? emptyState("لا توجد فاتورة مطابقة", "جرّب رقماً أو اسماً آخر، أو اختر «كل التواريخ» و«كل طرق الدفع».")
                : emptyState("لا توجد فواتير بعد", "ستظهر هنا كل فاتورة تصدرها من الكاشير. ابدأ بـ«فاتورة جديدة».");
            body.innerHTML = `<tr class="empty"><td colspan="5">${message}</td></tr>`;
        }

        const total = sum(list.filter(invoice => invoice.status !== "refunded"));
        $("displayedInvoices").textContent = list.length
            ? `${invoiceWord(list.length)} · المجموع ${formatCurrency(total)}`
            : "لا توجد نتائج";

        renderChips();
        renderReceipt();
        window.lucide?.createIcons();
    }

    // ========================================
    // Receipt
    // ========================================

    const selectedInvoice = () => invoices.find(invoice => invoice.number === selectedNumber);

    function renderReceipt() {
        const invoice = selectedInvoice();

        $("reprintBtn").disabled = !invoice;
        $("pdfBtn").disabled = !invoice;

        if (!invoice) {
            $("receiptLead").textContent = "اختر فاتورة من الجدول لعرض إيصالها.";
            $("receiptPreview").innerHTML = emptyState("لا يوجد إيصال لعرضه", "اختر فاتورة من الجدول، أو غيّر الفلاتر.");
            $("receiptPrint").innerHTML = "";
            return;
        }

        $("receiptLead").textContent = `${invoice.number} · ${invoice.customer || "عميل نقدي"}`;
        $("receiptPreview").innerHTML = madarReceipt(invoice);
        $("receiptPrint").innerHTML = madarReceipt(invoice);
    }

    function selectInvoice(number, { reveal = false } = {}) {
        selectedNumber = number;

        document.querySelectorAll("#invoicesTableBody tr[data-number]").forEach(row => {
            const active = row.dataset.number === number;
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
        madarPrintReceipt(`فاتورة ${invoice.number.replace("#", "")}`);
    }

    // ========================================
    // Status changes
    // ========================================

    function setStatus(number, status, message, undoStatus) {
        if (!madarSetInvoiceStatus(number, status)) {
            showToast("تعذّر حفظ التغيير. قد تكون مساحة التخزين ممتلئة.", "error");
            return;
        }

        reload();

        showToast(message, "success", undoStatus ? {
            label: "تراجع",
            onClick: () => {
                madarSetInvoiceStatus(number, undoStatus);
                reload();
            }
        } : undefined);
    }

    function refund(number) {
        const confirmed = confirm(`تحديد الفاتورة ${number} كمستردة؟\nستُستثنى من إجماليات المبيعات.`);
        if (!confirmed) return;
        setStatus(number, "refunded", `تم تحديد الفاتورة ${number} كمستردة`, "paid");
    }

    function reload() {
        invoices = madarLoadInvoices();
        renderTiles();
        renderTable();
    }

    // ========================================
    // Events
    // ========================================

    function bindEvents() {
        $("invoicesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");

            if (!button) {
                const row = event.target.closest("tr[data-number]");
                if (row && !event.target.closest(".menu")) selectInvoice(row.dataset.number, { reveal: true });
                return;
            }

            const { action, number } = button.dataset;

            if (action === "view") selectInvoice(number, { reveal: true });
            if (action === "print" || action === "pdf") {
                selectInvoice(number);
                printSelected(action === "pdf");
            }
            if (action === "paid") setStatus(number, "paid", `تم تسجيل دفع الفاتورة ${number}`, "pending");
            if (action === "refund") refund(number);
        });

        $("invoicesTableBody").addEventListener("keydown", event => {
            const row = event.target.closest?.("tr[data-number]");
            if (!row || event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            selectInvoice(row.dataset.number, { reveal: true });
        });

        document.querySelectorAll("[data-invoice-filter]").forEach(chip => {
            chip.addEventListener("click", () => {
                statusFilter = chip.dataset.invoiceFilter;
                renderTable();
            });
        });

        $("pendingTile").addEventListener("click", () => {
            statusFilter = statusFilter === "pending" ? "" : "pending";
            renderTable();
        });

        $("invoiceSearch").addEventListener("input", renderTable);
        $("paymentFilter").addEventListener("change", renderTable);
        $("dateFilter").addEventListener("change", renderTable);

        $("reprintBtn").addEventListener("click", () => printSelected(false));
        $("pdfBtn").addEventListener("click", () => printSelected(true));

        $("clearDemoInvoicesBtn").addEventListener("click", () => {
            const confirmed = confirm("مسح الفواتير التجريبية؟\nفواتير الكاشير تبقى كما هي.");
            if (!confirmed) return;

            if (!madarClearDemoInvoices()) {
                showToast("تعذّر مسح الفواتير التجريبية.", "error");
                return;
            }
            reload();
            showToast("تم مسح الفواتير التجريبية");
        });

        // The cashier in another tab issued or changed an invoice.
        window.addEventListener("storage", event => {
            if (event.key === "madarPosDemoInvoices" || event.key === "madarInvoices") reload();
        });
    }

    bindEvents();
    reload();

})();
