"use strict";

// Expenses screen, on api/expenses.php.
// Depends on catalog.js (madarIsoInMonth, madarToIso, madarDisplayDate,
// madarDaysWord) and script.js ($, showToast, emptyState, statusBadge,
// escapeHtml, formatCurrency, openDialog, closeDialog, RING_CIRCUMFERENCE).

(() => {

    const SEARCH_DELAY_MS = 250;

    let recent = [];        // This month's and last month's, for the tiles and the side panels.
    let categories = [];    // [{code, label, icon}]
    let payments = [];      // [{code, name}]

    let expenses = [];      // The page of the list on screen.
    let totals = { count: 0, cancelled: 0, amount: 0 };
    let hasMore = false;
    let loadError = "";
    let turn = 0;

    let editingId = null;
    let cancellingId = null;

    const money = value => formatCurrency(Math.round(value * 100) / 100);
    const sum = list => list.reduce((total, expense) => total + expense.amount, 0);
    const today = () => madarToIso(new Date());
    const monthKey = monthsAgo => madarIsoInMonth(monthsAgo, 1).slice(0, 7);
    const inMonth = (expense, monthsAgo) => expense.date.slice(0, 7) === monthKey(monthsAgo);
    const category = key => categories.find(({ code }) => code === key) ?? { label: key, icon: "receipt" };
    const expenseWord = n => (n === 1 ? "مصروف واحد" : n === 2 ? "مصروفان" : n <= 10 ? `${n} مصروفات` : `${n} مصروفاً`);

    // ========================================
    // Loading
    // ========================================

    function dateRange() {
        const chosen = $("dateFilter").value;
        if (chosen === "custom") return { from: $("dateFrom").value, to: $("dateTo").value };
        if (chosen === "all") return {};
        return { from: madarIsoInMonth(Number(chosen), 1), to: madarIsoInMonth(Number(chosen), 31) };
    }

    const filters = () => ({ ...dateRange(), category: $("categoryFilter").value, q: $("expenseSearch").value.trim() });

    async function loadExpenses({ more = false } = {}) {
        const current = ++turn;
        const query = new URLSearchParams({ action: "list" });
        for (const [key, value] of Object.entries(filters())) if (value) query.set(key, value);
        if (more) query.set("before", expenses.at(-1).id);

        $("moreExpenses").disabled = true;
        try {
            const data = await madarApi(`expenses.php?${query}`, { quiet: true });
            if (current !== turn) return;   // The filters changed meanwhile.
            expenses = more ? [...expenses, ...data.items] : data.items;
            totals = data;
            hasMore = data.more;
            loadError = "";
        } catch (error) {
            if (current !== turn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                expenses = [];
                hasMore = false;
                loadError = error.message;
            }
        }
        $("moreExpenses").disabled = false;
        renderTable();
    }

    async function loadSummary() {
        try {
            const summary = await madarApi("expenses.php?action=summary", { quiet: true });
            recent = summary.expenses;
            ({ categories, payments } = summary);
        } catch (error) {
            const message = emptyState("تعذّر التحميل", error.message);
            $("breakdownList").innerHTML = `<li>${message}</li>`;
            $("recurringList").innerHTML = message;
            window.lucide?.createIcons();
            return;
        }
        fillChoices("categoryFilter", categories.map(({ code, label }) => [code, label]), "كل التصنيفات");
        fillChoices("expenseCategory", categories.map(({ code, label }) => [code, label]), "اختر التصنيف");
        fillChoices("expensePayment", payments.map(({ code, name }) => [code, name]));
        renderTiles();
        renderBreakdown();
        renderRecurring();
        window.lucide?.createIcons();
    }

    // Keeps the current choice. first: the label of an empty choice.
    function fillChoices(id, choices, first) {
        const chosen = $(id).value;
        $(id).replaceChildren(...(first ? [new Option(first, "")] : []),
            ...choices.map(([value, label]) => new Option(label, value)));
        if (choices.some(([value]) => value === chosen)) $(id).value = chosen;
    }

    // The table names the categories, so it comes second.
    async function reload() {
        await loadSummary();
        await loadExpenses();
    }

    // A recurring cost is matched across months by its name.
    const sameCost = (a, b) => a.title.trim() === b.title.trim();

    // ========================================
    // Tiles
    // ========================================

    function setRing(key, share) {
        const ring = document.querySelector(`[data-expense-ring="${key}"]`);
        if (!ring) return;
        const length = Math.max(0, Math.min(1, share || 0)) * RING_CIRCUMFERENCE;
        ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
    }

    function byCategory(list) {
        const totals = {};
        list.forEach(expense => { totals[expense.category] = (totals[expense.category] ?? 0) + expense.amount; });
        return totals;
    }

    // Recorded as recurring last month, and nothing of the same name this month.
    function missingRecurring() {
        const current = recent.filter(expense => inMonth(expense, 0));
        const seen = new Set();
        return recent
            .filter(expense => inMonth(expense, 1) && expense.recurring)
            .filter(expense => !current.some(other => sameCost(other, expense)))
            .filter(expense => !seen.has(expense.title.trim()) && seen.add(expense.title.trim()));
    }

    function renderTiles() {
        const month = recent.filter(expense => inMonth(expense, 0));
        const last = recent.filter(expense => inMonth(expense, 1));
        const monthTotal = sum(month);
        const lastTotal = sum(last);
        const day = new Date().getDate();
        const totals = Object.entries(byCategory(month)).sort((a, b) => b[1] - a[1]);
        const missing = missingRecurring();
        const lastRecurring = last.filter(expense => expense.recurring).length;

        $("monthExpenses").textContent = money(monthTotal);
        $("monthExpensesCaption").textContent = `مقابل ${money(lastTotal)} الشهر الماضي`;

        $("dailyExpenses").textContent = formatCurrency(Math.round(monthTotal / day));
        $("dailyExpensesCaption").textContent = `خلال ${madarDaysWord(day)} من الشهر`;

        if (totals.length) {
            const [key, amount] = totals[0];
            $("topCategory").textContent = category(key).label;
            $("topCategoryCaption").textContent = `${money(amount)}، ${Math.round(amount / monthTotal * 100)}% من الشهر`;
            setRing("top", amount / monthTotal);
        } else {
            $("topCategory").textContent = "—";
            $("topCategoryCaption").textContent = "لا مصروفات هذا الشهر";
            setRing("top", 0);
        }

        $("recurringCount").textContent = missing.length;
        $("recurringCaption").textContent = missing.length
            ? `${money(sum(missing))} متوقعة`
            : "كل المصاريف الثابتة مسجلة";

        setRing("month", lastTotal ? monthTotal / lastTotal : (monthTotal ? 1 : 0));
        setRing("daily", new Date().getDate() / new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate());
        setRing("recurring", lastRecurring ? missing.length / lastRecurring : 0);
    }

    // ========================================
    // Table
    // ========================================

    function expenseRow(expense) {
        const cat = category(expense.category);
        const { id } = expense;
        const title = escapeHtml(expense.title);
        const canChange = madarCan("expenses.manage") && !expense.cancelled;

        return `
            <tr data-id="${id}">
                <td>
                    <div class="cell-stack">
                        <strong class="cell-strong">${title}${expense.recurring
                            ? '<span class="recurring-mark" title="يتكرر كل شهر"><i data-lucide="repeat"></i>شهري</span>' : ""}</strong>
                        ${expense.notes ? `<small>${escapeHtml(expense.notes)}</small>` : ""}
                        ${expense.cancelled ? `<small>سبب الإلغاء: ${escapeHtml(expense.cancel_reason)}، ألغاه ${escapeHtml(expense.cancelled_by)}</small>` : ""}
                    </div>
                </td>
                <td>
                    <span class="cell-category">
                        <span class="cat-icon" aria-hidden="true"><i data-lucide="${cat.icon}"></i></span>
                        ${escapeHtml(cat.label)}
                    </span>
                </td>
                <td>
                    <div class="cell-stack">
                        <bdi>${madarDisplayDate(expense.date)}</bdi>
                        <small>${escapeHtml(expense.payment)}</small>
                    </div>
                </td>
                <td class="cell-num">${money(expense.amount)}${expense.cancelled ? `<br>${statusBadge("danger", "ملغى")}` : ""}</td>
                <td>
                    ${canChange ? `<div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات ${title}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${id}">
                                <i data-lucide="pencil"></i>
                                تعديل
                            </button>
                            <button type="button" class="menu-item" role="menuitem" data-action="copy" data-id="${id}">
                                <i data-lucide="copy"></i>
                                تسجيله مرة أخرى اليوم
                            </button>
                            <button type="button" class="menu-item danger" role="menuitem" data-action="cancel" data-id="${id}">
                                <i data-lucide="ban"></i>
                                إلغاء المصروف
                            </button>
                        </div>
                    </div>` : ""}
                </td>
            </tr>`;
    }

    function renderTable() {
        const body = $("expensesTableBody");

        if (expenses.length) {
            body.innerHTML = expenses.map(expenseRow).join("");
        } else {
            const message = loadError
                ? emptyState("تعذّر تحميل المصروفات", loadError)
                : Object.values(filters()).some(Boolean)
                    ? emptyState("لا توجد مصروفات مطابقة", "جرّب كلمة أخرى، أو اختر «كل التصنيفات» و«كل التواريخ».")
                    : emptyState("لا توجد مصروفات بعد", "سجّل أول مصروف من «إضافة مصروف»: الإيجار أو فاتورة الكهرباء مثلاً.");
            body.innerHTML = `<tr class="empty"><td colspan="5">${message}</td></tr>`;
        }

        // The cancelled are shown, but never counted in the sum.
        $("displayedExpenses").textContent = !expenses.length
            ? "لا توجد نتائج"
            : [totals.count ? `${expenseWord(totals.count)} · المجموع ${money(totals.amount)}` : "",
                totals.cancelled ? `الملغى ${totals.cancelled}` : ""].filter(Boolean).join(" · ");
        $("moreExpenses").hidden = !hasMore;

        window.lucide?.createIcons();
    }

    // ========================================
    // Side panel
    // ========================================

    function renderBreakdown() {
        const month = byCategory(recent.filter(expense => inMonth(expense, 0)));
        const last = byCategory(recent.filter(expense => inMonth(expense, 1)));
        const rows = Object.entries(month).sort((a, b) => b[1] - a[1]);
        const largest = rows[0]?.[1] ?? 0;
        const total = rows.reduce((all, [, amount]) => all + amount, 0);

        if (!rows.length) {
            $("breakdownList").innerHTML = `<li>${emptyState("لا مصروفات هذا الشهر", "يظهر هنا توزيع ما تصرفه حسب التصنيف.")}</li>`;
            return;
        }

        $("breakdownList").innerHTML = rows.map(([key, amount]) => {
            const cat = category(key);
            const before = last[key] ?? 0;
            let delta = "جديد هذا الشهر";
            let tone = "";
            if (before) {
                const change = Math.round((amount - before) / before * 100);
                delta = change === 0 ? "مثل الشهر الماضي" : `${change > 0 ? "أعلى" : "أقل"} ${Math.abs(change)}% من الشهر الماضي`;
                tone = change > 0 ? " is-up" : change < 0 ? " is-down" : "";
            }
            return `
                <li class="spend-item">
                    <span class="cat-icon" aria-hidden="true"><i data-lucide="${cat.icon}"></i></span>
                    <span class="spend-name">${escapeHtml(cat.label)}</span>
                    <span class="spend-amount">${money(amount)}</span>
                    <span class="progress" role="img" aria-label="${Math.round(amount / total * 100)}% من مصروفات الشهر">
                        <span style="width: ${(amount / largest * 100).toFixed(1)}%"></span>
                    </span>
                    <span class="spend-delta${tone}">${delta}</span>
                </li>`;
        }).join("") + `<li class="spend-total"><span>المجموع</span><span>${money(total)}</span></li>`;
    }

    function renderRecurring() {
        const missing = missingRecurring();

        if (!missing.length) {
            $("recurringLead").textContent = "كل ما تكرر الشهر الماضي مسجل هذا الشهر";
            $("recurringList").innerHTML = emptyState("لا شيء ينتظر التسجيل", "علّم المصروف بـ«مصروف ثابت» ليظهر هنا إن نسيته الشهر القادم.");
            return;
        }

        $("recurringLead").textContent = "سُجّلت الشهر الماضي ولم تُسجَّل هذا الشهر";
        $("recurringList").innerHTML = missing.map(expense => {
            const cat = category(expense.category);
            return `
                <div class="attention-item${madarCan("expenses.manage") ? " has-action" : ""}">
                    <span class="qty-box warning" aria-hidden="true"><i data-lucide="${cat.icon}"></i></span>
                    <div>
                        <div class="attention-row">
                            <h3>${escapeHtml(expense.title)}</h3>
                        </div>
                        <small class="attention-note">${money(expense.amount)}، آخر مرة ${madarDisplayDate(expense.date)}</small>
                    </div>
                    ${madarCan("expenses.manage") ? `<button type="button" class="btn btn-secondary btn-sm" data-record="${expense.id}"
                        aria-label="تسجيل ${escapeHtml(expense.title)} لهذا الشهر">
                        <i data-lucide="plus"></i>
                        تسجيل
                    </button>` : ""}
                </div>`;
        }).join("");
    }

    // ========================================
    // Dialog
    // ========================================

    // source: the expense to edit, or (isCopy) to record again today.
    function openExpenseDialog(source = null, { isCopy = false } = {}) {
        editingId = source && !isCopy ? source.id : null;

        $("expenseForm").reset();
        showFormError("");
        $("expenseModalTitle").textContent = editingId ? "تعديل المصروف" : "إضافة مصروف";
        $("expenseSubmit").querySelector("span").textContent = editingId ? "حفظ التعديلات" : "إضافة المصروف";
        $("expenseDate").max = today();
        $("expenseDate").value = today();

        // An old expense may hold a payment method switched off since.
        const choices = payments.map(({ code, name }) => [code, name]);
        if (editingId && !payments.some(({ code }) => code === source.payment_code)) choices.push([source.payment_code, source.payment]);
        fillChoices("expensePayment", choices);
        $("expensePayment").selectedIndex = 0;

        if (source) {
            $("expenseTitle").value = source.title;
            $("expenseCategory").value = source.category;
            $("expenseAmount").value = source.amount;
            if (choices.some(([code]) => code === source.payment_code)) $("expensePayment").value = source.payment_code;
            $("expenseNotes").value = source.notes;
            $("expenseRecurring").checked = source.recurring;
            if (editingId) $("expenseDate").value = source.date;
        }

        openDialog("expenseModal");
    }

    function showFormError(message) {
        $("expenseFormError").textContent = message;
        $("expenseFormError").hidden = !message;
    }

    async function submitExpense(event) {
        event.preventDefault();
        const button = $("expenseSubmit");
        if (button.disabled) return;

        button.disabled = true;
        showFormError("");
        try {
            const expense = await madarApi(`expenses.php?action=${editingId ? "update" : "create"}`, {
                body: {
                    id: editingId,
                    title: $("expenseTitle").value,
                    category: $("expenseCategory").value,
                    amount: $("expenseAmount").value,
                    date: $("expenseDate").value,
                    payment_method: $("expensePayment").value,
                    notes: $("expenseNotes").value,
                    recurring: $("expenseRecurring").checked
                },
                quiet: true
            });
            closeDialog("expenseModal");
            showToast(editingId ? `تم حفظ ${expense.title}` : `تمت إضافة ${expense.title}: ${money(expense.amount)}`);

            // Show the period the expense landed in.
            const { from = "", to = "" } = dateRange();
            if ((from && expense.date < from) || (to && expense.date > to)) {
                const monthsAgo = [0, 1].find(offset => expense.date.slice(0, 7) === monthKey(offset));
                $("dateFilter").value = monthsAgo === undefined ? "all" : String(monthsAgo);
                $("dateRange").hidden = true;
            }
            await reload();
        } catch (error) {
            showFormError(error.message);
        } finally {
            button.disabled = false;
        }
    }

    // ========================================
    // Cancelling
    // ========================================

    function showCancelError(message) {
        $("cancelReasonField").classList.toggle("is-invalid", Boolean(message));
        $("cancelReasonError").textContent = message;
        $("cancelReasonError").hidden = !message;
    }

    function openCancel(expense) {
        cancellingId = expense.id;
        $("cancelForm").reset();
        showCancelError("");
        $("cancelLead").textContent = `${expense.title}، ${money(expense.amount)}. يبقى في السجل ولا يُحسب في المجموع. لا تراجع بعد الإلغاء.`;
        openDialog("cancelModal");
    }

    async function submitCancel(event) {
        event.preventDefault();
        const button = $("cancelSubmit");
        if (button.disabled) return;

        const reason = $("cancelReason").value.trim();
        if (!reason) {
            showCancelError("اكتب سبب الإلغاء.");
            $("cancelReason").focus();
            return;
        }

        button.disabled = true;
        try {
            const expense = await madarApi("expenses.php?action=cancel", { body: { id: cancellingId, reason }, quiet: true });
            closeDialog("cancelModal");
            showToast(`أُلغي ${expense.title}`);
            await reload();
        } catch (error) {
            showCancelError(error.message);
        } finally {
            button.disabled = false;
        }
    }

    // ========================================
    // Events
    // ========================================

    function bindEvents() {
        $("newExpenseBtn").addEventListener("click", () => openExpenseDialog());
        $("expenseForm").addEventListener("submit", submitExpense);
        $("cancelForm").addEventListener("submit", submitCancel);

        $("expensesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            const expense = button && expenses.find(({ id }) => id === Number(button.dataset.id));
            if (!expense) return;

            const { action } = button.dataset;
            if (action === "edit") openExpenseDialog(expense);
            if (action === "copy") openExpenseDialog(expense, { isCopy: true });
            if (action === "cancel") openCancel(expense);
        });

        $("recurringList").addEventListener("click", event => {
            const button = event.target.closest("[data-record]");
            const expense = button && recent.find(({ id }) => id === Number(button.dataset.record));
            if (expense) openExpenseDialog(expense, { isCopy: true });
        });

        let searchTimer = 0;
        $("expenseSearch").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadExpenses, SEARCH_DELAY_MS);
        });
        ["categoryFilter", "dateFilter", "dateFrom", "dateTo"].forEach(id => {
            $(id).addEventListener("change", () => {
                $("dateRange").hidden = $("dateFilter").value !== "custom";
                loadExpenses();
            });
        });
        $("moreExpenses").addEventListener("click", () => loadExpenses({ more: true }));

        // Another employee may have changed something meanwhile.
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && expenses.length <= 50 && !document.querySelector(".modal-overlay.show")) reload();
        });
    }

    bindEvents();
    madarUserReady.then(() => {
        $("newExpenseBtn").hidden = !madarCan("expenses.manage");
        // The browser may keep the chosen period after a reload.
        $("dateRange").hidden = $("dateFilter").value !== "custom";
        return reload();
    });

})();
