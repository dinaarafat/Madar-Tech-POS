"use strict";

// ========================================
// INVENTORY - MADAR TECH
// Depends on script.js (showToast, emptyState, stockAlert, statusBadge,
// openDialog, closeDialog, RING_CIRCUMFERENCE) and catalog.js (MADAR_CATALOG).
// Wrapped in a function so its names never clash with script.js globals.
// ========================================

(() => {

const $ = id => document.getElementById(id);

const PRODUCTS_KEY = "madarProducts";
const MOVEMENTS_KEY = "madarMovements";

const movementNames = {
    purchase: "وارد (شراء)",
    sale: "مباع",
    return: "مرتجع",
    damaged: "تالف",
    internal: "استهلاك داخلي"
};

const MOVEMENT_TONES = {
    purchase: "success",
    return: "success",
    sale: "info",
    damaged: "danger",
    internal: ""
};

const INCOMING = ["purchase", "return"];
const OUTGOING = ["sale", "damaged", "internal"];

const priceFormatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = value => `${priceFormatter.format(value)} ₪`;

// 2026-12-14 -> 14/12/2026, as on the dashboard.
const displayDate = iso => iso.split("-").reverse().join("/");

// ========================================
// Demo data: the cashier's catalog, seeded once on first open.
// Every seeded record carries isDemo so it can be cleared on its own.
// ========================================

// id: [quantity, minimum]
const DEMO_STOCK = {
    "tea": [4, 10], "coffee": [3, 10], "nescafe": [22, 10],
    "chips-ketchup": [15, 8], "chips-cheese": [12, 8], "chips-salt": [9, 8],
    "pringles-onion": [6, 6], "pringles-paprika": [18, 8],
    "milka-plain": [36, 12], "milka-hazelnut": [20, 12], "milka-oreo": [14, 12], "milka-strawberry": [16, 12],
    "m-and-m-chocolate": [25, 10], "m-and-m-pistachio": [30, 10], "lavia": [40, 15],
    "cadbury-bubbly": [11, 10], "cadbury-milk": [13, 10], "kinder": [24, 10],
    "noodles-chicken": [0, 6], "noodles-vegetables": [18, 6], "noodles-mi-goreng": [20, 6], "noodles-hot": [2, 6]
};

// Oldest first: [days ago, type, quantity, employee, notes]
const DEMO_HISTORY = {
    "coffee": [
        [9, "purchase", 40, "مسؤول المخزون", "فاتورة المورد"],
        [6, "sale", 30, "موظف الكاشير", ""],
        [4, "internal", 4, "مسؤول المخزون", "ضيافة الاجتماعات"],
        [3, "damaged", 2, "مسؤول المخزون", "عبوة مفتوحة"],
        [1, "sale", 6, "موظف الكاشير", ""]
    ],
    "tea": [
        [8, "purchase", 30, "مسؤول المخزون", ""],
        [5, "sale", 20, "موظف الكاشير", ""],
        [2, "sale", 6, "موظف الكاشير", ""]
    ],
    "pringles-onion": [
        [9, "purchase", 12, "مسؤول المخزون", ""],
        [5, "sale", 5, "موظف الكاشير", ""],
        [3, "return", 1, "موظف الكاشير", "استبدال عبوة"],
        [1, "sale", 2, "موظف الكاشير", ""]
    ],
    "noodles-chicken": [
        [10, "purchase", 24, "مسؤول المخزون", ""],
        [4, "sale", 20, "موظف الكاشير", ""],
        [1, "sale", 4, "موظف الكاشير", ""]
    ],
    "milka-plain": [
        [7, "purchase", 48, "مسؤول المخزون", ""],
        [2, "sale", 12, "موظف الكاشير", ""]
    ],
    "kinder": [
        [3, "purchase", 24, "مسؤول المخزون", ""]
    ]
};

function isoDaysAgo(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function buildDemoData() {
    const demoProducts = MADAR_CATALOG
        .filter(item => item.category !== "subscriptions" && DEMO_STOCK[item.id])
        .map(item => ({
            id: item.id,
            name: item.name,
            category: MADAR_CATEGORY_TITLES[item.category],
            price: item.price,
            quantity: DEMO_STOCK[item.id][0],
            minimum: DEMO_STOCK[item.id][1],
            image: item.image,
            isDemo: true
        }));

    const demoMovements = [];

    for (const [productId, history] of Object.entries(DEMO_HISTORY)) {
        const product = demoProducts.find(p => p.id === productId);
        if (!product) continue;

        // Work out the opening balance so the history ends at today's quantity.
        const net = history.reduce((sum, [, type, qty]) => sum + (INCOMING.includes(type) ? qty : -qty), 0);
        let balance = product.quantity - net;

        history.forEach(([daysAgo, type, quantity, employee, notes], index) => {
            balance += INCOMING.includes(type) ? quantity : -quantity;
            demoMovements.push({
                id: `demo-${productId}-${index}`,
                productId,
                productName: product.name,
                type,
                quantity,
                balance,
                date: isoDaysAgo(daysAgo),
                employee,
                notes,
                isDemo: true
            });
        });
    }

    // Newest first, as new movements are added.
    demoMovements.sort((a, b) => b.date.localeCompare(a.date));

    return { demoProducts, demoMovements };
}

function loadData() {
    const firstOpen =
        localStorage.getItem(PRODUCTS_KEY) === null &&
        localStorage.getItem(MOVEMENTS_KEY) === null;

    if (firstOpen && typeof MADAR_CATALOG !== "undefined") {
        const { demoProducts, demoMovements } = buildDemoData();
        localStorage.setItem(PRODUCTS_KEY, JSON.stringify(demoProducts));
        localStorage.setItem(MOVEMENTS_KEY, JSON.stringify(demoMovements));
    }

    return {
        products: JSON.parse(localStorage.getItem(PRODUCTS_KEY) || "[]"),
        movements: JSON.parse(localStorage.getItem(MOVEMENTS_KEY) || "[]")
    };
}

let { products, movements } = loadData();

let editingProductId = null;
let selectedProductId = null;

// ========================================
// Save Data
// ========================================

function saveData() {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
    localStorage.setItem(MOVEMENTS_KEY, JSON.stringify(movements));
}

// ========================================
// Toast
// ========================================

function inventoryToast(message, tone = "success") {
    if (typeof showToast === "function") {
        showToast(message, tone);
    } else {
        alert(message);
    }
}

// ========================================
// Product Status
// ========================================

function getStatus(product) {
    if (product.quantity === 0) {
        return { key: "out", label: "نافد", tone: "danger" };
    }

    if (product.quantity <= product.minimum) {
        return { key: "low", label: "قارب على النفاد", tone: "warning" };
    }

    return { key: "available", label: "متوفر", tone: "success" };
}

// ========================================
// Safe HTML
// ========================================

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

const thumb = product => product.image
    ? `<span class="thumb"><img src="${escapeHTML(product.image)}" alt="" loading="lazy"></span>`
    : `<span class="thumb" aria-hidden="true">${escapeHTML(product.name.trim().charAt(0))}</span>`;

const emptyRow = (columns, title, text) =>
    `<tr class="empty"><td colspan="${columns}">${emptyState(title, text)}</td></tr>`;

// ========================================
// Statistics
// ========================================

function renderStatistics() {

    const total = products.length;
    const counts = { available: 0, low: 0, out: 0 };

    products.forEach(product => { counts[getStatus(product).key] += 1; });

    $("totalProducts").textContent = total;
    $("availableProducts").textContent = counts.available;
    $("lowProducts").textContent = counts.low;
    $("outProducts").textContent = counts.out;

    const categories = new Set(products.map(product => product.category)).size;
    $("totalCaption").textContent = categories ? `في ${categories} تصنيفات` : "لا توجد أصناف بعد";

    const values = { total, ...counts };

    // Let the rings draw in from zero on the next frame.
    requestAnimationFrame(() => {
        document.querySelectorAll("[data-stock-ring]").forEach(ring => {
            const share = total ? values[ring.dataset.stockRing] / total : 0;
            const length = share * RING_CIRCUMFERENCE;
            ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
        });
    });

    // The clear-demo option only makes sense while demo data exists.
    $("clearDemoBtn").disabled =
        !products.some(product => product.isDemo) && !movements.some(movement => movement.isDemo);
}

// ========================================
// Render Products
// ========================================

function productRow(product) {

    const status = getStatus(product);
    const fill = product.quantity === 0
        ? 0
        : Math.max(6, Math.min(100, (product.quantity / Math.max(1, product.minimum * 2)) * 100));
    const barTone = status.key === "available" ? "muted" : status.tone;
    const selected = product.id === selectedProductId ? " is-selected" : "";

    return `
        <tr data-id="${escapeHTML(product.id)}" class="${selected.trim()}">
            <td>
                <div class="cell-product">
                    ${thumb(product)}
                    <span>
                        <strong>${escapeHTML(product.name)}</strong>
                        <small>${escapeHTML(product.category)}</small>
                    </span>
                </div>
            </td>

            <td class="cell-num">${money(product.price)}</td>

            <td>
                <div class="stock-meter">
                    <span class="num">${product.quantity} <small>/ ${product.minimum}</small></span>
                    <div class="progress ${barTone}" role="img"
                        aria-label="المتبقي ${product.quantity} من حد أدنى ${product.minimum}">
                        <span style="width: ${fill.toFixed(0)}%"></span>
                    </div>
                </div>
            </td>

            <td>${statusBadge(status.tone, status.label)}</td>

            <td>
                <div class="menu">
                    <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                        aria-label="خيارات ${escapeHTML(product.name)}">
                        <i data-lucide="ellipsis"></i>
                    </button>
                    <div class="menu-list" role="menu" hidden>
                        <button type="button" class="menu-item" role="menuitem" data-action="edit" data-id="${escapeHTML(product.id)}">
                            <i data-lucide="pencil"></i> تعديل المنتج
                        </button>
                        <button type="button" class="menu-item" role="menuitem" data-action="history" data-id="${escapeHTML(product.id)}">
                            <i data-lucide="history"></i> سجل الحركة
                        </button>
                        <button type="button" class="menu-item" role="menuitem" data-action="move" data-id="${escapeHTML(product.id)}">
                            <i data-lucide="arrow-left-right"></i> تسجيل حركة
                        </button>
                        <span class="menu-sep" role="separator"></span>
                        <button type="button" class="menu-item danger" role="menuitem" data-action="delete" data-id="${escapeHTML(product.id)}">
                            <i data-lucide="trash-2"></i> حذف المنتج
                        </button>
                    </div>
                </div>
            </td>
        </tr>
    `;
}

function renderProducts() {

    const tbody = $("productsTableBody");

    const search = $("productSearch").value.trim().toLowerCase();
    const category = $("categoryFilter").value;
    const stock = $("stockFilter").value;

    const filtered = products.filter(product => {

        const matchesSearch = product.name.toLowerCase().includes(search);

        const matchesCategory =
            !category || product.category === category;

        const matchesStock =
            !stock || getStatus(product).key === stock;

        return matchesSearch && matchesCategory && matchesStock;
    });

    $("displayedProducts").textContent = filtered.length === products.length
        ? `${products.length} صنف`
        : `${filtered.length} من ${products.length} صنف`;

    syncStatusTiles();

    if (products.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا توجد منتجات بعد", "أضف أول منتج من زر \"منتج جديد\".");
        refreshIcons();
        return;
    }

    if (filtered.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا توجد منتجات مطابقة", "غيّر كلمة البحث أو التصنيف أو الحالة.");
        refreshIcons();
        return;
    }

    tbody.innerHTML = filtered.map(productRow).join("");

    refreshIcons();
}

// ========================================
// Status tiles filter the table
// ========================================

function syncStatusTiles() {
    const stock = $("stockFilter").value;
    document.querySelectorAll("[data-stock-filter]").forEach(tile => {
        tile.setAttribute("aria-pressed", String(tile.dataset.stockFilter === stock));
    });
}

document.querySelectorAll("[data-stock-filter]").forEach(tile => {
    tile.addEventListener("click", () => {
        $("stockFilter").value = tile.dataset.stockFilter;
        showTab("productsPanel");
        renderProducts();
    });
});

// ========================================
// Tabs: products / movements
// ========================================

function showTab(panelId) {
    document.querySelectorAll("[data-tab]").forEach(tab => {
        const active = tab.dataset.tab === panelId;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
        $(tab.dataset.tab).hidden = !active;
    });

    const onProducts = panelId === "productsPanel";
    $("listTitle").textContent = onProducts ? "قائمة المنتجات" : "سجل حركة المخزون";

    if (onProducts) {
        renderProducts();
    } else {
        $("displayedProducts").textContent = `${movements.length} حركة مسجلة، الأحدث أولاً`;
    }
}

document.querySelectorAll("[data-tab]").forEach(tab => {
    tab.addEventListener("click", () => showTab(tab.dataset.tab));
});

// ========================================
// Selected product: movement timeline
// ========================================

function selectProduct(id, { reveal = false } = {}) {
    selectedProductId = id;

    document.querySelectorAll("#productsTableBody tr[data-id]").forEach(row => {
        row.classList.toggle("is-selected", row.dataset.id === id);
    });

    renderPanel();

    // Below 1280px the panel sits under the table.
    if (reveal && window.matchMedia("(max-width: 1280px)").matches) {
        $("productPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function timelineItem(movement) {
    const incoming = INCOMING.includes(movement.type);

    return `
        <li class="timeline-item">
            <span class="timeline-dot ${MOVEMENT_TONES[movement.type]}" aria-hidden="true"></span>
            <div class="timeline-body">
                <strong>${movementNames[movement.type]}</strong>
                <small>${displayDate(escapeHTML(movement.date))}، ${escapeHTML(movement.employee)}</small>
                ${movement.notes ? `<small>${escapeHTML(movement.notes)}</small>` : ""}
            </div>
            <div class="timeline-end">
                <span class="qty-signed ${incoming ? "in" : "out"}">${incoming ? "+" : "-"}${movement.quantity}</span>
                <small>الرصيد ${movement.balance}</small>
            </div>
        </li>
    `;
}

function renderPanel() {

    const product = products.find(p => p.id === selectedProductId);

    if (!product) {
        $("panelTitle").innerHTML = `
            <div>
                <h2>حركة المنتج</h2>
                <p>اختر منتجاً من القائمة لترى حركته.</p>
            </div>`;
        $("panelBody").innerHTML = emptyState("لم تختر منتجاً", "اضغط على أي صف في قائمة المنتجات.");
        refreshIcons();
        return;
    }

    const status = getStatus(product);
    const history = movements.filter(movement => movement.productId === product.id);
    const shown = history.slice(0, 6);

    $("panelTitle").innerHTML = `
        ${thumb(product)}
        <div>
            <h2>${escapeHTML(product.name)}</h2>
            <p>${escapeHTML(product.category)}، ${money(product.price)}</p>
        </div>`;

    $("panelBody").innerHTML = `
        <dl class="kpi-grid">
            <div class="kpi">
                <dt><span class="dot ${status.key === "available" ? "navy" : status.tone}"></span>المتبقي</dt>
                <dd>${product.quantity}</dd>
                <small>${status.label}</small>
            </div>
            <div class="kpi is-net">
                <dt>الحد الأدنى</dt>
                <dd>${product.minimum}</dd>
                <small>ينبّه عند الوصول إليه</small>
            </div>
        </dl>

        ${shown.length
            ? `<ol class="timeline" aria-label="آخر الحركات">${shown.map(timelineItem).join("")}</ol>`
            : emptyState("لا حركات بعد", "سجّل شراءً أو بيعاً لهذا المنتج ليظهر هنا.")}

        ${history.length > shown.length
            ? `<p class="field-hint" style="margin-top: var(--sp-3)">يظهر آخر ${shown.length} من ${history.length} حركة. السجل الكامل في تبويب "الحركات".</p>`
            : ""}

        <div class="form-actions">
            <button type="button" class="btn btn-secondary" data-action="move" data-id="${escapeHTML(product.id)}">
                <i data-lucide="arrow-left-right"></i>
                تسجيل حركة لهذا المنتج
            </button>
        </div>`;

    refreshIcons();
}

$("panelBody").addEventListener("click", event => {
    const button = event.target.closest('[data-action="move"]');
    if (button) openMovementDialog(button.dataset.id);
});

// ========================================
// Add / Edit Product
// ========================================

function setProductFormMode(isEditing) {
    $("productModalTitle").textContent = isEditing ? "تعديل المنتج" : "منتج جديد";
    $("productModalLead").textContent = isEditing
        ? "الاسم والتصنيف والسعر والحد الأدنى. الكمية تتغير من سجل الحركة."
        : "يظهر في المخزون فور حفظه.";
    $("productQuantity").readOnly = isEditing;
    $("quantityHint").hidden = !isEditing;

    $("productForm").querySelector('button[type="submit"]').innerHTML = isEditing
        ? '<i data-lucide="check"></i> حفظ التعديلات'
        : '<i data-lucide="check"></i> حفظ المنتج';

    refreshIcons();
}

$("newProductBtn").addEventListener("click", () => {
    $("productForm").reset();
    openDialog("productModal");
});

$("productForm").addEventListener("submit", event => {

    event.preventDefault();

    const name = $("productName").value.trim();
    const category = $("productCategory").value;
    const price = Number($("productPrice").value);
    const quantity = Number($("productQuantity").value);
    const minimum = Number($("productMinimum").value);

    if (
        !name ||
        !category ||
        !Number.isFinite(price) ||
        !Number.isInteger(quantity) ||
        !Number.isInteger(minimum) ||
        price <= 0 ||
        quantity < 0 ||
        minimum < 0
    ) {
        inventoryToast("راجع البيانات: السعر أكبر من صفر، والكمية والحد الأدنى أعداد صحيحة.", "error");
        return;
    }

    const duplicate = products.some(product =>
        product.name.toLowerCase() === name.toLowerCase() &&
        product.id !== editingProductId
    );

    if (duplicate) {
        inventoryToast("يوجد منتج بهذا الاسم مسبقاً.", "error");
        return;
    }

    if (editingProductId !== null) {

        const product = products.find(p => p.id === editingProductId);

        if (!product) return;

        product.name = name;
        product.category = category;
        product.price = price;
        product.minimum = minimum;

        // لا نغير الكمية من شاشة التعديل.
        // تغيير الكمية يتم من خلال سجل حركة المخزون.

        selectedProductId = product.id;
        inventoryToast("تم حفظ تعديلات المنتج.");

    } else {

        const id = Date.now().toString();

        products.push({
            id,
            name,
            category,
            price,
            quantity,
            minimum
        });

        selectedProductId = id;
        inventoryToast("تمت إضافة المنتج.");
    }

    saveData();
    renderAll();

    // Closing the dialog resets the form and leaves edit mode.
    closeDialog("productModal");
});

// ========================================
// Row actions: select, edit, history, move, delete
// ========================================

$("productsTableBody").addEventListener("click", event => {

    const button = event.target.closest("[data-action]");

    if (!button) {
        // A click anywhere else on a row selects it (the menu toggle aside).
        const row = event.target.closest("tr[data-id]");
        if (row && !event.target.closest(".menu")) selectProduct(row.dataset.id, { reveal: true });
        return;
    }

    const id = button.dataset.id;
    const action = button.dataset.action;

    const product = products.find(p => p.id === id);

    if (!product) return;

    if (action === "edit") {

        editingProductId = id;

        $("productName").value = product.name;
        $("productCategory").value = product.category;
        $("productPrice").value = product.price;
        $("productQuantity").value = product.quantity;
        $("productMinimum").value = product.minimum;

        // الكمية للعرض فقط أثناء التعديل
        setProductFormMode(true);
        openDialog("productModal");
    }

    if (action === "history") {
        selectProduct(id, { reveal: true });
    }

    if (action === "move") {
        openMovementDialog(id);
    }

    if (action === "delete") {

        const confirmed = confirm(
            `هل تريد حذف المنتج "${product.name}"؟ تبقى حركاته السابقة في السجل.`
        );

        if (!confirmed) return;

        products = products.filter(p => p.id !== id);
        if (selectedProductId === id) selectedProductId = null;

        saveData();
        renderAll();

        inventoryToast("تم حذف المنتج.");
    }
});

// ========================================
// Reset Product Form
// ========================================

$("productForm").addEventListener("reset", () => {

    setTimeout(() => {
        editingProductId = null;

        $("productMinimum").value = 5;

        setProductFormMode(false);
    }, 0);
});

$("productModal").addEventListener("dialog:close", () => {
    $("productForm").reset();
});

// ========================================
// Movement Product Options
// ========================================

function renderMovementOptions() {

    const select = $("movementProduct");
    const previous = select.value;

    select.innerHTML = `
        <option value="">اختر المنتج</option>
        ${products.map(product => `
            <option value="${escapeHTML(product.id)}">
                ${escapeHTML(product.name)} (المتبقي ${product.quantity})
            </option>
        `).join("")}
    `;

    if (products.some(p => p.id === previous)) {
        select.value = previous;
    }
}

function openMovementDialog(productId = "") {
    $("movementForm").reset();
    setMovementDate();
    $("movementProduct").value = productId;
    openDialog("movementModal");
}

$("newMovementBtn").addEventListener("click", () => openMovementDialog());

$("movementModal").addEventListener("dialog:close", () => {
    $("movementForm").reset();
    setMovementDate();
});

// ========================================
// Register Stock Movement
// ========================================

$("movementForm").addEventListener("submit", event => {

    event.preventDefault();

    const productId = $("movementProduct").value;
    const type = $("movementType").value;
    const quantity = Number($("movementQuantity").value);
    const date = $("movementDate").value;
    const employee = $("movementEmployee").value.trim();
    const notes = $("movementNotes").value.trim();

    const product = products.find(p => p.id === productId);

    if (!product) {
        inventoryToast("اختر المنتج أولاً.", "error");
        return;
    }

    if (
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        !date ||
        !employee ||
        !movementNames[type]
    ) {
        inventoryToast("راجع بيانات الحركة: النوع والكمية والتاريخ والموظف.", "error");
        return;
    }

    const incoming = INCOMING.includes(type);

    const outgoing = OUTGOING.includes(type);

    if (outgoing && quantity > product.quantity) {
        inventoryToast(`الكمية أكبر من المتوفر (${product.quantity}).`, "error");
        return;
    }

    const newQuantity = incoming
        ? product.quantity + quantity
        : product.quantity - quantity;

    product.quantity = newQuantity;

    movements.unshift({
        id: Date.now().toString(),
        productId,
        productName: product.name,
        type,
        quantity,
        balance: newQuantity,
        date,
        employee,
        notes
    });

    selectedProductId = productId;

    saveData();
    renderAll();

    closeDialog("movementModal");

    inventoryToast(`تم تسجيل الحركة. رصيد ${product.name} الآن ${newQuantity}.`);
});

// ========================================
// Movement History
// ========================================

function renderMovements() {

    const tbody = $("movementTableBody");

    $("movementsCount").textContent = movements.length;

    if (movements.length === 0) {
        tbody.innerHTML = emptyRow(7, "لا توجد حركات بعد", "سجّل شراءً أو بيعاً من زر \"تسجيل حركة مخزون\".");
        return;
    }

    tbody.innerHTML = movements.map(movement => {

        const incoming = INCOMING.includes(movement.type);

        return `
            <tr>
                <td class="cell-strong">${escapeHTML(movement.productName)}</td>

                <td>${statusBadge(MOVEMENT_TONES[movement.type], movementNames[movement.type])}</td>

                <td><span class="qty-signed ${incoming ? "in" : "out"}">${incoming ? "+" : "-"}${movement.quantity}</span></td>

                <td class="cell-num">${movement.balance}</td>

                <td class="cell-muted">${displayDate(escapeHTML(movement.date))}</td>

                <td>${escapeHTML(movement.employee)}</td>

                <td class="cell-muted">${escapeHTML(movement.notes || "—")}</td>
            </tr>
        `;
    }).join("");
}

// ========================================
// Stock Alerts
// ========================================

function renderAlerts() {

    const container = $("stockAlerts");

    const alerts = products
        .filter(product => getStatus(product).key !== "available")
        .sort((a, b) => a.quantity - b.quantity);

    if (alerts.length === 0) {
        container.innerHTML = emptyState("المخزون بخير", "كل الأصناف فوق الحد الأدنى.");
        refreshIcons();
        return;
    }

    // Same item as the dashboard's "تحتاج انتباهك" list.
    container.innerHTML = alerts.map(stockAlert).join("");

    refreshIcons();
}

// ========================================
// Clear demo data
// ========================================

$("clearDemoBtn").addEventListener("click", () => {

    const demoProducts = products.filter(product => product.isDemo).length;
    const demoMovements = movements.filter(movement => movement.isDemo).length;

    if (!demoProducts && !demoMovements) return;

    const confirmed = confirm(
        `سيُحذف ${demoProducts} صنفاً تجريبياً و${demoMovements} حركة تجريبية.\n` +
        "ما أضفته أنت من أصناف وحركات يبقى كما هو. هل تريد المتابعة؟"
    );

    if (!confirmed) return;

    products = products.filter(product => !product.isDemo);
    movements = movements.filter(movement => !movement.isDemo);
    if (!products.some(p => p.id === selectedProductId)) selectedProductId = null;

    saveData();
    renderAll();

    inventoryToast("تم مسح البيانات التجريبية.");
});

// ========================================
// Search & Filters
// ========================================

$("productSearch").addEventListener("input", renderProducts);

$("categoryFilter").addEventListener("change", renderProducts);

$("stockFilter").addEventListener("change", renderProducts);

// ========================================
// Date
// ========================================

function setMovementDate() {
    $("movementDate").value = isoDaysAgo(0);
}

// ========================================
// Icons
// ========================================

function refreshIcons() {
    if (window.lucide?.createIcons) {
        window.lucide.createIcons();
    }
}

// ========================================
// Render All
// ========================================

function renderAll() {

    // Start on the item that most needs attention.
    if (!products.some(p => p.id === selectedProductId)) {
        const sorted = [...products].sort((a, b) =>
            (a.quantity - a.minimum) - (b.quantity - b.minimum));
        selectedProductId = sorted[0]?.id ?? null;
    }

    renderStatistics();
    renderProducts();
    renderMovementOptions();
    renderMovements();
    renderAlerts();
    renderPanel();

    if (!$("movementsPanel").hidden) showTab("movementsPanel");

    refreshIcons();
}

// ========================================
// Initialize
// ========================================

$("productQuantity").readOnly = false;

setMovementDate();
renderAll();

})();
