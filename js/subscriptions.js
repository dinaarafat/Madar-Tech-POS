"use strict";

// Subscriptions screen: selling and renewing with one form, the list, the
// plans, and the cards. Everything is on the server (api/subscriptions.php):
// the prices, dates and totals here are only shown, and checked there again.
// Addresses: ?renew=<subscription>, ?customer=<id> (a new one for them) and
// ?subscription=<id> (its cards) open a dialog at once.
// Depends on api.js, auth.js, catalog.js (dates, madarFetchSettings),
// script.js, sale.js (customer, payment, discount, sending) and cards.js.

(() => {

    const SEARCH_DELAY_MS = 250;
    const EXPIRING_SHOWN = 5;
    const FRESH_MS = 60 * 1000;
    const MAX_CARDS = 50;

    // ========================================
    // The list
    // ========================================

    let subscriptions = [];
    let counts = { all: 0, active: 0, soon: 0, expired: 0 };
    let hasMore = false;
    let loadError = "";
    let turn = 0;
    let loadedAt = 0;
    let statusFilter = "";

    const refreshIcons = () => window.lucide?.createIcons();

    // 0590000001 -> 059 000 0001
    const displayPhone = phone => phone.replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3");

    const cardsWord = n => (n === 1 ? "بطاقة واحدة" : n === 2 ? "بطاقتان" : n <= 10 ? `${n} بطاقات` : `${n} بطاقة`);

    const emptyRow = (title, text) => `<tr class="empty"><td colspan="6">${emptyState(title, text)}</td></tr>`;

    async function loadList({ more = false } = {}) {
        const current = ++turn;
        const query = new URLSearchParams({
            action: "list",
            q: $("subSearch").value.trim(),
            status: statusFilter,
            plan: $("planFilter").value,
            offset: more ? subscriptions.length : 0
        });

        $("moreSubs").disabled = true;
        try {
            const data = await madarApi(`subscriptions.php?${query}`, { quiet: true });
            if (current !== turn) return;   // The filters changed meanwhile.
            subscriptions = more ? [...subscriptions, ...data.items] : data.items;
            counts = data.counts;
            hasMore = data.more;
            loadError = "";
            loadedAt = Date.now();
        } catch (error) {
            if (current !== turn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                subscriptions = [];
                hasMore = false;
                loadError = error.message;
            }
        }
        $("moreSubs").disabled = false;
        renderTable();
    }

    function subscriptionRow(subscription) {
        const { id, customer, status } = subscription;
        const { label, tone } = MADAR_SUBSCRIPTION_STATUS[status];
        const left = madarSubscriptionLeft(subscription);
        const name = escapeHtml(customer);

        return `
            <tr data-id="${id}">
                <td>
                    <div class="cell-product">
                        <span class="thumb is-initial" aria-hidden="true">${escapeHtml(customer.trim().charAt(0))}</span>
                        <span>
                            <strong>${name}</strong>
                            <small dir="ltr">${escapeHtml(displayPhone(subscription.phone))}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-plan">
                        <span class="cell-strong">${escapeHtml(madarPlanShort(subscription.plan))}</span>
                        <small>${cardsWord(subscription.card_count)}</small>
                    </div>
                </td>
                <td>
                    <div class="cell-plan">
                        <span class="cell-num">${madarDisplayDate(subscription.starts)}</span>
                        <small>حتى ${madarDisplayDate(subscription.ends)}</small>
                    </div>
                </td>
                <td>
                    <div class="cell-left">
                        ${statusBadge(tone, label)}
                        <div class="progress ${status === "active" ? "" : tone}" aria-hidden="true">
                            <span style="width: ${Math.round(left.share * 100)}%"></span>
                        </div>
                        <small>${left.text}</small>
                    </div>
                </td>
                <td class="cell-num">
                    <div class="cell-plan">
                        <span>${formatCurrency(subscription.total)}</span>
                        <small><bdi>${escapeHtml(subscription.invoice)}</bdi></small>
                    </div>
                </td>
                <td>
                    <div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات اشتراك ${name}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            ${madarCan("subscriptions.manage") ? `
                            <button type="button" class="menu-item" role="menuitem" data-action="renew" data-id="${id}">
                                <i data-lucide="refresh-cw"></i> تجديد
                            </button>` : ""}
                            <button type="button" class="menu-item" role="menuitem" data-action="cards" data-id="${id}">
                                <i data-lucide="id-card"></i> عرض البطاقات وطباعتها
                            </button>
                            ${madarCanOpen("customers") ? `
                            <a class="menu-item" role="menuitem" href="customers.html?customer=${subscription.customer_id}">
                                <i data-lucide="user"></i> فتح ملف العميل
                            </a>` : ""}
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderTable() {
        const isFiltered = statusFilter || $("planFilter").value || $("subSearch").value.trim();
        const shown = statusFilter ? counts[statusFilter] : counts.all;

        $("displayedSubs").textContent = `${shown} اشتراك، الأقرب انتهاءً أولاً`;
        $("moreSubs").hidden = !hasMore;

        $("subsTableBody").innerHTML = subscriptions.length
            ? subscriptions.map(subscriptionRow).join("")
            : loadError
                ? emptyRow("تعذّر تحميل الاشتراكات", loadError)
                : isFiltered
                    ? emptyRow("لا توجد اشتراكات مطابقة", "غيّر كلمة البحث أو الحالة أو نوع الاشتراك.")
                    : emptyRow("لا توجد اشتراكات بعد", "أضف أول اشتراك من زر «اشتراك جديد».");

        document.querySelectorAll("[data-sub-count]").forEach(count => {
            count.textContent = counts[count.dataset.subCount];
        });
        // Chips and status tiles show the same filter.
        document.querySelectorAll("[data-sub-filter]").forEach(chip => {
            const active = chip.dataset.subFilter === statusFilter;
            chip.classList.toggle("active", active);
            chip.setAttribute("aria-pressed", String(active));
        });
        document.querySelectorAll("[data-sub-tile]").forEach(tile => {
            tile.setAttribute("aria-pressed", String(tile.dataset.subTile === statusFilter));
        });
        refreshIcons();
    }

    function setStatusFilter(value) {
        statusFilter = value;
        loadList();
    }

    // ========================================
    // Tiles, plans, and the subscriptions ending soon
    // ========================================

    async function loadSummary() {
        try {
            const [summary, alerts] = await Promise.all([
                madarApi("subscriptions.php?action=summary", { quiet: true }),
                madarApi("subscriptions.php?action=alerts", { quiet: true })
            ]);
            renderTiles(summary);
            renderPlans(summary.plans);
            renderExpiring(alerts);
        } catch {
            // The list shows the error.
        }
    }

    function setRing(key, share) {
        const length = Math.max(0, Math.min(1, share || 0)) * RING_CIRCUMFERENCE;
        document.querySelector(`[data-sub-ring="${key}"]`).style.strokeDasharray =
            `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
    }

    function renderTiles({ counts: all, revenue }) {
        const total = all.active + all.soon + all.expired;
        const { this_month: thisMonth, last_month: lastMonth } = revenue;

        $("activeSubs").textContent = all.active;
        $("soonSubs").textContent = all.soon;
        $("expiredSubs").textContent = all.expired;
        $("monthRevenue").textContent = formatCurrency(thisMonth);
        $("monthRevenueLabel").textContent = revenue.is_own ? "اشتراكات بعتها هذا الشهر" : "إيراد الاشتراكات هذا الشهر";
        $("lastMonthRevenue").textContent = `الشهر الماضي ${formatCurrency(lastMonth)}`;

        ["active", "soon", "expired"].forEach(key => setRing(key, total ? all[key] / total : 0));
        // This month against the larger of the two months.
        setRing("revenue", thisMonth / Math.max(thisMonth, lastMonth));
    }

    function renderPlans(list) {
        const all = list.reduce((sum, plan) => sum + plan.members, 0);

        $("planCards").innerHTML = list.map(plan => {
            const share = all ? Math.round(plan.members / all * 100) : 0;
            return `
            <div class="plan-card">
                <span class="plan-mark" aria-hidden="true">${plan.days}</span>
                <div>
                    <h3>${escapeHtml(plan.name)}</h3>
                    <small>${madarDaysWord(plan.days)}</small>
                </div>
                <span class="plan-price">${formatCurrency(plan.price)}</span>
                <div class="plan-share">
                    <div class="attention-row">
                        <small>${plan.members === 0 ? "لا مشتركين الآن" : plan.members === 1 ? "مشترك واحد الآن" : `المشتركون الآن: ${plan.members}`}</small>
                        <small>${share}%</small>
                    </div>
                    <div class="progress" aria-hidden="true"><span style="width: ${share}%"></span></div>
                </div>
            </div>`;
        }).join("");
    }

    function renderExpiring(alerts) {
        const canRenew = madarCan("subscriptions.manage");

        $("expiringList").innerHTML = alerts.length
            ? alerts.slice(0, EXPIRING_SHOWN).map(subscription => `
                <div class="attention-item has-action">
                    <span class="qty-box warning" aria-hidden="true">${madarSubscriptionLeft(subscription).days}</span>
                    <div>
                        <div class="attention-row"><h3>${escapeHtml(subscription.customer)}</h3></div>
                        <small class="attention-note">${escapeHtml(madarPlanShort(subscription.plan))}، ${madarSubscriptionLeft(subscription).text}</small>
                    </div>
                    ${canRenew ? `
                    <button type="button" class="btn btn-secondary btn-sm" data-action="renew" data-id="${subscription.id}"
                        aria-label="تجديد اشتراك ${escapeHtml(subscription.customer)}">
                        <i data-lucide="refresh-cw"></i>
                        تجديد
                    </button>` : ""}
                </div>`).join("") + (alerts.length > EXPIRING_SHOWN
                ? `<button type="button" class="btn btn-ghost btn-sm" data-action="all-soon">عرض الكل (${alerts.length})</button>`
                : "")
            : emptyState("لا اشتراكات تنتهي قريباً", "كل الاشتراكات الجارية متبقٍ لها أكثر من 3 أيام.");
        refreshIcons();
    }

    function reload() {
        loadSummary();
        refreshSubscriptionIndicators();
        return loadList();
    }

    // ========================================
    // The form: a new subscription, or the renewal of one
    // ========================================

    let plans = [];             // [{code, name, days, price}]
    let paymentMethods = [];    // [{code, name, account, holder, logo}]
    let renewing = null;        // The subscription being renewed, with its cards.
    let cardRows = [];          // The fields of each card; more than shown after the number goes down.
    let previousTurn = 0;

    const cardDialog = madarCardDialog();
    const picker = madarCustomerPicker($("saleCustomer"), {
        onChange: () => {
            loadPrevious();
            updateForm();
        }
    });

    // The internet sign-ins stay out of the browser's storage: a sale found
    // after closing the page is only looked up, not sent again.
    const sender = madarSaleSender({
        api: "subscriptions.php",
        storageName: "subsPendingSale",
        toStore: sale => ({
            ...sale,
            isPartial: true,
            body: { key: sale.body.key },
            cards: sale.cards.map(() => ({})),
            renewal: sale.renewal && { ...sale.renewal, cards: [] }
        }),
        onState: updateForm,
        onDone: finishSale,
        onFailed: saleFailed,
        onUnlocked: sale => showFormError(sale.isPartial
            ? "لم تُسجَّل الفاتورة. اكتب بيانات الإنترنت من جديد ثم أكّد."
            : "لم تُسجَّل الفاتورة. يمكنك تعديلها.")
    });

    const chosen = name => document.querySelector(`#subscriptionForm input[name="${name}"]:checked`)?.value ?? null;
    const chosenPlan = () => plans.find(plan => plan.code === chosen("subPlan"));

    function cardCount() {
        const count = Number($("subQuantity").value);
        return Number.isInteger(count) && count >= 1 && count <= MAX_CARDS ? count : 0;
    }

    const shownRows = () => cardRows.slice(0, cardCount());

    // The first day: today, or the day after the renewed one ends.
    function startDate() {
        const today = madarIsoDaysAgo(0);
        return renewing && renewing.ends >= today ? madarAddDays(renewing.ends, 1) : today;
    }

    // ----- One group of fields for each card -----

    function makeCardRow({ username = "", password = "", holder = "" } = {}) {
        const number = cardRows.length + 1;
        const row = document.createElement("fieldset");
        row.className = "net-card";
        row.innerHTML = `
            <legend>البطاقة ${number}</legend>
            <label class="field"><span>اسم مستخدم الإنترنت</span>
                <input class="input" type="text" data-card="username" dir="ltr" maxlength="100" autocomplete="off"
                    autocapitalize="none" spellcheck="false" aria-describedby="netError${number}">
            </label>
            <label class="field"><span>كلمة مرور الإنترنت</span>
                <input class="input" type="text" data-card="password" dir="ltr" maxlength="100" autocomplete="off"
                    autocapitalize="none" spellcheck="false" aria-describedby="netError${number}">
            </label>
            <label class="field"><span>اسم صاحب البطاقة <small class="field-optional">اختياري</small></span>
                <input class="input" type="text" data-card="holder" maxlength="100" autocomplete="off" placeholder="اسم العميل إن تُرك فارغاً">
            </label>
            <p class="field-error" id="netError${number}" hidden></p>`;
        const values = { username, password, holder };
        row.querySelectorAll("[data-card]").forEach(input => { input.value = values[input.dataset.card]; });
        cardRows.push(row);
    }

    const readRow = row => Object.fromEntries([...row.querySelectorAll("[data-card]")]
        .map(input => [input.dataset.card, input.value.trim()]));

    // What was typed stays when the number goes down and up again.
    function syncCardRows() {
        const count = cardCount();
        if (!count) return;     // Being typed.
        while (cardRows.length < count) makeCardRow();
        cardRows.forEach((row, index) => {
            if (index >= count) row.remove();
            else if (!row.isConnected) $("subCards").append(row);
        });
    }

    function setRowError(row, message) {
        const error = row.querySelector(".field-error");
        error.textContent = message;
        error.hidden = !message;
        row.classList.toggle("is-invalid", Boolean(message));
    }

    // Both sign-in fields for every card, and no name twice.
    function checkCards() {
        const seen = new Map();
        let firstWrong = null;

        shownRows().forEach((row, index) => {
            const { username, password } = readRow(row);
            const twin = seen.get(username.toLowerCase());
            const message = !username || !password
                ? "اكتب اسم المستخدم وكلمة المرور."
                : twin ? `اسم المستخدم مكرر في البطاقة ${twin}.` : "";
            if (username) seen.set(username.toLowerCase(), index + 1);
            setRowError(row, message);
            if (message) firstWrong ??= row.querySelector(`[data-card="${username && !password ? "password" : "username"}"]`);
        });
        return firstWrong;
    }

    // ----- The totals and the state of the buttons -----

    function getTotals() {
        const subtotal = madarAgorot(chosenPlan()?.price ?? 0) * cardCount();
        const discount = madarAgorot(Number($("discount").value) || 0);
        return { subtotal: subtotal / 100, discount: discount / 100, total: Math.max(0, subtotal - discount) / 100 };
    }

    function updateForm() {
        const { subtotal, discount, total } = getTotals();
        const { isLocked, isSending } = sender;
        const plan = chosenPlan();
        const start = startDate();

        $("discountReasonField").hidden = !(discount > 0) || $("discountField").hidden;
        madarShowPayAccount($("subAccount"), paymentMethods.find(method => method.code === chosen("subPayment")));

        $("subSummary").innerHTML = plan && cardCount()
            ? `من <strong>${madarDisplayDate(start)}</strong> حتى <strong>${madarDisplayDate(madarAddDays(start, plan.days - 1))}</strong>، ` +
              `${cardsWord(cardCount())} × ${formatCurrency(plan.price)}` +
              (discount ? `، المجموع ${formatCurrency(subtotal)} والخصم ${formatCurrency(discount)}` : "") +
              `. المطلوب <strong>${formatCurrency(total)}</strong>`
            : "اختر نوع الاشتراك وعدد البطاقات لحساب المبلغ.";

        $("subFields").disabled = isLocked || isSending;
        $("saleCustomer").inert = isLocked || isSending;
        $("subSubmit").disabled = isSending;
        $("subSubmitText").textContent = isSending
            ? (isLocked ? "جارٍ التحقق…" : "جارٍ تسجيل الفاتورة…")
            : isLocked ? "إعادة المحاولة" : `تأكيد استلام ${formatCurrency(total)} وإصدار البطاقات`;
        $("unlockSale").hidden = !isLocked;
        $("unlockSale").disabled = isSending;
        if (isLocked) showFormError("لم يصل رد الخادم، وقد تكون الفاتورة سُجّلت. أعد المحاولة: لن تُسجَّل مرتين.");
    }

    function showFormError(message) {
        $("subFormError").textContent = message;
        $("subFormError").hidden = !message;
    }

    // The subscriptions the customer has: a renewal may be what they want.
    async function loadPrevious() {
        const current = ++previousTurn;
        const { customer } = picker;
        const box = $("previousSubs");

        box.hidden = true;
        if (!customer || renewing) return;

        let items = [];
        try {
            ({ items } = await madarApi(`subscriptions.php?action=list&customer=${customer.id}`, { quiet: true }));
        } catch {
            return; // Only a reminder.
        }
        if (current !== previousTurn || !items.length || renewing) return;

        const isLive = items.some(item => item.status !== "expired");
        box.innerHTML = `
            <p>${isLive
                ? "لهذا العميل اشتراك فعّال. الاشتراك الجديد يبدأ اليوم ويعمل معه بالتوازي."
                : "لهذا العميل اشتراك سابق منتهٍ."}</p>
            ${items.slice(0, 3).map(item => `
            <div>
                <span>${escapeHtml(item.plan)}، ${item.status === "expired" ? "انتهى" : "ينتهي"} في ${madarDisplayDate(item.ends)}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-renew-instead="${item.id}">تجديد بدلاً من ذلك</button>
            </div>`).join("")}`;
        box.hidden = false;
    }

    // ----- Opening -----

    async function loadChoices() {
        const settings = await madarFetchSettings({ quiet: true });
        ({ plans, payments: paymentMethods } = settings);
    }

    function renderChoices(planCode, payment = null) {
        $("subPlans").innerHTML = plans.map(plan => `
            <label>
                <input type="radio" name="subPlan" value="${escapeHtml(plan.code)}" ${plan.code === planCode ? "checked" : ""}>
                <span>${escapeHtml(madarPlanShort(plan.name))} <small>${formatCurrency(plan.price)}</small></span>
            </label>`).join("");
        $("subPaymentGrid").innerHTML = madarPayOptions(paymentMethods, { name: "subPayment", chosen: payment });
        refreshIcons();
    }

    // values: {customer, plan, cards, payment, discount, reason}.
    function fillForm(values, renewal = null) {
        renewing = renewal;
        $("subscriptionForm").reset();
        showFormError("");
        cardRows = [];
        $("subCards").innerHTML = "";
        const cards = values.cards?.length ? values.cards : [{}];
        cards.forEach(card => makeCardRow(card));
        $("subQuantity").value = cards.length;
        syncCardRows();
        $("discount").value = values.discount ?? "0";
        $("discountReason").value = values.reason ?? "";

        const code = plans.some(plan => plan.code === values.plan) ? values.plan : plans.at(-1)?.code;
        renderChoices(code, values.payment);

        $("subscriptionModalTitle").textContent = renewing ? "تجديد الاشتراك" : "اشتراك جديد";
        $("subscriptionModalLead").textContent = !renewing
            ? "يبدأ اليوم، ومعه فاتورة وبطاقة لكل مستخدم."
            : renewing.ends < madarIsoDaysAgo(0)
                ? `انتهى الاشتراك في ${madarDisplayDate(renewing.ends)}. يبدأ الجديد اليوم.`
                : `ينتهي الاشتراك الحالي في ${madarDisplayDate(renewing.ends)}. يبدأ الجديد في اليوم التالي.`;
        picker.setFixed(Boolean(renewing));
        picker.set(values.customer ?? null);
    }

    const customerOf = ({ customer_id: id, customer: name, phone }) => ({ id, name, phone });

    // The prices are read again each time, so the total is the one of now.
    async function openForm({ renewId = null, customerId = null } = {}) {
        // A sale waits for the server's reply: that one first.
        if (sender.isLocked || sender.isSending) {
            openDialog("subscriptionModal");
            return;
        }
        try {
            const [old, customer] = await Promise.all([
                renewId ? madarApi(`subscriptions.php?action=get&id=${renewId}`, { quiet: true }) : null,
                customerId ? madarApi(`customers.php?action=get&id=${customerId}`, { quiet: true }) : null,
                loadChoices()
            ]);
            if (old?.status === "voided" || old?.is_renewed) {
                showToast(old.is_renewed ? "هذا الاشتراك جُدِّد من قبل." : "هذا الاشتراك لاغٍ. أضف اشتراكاً جديداً.", "error");
                return;
            }
            fillForm(old ? { customer: customerOf(old), plan: old.plan_code, cards: old.cards } : { customer }, old);
            openDialog("subscriptionModal");
        } catch (error) {
            showToast(error.message, "error");
        }
    }

    // ----- Sending -----

    function submitForm(event) {
        event.preventDefault();
        if (sender.isSending) return;
        if (sender.isLocked) {
            sender.retry();
            return;
        }

        const { customer } = picker;
        const wrongCard = checkCards();
        const [problem, field] = [
            [!customer && "اختر العميل أولاً.", $("customerSearch")],
            [!chosenPlan() && "اختر نوع الاشتراك."],
            [!cardCount() && `عدد البطاقات رقم صحيح من 1 إلى ${MAX_CARDS}.`, $("subQuantity")],
            [wrongCard && "أكمل بيانات الإنترنت لكل بطاقة.", wrongCard],
            [madarDiscountProblem($("discount"), $("discountReason"), getTotals().subtotal),
                Number($("discount").value) > 0 && !$("discountReason").value.trim() ? $("discountReason") : $("discount")],
            [!chosen("subPayment") && "اختر وسيلة الدفع."]
        ].find(([message]) => message) ?? ["", null];

        showFormError(problem);
        if (problem) {
            field?.focus();
            return;
        }

        const { discount, total } = getTotals();
        const cards = shownRows().map(readRow);
        const reason = discount > 0 ? $("discountReason").value.trim() : "";
        sender.send({
            body: {
                key: madarNewKey(),
                customer_id: customer.id,
                plan: chosenPlan().code,
                renew_id: renewing?.id ?? null,
                cards,
                discount,
                discount_reason: reason,
                payment_method: chosen("subPayment"),
                expected_total: total
            },
            // What the form needs to come back after the page is closed.
            customer,
            plan: chosenPlan().code,
            payment: chosen("subPayment"),
            cards,
            discount: $("discount").value,
            reason,
            renewal: renewing
        });
    }

    function finishSale({ invoice, subscription }, { resumed = false } = {}) {
        closeDialog("subscriptionModal");
        showFormError("");
        showToast(resumed
            ? `كان الاشتراك قد سُجّل بالفاتورة ${invoice.number}.`
            : `تم تسجيل الفاتورة ${invoice.number} بمبلغ ${formatCurrency(invoice.total)}`);
        cardDialog.open(subscription, { invoice });
        reload();
    }

    async function saleFailed(error, isLost) {
        if (isLost) return;     // updateForm shows it.
        showFormError(error.message);
        if (error.code === "customer") picker.set(null);
        if (error.code === "renewal") reload();
        if (error.code === "price_changed" || error.code === "plan") {
            const [plan, payment] = [chosen("subPlan"), chosen("subPayment")];
            await loadChoices().catch(() => {});
            renderChoices(plan, payment);
            updateForm();
            loadSummary();
        }
    }

    // A sale whose reply was lost before the page was closed.
    async function resumeSale() {
        await loadChoices().catch(() => {});
        await sender.resume(sale => {
            fillForm(sale, sale.renewal);
            openDialog("subscriptionModal");
        });
    }

    // ========================================
    // Events
    // ========================================

    async function openCards(id) {
        try {
            cardDialog.open(await madarApi(`subscriptions.php?action=get&id=${id}`, { quiet: true }));
        } catch (error) {
            showToast(error.message, "error");
        }
    }

    function onAction(event) {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const id = Number(button.dataset.id);
        if (button.dataset.action === "renew") openForm({ renewId: id });
        if (button.dataset.action === "cards") openCards(id);
        if (button.dataset.action === "all-soon") {
            setStatusFilter("soon");
            $("subsTableBody").closest(".card").scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    function bindEvents() {
        document.querySelectorAll("[data-sub-filter]").forEach(chip => {
            chip.addEventListener("click", () => setStatusFilter(chip.dataset.subFilter));
        });
        // A pressed tile filters; pressing it again shows all.
        document.querySelectorAll("[data-sub-tile]").forEach(tile => {
            tile.addEventListener("click", () => setStatusFilter(statusFilter === tile.dataset.subTile ? "" : tile.dataset.subTile));
        });

        let searchTimer = 0;
        $("subSearch").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadList, SEARCH_DELAY_MS);
        });
        $("planFilter").addEventListener("change", () => loadList());
        $("moreSubs").addEventListener("click", () => loadList({ more: true }));
        $("subsTableBody").addEventListener("click", onAction);
        $("expiringList").addEventListener("click", onAction);

        $("newSubscriptionBtn").addEventListener("click", () => openForm());
        $("previousSubs").addEventListener("click", event => {
            const button = event.target.closest("[data-renew-instead]");
            if (button) openForm({ renewId: Number(button.dataset.renewInstead) });
        });
        $("subscriptionForm").addEventListener("submit", submitForm);
        $("subscriptionForm").addEventListener("input", event => {
            if (event.target.id === "customerSearch") return;
            if (event.target.id === "subQuantity") syncCardRows();
            const row = event.target.closest(".net-card");
            if (row) setRowError(row, "");
            showFormError("");
            updateForm();
        });
        $("unlockSale").addEventListener("click", () => sender.unlock());

        // Another employee may have sold meanwhile.
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && subscriptions.length <= 50 && Date.now() - loadedAt > FRESH_MS) reload();
        });
    }

    bindEvents();
    madarUserReady.then(async () => {
        const canSell = madarCan("subscriptions.manage");
        $("newSubscriptionBtn").hidden = !canSell;
        $("discountField").hidden = !madarCan("discounts.apply");
        reload();

        if (canSell) await resumeSale();
        else await loadChoices().catch(() => {});

        const params = new URLSearchParams(location.search);
        const [renewId, customerId, cardsOf] = ["renew", "customer", "subscription"].map(name => Number(params.get(name)));
        // Once: a reload must not open it again.
        if (params.size) history.replaceState(null, "", location.pathname);
        if (document.querySelector(".modal-overlay.show")) return;
        if (canSell && renewId) openForm({ renewId });
        else if (canSell && customerId) openForm({ customerId });
        else if (cardsOf) openCards(cardsOf);
    });

})();
