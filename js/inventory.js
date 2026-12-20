
"use strict";

// ========================================
// INVENTORY - MADAR TECH
// ========================================

const $ = id => document.getElementById(id);

let products = JSON.parse(localStorage.getItem("madarProducts") || "[]");
let movements = JSON.parse(localStorage.getItem("madarMovements") || "[]");

let editingProductId = null;

const movementNames = {
    purchase: "وارد (شراء)",
    sale: "مباع",
    return: "مرتجع",
    damaged: "تالف",
    internal: "استهلاك داخلي"
};

const money = value =>
    Number(value).toFixed(2) + " ₪";

// ========================================
// Save Data
// ========================================

function saveData() {
    localStorage.setItem("madarProducts", JSON.stringify(products));
    localStorage.setItem("madarMovements", JSON.stringify(movements));
}

// ========================================
// Toast
// ========================================

function inventoryToast(message) {
    const toast = $("toast");

    if (toast) {
        toast.textContent = message;
        toast.classList.add("show");

        clearTimeout(window.inventoryToastTimer);

        window.inventoryToastTimer = setTimeout(() => {
            toast.classList.remove("show");
        }, 3000);
    } else {
        alert(message);
    }
}

// ========================================
// Product Status
// ========================================

function getStatus(product) {
    if (product.quantity === 0) {
        return {
            key: "out",
            label: "نافد"
        };
    }

    if (product.quantity <= product.minimum) {
        return {
            key: "low",
            label: "مخزون منخفض"
        };
    }

    return {
        key: "available",
        label: "متوفر"
    };
}

// ========================================
// Statistics
// ========================================

function renderStatistics() {

    const total = products.length;

    const available = products.filter(product =>
        getStatus(product).key === "available"
    ).length;

    const low = products.filter(product =>
        getStatus(product).key === "low"
    ).length;

    const out = products.filter(product =>
        getStatus(product).key === "out"
    ).length;

    $("totalProducts").textContent = total;
    $("availableProducts").textContent = available;
    $("lowProducts").textContent = low;
    $("outProducts").textContent = out;
}

// ========================================
// Render Products
// ========================================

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

    $("displayedProducts").textContent =
        filtered.length + " منتج";

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr class="empty">
                <td colspan="6">لا توجد منتجات مطابقة.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = filtered.map(product => {

        const status = getStatus(product);

        return `
            <tr>
                <td>
                    <span class="inventory-product-name">
                        ${escapeHTML(product.name)}
                    </span>
                </td>

                <td>${escapeHTML(product.category)}</td>

                <td>${money(product.price)}</td>

                <td>${product.quantity}</td>

                <td>
                    <span class="inventory-status ${status.key}">
                        ${status.label}
                    </span>
                </td>

                <td>
                    <div class="inventory-actions">

                        <button type="button"
                            class="inventory-action-btn edit"
                            data-action="edit"
                            data-id="${product.id}"
                            aria-label="تعديل المنتج"
                            title="تعديل">
                            <i data-lucide="pencil"></i>
                        </button>

                        <button type="button"
                            class="inventory-action-btn delete"
                            data-action="delete"
                            data-id="${product.id}"
                            aria-label="حذف المنتج"
                            title="حذف">
                            <i data-lucide="trash-2"></i>
                        </button>

                    </div>
                </td>
            </tr>
        `;
    }).join("");

    refreshIcons();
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

// ========================================
// Add / Edit Product
// ========================================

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
        inventoryToast("يرجى إدخال بيانات صحيحة.");
        return;
    }

    const duplicate = products.some(product =>
        product.name.toLowerCase() === name.toLowerCase() &&
        product.id !== editingProductId
    );

    if (duplicate) {
        inventoryToast("هذا المنتج موجود مسبقاً.");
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

        inventoryToast("تم تعديل بيانات المنتج.");

        editingProductId = null;

        $("productForm").querySelector(
            'button[type="submit"]'
        ).innerHTML = '<i data-lucide="plus-circle"></i> حفظ المنتج';

    } else {

        products.push({
            id: Date.now().toString(),
            name,
            category,
            price,
            quantity,
            minimum
        });

        inventoryToast("تمت إضافة المنتج بنجاح.");
    }

    saveData();
    renderAll();

    $("productForm").reset();
    $("productMinimum").value = 5;

    refreshIcons();
});

// ========================================
// Edit / Delete Product
// ========================================

$("productsTableBody").addEventListener("click", event => {

    const button = event.target.closest("[data-action]");

    if (!button) return;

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
        $("productQuantity").readOnly = true;

        $("productForm").querySelector(
            'button[type="submit"]'
        ).innerHTML = '<i data-lucide="save"></i> حفظ التعديلات';

        $("addProductPanel").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

        inventoryToast("يمكنك الآن تعديل بيانات المنتج.");

        refreshIcons();
    }

    if (action === "delete") {

        const confirmed = confirm(
            `هل تريدين حذف المنتج "${product.name}"؟`
        );

        if (!confirmed) return;

        products = products.filter(p => p.id !== id);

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

        $("productQuantity").readOnly = false;

        $("productMinimum").value = 5;

        $("productForm").querySelector(
            'button[type="submit"]'
        ).innerHTML = '<i data-lucide="plus-circle"></i> حفظ المنتج';

        refreshIcons();
    }, 0);
});

// ========================================
// Movement Product Options
// ========================================

function renderMovementOptions() {

    const select = $("movementProduct");
    const previous = select.value;

    select.innerHTML = `
        <option value="">اختاري المنتج</option>
        ${products.map(product => `
            <option value="${product.id}">
                ${escapeHTML(product.name)}
            </option>
        `).join("")}
    `;

    if (products.some(p => p.id === previous)) {
        select.value = previous;
    }
}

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
        inventoryToast("اختاري منتجاً صحيحاً.");
        return;
    }

    if (
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        !date ||
        !employee ||
        !movementNames[type]
    ) {
        inventoryToast("يرجى مراجعة بيانات الحركة.");
        return;
    }

    const incoming = ["purchase", "return"].includes(type);

    const outgoing = ["sale", "damaged", "internal"].includes(type);

    if (outgoing && quantity > product.quantity) {
        inventoryToast("الكمية المطلوبة أكبر من المخزون المتاح.");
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

    saveData();
    renderAll();

    $("movementForm").reset();
    setMovementDate();

    inventoryToast("تم تسجيل حركة المخزون بنجاح.");
});

// ========================================
// Movement History
// ========================================

function renderMovements() {

    const tbody = $("movementTableBody");

    if (movements.length === 0) {
        tbody.innerHTML = `
            <tr class="empty">
                <td colspan="7">لا توجد حركات مسجلة بعد.</td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = movements.map(movement => {

        const incoming = ["purchase", "return"].includes(movement.type);

        return `
            <tr>
                <td>
                    <span class="inventory-product-name">
                        ${escapeHTML(movement.productName)}
                    </span>
                </td>

                <td>${movementNames[movement.type]}</td>

                <td class="${incoming
                    ? "inventory-movement-positive"
                    : "inventory-movement-negative"}">
                    ${incoming ? "+" : "-"}${movement.quantity}
                </td>

                <td>${movement.balance}</td>

                <td>${escapeHTML(movement.date)}</td>

                <td>${escapeHTML(movement.employee)}</td>

                <td>${escapeHTML(movement.notes || "—")}</td>
            </tr>
        `;
    }).join("");
}

// ========================================
// Stock Alerts
// ========================================

function renderAlerts() {

    const container = $("stockAlerts");

    const alerts = products.filter(product =>
        getStatus(product).key !== "available"
    );

    if (alerts.length === 0) {

        container.innerHTML = `
            <div class="inventory-no-alerts">
                <i data-lucide="check-circle-2"></i>
                <span>جميع المنتجات متوفرة بمستويات جيدة.</span>
            </div>
        `;

        refreshIcons();
        return;
    }

    container.innerHTML = alerts.map(product => {

        const status = getStatus(product);

        return `
            <div class="inventory-alert">

                <div class="inventory-alert-info">

                    <div class="inventory-alert-icon">
                        <i data-lucide="alert-triangle"></i>
                    </div>

                    <div>
                        <strong>${escapeHTML(product.name)}</strong>
                        <small>
                            الكمية الحالية: ${product.quantity}
                            — الحد الأدنى: ${product.minimum}
                        </small>
                    </div>

                </div>

                <span class="inventory-status ${status.key}">
                    ${status.label}
                </span>

            </div>
        `;
    }).join("");

    refreshIcons();
}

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

    const today = new Date();

    const localDate = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
    ].join("-");

    $("movementDate").value = localDate;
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

    renderStatistics();
    renderProducts();
    renderMovementOptions();
    renderMovements();
    renderAlerts();

    refreshIcons();
}

// ========================================
// Initialize
// ========================================

$("productQuantity").readOnly = false;

setMovementDate();
renderAll();
