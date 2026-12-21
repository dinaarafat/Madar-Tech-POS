"use strict";

// Reports screen: revenue, money in and out, best sellers, payment methods
// and CSV exports for a chosen period. Reads everything other screens save.
// Depends on catalog.js (madarLoadInvoices, madarLoadCustomers,
// madarLoadPurchases, madarLoadSuppliers, madarLoadExpenses, madarLoadStock,
// MADAR_CATALOG, MADAR_CATEGORY_TITLES, MADAR_EXPENSE_CATEGORIES,
// MADAR_INVOICE_STATUS, MADAR_PURCHASE_STATUS, madarPlanById, madarToIso,
// madarToDate, madarAddDays, madarDisplayDate, madarIsoInMonth) and
// script.js ($, showToast, emptyState, escapeHtml, formatCurrency).

(() => {

    const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول",
        "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

    const money = value => formatCurrency(Math.round(value * 100) / 100);
    const today = () => madarToIso(new Date());
    const sumBy = (list, key) => list.reduce((total, item) => total + (Number(item[key]) || 0), 0);

    let range = null;   // { from, to, label }
    let data = null;    // everything in the range, built by collect()

    // ========================================
    // Periods
    // ========================================

    function presetRange(period) {
        const now = new Date();

        if (period === "week") {
            // The week starts on Saturday, as on the dashboard.
            const from = madarAddDays(today(), -((now.getDay() + 1) % 7));
            return { from, to: today(), label: `هذا الأسبوع، منذ السبت ${madarDisplayDate(from)}` };
        }
        if (period === "last-month") {
            const from = madarIsoInMonth(1, 1);
            const to = madarIsoInMonth(1, 31);
            const month = madarToDate(from).getMonth();
            return { from, to, label: `${MONTHS[month]} ${from.slice(0, 4)}` };
        }
        return { from: madarIsoInMonth(0, 1), to: today(), label: `${MONTHS[now.getMonth()]} ${now.getFullYear()}` };
    }

    const inRange = (iso, r = range) => iso >= r.from && iso <= r.to;
    const days = r => Math.round((madarToDate(r.to) - madarToDate(r.from)) / 86400000) + 1;

    // The same number of days just before the range, for the comparison.
    function previousRange(r) {
        const length = days(r);
        return { from: madarAddDays(r.from, -length), to: madarAddDays(r.from, -1) };
    }

    // ========================================
    // Revenue: one record per sale, from paid invoices plus the customers'
    // records that never became an invoice here (older renewals, say).
    // ========================================

    const catalogItem = id => MADAR_CATALOG.find(item => item.id === id);

    function categoryOf(line) {
        const item = catalogItem(line.id) ?? MADAR_CATALOG.find(entry => entry.name === line.name);
        if (!item) return "أخرى";
        return MADAR_CATEGORY_TITLES[item.category] ?? "أخرى";
    }

    function allSales() {
        const invoices = madarLoadInvoices();
        const numbers = new Set(invoices.map(invoice => invoice.number));

        const sales = invoices
            .filter(invoice => invoice.status === "paid" && invoice.createdAt)
            .map(invoice => {
                const lines = invoice.items.map(item => ({
                    id: item.id,
                    name: item.name,
                    quantity: Number(item.quantity) || 0,
                    amount: (Number(item.price) || 0) * (Number(item.quantity) || 0)
                }));
                // Spread the discount over the lines so the sources add up to the total.
                const gross = sumBy(lines, "amount");
                if (gross && invoice.total !== gross) {
                    lines.forEach(line => { line.amount = line.amount * invoice.total / gross; });
                }
                return {
                    number: invoice.number,
                    date: madarToIso(new Date(invoice.createdAt)),
                    customer: invoice.customer || "عميل نقدي",
                    payment: invoice.payment,
                    total: invoice.total,
                    cashier: invoice.cashier || "مدير النظام",
                    lines
                };
            });

        for (const customer of madarLoadCustomers()) {
            for (const entry of customer.history) {
                if (!["subscription", "purchase"].includes(entry.type) || numbers.has(entry.invoice)) continue;

                const lines = entry.type === "subscription"
                    ? [{ id: entry.planId, name: madarPlanById(entry.planId)?.name ?? "اشتراك", quantity: 1, amount: entry.amount }]
                    : (entry.items ?? []).map(({ id, qty }) => ({
                        id,
                        name: catalogItem(id)?.name ?? id,
                        quantity: qty,
                        amount: (catalogItem(id)?.price ?? 0) * qty
                    }));

                sales.push({
                    number: entry.invoice || "—",
                    date: entry.date,
                    customer: customer.name,
                    payment: entry.payment || "نقداً",
                    total: entry.amount,
                    cashier: "مدير النظام",
                    lines
                });
            }
        }

        return sales;
    }

    function collect() {
        const sales = allSales();
        const previous = previousRange(range);
        const { movements } = madarLoadStock();

        return {
            sales: sales.filter(sale => inRange(sale.date)),
            previousRevenue: sumBy(sales.filter(sale => inRange(sale.date, previous)), "total"),
            invoices: madarLoadInvoices().filter(invoice => invoice.createdAt && inRange(madarToIso(new Date(invoice.createdAt)))),
            purchases: madarLoadPurchases().filter(purchase => inRange(purchase.date)),
            expenses: madarLoadExpenses().filter(expense => inRange(expense.date)),
            movements: movements.filter(movement => inRange(movement.date)),
            subscriptions: madarLoadCustomers().flatMap(customer => customer.history
                .filter(entry => entry.type === "subscription" && inRange(entry.date))
                .map(entry => ({ ...entry, customer: customer.name })))
        };
    }

    // ========================================
    // Revenue chart: a bar per day up to 10 days, otherwise per 7 days
    // ========================================

    function buckets() {
        const length = days(range);
        const list = [];

        if (length <= 10) {
            for (let i = 0; i < length; i++) {
                const iso = madarAddDays(range.from, i);
                list.push({ from: iso, to: iso, label: WEEKDAYS[madarToDate(iso).getDay()] });
            }
        } else {
            for (let start = range.from, n = 1; start <= range.to; start = madarAddDays(start, 7), n++) {
                const end = madarAddDays(start, 6) > range.to ? range.to : madarAddDays(start, 6);
                list.push({
                    from: start,
                    to: end,
                    label: `${madarToDate(start).getDate()}–${madarToDate(end).getDate()}`
                });
            }
        }

        return list.map(bucket => {
            const sales = data.sales.filter(sale => sale.date >= bucket.from && sale.date <= bucket.to);
            return { ...bucket, total: sumBy(sales, "total"), count: sales.length };
        });
    }

    function renderRevenue() {
        const total = sumBy(data.sales, "total");
        const list = buckets();
        const max = Math.max(...list.map(bucket => bucket.total), 1);
        const daily = days(range) <= 10;
        const now = today();

        $("revenueTotal").textContent = money(total);
        $("revenueLead").textContent = daily ? "حسب اليوم" : "حسب الأسبوع، من اليوم الأول في الفترة";

        const delta = $("revenueDelta");
        if (data.previousRevenue) {
            const change = Math.round((total - data.previousRevenue) / data.previousRevenue * 100);
            delta.className = `trend-pill ${change >= 0 ? "up" : "down"}`;
            delta.textContent = change === 0 ? "0%" : `${change > 0 ? "+" : "−"}${Math.abs(change)}%`;
            delta.title = `مقابل ${money(data.previousRevenue)} في ${days(range)} يوماً قبلها`;
            delta.setAttribute("aria-label", change === 0 ? "مثل الفترة السابقة بنفس الطول" : `${change > 0 ? "أعلى" : "أقل"} ${Math.abs(change)}% من الفترة السابقة بنفس الطول`);
        } else {
            delta.className = "delta";
            delta.textContent = "";
        }

        if (!total) {
            $("revenueChart").innerHTML = emptyState("لا إيرادات في هذه الفترة", "اختر فترة أخرى، أو أصدر فاتورة من الكاشير.");
            return;
        }

        // The bucket holding today, or the last one, is the highlighted bar.
        const current = list.findIndex(bucket => now >= bucket.from && now <= bucket.to);
        const highlight = current >= 0 ? current : list.length - 1;

        $("revenueChart").innerHTML = list.map((bucket, index) => {
            const when = bucket.from === bucket.to
                ? madarDisplayDate(bucket.from)
                : `${madarDisplayDate(bucket.from)} – ${madarDisplayDate(bucket.to)}`;
            const height = (bucket.total / max * 100).toFixed(1);
            return `
                <div class="bar-col${index === highlight ? " is-current" : ""}" role="listitem" tabindex="0"
                    aria-label="${when}: ${money(bucket.total)}، ${bucket.count} عملية بيع">
                    <span class="bar-value">${bucket.total ? formatCurrency(Math.round(bucket.total)) : ""}</span>
                    <span class="bar" style="height: ${height}%"></span>
                    <span class="bar-label">${bucket.label}</span>
                    <span class="bar-tip" aria-hidden="true">
                        <span>${when}</span>
                        <b>${money(bucket.total)}</b>
                        <span>${bucket.count} عملية بيع</span>
                    </span>
                </div>`;
        }).join("");
    }

    // ========================================
    // Summary, sources, best sellers, payments
    // ========================================

    function shareList(rows, total, emptyTitle) {
        if (!rows.length) return `<li>${emptyState(emptyTitle, "لا بيانات في هذه الفترة.")}</li>`;
        const largest = rows[0][1];
        return rows.map(([label, amount, icon]) => `
            <li class="spend-item">
                <span class="cat-icon" aria-hidden="true"><i data-lucide="${icon}"></i></span>
                <span class="spend-name">${escapeHtml(label)}</span>
                <span class="spend-amount">${formatCurrency(Math.round(amount))}</span>
                <span class="progress" aria-hidden="true"><span style="width: ${(amount / largest * 100).toFixed(1)}%"></span></span>
                <span class="spend-share">${Math.round(amount / total * 100)}%</span>
            </li>`).join("");
    }

    const SOURCE_ICONS = {
        "الاشتراكات": "credit-card",
        "المشروبات الساخنة": "coffee",
        "الشيبس": "popcorn",
        "الشوكولاتة والحلويات": "candy",
        "الإندومي": "soup",
        "أخرى": "package"
    };

    const PAYMENT_ICONS = { "نقداً": "banknote", "جوال باي": "smartphone", "بال باي": "smartphone", "بنك فلسطين": "landmark" };

    function renderSummary() {
        const revenue = sumBy(data.sales, "total");
        const purchases = sumBy(data.purchases, "total");
        const expenses = sumBy(data.expenses, "amount");
        const net = revenue - purchases - expenses;

        $("sumRevenue").textContent = money(revenue);
        $("sumPurchases").textContent = purchases ? `− ${money(purchases)}` : money(0);
        $("sumExpenses").textContent = expenses ? `− ${money(expenses)}` : money(0);
        $("sumNet").textContent = net < 0 ? `− ${money(-net)}` : money(net);
        $("sumNet").className = `cell-num ${net >= 0 ? "is-positive" : "is-negative"}`;

        const sources = {};
        data.sales.forEach(sale => sale.lines.forEach(line => {
            const key = categoryOf(line);
            sources[key] = (sources[key] ?? 0) + line.amount;
        }));
        const rows = Object.entries(sources).filter(([, amount]) => amount > 0)
            .sort((a, b) => b[1] - a[1]).map(([label, amount]) => [label, amount, SOURCE_ICONS[label] ?? "package"]);
        $("sourceList").innerHTML = shareList(rows, revenue, "لا إيرادات بعد");

        const payments = {};
        data.sales.forEach(sale => { payments[sale.payment] = (payments[sale.payment] ?? 0) + sale.total; });
        const paymentRows = Object.entries(payments).sort((a, b) => b[1] - a[1])
            .map(([label, amount]) => [label, amount, PAYMENT_ICONS[label] ?? "wallet"]);
        $("paymentList").innerHTML = shareList(paymentRows, revenue, "لا مدفوعات بعد");
    }

    function renderTopProducts() {
        const totals = {};
        data.sales.forEach(sale => sale.lines.forEach(line => {
            if (categoryOf(line) === "الاشتراكات") return;
            const key = line.id || line.name;
            totals[key] ??= { name: line.name, id: line.id, quantity: 0, amount: 0 };
            totals[key].quantity += line.quantity;
            totals[key].amount += line.amount;
        }));

        const rows = Object.values(totals).sort((a, b) => b.quantity - a.quantity || b.amount - a.amount).slice(0, 6);

        if (!rows.length) {
            $("topProducts").innerHTML = `<li>${emptyState("لم يُبع شيء في هذه الفترة", "تظهر هنا الأصناف الأكثر مبيعاً من فواتير الكاشير.")}</li>`;
            return;
        }

        $("topProducts").innerHTML = rows.map(row => {
            const image = catalogItem(row.id)?.image;
            const thumb = image
                ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">`
                : `<span class="thumb is-initial" aria-hidden="true">${escapeHtml(row.name.charAt(0))}</span>`;
            return `
                <li class="rank-item">
                    ${thumb}
                    <span>
                        <strong>${escapeHtml(row.name)}</strong>
                        <small>${categoryOf(row)}</small>
                    </span>
                    <span class="rank-qty">${row.quantity}<small class="cell-muted">${formatCurrency(Math.round(row.amount))}</small></span>
                </li>`;
        }).join("");
    }

    // ========================================
    // CSV exports
    // ========================================

    function csv(rows) {
        const cell = value => {
            const text = String(value ?? "");
            return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        };
        return rows.map(row => row.map(cell).join(",")).join("\r\n");
    }

    function download(name, rows) {
        // The BOM lets Excel read Arabic as UTF-8.
        const blob = new Blob(["\uFEFF" + csv(rows)], { type: "text/csv;charset=utf-8" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${name} ${range.from} إلى ${range.to}.csv`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        showToast(`تم تنزيل تقرير ${name}`);
    }

    const round = value => Math.round(value * 100) / 100;
    const supplierName = id => madarLoadSuppliers().find(supplier => supplier.id === id)?.name ?? "";
    const movementNames = { purchase: "وارد (شراء)", sale: "مباع", return: "مرتجع", damaged: "تالف", internal: "استهلاك داخلي" };

    const REPORTS = [
        {
            key: "sales", title: "المبيعات", note: "الفواتير والأصناف المباعة", icon: "receipt",
            count: () => data.invoices.length,
            rows: () => [["رقم الفاتورة", "التاريخ", "العميل", "الأصناف", "طريقة الدفع", "الحالة", "الخصم", "الإجمالي"],
                ...data.invoices.map(invoice => [invoice.number, madarToIso(new Date(invoice.createdAt)), invoice.customer || "عميل نقدي",
                    invoice.items.map(item => `${item.name} × ${item.quantity}`).join("، "), invoice.payment,
                    MADAR_INVOICE_STATUS[invoice.status]?.label, invoice.discount, invoice.total])]
        },
        {
            key: "revenue", title: "الإيرادات", note: "حسب المصدر والفترة", icon: "trending-up",
            count: () => data.sales.length,
            rows: () => {
                const sources = {};
                data.sales.forEach(sale => sale.lines.forEach(line => {
                    sources[categoryOf(line)] = (sources[categoryOf(line)] ?? 0) + line.amount;
                }));
                return [["المصدر", "المبلغ"], ...Object.entries(sources).map(([key, value]) => [key, round(value)]),
                    [], ["من", "إلى", "المبلغ", "عدد العمليات"],
                    ...buckets().map(bucket => [bucket.from, bucket.to, round(bucket.total), bucket.count])];
            }
        },
        {
            key: "subscriptions", title: "الاشتراكات", note: "الجديدة والتجديدات والملغاة", icon: "credit-card",
            count: () => data.subscriptions.length,
            rows: () => [["العميل", "الاشتراك", "النوع", "من", "إلى", "المبلغ", "طريقة الدفع", "الفاتورة", "الحالة"],
                ...data.subscriptions.map(entry => [entry.customer, madarPlanById(entry.planId)?.name, entry.renewal ? "تجديد" : "جديد",
                    entry.start, entry.end, entry.amount, entry.payment, entry.invoice, entry.cancelled ? "ملغى" : "مدفوع"])]
        },
        {
            key: "payments", title: "المدفوعات", note: "نقداً، جوال باي، بال باي، بنك فلسطين", icon: "wallet",
            count: () => data.sales.length,
            rows: () => [["طريقة الدفع", "الفاتورة", "التاريخ", "العميل", "المبلغ"],
                ...[...data.sales].sort((a, b) => a.payment.localeCompare(b.payment, "ar") || a.date.localeCompare(b.date))
                    .map(sale => [sale.payment, sale.number, sale.date, sale.customer, round(sale.total)])]
        },
        {
            key: "purchases", title: "المشتريات", note: "حسب المورد والصنف", icon: "truck",
            count: () => data.purchases.length,
            rows: () => [["فاتورة الشراء", "التاريخ", "المورد", "فاتورة المورد", "الصنف", "الكمية", "تكلفة الوحدة", "المبلغ", "الدفع"],
                ...data.purchases.flatMap(purchase => purchase.items.map(item => [purchase.number, purchase.date,
                    supplierName(purchase.supplierId), purchase.reference, item.name, item.quantity, item.cost,
                    round(item.quantity * item.cost), MADAR_PURCHASE_STATUS[purchase.status]?.label]))]
        },
        {
            key: "expenses", title: "المصروفات", note: "حسب التصنيف", icon: "wallet-cards",
            count: () => data.expenses.length,
            rows: () => [["المصروف", "التصنيف", "التاريخ", "المبلغ", "طريقة الدفع", "ثابت شهري", "ملاحظات"],
                ...data.expenses.map(expense => [expense.title, MADAR_EXPENSE_CATEGORIES[expense.category]?.label, expense.date,
                    expense.amount, expense.payment, expense.recurring ? "نعم" : "لا", expense.notes])]
        },
        {
            key: "stock", title: "حركة المخزون", note: "وارد ومباع وتالف ومرتجع", icon: "package",
            count: () => data.movements.length,
            rows: () => [["التاريخ", "الصنف", "الحركة", "الكمية", "الرصيد بعدها", "الموظف", "ملاحظات"],
                ...data.movements.map(movement => [movement.date, movement.productName, movementNames[movement.type],
                    movement.quantity, movement.balance, movement.employee, movement.notes])]
        },
        {
            key: "staff", title: "عمليات الموظفين", note: "من نفّذ كل عملية ومتى", icon: "user-round-check",
            count: () => data.invoices.length + data.movements.length,
            rows: () => [["الموظف", "التاريخ", "العملية", "التفاصيل"],
                ...[
                    ...data.invoices.map(invoice => [invoice.cashier || "مدير النظام", madarToIso(new Date(invoice.createdAt)),
                        "فاتورة بيع", `${invoice.number}، ${money(invoice.total)}`]),
                    ...data.movements.map(movement => [movement.employee, movement.date, movementNames[movement.type],
                        `${movement.productName} × ${movement.quantity}`])
                ].sort((a, b) => a[0].localeCompare(b[0], "ar") || b[1].localeCompare(a[1]))]
        }
    ];

    function renderExports() {
        $("exportLead").textContent = `ملف CSV يفتح في Excel، من ${madarDisplayDate(range.from)} إلى ${madarDisplayDate(range.to)}`;
        $("exportGrid").innerHTML = REPORTS.map(report => {
            const count = report.count();
            return `
                <button type="button" class="export-card" data-report="${report.key}">
                    <span class="cat-icon" aria-hidden="true"><i data-lucide="${report.icon}"></i></span>
                    <span>
                        <strong>${report.title}</strong>
                        <small>${report.note}</small>
                        <small class="export-count">${count ? `${count} سجل` : "لا سجلات في الفترة"}</small>
                    </span>
                </button>`;
        }).join("");
    }

    function exportAll() {
        const revenue = sumBy(data.sales, "total");
        const purchases = sumBy(data.purchases, "total");
        const expenses = sumBy(data.expenses, "amount");
        const rows = [
            ["التقرير الشامل", `${range.from} إلى ${range.to}`],
            [],
            ["البند", "القيمة"],
            ["الإيرادات", round(revenue)],
            ["المشتريات", round(purchases)],
            ["المصروفات التشغيلية", round(expenses)],
            ["الصافي التقديري", round(revenue - purchases - expenses)]
        ];
        for (const report of REPORTS.filter(item => item.key !== "staff")) {
            rows.push([], [report.title], ...report.rows());
        }
        download("التقرير الشامل", rows);
    }

    // ========================================
    // Load and events
    // ========================================

    function render() {
        data = collect();
        $("periodLabel").textContent = range.label;
        renderRevenue();
        renderSummary();
        renderTopProducts();
        renderExports();
        window.lucide?.createIcons();
    }

    function setPeriod(period) {
        const custom = period === "custom";
        $("rangeForm").hidden = !custom;

        if (custom) {
            $("rangeFrom").value ||= range.from;
            $("rangeTo").value ||= range.to;
            $("rangeFrom").max = today();
            $("rangeTo").max = today();
            $("rangeFrom").focus();
            return;
        }

        range = presetRange(period);
        render();
    }

    function bindEvents() {
        document.querySelectorAll('input[name="period"]').forEach(input => {
            input.addEventListener("change", () => setPeriod(input.value));
        });

        $("rangeForm").addEventListener("submit", event => {
            event.preventDefault();
            const from = $("rangeFrom").value;
            const to = $("rangeTo").value;

            if (!from || !to) return showToast("اختر تاريخ البداية والنهاية.", "error");
            if (from > to) return showToast("تاريخ البداية بعد تاريخ النهاية.", "error");
            if (days({ from, to }) > 366) return showToast("اختر فترة لا تزيد على سنة.", "error");

            range = { from, to, label: `من ${madarDisplayDate(from)} إلى ${madarDisplayDate(to)}` };
            render();
        });

        $("exportGrid").addEventListener("click", event => {
            const card = event.target.closest("[data-report]");
            const report = card && REPORTS.find(item => item.key === card.dataset.report);
            if (report) download(report.title, report.rows());
        });

        $("exportAllBtn").addEventListener("click", exportAll);

        window.addEventListener("storage", event => {
            if (event.key?.startsWith("madar")) render();
        });
    }

    range = presetRange("month");
    bindEvents();
    render();

})();
