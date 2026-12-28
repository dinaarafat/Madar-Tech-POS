"use strict";

// The dashboard, on api/dashboard.php. The server sends each user only the
// numbers of their own work; a part that is null stays hidden.
// Depends on Chart.js, auth.js (madarCan, madarUserReady), catalog.js (dates)
// and script.js ($, formatCurrency, formatNumber, statusBadge, emptyState,
// renderList, paymentCell, escapeHtml, showToast, RING_CIRCUMFERENCE).

(() => {

    const PERIODS = {
        today: { label: "اليوم", before: "أمس حتى هذه الساعة" },
        week: { label: "هذا الأسبوع", before: "الأسبوع الماضي حتى اليوم نفسه" },
        month: { label: "هذا الشهر", before: "الشهر الماضي حتى اليوم نفسه" }
    };
    const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

    const MOVEMENTS = {
        purchase: ["شراء", "success"], purchase_cancellation: ["إلغاء شراء", "danger"],
        sale: ["بيع", "info"], sale_cancellation: ["إلغاء بيع", "warning"],
        internal_consumption: ["استهلاك داخلي", ""], damaged: ["تالف", "danger"], stock_count: ["جرد وتسوية", "warning"]
    };

    let data = null;
    let turn = 0;
    let mainChart = null;
    let sourcesChart = null;

    const period = () => document.querySelector('#periodFilter input:checked')?.value ?? "month";
    const invoiceWord = n => (n === 1 ? "فاتورة واحدة" : n === 2 ? "فاتورتان" : n <= 10 ? `${n} فواتير` : `${n} فاتورة`);

    // The minus sign stays before the number inside Arabic text.
    const money = value => (value < 0 ? `\u200E−${formatCurrency(-value)}` : formatCurrency(value));

    // ========================================
    // Loading
    // ========================================

    // quiet: a refresh behind the scenes; a failure keeps what is shown.
    async function load({ quiet = false } = {}) {
        const current = ++turn;
        $("dashboard").setAttribute("aria-busy", "true");
        try {
            const reply = await madarApi(`dashboard.php?action=view&period=${period()}`, { quiet: true });
            if (current !== turn) return;   // Another period was chosen meanwhile.
            data = reply;
        } catch (error) {
            if (current !== turn || (quiet && data)) return;
            data = null;
            $("dashboardErrorText").textContent = error.message;
        }
        $("dashboard").removeAttribute("aria-busy");
        $("dashboard").hidden = !data;
        $("dashboardError").hidden = Boolean(data);
        if (data) render();
    }

    function render() {
        const main = data.revenue ?? data.purchases;
        const quickActions = fitQuickActions();
        const hasSources = Boolean(data.revenue?.sources);

        $("heroCard").hidden = !main;
        if (main) renderHero(main);

        $("sourcesCard").hidden = !hasSources;
        $("middleRow").hidden = !hasSources && !quickActions;

        renderStatus();

        $("invoicesCard").hidden = !data.invoices;
        $("stockCard").hidden = $("movementsCard").hidden = !data.stock;
        $("lowerRow").hidden = !data.invoices && !data.stock;
        if (data.invoices) {
            $("invoicesTitle").textContent = data.revenue.is_own ? "آخر فواتيري" : "آخر الفواتير";
            renderList("invoicesTable", data.invoices, invoiceRow,
                { title: "لا توجد فواتير بعد", text: "ستظهر هنا أول فاتورة تصدر." });
        }
        if (data.stock) {
            renderList("stockAlerts", data.stock.items, stockAlert,
                { title: "المخزون بخير", text: "كل الأصناف فوق الحد الأدنى." });
            renderList("stockMovements", data.stock.movements, movementRow,
                { title: "لا توجد حركات مخزون", text: "تظهر هنا مع أول شراء أو بيع أو جرد." });
        }

        window.lucide?.createIcons();

        // After the parts are visible: a hidden canvas has no size.
        if (main) drawMain(main);
        if (hasSources) renderSources();
    }

    // ========================================
    // The main number
    // ========================================

    const kpi = (dot, name, value, note, className = "") => `
        <div class="kpi ${className}">
            <dt><span class="dot ${dot}"></span>${name}</dt>
            <dd>${value}</dd>
            <small>${escapeHtml(note)}</small>
        </div>`;

    function renderHero(main) {
        const { revenue, purchases } = data;
        const name = purchases ? "مشتريات" : revenue.is_own ? "مبيعاتي" : "إيرادات";

        $("heroLabel").textContent = `${name} ${PERIODS[data.period].label}`;
        $("heroNumber").textContent = formatNumber(main.amount);
        renderTrend(main);

        if (purchases) {
            $("heroKpis").innerHTML =
                kpi("navy", "فواتير الشراء", formatNumber(purchases.count), "المستلمة في الفترة")
                + kpi("info", "الموردون", formatNumber(purchases.suppliers), "اشتريت منهم في الفترة")
                + kpi("danger", "الآجل في الفترة", money(purchases.due), "لم يُدفع بعد")
                + kpi("hollow", "كل المستحق للموردين", money(purchases.all_due.amount),
                    purchases.all_due.count ? invoiceWord(purchases.all_due.count) : "لا فواتير آجلة", "is-net");
        } else if (revenue.is_own) {
            $("heroKpis").innerHTML =
                kpi("navy", "عدد الفواتير", formatNumber(revenue.count), "بدون الملغاة")
                + kpi("info", "متوسط الفاتورة", money(revenue.count ? Math.round(revenue.amount / revenue.count * 100) / 100 : 0), "بعد الخصم")
                + kpi("hollow", "أكبر فاتورة", money(revenue.largest), "بعد الخصم")
                + kpi("danger", "الخصومات", money(revenue.discounts), "على فواتيري في الفترة");
        } else {
            const [subscriptions, cafe] = revenue.sources;
            $("heroKpis").innerHTML =
                kpi("cafe", "الكافيه", money(cafe.amount), invoiceWord(cafe.count))
                + kpi("subscriptions", "الاشتراكات", money(subscriptions.amount), invoiceWord(subscriptions.count))
                + (revenue.costs
                    ? kpi("", "المشتريات", money(revenue.costs.purchases), "المستلمة، ومنها الآجلة")
                        + kpi("danger", "المصروفات", money(revenue.costs.expenses), "مصاريف التشغيل")
                        + kpi("hollow", "الصافي التقديري", money(revenue.costs.net), "الإيرادات ناقص المشتريات والمصروفات", "is-net")
                    : "");
        }
    }

    function renderTrend({ amount, previous }) {
        // A purchase has a date, without an hour.
        const before = data.purchases && data.period === "today" ? "أمس" : PERIODS[data.period].before;
        if (!previous) {
            $("heroTrend").textContent = `لا شيء للمقارنة: ${before} صفر`;
            return;
        }
        const change = Math.round((amount - previous) / previous * 100);
        // Buying more is neither good nor bad.
        const tone = data.purchases ? "" : change >= 0 ? "up" : "down";
        $("heroTrend").innerHTML = `
            <span class="trend-pill ${tone}">${change > 0 ? "+" : change < 0 ? "−" : ""}${formatNumber(Math.abs(change))}%</span>
            <span>مقارنة مع ${before} (${formatCurrency(previous)})</span>`;
    }

    // ========================================
    // Charts
    // ========================================

    const hourName = hour => `${hour % 12 || 12} ${hour < 12 ? "ص" : "م"}`;

    function pointLabel(chart, at) {
        if (chart.unit === "hour") return hourName(at);
        if (chart.points.length <= 7) return WEEKDAYS[madarToDate(at).getDay()];
        return String(madarToDate(at).getDate());
    }

    const pointTitle = (chart, at) => (chart.unit === "hour"
        ? `${hourName(at)} – ${hourName((at + 1) % 24)}`
        : `${WEEKDAYS[madarToDate(at).getDay()]} ${madarDisplayDate(at)}`);

    function chartTheme() {
        return {
            text: cssVar("--muted"),
            grid: cssVar("--chart-grid"),
            surface: cssVar("--surface"),
            bar: cssVar("--chart-bar"),
            barActive: cssVar("--chart-bar-active"),
            series: [cssVar("--chart-1"), cssVar("--chart-2")]
        };
    }

    function tooltip(callbacks) {
        return {
            rtl: true,
            backgroundColor: "#03213D",
            titleColor: "#C3D1DE",
            bodyColor: "#FFFFFF",
            titleFont: { weight: "500" },
            bodyFont: { family: '"Readex Pro", sans-serif', size: 13, weight: "500" },
            padding: 10,
            cornerRadius: 10,
            displayColors: false,
            callbacks
        };
    }

    function prepareCharts() {
        Chart.defaults.font.family = '"IBM Plex Sans Arabic", sans-serif';
        Chart.defaults.font.size = 12;
        // Change the duration only: replacing the whole object breaks Chart.js animations.
        Chart.defaults.animation.duration = REDUCED_MOTION.matches ? 0 : 500;
    }

    // Today's bar is highlighted; the others recede.
    function drawMain({ chart, amount }) {
        const theme = chartTheme();
        const labels = chart.points.map(({ at }) => pointLabel(chart, at));
        const values = chart.points.map(point => point.amount);
        const colors = values.map((_, index) => (index === chart.current ? theme.barActive : theme.bar));

        $("mainChart").setAttribute("aria-label", `${$("heroLabel").textContent}: ${formatCurrency(amount)}. ${
            chart.points.filter(point => point.amount).map(point => `${pointTitle(chart, point.at)}: ${formatCurrency(point.amount)}`).join("، ") || "لا شيء بعد"}`);
        $("chartNote").textContent = data.purchases && data.period === "today" ? "المخطط لآخر 7 أيام"
            : chart.unit === "hour" ? "حسب الساعة" : "حسب اليوم";
        $("mainChart").parentElement.classList.remove("is-loading");
        if (!window.Chart) return;

        if (!mainChart) {
            mainChart = new Chart($("mainChart"), {
                type: "bar",
                data: { labels: [], datasets: [{
                    borderRadius: { topLeft: 8, topRight: 8, bottomLeft: 4, bottomRight: 4 },
                    borderSkipped: false, maxBarThickness: 44, categoryPercentage: .7
                }] },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: tooltip({
                            title: ([{ dataIndex }]) => {
                                const shown = (data.revenue ?? data.purchases).chart;
                                return pointTitle(shown, shown.points[dataIndex].at);
                            },
                            label: ({ parsed }) => formatCurrency(parsed.y)
                        })
                    },
                    scales: {
                        y: { beginAtZero: true, position: "right", border: { display: false }, grid: {}, suggestedMax: 10,
                            ticks: { maxTicksLimit: 4, callback: value => formatNumber(value) } },
                        x: { reverse: true, border: { display: false }, grid: { display: false },
                            ticks: { maxRotation: 0, autoSkipPadding: 10 } }
                    }
                }
            });
        }

        const { scales } = mainChart.options;
        scales.y.grid.color = theme.grid;
        scales.y.ticks.color = scales.x.ticks.color = theme.text;
        mainChart.data.labels = labels;
        Object.assign(mainChart.data.datasets[0], { data: values, backgroundColor: colors, hoverBackgroundColor: theme.barActive });
        mainChart.update();
    }

    function renderSources() {
        const { sources, amount: total } = data.revenue;
        const { series, surface } = chartTheme();
        const share = value => Math.round(value / total * 100);

        $("sourcesEmpty").hidden = total > 0;
        $("sourcesLayout").hidden = !total;
        if (!total) {
            $("sourcesEmpty").innerHTML = emptyState("لا إيرادات بعد", `لم تُسجَّل مبيعات ${PERIODS[data.period].label}.`);
            window.lucide?.createIcons();
            return;
        }

        $("revenueLegend").innerHTML = sources.map(({ name, amount }, index) => `
            <li>
                <span class="swatch" style="background: ${series[index]}"></span>
                <span>${escapeHtml(name)}</span>
                <span class="value">${formatCurrency(amount)}</span>
                <span class="share">${share(amount)}%</span>
            </li>`).join("");
        $("donutShare").textContent = `${share(sources[0].amount)}%`;
        $("sourcesChart").setAttribute("aria-label",
            sources.map(({ name, amount }) => `${name} ${share(amount)}%`).join("، "));
        $("sourcesChart").parentElement.classList.remove("is-loading");
        if (!window.Chart) return;

        sourcesChart ??= new Chart($("sourcesChart"), {
            type: "doughnut",
            data: { labels: [], datasets: [{ borderWidth: 2, hoverOffset: 4, borderRadius: 4 }] },
            options: {
                responsive: true, maintainAspectRatio: false, cutout: "74%",
                plugins: { legend: { display: false }, tooltip: tooltip({ label: ({ parsed }) => formatCurrency(parsed) }) }
            }
        });
        sourcesChart.data.labels = sources.map(({ name }) => name);
        Object.assign(sourcesChart.data.datasets[0], {
            data: sources.map(({ amount }) => amount), backgroundColor: series, borderColor: surface
        });
        sourcesChart.update();
    }

    // ========================================
    // Subscriptions and stock now: not by the period
    // ========================================

    function renderStatus() {
        const { subscriptions, stock } = data;
        const all = subscriptions ? subscriptions.active + subscriptions.soon + subscriptions.expired : 0;
        const tiles = {
            active: subscriptions && [subscriptions.active, all, `من أصل ${all}`],
            soon: subscriptions && [subscriptions.soon, all, "خلال 3 أيام"],
            expired: subscriptions && [subscriptions.expired, all, "لم يُجدَّد"],
            stock: stock && [stock.alerts, stock.total, stock.out ? `منها ${stock.out} نافد` : `من أصل ${stock.total} صنفاً`]
        };

        for (const [key, tile] of Object.entries(tiles)) {
            const element = document.querySelector(`[data-tile="${key}"]`);
            element.hidden = !tile;
            if (!tile) continue;
            const [value, total, note] = tile;
            element.querySelector("b").textContent = formatNumber(value);
            element.querySelector("small").textContent = note;
            const length = total ? value / total * RING_CIRCUMFERENCE : 0;
            requestAnimationFrame(() => {
                element.querySelector(".ring-value").style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
            });
        }
        $("statusRow").hidden = !Object.values(tiles).some(Boolean);
    }

    // auth.js hides the links to pages the user cannot open; here, the pages
    // they may only read. Returns whether anything is left.
    function fitQuickActions() {
        const tiles = [...document.querySelectorAll("#quickActions [data-needs]")];
        tiles.forEach(tile => { tile.hidden ||= !madarCan(tile.dataset.needs); });
        const any = tiles.some(tile => !tile.hidden);
        $("quickActions").hidden = !any;
        return any;
    }

    // ========================================
    // Lists
    // ========================================

    const invoiceRow = ({ number, customer, total, payment, status }) => `
        <tr>
            <td class="cell-num">${escapeHtml(number)}</td>
            <td class="cell-strong">${escapeHtml(customer)}</td>
            <td class="cell-num">${formatCurrency(total)}</td>
            <td>${paymentCell(payment)}</td>
            <td>${statusBadge(MADAR_INVOICE_STATUS[status]?.tone ?? "", MADAR_INVOICE_STATUS[status]?.label ?? status)}</td>
        </tr>`;

    function stockAlert({ name, quantity, minimum }) {
        const isOut = quantity === 0;
        const tone = isOut ? "danger" : "warning";
        const percent = isOut ? 4 : Math.min(100, Math.max(4, Math.round(quantity / minimum * 100)));
        return `
            <div class="attention-item">
                <span class="qty-box ${tone}">${formatNumber(quantity)}</span>
                <div>
                    <div class="attention-row">
                        <h3>${escapeHtml(name)}</h3>
                        <small>${isOut ? "نافد" : `الحد الأدنى ${formatNumber(minimum)}`}</small>
                    </div>
                    <div class="progress ${tone}" role="img" aria-label="المتبقي ${quantity} من ${minimum}">
                        <span style="width: ${percent}%"></span>
                    </div>
                </div>
            </div>`;
    }

    function movementRow({ product, type, delta, balance, date }) {
        const [label, tone] = MOVEMENTS[type] ?? [type, ""];
        return `
            <tr>
                <td class="cell-strong">${escapeHtml(product)}</td>
                <td>${statusBadge(tone, label)}</td>
                <td><span class="qty-signed ${delta > 0 ? "in" : "out"}">${delta > 0 ? "+" : delta < 0 ? "−" : ""}${formatNumber(Math.abs(delta))}</span></td>
                <td class="cell-num">${formatNumber(balance)}</td>
                <td class="cell-muted">${madarDisplayDate(date)}</td>
            </tr>`;
    }

    // ========================================
    // Start
    // ========================================

    const hour = new Date().getHours();
    $("greeting").firstChild.textContent = `${hour < 12 ? "صباح الخير" : hour < 18 ? "نهارك سعيد" : "مساء الخير"}، `;

    if (window.Chart) prepareCharts();
    $("periodFilter").addEventListener("change", () => load());
    $("retryDashboard").addEventListener("click", () => load());
    document.addEventListener("madar:theme", () => {
        if (!data) return;
        const main = data.revenue ?? data.purchases;
        if (main) drawMain(main);
        if (data.revenue?.sources) renderSources();
    });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && data) load({ quiet: true });
    });

    madarUserReady.then(() => load());

    // Redraw the canvas text once the web fonts have arrived.
    Promise.all([
        document.fonts?.load('12px "IBM Plex Sans Arabic"', "أ"),
        document.fonts?.load('13px "Readex Pro"', "1")
    ]).then(() => {
        mainChart?.update("none");
        sourcesChart?.update("none");
    }).catch(() => {});

})();
