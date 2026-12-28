"use strict";

// Reports screen, on api/reports.php. Every report arrives in one shape
// (totals and sections with typed columns), and the screen, the Excel file and
// the printed page are made from it.
// Depends on auth.js (madarCan, madarUserReady), catalog.js (dates,
// madarFetchSettings, madarLoadSettings), excel.js and script.js ($, showToast,
// emptyState, statusBadge, escapeHtml, formatCurrency, formatNumber).

(() => {

    const REPORTS = [
        { key: "sales", permission: "reports.sales", title: "المبيعات", note: "الفواتير والأصناف والخصومات", icon: "receipt" },
        { key: "revenue", permission: "reports.revenue", title: "الإيرادات", note: "المصادر والأيام والصافي", icon: "trending-up" },
        { key: "subscriptions", permission: "reports.subscriptions", title: "الاشتراكات", note: "الجديد والتجديد حسب الخطة", icon: "credit-card" },
        { key: "payments", permission: "reports.payments", title: "المدفوعات", note: "حسب وسيلة الدفع", icon: "wallet" },
        { key: "purchases", permission: "reports.purchases", title: "المشتريات", note: "حسب المورد والصنف", icon: "truck" },
        { key: "expenses", permission: "reports.expenses", title: "المصروفات", note: "حسب التصنيف", icon: "wallet-cards" },
        { key: "stock", permission: "reports.inventory", title: "حركة المخزون", note: "رصيد كل صنف وحركاته", icon: "package" },
        { key: "staff", permission: "reports.employee_operations", title: "عمليات الموظفين", note: "من نفّذ كل عملية ومتى", icon: "user-round-check" }
    ];

    const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول",
        "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

    const STATUS_TONES = {
        "مدفوعة": "success", "فعّال": "success", "محسوب": "success",
        "آجلة": "warning", "ينتهي قريباً": "warning",
        "ملغاة": "danger", "ملغى": "danger", "لاغٍ": "danger"
    };
    const isVoid = status => STATUS_TONES[status] === "danger";

    const SCREEN_ROWS = 200;    // The rest with "عرض الكل", and always on paper and in Excel.
    const MAX_DAYS = 366;

    let reports = [];           // Those the user may open.
    let chosen = null;          // One of them.
    let range = null;           // {from, to, label}
    let data = null;            // The report on screen.
    let turn = 0;

    const today = () => madarToIso(new Date());
    const daysIn = ({ from, to }) => madarDaysBetween(from, to) + 1;
    const periodText = ({ from, to }) => (from === to
        ? madarDisplayDate(from)
        : `من ${madarDisplayDate(from)} إلى ${madarDisplayDate(to)}`);

    // The minus sign stays before the number inside Arabic text.
    const signed = (value, format) => (value < 0 ? `\u200E−${format(-value)}` : format(value));

    // ========================================
    // Period
    // ========================================

    function presetRange(period) {
        const now = new Date();
        const name = date => `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
        switch (period) {
            case "today":
                return { from: today(), to: today(), label: `اليوم، ${WEEKDAYS[now.getDay()]} ${madarDisplayDate(today())}` };
            case "week": {
                // From Saturday, as on the dashboard.
                const from = madarAddDays(today(), -((now.getDay() + 1) % 7));
                return { from, to: today(), label: `هذا الأسبوع، منذ السبت ${madarDisplayDate(from)}` };
            }
            case "last-month": {
                const from = madarIsoInMonth(1, 1);
                return { from, to: madarIsoInMonth(1, 31), label: name(madarToDate(from)) };
            }
            default:
                return { from: madarIsoInMonth(0, 1), to: today(), label: name(now) };
        }
    }

    function choosePeriod(period) {
        const isCustom = period === "custom";
        $("rangeForm").hidden = !isCustom;
        if (isCustom) {
            $("rangeFrom").value = range.from;
            $("rangeTo").value = range.to;
            $("rangeFrom").max = $("rangeTo").max = today();
            $("rangeFrom").focus();
            return;
        }
        range = presetRange(period);
        load();
    }

    function submitRange(event) {
        event.preventDefault();
        const from = $("rangeFrom").value;
        const to = $("rangeTo").value;
        if (!from || !to) return showToast("اختر تاريخ البداية والنهاية.", "error");
        if (from > to) return showToast("تاريخ البداية بعد تاريخ النهاية.", "error");
        if (daysIn({ from, to }) > MAX_DAYS) return showToast("اختر فترة لا تزيد على سنة.", "error");
        range = { from, to, label: periodText({ from, to }) };
        load();
    }

    // ========================================
    // Loading
    // ========================================

    const fetchReport = (key, action = "view") =>
        madarApi(`reports.php?${new URLSearchParams({ action, report: key, from: range.from, to: range.to })}`, { quiet: true });

    async function load() {
        const current = ++turn;
        $("report").setAttribute("aria-busy", "true");
        $("periodLabel").textContent = range.label;
        $("reportTitle").textContent = `تقرير ${chosen.title}`;
        $("printPeriod").textContent = periodText(range);
        $("reportActions").hidden = true;

        let error = null;
        let reply = null;
        try {
            reply = await fetchReport(chosen.key);
        } catch (failure) {
            error = failure;
        }
        if (current !== turn) return;   // Another report or period was chosen meanwhile.

        $("report").removeAttribute("aria-busy");
        data = reply;
        if (error) renderError(error);
        else render();
    }

    function renderError(error) {
        $("reportNote").textContent = "";
        $("reportTotals").innerHTML = "";
        $("reportChart").hidden = true;
        $("reportSections").innerHTML = `
            <section class="card">
                ${emptyState("تعذّر تحميل التقرير", error.message)}
                <p class="report-retry"><button type="button" class="btn btn-secondary" data-retry>إعادة المحاولة</button></p>
            </section>`;
        window.lucide?.createIcons();
    }

    // ========================================
    // On screen
    // ========================================

    function renderPicker() {
        $("reportPicker").innerHTML = reports.map(({ key, title, note, icon }) => `
            <button type="button" class="export-card" data-report="${key}">
                <span class="cat-icon" aria-hidden="true"><i data-lucide="${icon}"></i></span>
                <span>
                    <strong>${title}</strong>
                    <small>${note}</small>
                </span>
            </button>`).join("");
        window.lucide?.createIcons();
    }

    function choose(key) {
        chosen = reports.find(report => report.key === key) ?? reports[0];
        document.querySelectorAll("[data-report]").forEach(card => {
            card.setAttribute("aria-pressed", String(card.dataset.report === chosen.key));
        });
        history.replaceState(null, "", `#${chosen.key}`);
        load();
    }

    function display(value, type) {
        if (value === null || value === "") return '<span class="cell-muted">—</span>';
        switch (type) {
            case "money": return signed(value, formatCurrency);
            case "number": return signed(value, formatNumber);
            case "percent": return `${formatNumber(value)}%`;
            case "date": return `<bdi>${madarDisplayDate(value)}</bdi>`;
            case "time": return `<bdi>${madarDisplayDate(value.slice(0, 10))} · ${value.slice(11)}</bdi>`;
            case "status": return statusBadge(STATUS_TONES[value] ?? "", value);
            default: return escapeHtml(value);
        }
    }

    const CELL_CLASSES = { money: "cell-num", number: "cell-num", percent: "cell-num", date: "cell-date", time: "cell-date" };

    const rowHtml = (row, columns, statusAt) => `
        <tr${statusAt >= 0 && isVoid(row[statusAt]) ? ' class="is-void"' : ""}>
            ${row.map((value, index) => `<td class="${CELL_CLASSES[columns[index].type] ?? "cell-text"}">${display(value, columns[index].type)}</td>`).join("")}
        </tr>`;

    // limit: how many rows to write; the button under the table shows the rest.
    function tableHtml({ columns, rows }, limit) {
        const statusAt = columns.findIndex(({ type }) => type === "status");
        return `
            <table class="table report-table">
                <thead>
                    <tr>${columns.map(({ title, type }) => `<th scope="col"${CELL_CLASSES[type] === "cell-num" ? ' class="cell-num"' : ""}>${escapeHtml(title)}</th>`).join("")}</tr>
                </thead>
                <tbody>${rows.slice(0, limit).map(row => rowHtml(row, columns, statusAt)).join("")}</tbody>
            </table>`;
    }

    function sectionHtml(section, index) {
        const { title, note, rows } = section;
        const isLong = rows.length > SCREEN_ROWS;
        return `
            <section class="card report-section">
                <div class="card-head">
                    <div>
                        <h3>${escapeHtml(title)}${rows.length ? ` <span class="report-count">${formatNumber(rows.length)}</span>` : ""}</h3>
                        ${note ? `<p>${escapeHtml(note)}</p>` : ""}
                    </div>
                </div>
                ${rows.length
                    ? `<div class="table-wrapper" data-section="${index}">${tableHtml(section, SCREEN_ROWS)}</div>
                       ${isLong ? `<button type="button" class="btn btn-secondary load-more" data-all="${index}">عرض الكل (${formatNumber(rows.length)})</button>` : ""}`
                    : '<p class="report-empty">لا شيء في هذه الفترة.</p>'}
            </section>`;
    }

    function showAllRows(index) {
        document.querySelector(`[data-section="${index}"]`).innerHTML = tableHtml(data.sections[index]);
        document.querySelector(`[data-all="${index}"]`)?.remove();
    }

    function render() {
        $("reportNote").textContent = periodText(range);
        $("reportActions").hidden = !madarCan("reports.export");
        $("excelAllBtn").hidden = reports.length < 2;

        $("reportTotals").innerHTML = data.totals.map(({ label, value, type, note }, index) => `
            <div class="kpi${index === 0 ? " is-first" : ""}">
                <dt>${escapeHtml(label)}</dt>
                <dd>${display(value, type)}</dd>
                <small>${escapeHtml(index === 0 && data.previous !== undefined ? comparison(value, data.previous) : note)}</small>
            </div>`).join("");

        renderChart();
        $("reportSections").innerHTML = data.sections.map(sectionHtml).join("");
        window.lucide?.createIcons();
    }

    // With the same number of days just before.
    function comparison(value, previous) {
        const before = daysIn(range) === 1 ? "اليوم الذي قبله" : `${madarDaysWord(daysIn(range))} قبلها`;
        if (!previous) return `لا إيرادات في ${before}`;
        const change = Math.round((value - previous) / previous * 100);
        const same = `${formatCurrency(previous)} في ${before}`;
        return change === 0 ? `مثل ${same}` : `${change > 0 ? "أعلى" : "أقل"} ${formatNumber(Math.abs(change))}% من ${same}`;
    }

    // ----- Revenue over the period: by day, by seven days or by month -----

    function buckets() {
        const length = daysIn(range);
        const step = length <= 10 ? "day" : length <= 92 ? "week" : "month";
        const list = [];

        for (let from = range.from; from <= range.to;) {
            const start = madarToDate(from);
            let to = from;
            if (step === "week") to = madarAddDays(from, 6);
            if (step === "month") to = madarToIso(new Date(start.getFullYear(), start.getMonth() + 1, 0));
            if (to > range.to) to = range.to;
            const label = step === "day" ? WEEKDAYS[start.getDay()]
                : step === "month" ? MONTHS[start.getMonth()]
                    : `${start.getDate()}/${start.getMonth() + 1}`;
            list.push({ from, to, label, amount: 0 });
            from = madarAddDays(to, 1);
        }
        data.chart.forEach(({ date, amount }) => {
            const bucket = list.find(({ from, to }) => date >= from && date <= to);
            if (bucket) bucket.amount += amount;
        });
        return list;
    }

    function renderChart() {
        const chart = $("reportChart");
        const list = data.chart ? buckets() : [];
        const max = Math.max(...list.map(({ amount }) => amount), 0);
        // One bar, or none, says nothing the total does not.
        chart.hidden = list.length < 2 || !max;
        if (chart.hidden) return;

        const current = list.findIndex(({ from, to }) => today() >= from && today() <= to);
        chart.innerHTML = list.map(({ from, to, label, amount }, index) => {
            const when = from === to ? madarDisplayDate(from) : `${madarDisplayDate(from)} – ${madarDisplayDate(to)}`;
            return `
                <div class="bar-col${index === current ? " is-current" : ""}" role="listitem" tabindex="0"
                    aria-label="${when}: ${formatCurrency(Math.round(amount * 100) / 100)}">
                    <span class="bar-value">${amount ? formatNumber(Math.round(amount)) : ""}</span>
                    <span class="bar" style="height: ${(amount / max * 100).toFixed(1)}%"></span>
                    <span class="bar-label">${label}</span>
                    <span class="bar-tip" aria-hidden="true">
                        <span>${when}</span>
                        <b>${formatCurrency(Math.round(amount * 100) / 100)}</b>
                    </span>
                </div>`;
        }).join("");
    }

    // ========================================
    // Excel: numbers and dates stay numbers and dates, to sort and to sum
    // ========================================

    const FORMATS = { money: "#,##0.00", number: "#,##0.###", percent: "0.0%", date: "dd/mm/yyyy", time: "dd/mm/yyyy hh:mm" };
    const WIDTHS = { money: 14, number: 12, percent: 10, date: 13, time: 18, status: 14 };

    // Excel counts the days from 30/12/1899.
    function excelDate(text) {
        const [year, month, day, hour = 0, minute = 0] = text.split(/[- :]/).map(Number);
        return (Date.UTC(year, month - 1, day, hour, minute) - Date.UTC(1899, 11, 30)) / 86400000;
    }

    function excelCell(value, type) {
        if (value === null || value === "") return null;
        const number = type === "date" || type === "time" ? excelDate(value) : type === "percent" ? value / 100 : value;
        // A whole number would show as "29." with the format of a fraction.
        const format = type === "number" && Number.isInteger(value) ? "#,##0" : FORMATS[type];
        return format ? { t: "n", v: number, z: format } : { t: "s", v: String(value) };
    }

    const totalsRows = report => [
        [`تقرير ${titleOf(report.report)}`],
        [periodText(report)],
        [],
        ...report.totals.map(({ label, value, type, note }) => [label, excelCell(value, type), note])
    ];

    const sectionRows = ({ columns, rows }) => [
        columns.map(({ title }) => title),
        ...rows.map(row => row.map((value, index) => excelCell(value, columns[index].type)))
    ];

    const titleOf = key => REPORTS.find(report => report.key === key).title;

    // As wide as the longest text, within reason.
    function widthsOf(sections) {
        const widths = [];
        for (const { columns, rows } of sections) {
            columns.forEach(({ title, type }, index) => {
                const longest = WIDTHS[type]
                    ?? rows.reduce((longest, row) => Math.max(longest, String(row[index] ?? "").length), 0) + 2;
                widths[index] = Math.max(widths[index] ?? 10, title.length + 3, Math.min(longest, 50));
            });
        }
        return widths;
    }

    // One report: the summary, then a sheet for each section.
    function reportSheets(XLSX, report) {
        return [
            ["الملخص", madarExcelSheet(XLSX, totalsRows(report), [30, 16, 44])],
            ...report.sections.map(section => [
                section.title.slice(0, 31), madarExcelSheet(XLSX, sectionRows(section), widthsOf([section]))
            ])
        ];
    }

    // All of them: a sheet for each report, its sections one under the other.
    function stackedSheet(XLSX, report) {
        const rows = totalsRows(report);
        for (const section of report.sections) rows.push([], [section.title], ...sectionRows(section));
        const widths = widthsOf(report.sections);
        widths[0] = Math.max(widths[0], 26);
        return [titleOf(report.report), madarExcelSheet(XLSX, rows, widths)];
    }

    const fileName = title => `${title} ${range.from}${range.to === range.from ? "" : ` إلى ${range.to}`}`;

    // Disables the button while its work runs, and says why it failed.
    async function whileWorking(button, work) {
        button.disabled = true;
        try {
            await work();
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            button.disabled = false;
        }
    }

    async function exportOne() {
        const title = `تقرير ${chosen.title}`;
        const name = fileName(title);
        const [XLSX, report] = await Promise.all([madarExcelLibrary(), fetchReport(chosen.key, "export")]);
        if (!XLSX) return;
        madarSaveWorkbook(XLSX, reportSheets(XLSX, report), `${name}.xlsx`);
        showToast(`تم تنزيل ${title}`);
    }

    async function exportAll() {
        const name = fileName("التقارير");
        const [XLSX, ...all] = await Promise.all([madarExcelLibrary(), ...reports.map(({ key }) => fetchReport(key, "export"))]);
        if (!XLSX) return;
        madarSaveWorkbook(XLSX, all.map(report => stackedSheet(XLSX, report)), `${name}.xlsx`);
        showToast("تم تنزيل كل التقارير في ملف واحد");
    }

    // ========================================
    // Print, or "حفظ كـ PDF" in the same dialog: light colours, every row,
    // and a file name that says what it is. Also for Ctrl+P.
    // ========================================

    let beforePrint = null;     // What to put back.

    window.addEventListener("beforeprint", () => {
        if (!data || beforePrint) return;
        beforePrint = { title: document.title, theme: document.documentElement.dataset.theme };
        document.title = fileName(`تقرير ${chosen.title}`);
        document.documentElement.dataset.theme = "light";
        $("printBusiness").textContent = madarLoadSettings().business.name;
        data.sections.forEach((section, index) => {
            if (section.rows.length > SCREEN_ROWS) showAllRows(index);
        });
    });

    window.addEventListener("afterprint", () => {
        if (!beforePrint) return;
        document.title = beforePrint.title;
        if (beforePrint.theme) document.documentElement.dataset.theme = beforePrint.theme;
        else delete document.documentElement.dataset.theme;
        beforePrint = null;
    });

    // ========================================
    // Start
    // ========================================

    function bindEvents() {
        $("periodPicker").addEventListener("change", event => choosePeriod(event.target.value));
        $("rangeForm").addEventListener("submit", submitRange);
        $("reportPicker").addEventListener("click", event => {
            const card = event.target.closest("[data-report]");
            if (card && card.dataset.report !== chosen.key) choose(card.dataset.report);
        });
        $("reportSections").addEventListener("click", event => {
            const all = event.target.closest("[data-all]");
            if (all) showAllRows(Number(all.dataset.all));
            if (event.target.closest("[data-retry]")) load();
        });
        $("excelBtn").addEventListener("click", event => whileWorking(event.currentTarget, exportOne));
        $("excelAllBtn").addEventListener("click", event => whileWorking(event.currentTarget, exportAll));
        $("printBtn").addEventListener("click", () => window.print());
    }

    madarUserReady.then(() => {
        reports = REPORTS.filter(({ permission }) => madarCan(permission));
        // The browser may bring back the period chosen before a reload.
        const period = document.querySelector('input[name="period"]:checked')?.value ?? "month";
        range = presetRange(period);
        if (period === "custom") document.querySelector('input[name="period"][value="month"]').checked = true;

        bindEvents();
        renderPicker();
        choose(location.hash.slice(1));
        madarFetchSettings({ quiet: true }).catch(() => {});    // The name on the printed page.
    });

})();
