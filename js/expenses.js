"use strict";

// Expenses screen.
// Depends on catalog.js (madarLoadExpenses, madarSaveAll, madarReadJSON,
// MADAR_EXPENSES_KEY, MADAR_EXPENSE_CATEGORIES, madarIsoInMonth,
// madarToIso, madarDisplayDate) and script.js ($, showToast, emptyState,
// escapeHtml, formatCurrency, openDialog, closeDialog, RING_CIRCUMFERENCE).

(() => {

    const CATEGORIES = MADAR_EXPENSE_CATEGORIES;

    let expenses = [];
    let editingId = null;

    const money = value => formatCurrency(Math.round(value * 100) / 100);
    const sum = list => list.reduce((total, expense) => total + expense.amount, 0);
    const today = () => madarToIso(new Date());
    const monthKey = monthsAgo => madarIsoInMonth(monthsAgo, 1).slice(0, 7);
    const inMonth = (expense, monthsAgo) => expense.date.slice(0, 7) === monthKey(monthsAgo);
    const category = key => CATEGORIES[key] ?? CATEGORIES.other;
    const expenseWord = n => (n === 1 ? "مصروف واحد" : n === 2 ? "مصروفان" : n <= 10 ? `${n} مصروفات` : `${n} مصروفاً`);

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
        const current = expenses.filter(expense => inMonth(expense, 0));
        const seen = new Set();
        return expenses
            .filter(expense => inMonth(expense, 1) && expense.recurring)
            .filter(expense => !current.some(other => sameCost(other, expense)))
            .filter(expense => !seen.has(expense.title.trim()) && seen.add(expense.title.trim()));
    }

    function renderTiles() {
        const month = expenses.filter(expense => inMonth(expense, 0));
        const last = expenses.filter(expense => inMonth(expense, 1));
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

        $("clearDemoExpensesBtn").disabled = !expenses.some(expense => expense.isDemo);
    }

    // ========================================
    // Table
    // ========================================

    function filtered() {
        const search = $("expenseSearch").value.trim().toLocaleLowerCase("ar");
        const key = $("categoryFilter").value;
        const month = $("monthFilter").value;

        return expenses.filter(expense =>
            (!key || expense.category === key) &&
            (month === "all" || inMonth(expense, Number(month))) &&
            `${expense.title} ${expense.notes || ""}`.toLocaleLowerCase("ar").includes(search));
    }

    function expenseRow(expense) {
        const cat = category(expense.category);
        const id = escapeHtml(expense.id);
        const title = escapeHtml(expense.title);

        return `
            <tr data-id="${id}">
                <td>
                    <div class="cell-stack">
                        <strong class="cell-strong">${title}${expense.recurring
                            ? '<span class="recurring-mark" title="يتكرر كل شهر"><i data-lucide="repeat"></i>شهري</span>' : ""}</strong>
                        ${expense.notes ? `<small>${escapeHtml(expense.notes)}</small>` : ""}
                    </div>
                </td>
                <td>
                    <span class="cell-category">
                        <span class="cat-icon" aria-hidden="true"><i data-lucide="${cat.icon}"></i></span>
                        ${cat.label}
                    </span>
                </td>
                <td>
                    <div class="cell-stack">
                        <bdi>${madarDisplayDate(expense.date)}</bdi>
                        <small>${escapeHtml(expense.payment || "نقداً")}</small>
                    </div>
                </td>
                <td class="cell-num">${money(expense.amount)}</td>
                <td>
                    <div class="menu">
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
                            <button type="button" class="menu-item danger" role="menuitem" data-action="delete" data-id="${id}">
                                <i data-lucide="trash-2"></i>
                                حذف
                            </button>
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderTable() {
        const list = filtered();
        const body = $("expensesTableBody");

        if (list.length) {
            body.innerHTML = list.map(expenseRow).join("");
        } else {
            const message = expenses.length
                ? emptyState("لا توجد مصروفات مطابقة", "جرّب كلمة أخرى، أو اختر «كل التصنيفات» و«كل الأشهر».")
                : emptyState("لا توجد مصروفات بعد", "سجّل أول مصروف من «إضافة مصروف»: الإيجار أو فاتورة الكهرباء مثلاً.");
            body.innerHTML = `<tr class="empty"><td colspan="5">${message}</td></tr>`;
        }

        $("displayedExpenses").textContent = list.length
            ? `${expenseWord(list.length)} · المجموع ${money(sum(list))}`
            : "لا توجد نتائج";

        window.lucide?.createIcons();
    }

    // ========================================
    // Side panel
    // ========================================

    function renderBreakdown() {
        const month = byCategory(expenses.filter(expense => inMonth(expense, 0)));
        const last = byCategory(expenses.filter(expense => inMonth(expense, 1)));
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
                    <span class="spend-name">${cat.label}</span>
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
                <div class="attention-item has-action">
                    <span class="qty-box warning" aria-hidden="true"><i data-lucide="${cat.icon}"></i></span>
                    <div>
                        <div class="attention-row">
                            <h3>${escapeHtml(expense.title)}</h3>
                        </div>
                        <small class="attention-note">${money(expense.amount)}، آخر مرة ${madarDisplayDate(expense.date)}</small>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-record="${escapeHtml(expense.id)}"
                        aria-label="تسجيل ${escapeHtml(expense.title)} لهذا الشهر">
                        <i data-lucide="plus"></i>
                        تسجيل
                    </button>
                </div>`;
        }).join("");
    }

    // ========================================
    // Dialog
    // ========================================

    // template: an expense to start from (edit, or a copy for today).
    function openExpenseDialog({ id = null, template = null } = {}) {
        editingId = id;
        const source = template ?? (id ? expenses.find(expense => expense.id === id) : null);

        $("expenseForm").reset();
        $("expenseModalTitle").textContent = id ? "تعديل المصروف" : "إضافة مصروف";
        $("expenseSubmit").querySelector("span").textContent = id ? "حفظ التعديلات" : "إضافة المصروف";
        $("expenseDate").max = today();
        $("expenseDate").value = today();

        if (source) {
            $("expenseTitle").value = source.title;
            $("expenseCategory").value = source.category;
            $("expenseAmount").value = source.amount;
            $("expensePayment").value = source.payment || "نقداً";
            $("expenseNotes").value = source.notes || "";
            $("expenseRecurring").checked = Boolean(source.recurring);
            if (id) $("expenseDate").value = source.date;
        }

        openDialog("expenseModal");
    }

    function save(list) {
        if (madarSaveAll([[MADAR_EXPENSES_KEY, list]])) return true;
        showToast("تعذّر الحفظ. قد تكون مساحة التخزين ممتلئة.", "error");
        return false;
    }

    function submitExpense(event) {
        event.preventDefault();

        const title = $("expenseTitle").value.trim();
        const categoryKey = $("expenseCategory").value;
        const amount = Number($("expenseAmount").value);
        const date = $("expenseDate").value;

        if (!title) return showToast("اكتب اسم المصروف.", "error");
        if (!CATEGORIES[categoryKey]) return showToast("اختر التصنيف.", "error");
        if (!(amount > 0)) return showToast("المبلغ أكبر من صفر.", "error");
        if (!date || date > today()) return showToast("اختر تاريخاً، اليوم أو قبله.", "error");

        const values = {
            title,
            category: categoryKey,
            amount: Math.round(amount * 100) / 100,
            date,
            payment: $("expensePayment").value,
            notes: $("expenseNotes").value.trim(),
            recurring: $("expenseRecurring").checked
        };

        const list = madarReadJSON(MADAR_EXPENSES_KEY);
        if (editingId) {
            Object.assign(list.find(expense => expense.id === editingId), values);
        } else {
            list.push({ id: `exp-${Date.now()}`, ...values });
        }
        if (!save(list)) return;

        closeDialog("expenseModal");

        // Show the month the expense landed in.
        const monthsAgo = [0, 1].find(offset => values.date.slice(0, 7) === monthKey(offset));
        $("monthFilter").value = monthsAgo === undefined ? "all" : String(monthsAgo);

        reload();
        showToast(editingId ? `تم حفظ ${title}` : `تمت إضافة ${title}: ${money(values.amount)}`);
    }

    function removeExpense(id) {
        const list = madarReadJSON(MADAR_EXPENSES_KEY);
        const index = list.findIndex(expense => expense.id === id);
        if (index < 0) return;

        const [removed] = list.splice(index, 1);
        if (!save(list)) return;
        reload();

        showToast(`تم حذف ${removed.title}`, "success", {
            label: "تراجع",
            onClick: () => {
                const current = madarReadJSON(MADAR_EXPENSES_KEY);
                current.push(removed);
                if (save(current)) reload();
            }
        });
    }

    function clearDemo() {
        const count = expenses.filter(expense => expense.isDemo).length;
        if (!confirm(`سيُحذف ${count} من المصروفات التجريبية.\nالمصروفات التي سجلتها تبقى كما هي.`)) return;
        if (!save(madarReadJSON(MADAR_EXPENSES_KEY).filter(expense => !expense.isDemo))) return;
        reload();
        showToast("تم مسح المصروفات التجريبية");
    }

    // ========================================
    // Load and events
    // ========================================

    function renderCategoryOptions() {
        const options = Object.entries(CATEGORIES)
            .map(([key, { label }]) => `<option value="${key}">${label}</option>`).join("");
        $("categoryFilter").insertAdjacentHTML("beforeend", options);
        $("expenseCategory").insertAdjacentHTML("beforeend", options);
    }

    function reload() {
        expenses = madarLoadExpenses();
        renderTiles();
        renderTable();
        renderBreakdown();
        renderRecurring();
        window.lucide?.createIcons();
    }

    function bindEvents() {
        $("newExpenseBtn").addEventListener("click", () => openExpenseDialog());
        $("clearDemoExpensesBtn").addEventListener("click", clearDemo);
        $("expenseForm").addEventListener("submit", submitExpense);

        $("expensesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            if (!button) return;
            const { action, id } = button.dataset;
            const expense = expenses.find(item => item.id === id);

            if (action === "edit") openExpenseDialog({ id });
            if (action === "copy" && expense) openExpenseDialog({ template: expense });
            if (action === "delete") removeExpense(id);
        });

        $("recurringList").addEventListener("click", event => {
            const button = event.target.closest("[data-record]");
            const expense = button && expenses.find(item => item.id === button.dataset.record);
            if (expense) openExpenseDialog({ template: expense });
        });

        $("expenseSearch").addEventListener("input", renderTable);
        $("categoryFilter").addEventListener("change", renderTable);
        $("monthFilter").addEventListener("change", renderTable);

        window.addEventListener("storage", event => {
            if (event.key === MADAR_EXPENSES_KEY) reload();
        });
    }

    renderCategoryOptions();
    bindEvents();
    reload();

})();
