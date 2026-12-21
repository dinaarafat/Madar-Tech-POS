"use strict";

// Purchases and suppliers screen.
// Depends on catalog.js (madarLoadPurchases, madarLoadSuppliers,
// madarRecordPurchase, madarLoadStock, madarStockAlerts, madarSaveAll,
// MADAR_PURCHASE_STATUS, madarIsoDaysAgo, madarDisplayDate) and script.js
// ($, showToast, emptyState, statusBadge, escapeHtml, formatCurrency,
// openDialog, closeDialog, refreshStockIndicators, RING_CIRCUMFERENCE).

(() => {

    const EMPLOYEE = "مدير النظام";

    let purchases = [];
    let suppliers = [];
    let products = [];

    let statusFilter = "";
    let editingSupplierId = null;

    const purchaseWord = n => (n === 1 ? "فاتورة شراء واحدة" : n === 2 ? "فاتورتا شراء" : n <= 10 ? `${n} فواتير شراء` : `${n} فاتورة شراء`);
    const today = () => madarIsoDaysAgo(0);
    const supplierById = id => suppliers.find(supplier => supplier.id === id);
    const supplierName = id => supplierById(id)?.name ?? "مورد محذوف";
    const sum = list => list.reduce((total, purchase) => total + purchase.total, 0);
    const money = value => formatCurrency(Math.round(value * 100) / 100);

    // "شركة الأمين للتوزيع" -> "أ": skips words like شركة and مؤسسة, and "ال".
    const GENERIC_WORDS = ["شركة", "مؤسسة", "موزع", "مستلزمات", "مكتب", "محل", "مصنع"];
    function supplierInitial(name) {
        const words = name.trim().split(/\s+/);
        const word = words.find(item => !GENERIC_WORDS.includes(item)) ?? words[0] ?? "";
        return word.replace(/^ال(?=.)/, "").replace(/^ا/, "أ").charAt(0);
    }

    function inPeriod(purchase, period) {
        if (period === "week") return purchase.date >= madarIsoDaysAgo(6);
        if (period === "month") return purchase.date.slice(0, 7) === today().slice(0, 7);
        return true;
    }

    // ========================================
    // Tiles
    // ========================================

    function setRing(key, share) {
        const ring = document.querySelector(`[data-purchase-ring="${key}"]`);
        if (!ring) return;
        const length = Math.max(0, Math.min(1, share || 0)) * RING_CIRCUMFERENCE;
        ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
    }

    function renderTiles() {
        const month = purchases.filter(purchase => inPeriod(purchase, "month"));
        const due = purchases.filter(purchase => purchase.status === "due");
        const monthSuppliers = new Set(month.map(purchase => purchase.supplierId));
        const reorder = madarStockAlerts(products);
        const dueSuppliers = new Set(due.map(purchase => purchase.supplierId));

        $("monthTotal").textContent = money(sum(month));
        $("monthCaption").textContent = month.length ? purchaseWord(month.length) : "لا مشتريات هذا الشهر";

        $("dueTotal").textContent = money(sum(due));
        $("dueCaption").textContent = due.length
            ? `${purchaseWord(due.length)} لدى ${dueSuppliers.size === 1 ? "مورد واحد" : `${dueSuppliers.size} موردين`}`
            : "لا مبالغ آجلة";

        $("supplierCount").textContent = suppliers.length;
        $("supplierCaption").textContent = `${monthSuppliers.size} تعاملت معهم هذا الشهر`;

        $("reorderCount").textContent = reorder.length;
        $("reorderCaption").textContent = reorder.length ? "عند الحد الأدنى أو تحته" : "المخزون فوق الحد الأدنى";

        setRing("month", sum(month) ? sum(month.filter(purchase => purchase.status === "paid")) / sum(month) : 0);
        setRing("due", sum(month) ? sum(due) / sum(month) : (due.length ? 1 : 0));
        setRing("suppliers", suppliers.length ? monthSuppliers.size / suppliers.length : 0);
        setRing("reorder", products.length ? reorder.length / products.length : 0);

        $("clearDemoPurchasesBtn").disabled =
            !purchases.some(purchase => purchase.isDemo) && !suppliers.some(supplier => supplier.isDemo);
    }

    // ========================================
    // Table
    // ========================================

    function filtered({ ignoreStatus = false } = {}) {
        const search = $("purchaseSearch").value.trim().toLocaleLowerCase("ar");
        const supplierId = $("supplierFilter").value;
        const period = $("purchaseDateFilter").value;

        return purchases.filter(purchase =>
            (ignoreStatus || !statusFilter || purchase.status === statusFilter) &&
            (!supplierId || purchase.supplierId === supplierId) &&
            inPeriod(purchase, period) &&
            [purchase.number, purchase.reference, supplierName(purchase.supplierId), ...purchase.items.map(item => item.name)]
                .join(" ").toLocaleLowerCase("ar").includes(search));
    }

    const itemsSummary = purchase =>
        purchase.items.map(item => `${item.name} ×${item.quantity}`).join("، ");

    function purchaseRow(purchase) {
        const status = MADAR_PURCHASE_STATUS[purchase.status] ?? MADAR_PURCHASE_STATUS.paid;
        const number = escapeHtml(purchase.number);
        const summary = escapeHtml(itemsSummary(purchase));
        const units = purchase.items.reduce((total, item) => total + item.quantity, 0);

        const actions = [
            ["view", "file-text", "عرض التفاصيل"],
            purchase.status === "due" ? ["pay", "circle-check", "تسجيل الدفع"] : null,
            ["repeat", "repeat", "طلب الأصناف نفسها"]
        ].filter(Boolean);

        return `
            <tr data-number="${number}" tabindex="0">
                <td>
                    <div class="cell-product">
                        <span>
                            <strong><bdi>${number}</bdi></strong>
                            <small><bdi>${madarDisplayDate(purchase.date)}</bdi>${purchase.reference
                                ? ` · <bdi>${escapeHtml(purchase.reference)}</bdi>` : ""}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-product">
                        <span>
                            <strong>${escapeHtml(supplierName(purchase.supplierId))}</strong>
                            <small class="cell-items" title="${summary}">${summary}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-amount">
                        ${statusBadge(status.tone, status.label)}
                        <span class="cell-num">${money(purchase.total)} <small class="cell-muted">${units} وحدة</small></span>
                    </div>
                </td>
                <td>
                    <div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات فاتورة الشراء ${number}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            ${actions.map(([action, icon, label]) => `
                                <button type="button" class="menu-item" role="menuitem"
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

        document.querySelectorAll("[data-purchase-count]").forEach(count => {
            const key = count.dataset.purchaseCount;
            count.textContent = key === "all" ? scope.length : scope.filter(purchase => purchase.status === key).length;
        });

        document.querySelectorAll("[data-purchase-filter]").forEach(chip => {
            const active = chip.dataset.purchaseFilter === statusFilter;
            chip.classList.toggle("active", active);
            chip.setAttribute("aria-pressed", String(active));
        });

        $("dueTile").setAttribute("aria-pressed", String(statusFilter === "due"));
    }

    function renderTable() {
        const list = filtered();
        const body = $("purchasesTableBody");

        if (list.length) {
            body.innerHTML = list.map(purchaseRow).join("");
        } else {
            const message = purchases.length
                ? emptyState("لا توجد مشتريات مطابقة", "جرّب كلمة أخرى، أو اختر «كل الموردين» و«كل التواريخ».")
                : emptyState("لا توجد مشتريات بعد", "سجّل أول فاتورة شراء من «تسجيل مشتريات»، وتُضاف كمياتها إلى المخزون.");
            body.innerHTML = `<tr class="empty"><td colspan="4">${message}</td></tr>`;
        }

        $("displayedPurchases").textContent = list.length
            ? `${purchaseWord(list.length)} · المجموع ${money(sum(list))}`
            : "لا توجد نتائج";

        renderChips();
        renderSuppliers();
        window.lucide?.createIcons();
    }

    // ========================================
    // Side panel: reorder and suppliers
    // ========================================

    // The supplier who last brought this product in.
    function lastSupplierOf(productId) {
        return purchases.find(purchase => purchase.items.some(item => item.productId === productId))?.supplierId ?? "";
    }

    // Enough to reach twice the minimum.
    const suggestedQuantity = product => Math.max(1, product.minimum * 2 - product.quantity);

    function renderReorder() {
        const alerts = madarStockAlerts(products);
        const shown = alerts.slice(0, 5);

        if (!alerts.length) {
            $("reorderLead").textContent = "كل الأصناف فوق حدها الأدنى";
            $("reorderList").innerHTML = emptyState("لا شيء يحتاج طلباً الآن", "تظهر هنا الأصناف حين تصل إلى حدها الأدنى.");
            return;
        }

        $("reorderLead").textContent = "أصناف عند حدها الأدنى، مع آخر مورد لكل منها";
        $("reorderList").innerHTML = shown.map(product => {
            const tone = product.quantity === 0 ? "danger" : "warning";
            const supplierId = lastSupplierOf(product.id);
            return `
                <div class="attention-item has-action">
                    <span class="qty-box ${tone}" aria-hidden="true">${product.quantity}</span>
                    <div>
                        <div class="attention-row">
                            <h3>${escapeHtml(product.name)}</h3>
                        </div>
                        <small class="attention-note">${supplierId ? escapeHtml(supplierName(supplierId)) : "لا مورد سابق"}، الحد الأدنى ${product.minimum}</small>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-order="${escapeHtml(product.id)}"
                        aria-label="طلب ${escapeHtml(product.name)}">
                        <i data-lucide="shopping-basket"></i>
                        طلب ${suggestedQuantity(product)}
                    </button>
                </div>`;
        }).join("") + (alerts.length > shown.length
            ? `<a class="btn btn-ghost btn-sm" href="inventory.html">و${alerts.length - shown.length} أخرى في المخزون</a>`
            : "");
    }

    function renderSuppliers() {
        const selected = $("supplierFilter").value;

        if (!suppliers.length) {
            $("supplierList").innerHTML = `<li>${emptyState("لا يوجد موردون", "أضف مورداً من «مورد جديد» لتسجل مشترياته.")}</li>`;
            return;
        }

        $("supplierList").innerHTML = suppliers.map(supplier => {
            const own = purchases.filter(purchase => purchase.supplierId === supplier.id);
            const owed = sum(own.filter(purchase => purchase.status === "due"));
            const id = escapeHtml(supplier.id);
            return `
                <li class="supplier-item${selected === supplier.id ? " is-selected" : ""}">
                    <div class="supplier-row">
                        <button type="button" class="supplier-pick" data-supplier="${id}"
                            aria-pressed="${selected === supplier.id}">
                            <span class="thumb is-initial" aria-hidden="true">${escapeHtml(supplierInitial(supplier.name))}</span>
                            <span>
                                <span class="supplier-name">${escapeHtml(supplier.name)}</span>
                                <small>${escapeHtml(supplier.supplies || "—")} · <bdi>${escapeHtml(supplier.phone)}</bdi></small>
                            </span>
                        </button>
                        <span class="supplier-owed${owed ? "" : " is-clear"}">
                            ${owed ? `${money(owed)}<small class="cell-muted"> مستحق</small>` : (own.length ? `${own.length} ${own.length === 1 ? "فاتورة" : own.length === 2 ? "فاتورتان" : "فواتير"}` : "لا فواتير")}
                        </span>
                        <div class="menu">
                            <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                                aria-label="خيارات ${escapeHtml(supplier.name)}">
                                <i data-lucide="ellipsis"></i>
                            </button>
                            <div class="menu-list" role="menu" hidden>
                                <button type="button" class="menu-item" role="menuitem" data-supplier-action="order" data-id="${id}">
                                    <i data-lucide="shopping-basket"></i>
                                    تسجيل مشتريات منه
                                </button>
                                ${supplier.phone ? `<a class="menu-item" role="menuitem" href="tel:${escapeHtml(supplier.phone)}">
                                    <i data-lucide="phone"></i>
                                    اتصال
                                </a>` : ""}
                                <button type="button" class="menu-item" role="menuitem" data-supplier-action="edit" data-id="${id}">
                                    <i data-lucide="pencil"></i>
                                    تعديل البيانات
                                </button>
                            </div>
                        </div>
                    </div>
                </li>`;
        }).join("");
    }

    function renderSupplierOptions() {
        const options = suppliers.map(supplier =>
            `<option value="${escapeHtml(supplier.id)}">${escapeHtml(supplier.name)}</option>`).join("");

        const filter = $("supplierFilter");
        const current = filter.value;
        filter.innerHTML = `<option value="">كل الموردين</option>${options}`;
        filter.value = suppliers.some(supplier => supplier.id === current) ? current : "";

        $("purchaseSupplier").innerHTML = `<option value="">اختر المورد</option>${options}`;
    }

    // ========================================
    // Purchase dialog
    // ========================================

    const stockProducts = () => [...products].sort((a, b) => a.name.localeCompare(b.name, "ar"));

    // Last unit cost paid for a product, as a starting point.
    function lastCostOf(productId) {
        for (const purchase of purchases) {
            const item = purchase.items.find(line => line.productId === productId);
            if (item) return item.cost;
        }
        return "";
    }

    function lineMarkup({ productId = "", quantity = "", cost = "" } = {}) {
        const options = stockProducts().map(product =>
            `<option value="${escapeHtml(product.id)}"${product.id === productId ? " selected" : ""}>${escapeHtml(product.name)} (المتوفر ${product.quantity})</option>`).join("");
        return `
            <div class="purchase-line">
                <select class="select" aria-label="الصنف" data-line="product" required>
                    <option value="">اختر الصنف</option>${options}
                </select>
                <input class="input" type="number" min="1" step="1" inputmode="numeric" placeholder="الكمية"
                    aria-label="الكمية" data-line="quantity" value="${quantity}" required>
                <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="التكلفة"
                    aria-label="تكلفة الوحدة" data-line="cost" value="${cost}" required>
                <span class="line-total" data-line="total">0 ₪</span>
                <button type="button" class="icon-btn" data-line="remove" aria-label="حذف الصنف">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>`;
    }

    function addLine(values) {
        $("purchaseLines").insertAdjacentHTML("beforeend", lineMarkup(values));
        window.lucide?.createIcons();
        updatePurchaseTotal();
    }

    function readLines() {
        return [...document.querySelectorAll(".purchase-line")].map(line => ({
            element: line,
            productId: line.querySelector('[data-line="product"]').value,
            quantity: Number(line.querySelector('[data-line="quantity"]').value),
            cost: Number(line.querySelector('[data-line="cost"]').value),
            costText: line.querySelector('[data-line="cost"]').value
        }));
    }

    function updatePurchaseTotal() {
        let total = 0;
        readLines().forEach(line => {
            const amount = (line.quantity > 0 && line.cost >= 0) ? line.quantity * line.cost : 0;
            line.element.querySelector('[data-line="total"]').textContent = money(amount);
            total += amount;
        });
        $("purchaseTotal").textContent = money(total);

        const lines = document.querySelectorAll(".purchase-line");
        lines.forEach(line => { line.querySelector('[data-line="remove"]').disabled = lines.length === 1; });
    }

    // lines: [{ productId, quantity, cost }]
    function openPurchaseDialog({ supplierId = "", lines = [] } = {}) {
        if (!suppliers.length) {
            showToast("أضف مورداً أولاً، ثم سجّل مشترياته.", "info");
            openSupplierDialog();
            return;
        }

        $("purchaseForm").reset();
        $("purchaseDate").value = today();
        $("purchaseDate").max = today();
        $("purchaseSupplier").value = supplierId;
        $("purchaseLines").innerHTML = "";
        (lines.length ? lines : [{}]).forEach(line => addLine(line));
        document.querySelectorAll("#purchaseForm .is-invalid").forEach(field => field.classList.remove("is-invalid"));

        openDialog("purchaseModal");
    }

    function submitPurchase(event) {
        event.preventDefault();

        const supplierId = $("purchaseSupplier").value;
        const date = $("purchaseDate").value;
        const lines = readLines();

        let problem = "";
        if (!supplierId) problem = "اختر المورد.";
        else if (!date || date > today()) problem = "اختر تاريخ الشراء، اليوم أو قبله.";
        else if (lines.some(line => !line.productId)) problem = "اختر الصنف في كل سطر، أو احذف السطر الفارغ.";
        else if (lines.some(line => !Number.isInteger(line.quantity) || line.quantity <= 0)) problem = "الكمية عدد صحيح أكبر من صفر.";
        else if (lines.some(line => line.costText === "" || !(line.cost >= 0))) problem = "أدخل تكلفة الوحدة لكل صنف.";
        else if (new Set(lines.map(line => line.productId)).size !== lines.length) problem = "الصنف مكرر. اجمع كميته في سطر واحد.";

        lines.forEach(line => {
            line.element.querySelector('[data-line="product"]').classList.toggle("is-invalid", !line.productId);
        });

        if (problem) {
            showToast(problem, "error");
            return;
        }

        const saved = madarRecordPurchase({
            supplierId,
            reference: $("purchaseReference").value.trim(),
            date,
            items: lines.map(({ productId, quantity, cost }) => ({ productId, quantity, cost })),
            status: document.querySelector('input[name="purchaseStatus"]:checked').value,
            notes: $("purchaseNotes").value.trim()
        }, EMPLOYEE);

        if (!saved) {
            showToast("تعذّر الحفظ. قد تكون مساحة التخزين ممتلئة، ولم يتغير المخزون.", "error");
            return;
        }

        closeDialog("purchaseModal");
        reload();
        refreshStockIndicators(products);

        const units = saved.items.reduce((total, item) => total + item.quantity, 0);
        showToast(`تم حفظ ${saved.number}: ${units} وحدة أُضيفت إلى المخزون`);
    }

    // ========================================
    // Purchase details
    // ========================================

    function showDetails(number) {
        const purchase = purchases.find(item => item.number === number);
        if (!purchase) return;

        const status = MADAR_PURCHASE_STATUS[purchase.status];
        const supplier = supplierById(purchase.supplierId);
        const rows = purchase.items.map(item => `
            <tr>
                <td class="cell-strong">${escapeHtml(item.name)}</td>
                <td class="cell-num">${item.quantity}</td>
                <td class="cell-num">${money(item.cost)}</td>
                <td class="cell-num">${money(item.quantity * item.cost)}</td>
            </tr>`).join("");

        $("purchaseDetail").innerHTML = `
            <h2 id="purchaseDetailTitle">فاتورة شراء <bdi>${escapeHtml(purchase.number)}</bdi></h2>
            <p class="modal-lead">${escapeHtml(supplier?.name ?? "مورد محذوف")}${supplier?.phone ? ` · <bdi>${escapeHtml(supplier.phone)}</bdi>` : ""}</p>

            <dl class="detail-meta">
                <div><dt>تاريخ الشراء</dt><dd><bdi>${madarDisplayDate(purchase.date)}</bdi></dd></div>
                <div><dt>رقم فاتورة المورد</dt><dd><bdi>${escapeHtml(purchase.reference || "—")}</bdi></dd></div>
                <div><dt>الدفع</dt><dd>${statusBadge(status.tone, status.label)}</dd></div>
            </dl>

            <div class="table-wrapper">
                <table class="table">
                    <thead>
                        <tr>
                            <th scope="col">الصنف</th>
                            <th scope="col">الكمية</th>
                            <th scope="col">تكلفة الوحدة</th>
                            <th scope="col">المبلغ</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                    <tfoot>
                        <tr><td colspan="3">الإجمالي</td><td class="cell-num">${money(purchase.total)}</td></tr>
                    </tfoot>
                </table>
            </div>

            ${purchase.notes ? `<p class="modal-lead">${escapeHtml(purchase.notes)}</p>` : ""}

            <div class="form-actions">
                ${purchase.status === "due" ? `<button type="button" class="btn btn-primary" data-action="pay" data-number="${escapeHtml(purchase.number)}">
                    <i data-lucide="circle-check"></i>
                    تسجيل الدفع
                </button>` : ""}
                <button type="button" class="btn btn-secondary" data-dialog-close>إغلاق</button>
            </div>`;

        window.lucide?.createIcons();
        openDialog("purchaseDetailModal");
    }

    // ========================================
    // Payments
    // ========================================

    function setPurchaseStatus(number, status) {
        const list = madarReadJSON(MADAR_PURCHASES_KEY);
        const purchase = list.find(item => item.number === number);
        if (!purchase) return false;
        purchase.status = status;
        return madarSaveAll([[MADAR_PURCHASES_KEY, list]]);
    }

    function markPaid(number) {
        if (!setPurchaseStatus(number, "paid")) {
            showToast("تعذّر حفظ الدفع.", "error");
            return;
        }
        closeDialog("purchaseDetailModal");
        reload();
        showToast(`تم تسجيل دفع ${number}`, "success", {
            label: "تراجع",
            onClick: () => {
                setPurchaseStatus(number, "due");
                reload();
            }
        });
    }

    // ========================================
    // Supplier dialog
    // ========================================

    function openSupplierDialog(id = null) {
        editingSupplierId = id;
        const supplier = id ? supplierById(id) : null;

        $("supplierForm").reset();
        $("supplierModalTitle").textContent = supplier ? "تعديل بيانات المورد" : "مورد جديد";
        $("supplierSubmit").lastChild.textContent = supplier ? " حفظ التعديلات" : " إضافة المورد";

        if (supplier) {
            $("supplierName").value = supplier.name;
            $("supplierPhone").value = supplier.phone;
            $("supplierSupplies").value = supplier.supplies || "";
            $("supplierNotes").value = supplier.notes || "";
        }

        openDialog("supplierModal");
    }

    function submitSupplier(event) {
        event.preventDefault();

        const name = $("supplierName").value.trim();
        const phone = $("supplierPhone").value.replace(/\s/g, "");

        if (!name) {
            showToast("اكتب اسم المورد.", "error");
            return;
        }
        if (!/^0\d{9}$/.test(phone)) {
            showToast("رقم الجوال 10 أرقام ويبدأ بـ 0.", "error");
            return;
        }
        if (suppliers.some(supplier => supplier.id !== editingSupplierId && supplier.name === name)) {
            showToast("يوجد مورد بهذا الاسم.", "error");
            return;
        }

        const values = {
            name,
            phone,
            supplies: $("supplierSupplies").value.trim(),
            notes: $("supplierNotes").value.trim()
        };

        const list = madarReadJSON(MADAR_SUPPLIERS_KEY);
        if (editingSupplierId) {
            Object.assign(list.find(supplier => supplier.id === editingSupplierId), values);
        } else {
            list.push({ id: `sup-${Date.now()}`, ...values });
        }

        if (!madarSaveAll([[MADAR_SUPPLIERS_KEY, list]])) {
            showToast("تعذّر حفظ المورد. قد تكون مساحة التخزين ممتلئة.", "error");
            return;
        }

        closeDialog("supplierModal");
        reload();
        showToast(editingSupplierId ? `تم حفظ بيانات ${name}` : `تمت إضافة ${name}`);
    }

    // ========================================
    // Demo data
    // ========================================

    function clearDemo() {
        const demoPurchases = purchases.filter(purchase => purchase.isDemo).length;
        const usedSuppliers = new Set(purchases.filter(purchase => !purchase.isDemo).map(purchase => purchase.supplierId));
        const demoSuppliers = suppliers.filter(supplier => supplier.isDemo && !usedSuppliers.has(supplier.id)).length;

        const confirmed = confirm(
            `سيُحذف ${demoPurchases} من فواتير الشراء التجريبية و${demoSuppliers} من الموردين التجريبيين.\n` +
            "مشترياتك وكمياتها في المخزون تبقى كما هي.");
        if (!confirmed) return;

        const ok = madarSaveAll([
            [MADAR_PURCHASES_KEY, madarReadJSON(MADAR_PURCHASES_KEY).filter(purchase => !purchase.isDemo)],
            [MADAR_SUPPLIERS_KEY, madarReadJSON(MADAR_SUPPLIERS_KEY)
                .filter(supplier => !supplier.isDemo || usedSuppliers.has(supplier.id))]
        ]);

        if (!ok) {
            showToast("تعذّر مسح البيانات التجريبية.", "error");
            return;
        }
        reload();
        showToast("تم مسح البيانات التجريبية");
    }

    // ========================================
    // Load and events
    // ========================================

    function reload() {
        ({ products } = madarLoadStock());
        suppliers = madarLoadSuppliers();
        purchases = madarLoadPurchases();

        renderSupplierOptions();
        renderTiles();
        renderReorder();
        renderTable();
    }

    function selectSupplier(id) {
        $("supplierFilter").value = $("supplierFilter").value === id ? "" : id;
        renderTable();
    }

    function bindEvents() {
        $("newPurchaseBtn").addEventListener("click", () => openPurchaseDialog());
        $("newSupplierBtn").addEventListener("click", () => openSupplierDialog());
        $("clearDemoPurchasesBtn").addEventListener("click", clearDemo);

        $("purchasesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            if (!button) {
                const row = event.target.closest("tr[data-number]");
                if (row && !event.target.closest(".menu")) showDetails(row.dataset.number);
                return;
            }

            const { action, number } = button.dataset;
            const purchase = purchases.find(item => item.number === number);

            if (action === "view") showDetails(number);
            if (action === "pay") markPaid(number);
            if (action === "repeat" && purchase) {
                openPurchaseDialog({
                    supplierId: purchase.supplierId,
                    lines: purchase.items
                        .filter(item => products.some(product => product.id === item.productId))
                        .map(({ productId, quantity, cost }) => ({ productId, quantity, cost }))
                });
            }
        });

        $("purchasesTableBody").addEventListener("keydown", event => {
            const row = event.target.closest?.("tr[data-number]");
            if (!row || event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            showDetails(row.dataset.number);
        });

        $("purchaseDetail").addEventListener("click", event => {
            const button = event.target.closest('[data-action="pay"]');
            if (button) markPaid(button.dataset.number);
        });

        document.querySelectorAll("[data-purchase-filter]").forEach(chip => {
            chip.addEventListener("click", () => {
                statusFilter = chip.dataset.purchaseFilter;
                renderTable();
            });
        });

        $("dueTile").addEventListener("click", () => {
            statusFilter = statusFilter === "due" ? "" : "due";
            renderTable();
        });

        $("purchaseSearch").addEventListener("input", renderTable);
        $("supplierFilter").addEventListener("change", renderTable);
        $("purchaseDateFilter").addEventListener("change", renderTable);

        $("reorderList").addEventListener("click", event => {
            const button = event.target.closest("[data-order]");
            if (!button) return;
            const product = products.find(item => item.id === button.dataset.order);
            if (!product) return;
            openPurchaseDialog({
                supplierId: lastSupplierOf(product.id),
                lines: [{ productId: product.id, quantity: suggestedQuantity(product), cost: lastCostOf(product.id) }]
            });
        });

        $("supplierList").addEventListener("click", event => {
            const pick = event.target.closest("[data-supplier]");
            if (pick) selectSupplier(pick.dataset.supplier);

            const action = event.target.closest("[data-supplier-action]");
            if (!action) return;
            if (action.dataset.supplierAction === "edit") openSupplierDialog(action.dataset.id);
            if (action.dataset.supplierAction === "order") openPurchaseDialog({ supplierId: action.dataset.id });
        });

        $("addLineBtn").addEventListener("click", () => {
            addLine();
            document.querySelector(".purchase-line:last-child select")?.focus();
        });

        $("purchaseLines").addEventListener("input", updatePurchaseTotal);
        $("purchaseLines").addEventListener("change", event => {
            const select = event.target.closest('[data-line="product"]');
            if (select) {
                select.classList.remove("is-invalid");
                // Fill in the last price paid when the cost is still empty.
                const cost = select.closest(".purchase-line").querySelector('[data-line="cost"]');
                if (cost.value === "") cost.value = lastCostOf(select.value);
            }
            updatePurchaseTotal();
        });
        $("purchaseLines").addEventListener("click", event => {
            const remove = event.target.closest('[data-line="remove"]');
            if (!remove || document.querySelectorAll(".purchase-line").length === 1) return;
            remove.closest(".purchase-line").remove();
            updatePurchaseTotal();
        });

        $("purchaseForm").addEventListener("submit", submitPurchase);
        $("supplierForm").addEventListener("submit", submitSupplier);

        window.addEventListener("storage", event => {
            if ([MADAR_PURCHASES_KEY, MADAR_SUPPLIERS_KEY, MADAR_PRODUCTS_KEY].includes(event.key)) reload();
        });
    }

    bindEvents();
    reload();

})();
