"use strict";

// Purchases and suppliers screen, on api/purchases.php and api/suppliers.php.
// Recording a purchase adds its quantities to the stock on the server.
// Depends on catalog.js (madarIsoDaysAgo, madarDisplayDate), sale.js
// (madarSaleSender, madarNewKey: a retry never records a purchase twice) and
// script.js ($, showToast, emptyState, statusBadge, escapeHtml,
// formatCurrency, openDialog, closeDialog, refreshStockIndicators,
// RING_CIRCUMFERENCE).

(() => {

    const SEARCH_DELAY_MS = 250;
    const STATUS = {
        paid: { label: "مدفوعة", tone: "success" },
        due: { label: "آجلة", tone: "warning" },
        cancelled: { label: "ملغاة", tone: "danger" }
    };

    let purchases = [];     // The page of the list on screen.
    let counts = { all: 0, paid: 0, due: 0, cancelled: 0 };
    let amounts = { paid: 0, due: 0 };
    let hasMore = false;
    let loadError = "";
    let turn = 0;

    let suppliers = [];
    let products = [];      // Active products that hold stock.
    let last = new Map();   // product id -> {supplier_id, cost} of its last purchase.

    let statusFilter = "";
    let editingSupplierId = null;
    let actingOn = null;    // The purchase being paid or cancelled.

    const purchaseWord = n => (n === 1 ? "فاتورة شراء واحدة" : n === 2 ? "فاتورتا شراء" : n <= 10 ? `${n} فواتير شراء` : `${n} فاتورة شراء`);
    const itemWord = n => (n === 1 ? "صنف واحد" : n === 2 ? "صنفان" : n <= 10 ? `${n} أصناف` : `${n} صنفاً`);
    const today = () => madarIsoDaysAgo(0);
    const supplierById = id => suppliers.find(supplier => supplier.id === id);
    const productById = id => products.find(product => product.id === id);
    const money = value => formatCurrency(Math.round(value * 100) / 100);
    const quantityText = (quantity, unit) => `${formatNumber(quantity)}${unit && unit !== "حبة" ? ` ${unit}` : ""}`;

    // As the database rounds it: thousandths by agorot, to whole agorot.
    const lineTotal = (quantity, cost) => Math.round(Math.round(quantity * 1000) * Math.round(cost * 100) / 1000) / 100;

    const canPay = purchase => purchase.status === "due" && madarCan("purchases.pay");
    const canCancel = purchase => purchase.status !== "cancelled" && madarCan("purchases.cancel");

    // "شركة الأمين للتوزيع" -> "أ": skips words like شركة and مؤسسة, and "ال".
    const GENERIC_WORDS = ["شركة", "مؤسسة", "موزع", "مستلزمات", "مكتب", "محل", "مصنع"];
    function supplierInitial(name) {
        const words = name.trim().split(/\s+/);
        const word = words.find(item => !GENERIC_WORDS.includes(item)) ?? words[0] ?? "";
        return word.replace(/^ال(?=.)/, "").replace(/^ا/, "أ").charAt(0);
    }

    // ========================================
    // Loading
    // ========================================

    const filters = () => ({
        from: { week: madarIsoDaysAgo(6), month: `${today().slice(0, 7)}-01` }[$("purchaseDateFilter").value] ?? "",
        supplier: $("supplierFilter").value,
        status: statusFilter,
        q: $("purchaseSearch").value.trim()
    });

    async function loadPurchases({ more = false } = {}) {
        const current = ++turn;
        const query = new URLSearchParams({ action: "list" });
        for (const [key, value] of Object.entries(filters())) if (value) query.set(key, value);
        if (more) query.set("before", purchases.at(-1).id);

        $("morePurchases").disabled = true;
        try {
            const data = await madarApi(`purchases.php?${query}`, { quiet: true });
            if (current !== turn) return;   // The filters changed meanwhile.
            purchases = more ? [...purchases, ...data.items] : data.items;
            ({ counts, amounts, more: hasMore } = data);
            loadError = "";
        } catch (error) {
            if (current !== turn) return;
            if (more) {
                showToast(error.message, "error");
            } else {
                purchases = [];
                hasMore = false;
                loadError = error.message;
            }
        }
        $("morePurchases").disabled = false;
        renderTable();
    }

    // The tiles, the suppliers and the products to order.
    async function loadSides() {
        try {
            const [summary, supplierList, productList] = await Promise.all([
                madarApi("purchases.php?action=summary", { quiet: true }),
                madarApi("suppliers.php?action=list", { quiet: true }),
                madarApi("products.php?action=list", { quiet: true })
            ]);
            suppliers = supplierList;
            products = productList.filter(product => product.kind !== "drink");
            last = new Map(summary.last.map(row => [row.product_id, row]));

            fillPayments("purchasePayment", summary.payments);
            fillPayments("payMethod", summary.payments);
            renderSupplierOptions();
            renderTiles(summary);
            renderReorder();
            renderSuppliers();
        } catch (error) {
            const message = emptyState("تعذّر التحميل", error.message);
            if (!suppliers.length) $("supplierList").innerHTML = `<li>${message}</li>`;
            if (!products.length) $("reorderList").innerHTML = message;
        }
        window.lucide?.createIcons();
    }

    const reload = () => Promise.all([loadSides(), loadPurchases()]);

    function fillPayments(id, payments) {
        const chosen = $(id).value;
        $(id).replaceChildren(...payments.map(({ code, name }) => new Option(name, code)));
        if (payments.some(({ code }) => code === chosen)) $(id).value = chosen;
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

    // At or under the minimum, the emptiest first, as in the bell.
    const toReorder = () => products
        .filter(product => product.quantity === 0 || product.quantity <= product.minimum)
        .sort((a, b) => a.quantity - b.quantity || a.id - b.id);

    function renderTiles({ month, due }) {
        const active = suppliers.filter(supplier => supplier.active);
        const reorder = toReorder();

        $("monthTotal").textContent = money(month.amount);
        $("monthCaption").textContent = month.count ? purchaseWord(month.count) : "لا مشتريات هذا الشهر";

        $("dueTotal").textContent = money(due.amount);
        $("dueCaption").textContent = due.count
            ? `${purchaseWord(due.count)} لدى ${due.suppliers === 1 ? "مورد واحد" : due.suppliers === 2 ? "موردَين" : `${due.suppliers} موردين`}`
            : "لا مبالغ آجلة";

        $("supplierCount").textContent = active.length;
        $("supplierCaption").textContent = `${month.suppliers} تعاملت معهم هذا الشهر`;

        $("reorderCount").textContent = reorder.length;
        $("reorderCaption").textContent = reorder.length ? "عند الحد الأدنى أو تحته" : "المخزون فوق الحد الأدنى";

        setRing("month", month.amount ? month.paid / month.amount : 0);
        setRing("due", month.amount ? due.amount / month.amount : (due.count ? 1 : 0));
        setRing("suppliers", active.length ? month.suppliers / active.length : 0);
        setRing("reorder", products.length ? reorder.length / products.length : 0);
    }

    // ========================================
    // Table
    // ========================================

    const itemsSummary = purchase =>
        purchase.items.map(item => `${item.name} ×${quantityText(item.quantity, item.unit)}`).join("، ");

    function purchaseRow(purchase) {
        const status = STATUS[purchase.status];
        const number = escapeHtml(purchase.number);
        const summary = escapeHtml(itemsSummary(purchase));

        const actions = [
            ["view", "file-text", "عرض التفاصيل"],
            canPay(purchase) ? ["pay", "circle-check", "تسجيل الدفع"] : null,
            madarCan("purchases.manage") ? ["repeat", "repeat", "طلب الأصناف نفسها"] : null,
            canCancel(purchase) ? ["cancel", "ban", "إلغاء الفاتورة", "danger"] : null
        ].filter(Boolean);

        return `
            <tr data-id="${purchase.id}" tabindex="0">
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
                            <strong>${escapeHtml(purchase.supplier)}</strong>
                            <small class="cell-items" title="${summary}">${summary}</small>
                        </span>
                    </div>
                </td>
                <td>
                    <div class="cell-amount">
                        ${statusBadge(status.tone, status.label)}
                        <span class="cell-num">${money(purchase.total)} <small class="cell-muted">${itemWord(purchase.items.length)}</small></span>
                    </div>
                </td>
                <td>
                    <div class="menu">
                        <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                            aria-label="خيارات فاتورة الشراء ${number}">
                            <i data-lucide="ellipsis"></i>
                        </button>
                        <div class="menu-list" role="menu" hidden>
                            ${actions.map(([action, icon, label, tone]) => `
                                <button type="button" class="menu-item${tone ? ` ${tone}` : ""}" role="menuitem"
                                    data-action="${action}" data-id="${purchase.id}">
                                    <i data-lucide="${icon}"></i>
                                    ${label}
                                </button>`).join("")}
                        </div>
                    </div>
                </td>
            </tr>`;
    }

    function renderChips() {
        document.querySelectorAll("[data-purchase-count]").forEach(count => {
            count.textContent = counts[count.dataset.purchaseCount];
        });

        document.querySelectorAll("[data-purchase-filter]").forEach(chip => {
            const active = chip.dataset.purchaseFilter === statusFilter;
            chip.classList.toggle("active", active);
            chip.setAttribute("aria-pressed", String(active));
        });

        $("dueTile").setAttribute("aria-pressed", String(statusFilter === "due"));
    }

    function renderTable() {
        const body = $("purchasesTableBody");

        if (purchases.length) {
            body.innerHTML = purchases.map(purchaseRow).join("");
        } else {
            const isFiltered = Object.values(filters()).some(Boolean);
            const message = loadError
                ? emptyState("تعذّر تحميل المشتريات", loadError)
                : isFiltered
                    ? emptyState("لا توجد مشتريات مطابقة", "جرّب كلمة أخرى، أو اختر «كل الموردين» و«كل التواريخ».")
                    : emptyState("لا توجد مشتريات بعد", madarCan("purchases.manage")
                        ? "سجّل أول فاتورة شراء من «تسجيل مشتريات»، وتُضاف كمياتها إلى المخزون."
                        : "تظهر هنا فواتير الشراء التي يسجلها مسؤول المخزون.");
            body.innerHTML = `<tr class="empty"><td colspan="4">${message}</td></tr>`;
        }

        // Cancelled purchases are counted, but never in the sum.
        const sum = statusFilter ? amounts[statusFilter] : amounts.paid + amounts.due;
        $("displayedPurchases").textContent = !purchases.length
            ? "لا توجد نتائج"
            : statusFilter === "cancelled"
                ? `${purchaseWord(counts.cancelled)} ملغاة`
                : `${purchaseWord(statusFilter ? counts[statusFilter] : counts.all)} · المجموع ${money(sum)}`;
        $("morePurchases").hidden = !hasMore;

        renderChips();
        window.lucide?.createIcons();
    }

    // ========================================
    // Side panel: reorder and suppliers
    // ========================================

    // Enough to reach twice the minimum.
    const suggestedQuantity = product => Math.max(1, Math.ceil(product.minimum * 2 - product.quantity));

    function renderReorder() {
        const alerts = toReorder();
        const shown = alerts.slice(0, 5);

        if (!alerts.length) {
            $("reorderLead").textContent = "كل الأصناف فوق حدها الأدنى";
            $("reorderList").innerHTML = emptyState("لا شيء يحتاج طلباً الآن", "تظهر هنا الأصناف حين تصل إلى حدها الأدنى.");
            return;
        }

        $("reorderLead").textContent = "أصناف عند حدها الأدنى، مع آخر مورد لكل منها";
        $("reorderList").innerHTML = shown.map(product => {
            const tone = product.quantity === 0 ? "danger" : "warning";
            const supplier = supplierById(last.get(product.id)?.supplier_id);
            return `
                <div class="attention-item${madarCan("purchases.manage") ? " has-action" : ""}">
                    <span class="qty-box ${tone}" aria-hidden="true">${formatNumber(product.quantity)}</span>
                    <div>
                        <div class="attention-row">
                            <h3>${escapeHtml(product.name)}</h3>
                        </div>
                        <small class="attention-note">${supplier ? escapeHtml(supplier.name) : "لا مورد سابق"}، الحد الأدنى ${formatNumber(product.minimum)}</small>
                    </div>
                    ${madarCan("purchases.manage") ? `<button type="button" class="btn btn-secondary btn-sm" data-order="${product.id}"
                        aria-label="طلب ${escapeHtml(product.name)}">
                        <i data-lucide="shopping-basket"></i>
                        طلب ${formatNumber(suggestedQuantity(product))}
                    </button>` : ""}
                </div>`;
        }).join("") + (alerts.length > shown.length
            ? `<a class="btn btn-ghost btn-sm" href="inventory.html">و${alerts.length - shown.length} أخرى في المخزون</a>`
            : "");
    }

    function supplierActions(supplier) {
        const manage = madarCan("suppliers.manage");
        return [
            madarCan("purchases.manage") && supplier.active ? ["order", "shopping-basket", "تسجيل مشتريات منه"] : null,
            manage ? ["edit", "pencil", "تعديل البيانات"] : null,
            manage && !supplier.active ? ["enable", "circle-check", "إعادة التفعيل"] : null,
            manage && supplier.active && supplier.used ? ["disable", "ban", "تعطيل", "danger"] : null,
            manage && !supplier.used ? ["delete", "trash-2", "حذف", "danger"] : null
        ].filter(Boolean).map(([action, icon, label, tone]) => `
            <button type="button" class="menu-item${tone ? ` ${tone}` : ""}" role="menuitem"
                data-supplier-action="${action}" data-id="${supplier.id}">
                <i data-lucide="${icon}"></i>
                ${label}
            </button>`).join("");
    }

    const invoicesOf = supplier => {
        const n = supplier.purchases;
        return n ? `${n} ${n === 1 ? "فاتورة" : n === 2 ? "فاتورتان" : n <= 10 ? "فواتير" : "فاتورة"}` : "لا فواتير";
    };

    function renderSuppliers() {
        const selected = Number($("supplierFilter").value);
        const search = $("supplierSearch").value.trim().toLocaleLowerCase("ar");
        const shown = suppliers.filter(supplier =>
            `${supplier.name} ${supplier.phone} ${supplier.supplies}`.toLocaleLowerCase("ar").includes(search));

        if (!shown.length) {
            $("supplierList").innerHTML = `<li>${suppliers.length
                ? emptyState("لا يوجد مورد مطابق", "جرّب اسماً أو رقماً آخر.")
                : emptyState("لا يوجد موردون", madarCan("suppliers.manage")
                    ? "أضف مورداً من «مورد جديد» لتسجل مشترياته." : "يضيفهم مسؤول المخزون.")}</li>`;
            window.lucide?.createIcons();
            return;
        }

        $("supplierList").innerHTML = shown.map(supplier => {
            const isSelected = selected === supplier.id;
            const phone = escapeHtml(supplier.phone);
            return `
                <li class="supplier-item${isSelected ? " is-selected" : ""}">
                    <div class="supplier-row">
                        <button type="button" class="supplier-pick" data-supplier="${supplier.id}"
                            aria-pressed="${isSelected}">
                            <span class="thumb is-initial" aria-hidden="true">${escapeHtml(supplierInitial(supplier.name))}</span>
                            <span>
                                <span class="supplier-name">${escapeHtml(supplier.name)}</span>
                                <small>${supplier.active ? "" : "معطّل · "}${escapeHtml(supplier.supplies || "—")} · <bdi>${phone}</bdi></small>
                            </span>
                        </button>
                        <span class="supplier-owed${supplier.owed ? "" : " is-clear"}">
                            ${supplier.owed ? `${money(supplier.owed)}<small class="cell-muted"> مستحق</small>` : invoicesOf(supplier)}
                        </span>
                        <div class="menu">
                            <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                                aria-label="خيارات ${escapeHtml(supplier.name)}">
                                <i data-lucide="ellipsis"></i>
                            </button>
                            <div class="menu-list" role="menu" hidden>
                                ${phone ? `<a class="menu-item" role="menuitem" href="tel:${phone}">
                                    <i data-lucide="phone"></i>
                                    اتصال
                                </a>` : ""}
                                ${supplierActions(supplier)}
                            </div>
                        </div>
                    </div>
                </li>`;
        }).join("");
        window.lucide?.createIcons();
    }

    function renderSupplierOptions() {
        const fill = (id, first, list) => {
            const chosen = $(id).value;
            $(id).replaceChildren(new Option(first, ""), ...list.map(({ id: value, name }) => new Option(name, value)));
            $(id).value = chosen;
            if ($(id).selectedIndex < 0) $(id).value = "";
        };
        fill("supplierFilter", "كل الموردين", suppliers);
        fill("purchaseSupplier", "اختر المورد", suppliers.filter(supplier => supplier.active));
    }

    // ========================================
    // Purchase dialog
    // ========================================

    const sender = madarSaleSender({
        api: "purchases.php",
        storageName: "purchasePending",
        onState: updateForm,
        onDone: (purchase, { resumed } = {}) => {
            closeDialog("purchaseModal");
            showToast(resumed
                ? `فاتورة الشراء ${purchase.number} كانت قد سُجّلت، وكمياتها في المخزون.`
                : `تم حفظ ${purchase.number}، وأُضيف ${itemWord(purchase.items.length)} إلى المخزون`);
            refreshStockIndicators();
            reload();
        },
        onFailed: (error, isLost) => { if (!isLost) showFormError(error.message); },
        onUnlocked: () => showFormError("لم تُسجَّل الفاتورة. يمكنك تعديلها.")
    });

    const chosenStatus = () => document.querySelector('input[name="purchaseStatus"]:checked').value;

    function showFormError(message) {
        $("purchaseFormError").textContent = message;
        $("purchaseFormError").hidden = !message;
    }

    // After a change in the sending: a lost purchase can only be sent again.
    function updateForm() {
        const { isLocked, isSending } = sender;
        $("purchaseFields").disabled = isLocked || isSending;
        $("purchaseSubmit").disabled = isSending;
        $("purchaseSubmitText").textContent = isSending
            ? (isLocked ? "جارٍ التحقق…" : "جارٍ الحفظ…")
            : isLocked ? "إعادة المحاولة" : "حفظ وإضافة إلى المخزون";
        $("unlockPurchase").hidden = !isLocked;
        $("unlockPurchase").disabled = isSending;
        if (isLocked) showFormError("لم يصل رد الخادم، وقد تكون الفاتورة سُجّلت. أعد المحاولة: لن تُسجَّل مرتين.");
    }

    function lineMarkup({ product_id: productId, quantity = "", cost = "" } = {}) {
        const options = [...products].sort((a, b) => a.name.localeCompare(b.name, "ar")).map(product =>
            `<option value="${product.id}"${product.id === productId ? " selected" : ""}>${escapeHtml(product.name)} (المتوفر ${escapeHtml(quantityText(product.quantity, product.unit))})</option>`).join("");
        return `
            <div class="purchase-line">
                <select class="select" aria-label="الصنف" data-line="product" required>
                    <option value="">اختر الصنف</option>${options}
                </select>
                <input class="input" type="number" min="0" inputmode="decimal" placeholder="الكمية"
                    aria-label="الكمية" data-line="quantity" value="${escapeHtml(quantity)}" required>
                <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="التكلفة"
                    aria-label="تكلفة الوحدة" data-line="cost" value="${escapeHtml(cost)}" required>
                <span class="line-total" data-line="total">0 ₪</span>
                <button type="button" class="icon-btn" data-line="remove" aria-label="حذف الصنف">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>`;
    }

    function addLine(values) {
        $("purchaseLines").insertAdjacentHTML("beforeend", lineMarkup(values));
        window.lucide?.createIcons();
        updateLines();
    }

    function readLines() {
        return [...document.querySelectorAll(".purchase-line")].map(element => {
            const field = name => element.querySelector(`[data-line="${name}"]`);
            return {
                element,
                field,
                product: productById(Number(field("product").value)),
                quantity: field("quantity").value,
                cost: field("cost").value
            };
        });
    }

    function updateLines() {
        const lines = readLines();
        let total = 0;
        lines.forEach(({ field, product, quantity, cost }) => {
            // Drink supplies can be weighed; the rest is counted in whole pieces.
            field("quantity").step = product?.kind === "supply" ? "0.001" : "1";
            const amount = quantity > 0 && cost >= 0 ? lineTotal(Number(quantity), Number(cost)) : 0;
            field("total").textContent = money(amount);
            total += amount;
            field("remove").disabled = lines.length === 1;
        });
        $("purchaseTotal").textContent = money(total);
    }

    function fitPayment() {
        $("purchasePaymentField").hidden = chosenStatus() !== "paid";
    }

    function fillPurchaseForm({ supplier_id: supplierId, date = today(), reference = "", status = "paid", payment_method: payment, notes = "", lines = [] }) {
        $("purchaseForm").reset();
        $("purchaseDate").max = today();
        $("purchaseDate").value = date;
        $("purchaseSupplier").value = supplierId ?? "";
        $("purchaseReference").value = reference;
        $("purchaseNotes").value = notes;
        document.querySelector(`input[name="purchaseStatus"][value="${status}"]`).checked = true;
        if (payment) $("purchasePayment").value = payment;
        $("purchaseLines").innerHTML = "";
        (lines.length ? lines : [{}]).forEach(addLine);
        fitPayment();
    }

    // lines: [{product_id, quantity, cost}]
    function openPurchaseDialog(values = {}) {
        // A purchase on its way stays as it is.
        if (sender.isLocked || sender.isSending) {
            openDialog("purchaseModal");
            return;
        }
        if (!suppliers.some(supplier => supplier.active)) {
            showToast("أضف مورداً أولاً، ثم سجّل مشترياته.", "info");
            openSupplierDialog();
            return;
        }

        fillPurchaseForm(values);
        showFormError("");
        openDialog("purchaseModal");
    }

    function lineProblem({ product, quantity, cost, field }) {
        if (!product) return "اختر الصنف في كل سطر، أو احذف السطر الفارغ.";
        if (!(quantity > 0) || !field("quantity").validity.valid) {
            return product.kind === "supply"
                ? `كمية ${product.name} رقم أكبر من صفر، بثلاث منازل عشرية على الأكثر.`
                : `كمية ${product.name} عدد صحيح أكبر من صفر.`;
        }
        if (cost === "" || !field("cost").validity.valid) return `أدخل تكلفة ${product.name}، بمنزلتين عشريتين على الأكثر.`;
        return "";
    }

    function submitPurchase(event) {
        event.preventDefault();
        if (sender.isSending) return;
        if (sender.isLocked) {
            sender.retry();
            return;
        }

        const lines = readLines();
        const date = $("purchaseDate").value;
        const status = chosenStatus();
        lines.forEach(({ field, product }) => field("product").classList.toggle("is-invalid", !product));

        const problem = !$("purchaseSupplier").value ? "اختر المورد."
            : !date || date > today() ? "اختر تاريخ الشراء، اليوم أو قبله."
            : lines.map(lineProblem).find(Boolean)
            ?? (new Set(lines.map(line => line.product.id)).size !== lines.length ? "الصنف مكرر. اجمع كميته في سطر واحد." : "");
        showFormError(problem);
        if (problem) return;

        sender.send({
            body: {
                key: madarNewKey(),
                supplier_id: Number($("purchaseSupplier").value),
                date,
                reference: $("purchaseReference").value.trim(),
                status,
                payment_method: status === "paid" ? $("purchasePayment").value : "",
                lines: lines.map(({ product, quantity, cost }) => ({ product_id: product.id, quantity, cost })),
                notes: $("purchaseNotes").value.trim()
            }
        });
    }

    // ========================================
    // Purchase details
    // ========================================

    const purchaseById = id => purchases.find(purchase => purchase.id === id);

    function showDetails(id) {
        const purchase = purchaseById(id);
        if (!purchase) return;

        const status = STATUS[purchase.status];
        const rows = purchase.items.map(item => `
            <tr>
                <td class="cell-strong">${escapeHtml(item.name)}</td>
                <td class="cell-num">${escapeHtml(quantityText(item.quantity, item.unit))}</td>
                <td class="cell-num">${money(item.cost)}</td>
                <td class="cell-num">${money(item.total)}</td>
            </tr>`).join("");

        const meta = [
            ["تاريخ الشراء", `<bdi>${madarDisplayDate(purchase.date)}</bdi>`],
            ["رقم فاتورة المورد", `<bdi>${escapeHtml(purchase.reference || "—")}</bdi>`],
            ["الحالة", statusBadge(status.tone, status.label)],
            ["سجّلها", escapeHtml(purchase.employee)],
            purchase.paid_on ? ["الدفع", `${escapeHtml(purchase.payment)}، <bdi>${madarDisplayDate(purchase.paid_on)}</bdi>`] : null,
            purchase.paid_by && purchase.paid_by !== purchase.employee ? ["سجّل الدفع", escapeHtml(purchase.paid_by)] : null,
            purchase.status === "cancelled"
                ? ["ألغاها", `${escapeHtml(purchase.cancelled_by)}، <bdi>${madarDisplayDate(purchase.cancelled_on)}</bdi>`] : null,
            purchase.status === "cancelled" ? ["سبب الإلغاء", escapeHtml(purchase.cancel_reason)] : null
        ].filter(Boolean);

        $("purchaseDetail").innerHTML = `
            <h2 id="purchaseDetailTitle">فاتورة شراء <bdi>${escapeHtml(purchase.number)}</bdi></h2>
            <p class="modal-lead">${escapeHtml(purchase.supplier)}${purchase.supplier_phone ? ` · <bdi>${escapeHtml(purchase.supplier_phone)}</bdi>` : ""}</p>

            <dl class="detail-meta">
                ${meta.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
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
                ${canPay(purchase) ? `<button type="button" class="btn btn-primary" data-action="pay" data-id="${purchase.id}">
                    <i data-lucide="circle-check"></i>
                    تسجيل الدفع
                </button>` : ""}
                ${canCancel(purchase) ? `<button type="button" class="btn btn-danger" data-action="cancel" data-id="${purchase.id}">إلغاء الفاتورة</button>` : ""}
                <button type="button" class="btn btn-secondary" data-dialog-close>إغلاق</button>
            </div>`;

        window.lucide?.createIcons();
        openDialog("purchaseDetailModal");
    }

    // ========================================
    // Paying and cancelling
    // ========================================

    function setFieldError(name, message) {
        $(`${name}Field`).classList.toggle("is-invalid", Boolean(message));
        $(`${name}Error`).textContent = message;
        $(`${name}Error`).hidden = !message;
    }

    function openPay(purchase) {
        actingOn = purchase;
        $("payForm").reset();
        setFieldError("payDate", "");
        $("payLead").textContent = `فاتورة الشراء ${purchase.number} من ${purchase.supplier}، والمبلغ ${money(purchase.total)}.`;
        $("payDate").min = purchase.date;
        $("payDate").max = $("payDate").value = today();
        closeDialog("purchaseDetailModal");
        openDialog("payModal");
    }

    function openCancel(purchase) {
        actingOn = purchase;
        $("cancelForm").reset();
        setFieldError("cancelReason", "");
        $("cancelTitle").textContent = `إلغاء فاتورة الشراء ${purchase.number}`;
        $("cancelLead").textContent = `تنقص كميات أصنافها من المخزون.${purchase.status === "paid"
            ? ` استرد ${money(purchase.total)} من ${purchase.supplier} بنفسك.` : ""} لا تراجع بعد الإلغاء.`;
        closeDialog("purchaseDetailModal");
        openDialog("cancelModal");
    }

    // Sends one form of a dialog; errorField shows what the server refused.
    async function sendForm({ button, path, body, dialog, errorField, message }) {
        if (button.disabled) return;
        button.disabled = true;
        try {
            await madarApi(path, { body, quiet: true });
            closeDialog(dialog);
            showToast(message);
            await reload();
        } catch (error) {
            setFieldError(errorField, error.message);
        } finally {
            button.disabled = false;
        }
    }

    function submitPay(event) {
        event.preventDefault();
        sendForm({
            button: $("paySubmit"),
            path: "purchases.php?action=pay",
            body: { id: actingOn.id, paid_on: $("payDate").value, payment_method: $("payMethod").value },
            dialog: "payModal",
            errorField: "payDate",
            message: `تم تسجيل دفع ${actingOn.number}`
        });
    }

    async function submitCancel(event) {
        event.preventDefault();
        const reason = $("cancelReason").value.trim();
        if (!reason) {
            setFieldError("cancelReason", "اكتب سبب الإلغاء.");
            $("cancelReason").focus();
            return;
        }
        await sendForm({
            button: $("cancelSubmit"),
            path: "purchases.php?action=cancel",
            body: { id: actingOn.id, reason },
            dialog: "cancelModal",
            errorField: "cancelReason",
            message: `أُلغيت ${actingOn.number} ونقصت كمياتها من المخزون`
        });
        refreshStockIndicators();
    }

    // ========================================
    // Suppliers
    // ========================================

    function openSupplierDialog(id = null) {
        editingSupplierId = id;
        const supplier = id ? supplierById(id) : null;

        $("supplierForm").reset();
        $("supplierFormError").hidden = true;
        $("supplierModalTitle").textContent = supplier ? "تعديل بيانات المورد" : "مورد جديد";
        $("supplierSubmitText").textContent = supplier ? "حفظ التعديلات" : "إضافة المورد";

        if (supplier) {
            $("supplierName").value = supplier.name;
            $("supplierPhone").value = supplier.phone;
            $("supplierSupplies").value = supplier.supplies;
            $("supplierNotes").value = supplier.notes;
        }

        openDialog("supplierModal");
    }

    async function submitSupplier(event) {
        event.preventDefault();
        const button = $("supplierSubmit");
        if (button.disabled) return;

        button.disabled = true;
        $("supplierFormError").hidden = true;
        try {
            const { name } = await madarApi(`suppliers.php?action=${editingSupplierId ? "update" : "create"}`, {
                body: {
                    id: editingSupplierId,
                    name: $("supplierName").value,
                    phone: $("supplierPhone").value,
                    supplies: $("supplierSupplies").value,
                    notes: $("supplierNotes").value
                },
                quiet: true
            });
            closeDialog("supplierModal");
            showToast(editingSupplierId ? `تم حفظ بيانات ${name}` : `تمت إضافة ${name}`);
            await reload();
        } catch (error) {
            $("supplierFormError").textContent = error.message;
            $("supplierFormError").hidden = false;
        } finally {
            button.disabled = false;
        }
    }

    async function changeSupplier(id, action) {
        const supplier = supplierById(id);
        if (action === "delete" && !confirm(`هل تريد حذف المورد "${supplier.name}"؟`)) return;
        try {
            await (action === "delete"
                ? madarApi("suppliers.php?action=delete", { body: { id } })
                : madarApi("suppliers.php?action=set_active", { body: { id, active: action === "enable" } }));
        } catch {
            return; // The toast says why.
        }
        showToast({ delete: "تم حذف", enable: "تم تفعيل", disable: "تم تعطيل" }[action] + ` ${supplier.name}`);
        await reload();
    }

    function selectSupplier(id) {
        $("supplierFilter").value = $("supplierFilter").value === String(id) ? "" : id;
        renderSuppliers();
        loadPurchases();
    }

    // ========================================
    // Events
    // ========================================

    function runAction(action, id) {
        const purchase = purchaseById(id);
        if (!purchase) return;
        if (action === "view") showDetails(id);
        if (action === "pay") openPay(purchase);
        if (action === "cancel") openCancel(purchase);
        if (action === "repeat") {
            openPurchaseDialog({
                supplier_id: purchase.supplier_id,
                // An item disabled since is left out.
                lines: purchase.items.filter(item => productById(item.product_id))
            });
        }
    }

    function bindEvents() {
        $("newPurchaseBtn").addEventListener("click", () => openPurchaseDialog());
        $("newSupplierBtn").addEventListener("click", () => openSupplierDialog());

        $("purchasesTableBody").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            if (button) {
                runAction(button.dataset.action, Number(button.dataset.id));
                return;
            }
            const row = event.target.closest("tr[data-id]");
            if (row && !event.target.closest(".menu")) showDetails(Number(row.dataset.id));
        });

        $("purchasesTableBody").addEventListener("keydown", event => {
            const row = event.target.closest?.("tr[data-id]");
            if (!row || event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            showDetails(Number(row.dataset.id));
        });

        $("purchaseDetail").addEventListener("click", event => {
            const button = event.target.closest("[data-action]");
            if (button) runAction(button.dataset.action, Number(button.dataset.id));
        });

        document.querySelectorAll("[data-purchase-filter]").forEach(chip => {
            chip.addEventListener("click", () => {
                statusFilter = chip.dataset.purchaseFilter;
                loadPurchases();
            });
        });

        $("dueTile").addEventListener("click", () => {
            statusFilter = statusFilter === "due" ? "" : "due";
            loadPurchases();
        });

        let searchTimer = 0;
        $("purchaseSearch").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadPurchases, SEARCH_DELAY_MS);
        });
        $("supplierSearch").addEventListener("input", renderSuppliers);
        $("supplierFilter").addEventListener("change", () => {
            renderSuppliers();
            loadPurchases();
        });
        $("purchaseDateFilter").addEventListener("change", () => loadPurchases());
        $("morePurchases").addEventListener("click", () => loadPurchases({ more: true }));

        $("reorderList").addEventListener("click", event => {
            const button = event.target.closest("[data-order]");
            const product = button && productById(Number(button.dataset.order));
            if (!product) return;
            const { supplier_id: supplierId, cost } = last.get(product.id) ?? {};
            openPurchaseDialog({
                supplier_id: supplierId,
                lines: [{ product_id: product.id, quantity: suggestedQuantity(product), cost }]
            });
        });

        $("supplierList").addEventListener("click", event => {
            const pick = event.target.closest("[data-supplier]");
            if (pick) selectSupplier(Number(pick.dataset.supplier));

            const button = event.target.closest("[data-supplier-action]");
            if (!button) return;
            const { supplierAction: action } = button.dataset;
            const id = Number(button.dataset.id);
            if (action === "edit") openSupplierDialog(id);
            else if (action === "order") openPurchaseDialog({ supplier_id: id });
            else changeSupplier(id, action);
        });

        $("addLineBtn").addEventListener("click", () => {
            addLine();
            document.querySelector(".purchase-line:last-child select")?.focus();
        });

        $("purchaseLines").addEventListener("input", updateLines);
        $("purchaseLines").addEventListener("change", event => {
            const select = event.target.closest('[data-line="product"]');
            if (select) {
                select.classList.remove("is-invalid");
                // Fill in the last price paid when the cost is still empty.
                const cost = select.closest(".purchase-line").querySelector('[data-line="cost"]');
                if (cost.value === "") cost.value = last.get(Number(select.value))?.cost ?? "";
            }
            updateLines();
        });
        $("purchaseLines").addEventListener("click", event => {
            const remove = event.target.closest('[data-line="remove"]');
            if (!remove || document.querySelectorAll(".purchase-line").length === 1) return;
            remove.closest(".purchase-line").remove();
            updateLines();
        });

        document.querySelectorAll('input[name="purchaseStatus"]').forEach(input => input.addEventListener("change", fitPayment));
        $("purchaseForm").addEventListener("submit", submitPurchase);
        $("unlockPurchase").addEventListener("click", () => sender.unlock());
        $("supplierForm").addEventListener("submit", submitSupplier);
        $("payForm").addEventListener("submit", submitPay);
        $("cancelForm").addEventListener("submit", submitCancel);

        // Another employee may have changed something meanwhile.
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && purchases.length <= 50 && !document.querySelector(".modal-overlay.show")) reload();
        });
    }

    bindEvents();
    madarUserReady.then(async () => {
        $("newPurchaseBtn").hidden = !madarCan("purchases.manage");
        $("newSupplierBtn").hidden = !madarCan("suppliers.manage");
        await reload();
        // A purchase whose reply was lost before the page was closed.
        if (madarCan("purchases.manage")) {
            await sender.resume(({ body }) => {
                fillPurchaseForm(body);
                openDialog("purchaseModal");
            });
        }
    });

})();
