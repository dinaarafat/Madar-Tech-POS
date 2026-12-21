"use strict";

// ========================================
// INVENTORY - MADAR TECH
// Depends on script.js (showToast, emptyState, stockAlert, statusBadge,
// openDialog, closeDialog, RING_CIRCUMFERENCE, refreshStockIndicators) and
// catalog.js (madarLoadStock, madarStockAlerts, madarIsoDaysAgo).
// Wrapped in a function so its names never clash with script.js globals.
// ========================================

(() => {

const $ = id => document.getElementById(id);

const PRODUCTS_KEY = MADAR_PRODUCTS_KEY;
const MOVEMENTS_KEY = MADAR_MOVEMENTS_KEY;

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

// Products and movements, with the demo data, come from catalog.js.
let { products, movements } = madarLoadStock();

let editingProductId = null;
let selectedProductId = null;

// ========================================
// Save Data
// ========================================

// Returns false when the browser refuses (storage full), so callers can
// undo the change instead of losing it silently.
function saveData() {
    try {
        localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
        localStorage.setItem(MOVEMENTS_KEY, JSON.stringify(movements));
        return true;
    } catch {
        // Storage full: the caller undoes the change and shows a toast.
        return false;
    }
}

const STORAGE_FULL = "مساحة التخزين في المتصفح ممتلئة. احذف صوراً أو منتجات قديمة ثم أعد المحاولة.";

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

// A photo, or a circle with the name's first letter.
const thumb = product => product.image
    ? `<span class="thumb"><img src="${escapeHTML(product.image)}" alt="" loading="lazy"></span>`
    : `<span class="thumb is-initial is-product" aria-hidden="true">${escapeHTML(product.name.trim().charAt(0))}</span>`;

// ========================================
// Product image
// ========================================

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_MAX_SIDE = 400;
const IMAGE_QUALITY = 0.8;

// The error to show for a file, or "" when it can be used.
function imageFileError(file) {
    if (!IMAGE_TYPES.includes(file.type)) return "نوع الملف غير مدعوم. اختر صورة JPG أو PNG أو WEBP.";
    if (file.size > IMAGE_MAX_BYTES) return "حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر.";
    return "";
}

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("The image could not be read.")); };
        image.src = url;
    });
}

// Shrinks the photo to 400px on its longest side, compresses it to JPEG
// at 0.8 and returns where it is kept: today a data URL stored with the
// product. To upload to a server later, replace this one function's body
// and return the uploaded file's URL.
async function saveProductImage(file) {
    const image = await loadImage(file);
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    // JPEG has no transparency: give PNG and WEBP cut-outs a white ground.
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    return canvas.toDataURL("image/jpeg", IMAGE_QUALITY);
}

const formatBytes = bytes => bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} ك.ب`
    : `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;

// What the dialog will do with the image on save.
const imageState = {
    file: null,         // a newly chosen file, compressed on save
    removed: false,     // the current image is to be removed
    previewUrl: null    // object URL of the chosen file
};

function setImageError(message) {
    $("imageError").textContent = message;
    $("imageError").hidden = !message;
    $("imageField").classList.toggle("is-invalid", Boolean(message));
}

function showImagePreview(src, name, meta) {
    $("imagePreviewImg").src = src;
    $("imageName").textContent = name;
    $("imageMeta").textContent = meta;
    $("imagePreview").hidden = false;
    $("imageDropzone").hidden = true;
}

function showImageDropzone() {
    $("imagePreview").hidden = true;
    $("imagePreviewImg").removeAttribute("src");
    $("imageDropzone").hidden = false;
}

function clearChosenImage() {
    if (imageState.previewUrl) URL.revokeObjectURL(imageState.previewUrl);
    imageState.file = null;
    imageState.previewUrl = null;
    $("productImage").value = "";
}

// Puts the dialog's image field back to the product's current photo, or empty.
function resetImageField(currentImage = "") {
    clearChosenImage();
    imageState.removed = false;
    setImageError("");

    if (currentImage) {
        showImagePreview(currentImage, "الصورة الحالية", "اضغط \"تغيير\" لاختيار صورة أخرى.");
    } else {
        showImageDropzone();
    }
}

function chooseImage(file) {
    if (!file) return;

    const error = imageFileError(file);
    if (error) {
        setImageError(error);
        $("productImage").value = "";
        return;
    }

    setImageError("");
    clearChosenImage();
    imageState.file = file;
    imageState.removed = false;
    imageState.previewUrl = URL.createObjectURL(file);

    showImagePreview(imageState.previewUrl, file.name,
        `${formatBytes(file.size)}، تُصغَّر إلى ${IMAGE_MAX_SIDE}px عند الحفظ.`);
}

$("productImage").addEventListener("change", event => chooseImage(event.target.files[0]));

$("changeImageBtn").addEventListener("click", () => $("productImage").click());

$("removeImageBtn").addEventListener("click", () => {
    clearChosenImage();
    imageState.removed = true;
    setImageError("");
    showImageDropzone();
    $("imageDropzone").focus();
});

// Drag a photo anywhere onto the field.
["dragenter", "dragover"].forEach(type => {
    $("imageField").addEventListener(type, event => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        $("imageField").classList.add("is-dragover");
    });
});

["dragleave", "drop"].forEach(type => {
    $("imageField").addEventListener(type, event => {
        if (type === "dragleave" && $("imageField").contains(event.relatedTarget)) return;
        $("imageField").classList.remove("is-dragover");
    });
});

$("imageField").addEventListener("drop", event => {
    event.preventDefault();
    chooseImage(event.dataTransfer.files[0]);
});

// The drop zone is a button-like label: Enter and Space open the picker.
$("imageDropzone").addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        $("productImage").click();
    }
});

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
    resetImageField();
    openDialog("productModal");
});

$("productForm").addEventListener("submit", async event => {

    event.preventDefault();

    const submit = $("productForm").querySelector('button[type="submit"]');
    if (submit.disabled) return;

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

    const existing = editingProductId !== null
        ? products.find(p => p.id === editingProductId)
        : null;

    if (editingProductId !== null && !existing) return;

    const previousImage = existing?.image ?? "";
    let image = imageState.removed ? "" : previousImage;

    if (imageState.file) {
        submit.disabled = true;
        try {
            image = await saveProductImage(imageState.file);
        } catch {
            submit.disabled = false;
            setImageError("تعذّرت قراءة الصورة. جرّب صورة أخرى.");
            return;
        }
        submit.disabled = false;
    }

    // Kept to undo the change if the browser refuses to store it.
    const before = existing ? { ...existing } : null;
    let product;

    if (existing) {
        product = existing;
        product.name = name;
        product.category = category;
        product.price = price;
        product.minimum = minimum;
        // الكمية لا تتغير من شاشة التعديل، بل من سجل حركة المخزون.
    } else {
        product = { id: Date.now().toString(), name, category, price, quantity, minimum };
        products.push(product);
    }

    product.image = image;

    let message = existing ? "تم حفظ تعديلات المنتج." : "تمت إضافة المنتج.";
    let tone = "success";

    if (!saveData()) {
        // Storage is full. A new photo is the likely cause: keep everything
        // else and save the product with its previous photo.
        const imageChanged = image !== previousImage;
        product.image = previousImage;

        if (imageChanged && saveData()) {
            message = "مساحة التخزين في المتصفح ممتلئة، فحُفظ المنتج بدون الصورة الجديدة. اختر صورة أصغر أو احذف صوراً قديمة.";
            tone = "error";
        } else {
            // Nothing could be stored: undo, and leave the dialog open with
            // what was typed so nothing is lost.
            if (before) Object.assign(product, before);
            else products = products.filter(p => p !== product);
            inventoryToast(STORAGE_FULL, "error");
            return;
        }
    }

    selectedProductId = product.id;
    renderAll();

    // Closing the dialog resets the form and leaves edit mode.
    closeDialog("productModal");
    inventoryToast(message, tone);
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
        resetImageField(product.image);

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

        const kept = products;
        products = products.filter(p => p.id !== id);

        if (!saveData()) {
            products = kept;
            inventoryToast(STORAGE_FULL, "error");
            return;
        }

        if (selectedProductId === id) selectedProductId = null;
        renderAll();

        inventoryToast("تم حذف المنتج.");
    }
});

// ========================================
// Reset Product Form
// ========================================

$("productForm").addEventListener("reset", () => {

    resetImageField();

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

    const previousQuantity = product.quantity;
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

    if (!saveData()) {
        product.quantity = previousQuantity;
        movements.shift();
        inventoryToast(STORAGE_FULL, "error");
        return;
    }

    selectedProductId = productId;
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

    const alerts = madarStockAlerts(products);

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

    const kept = { products, movements };
    products = products.filter(product => !product.isDemo);
    movements = movements.filter(movement => !movement.isDemo);

    if (!saveData()) {
        ({ products, movements } = kept);
        inventoryToast(STORAGE_FULL, "error");
        return;
    }

    if (!products.some(p => p.id === selectedProductId)) selectedProductId = null;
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
    $("movementDate").value = madarIsoDaysAgo(0);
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

    // The sidebar counter and the bell follow the stock (script.js).
    if (typeof refreshStockIndicators === "function") refreshStockIndicators(products);

    refreshIcons();
}

// ========================================
// Initialize
// ========================================

$("productQuantity").readOnly = false;

setMovementDate();
renderAll();

})();
