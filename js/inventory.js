"use strict";

// ========================================
// INVENTORY - MADAR TECH
// Products, categories and stock movements, all from the server
// (api/products.php, api/categories.php, api/inventory.php).
// Depends on api.js, auth.js (madarCan, madarUserReady), script.js (showToast,
// emptyState, stockAlert, statusBadge, openDialog, closeDialog,
// RING_CIRCUMFERENCE, refreshStockIndicators) and catalog.js
// (madarStockAlerts, madarIsoDaysAgo). Excel is in inventory-excel.js.
// Wrapped in a function so its names never clash with script.js globals.
// ========================================

const madarInventory = (() => {

const $ = id => document.getElementById(id);

const KINDS = {
    ready: "جاهز",
    drink: "مشروب",
    supply: "مادة مشروبات"
};

const KIND_HINTS = {
    ready: "يُباع في الكاشير، وتُخصم حبة من المخزون مع كل بيع.",
    drink: "يُباع في الكاشير بلا مخزون. المخزون لمواده، مثل البن والأكواب.",
    supply: "لا تُباع. تخرج من المخزون بحركة استهلاك داخلي."
};

const DEFAULT_MINIMUM = 10;
const DEFAULT_UNIT = "حبة";
const PANEL_MOVEMENTS = 6;

const movementNames = {
    purchase: "وارد (شراء)",
    sale: "مباع",
    sale_cancellation: "إلغاء بيع",
    purchase_cancellation: "إلغاء شراء",
    internal_consumption: "استهلاك داخلي",
    damaged: "تالف",
    stock_count: "جرد وتسوية"
};

const MOVEMENT_TONES = {
    purchase: "success",
    sale_cancellation: "success",
    purchase_cancellation: "danger",
    sale: "info",
    damaged: "danger",
    internal_consumption: "",
    stock_count: "warning"
};

const priceFormatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const quantityFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const money = value => value === null ? "—" : `${priceFormatter.format(value)} ₪`;
const amount = value => quantityFormatter.format(value);

// 2026-12-14 -> 14/12/2026, as on the dashboard.
const displayDate = iso => iso.split("-").reverse().join("/");

let products = [];      // Every product, the disabled ones too.
let categories = [];
let movements = { items: [], total: 0, more: false };
let loaded = false;

let editingProductId = null;
let selectedProductId = null;

const productById = id => products.find(product => product.id === Number(id));
const isTracked = product => product.kind !== "drink";
// What the numbers, alerts and movements are about.
const stockedProducts = () => products.filter(product => product.active && isTracked(product));

const canEdit = () => madarCan("products.manage");
const canMove = () => madarCan("inventory.operations.manage", "inventory.count.manage");

// ========================================
// Load
// ========================================

async function reload() {
    [products, categories, movements] = await Promise.all([
        madarApi("products.php?action=list&active=all"),
        madarApi("categories.php?action=list"),
        madarApi("inventory.php?action=movements")
    ]);
    loaded = true;
    renderAll();
}

// After a change was saved: a failed refresh is already shown in a toast.
const refresh = () => reload().catch(() => {});

async function firstLoad() {
    try {
        await reload();
    } catch {
        $("productsTableBody").innerHTML = `
            <tr class="empty"><td colspan="5">
                ${emptyState("تعذّر تحميل المخزون", "تأكد من تشغيل الخادم ثم أعد المحاولة.")}
                <p style="text-align: center"><button type="button" class="btn btn-secondary" id="retryLoad">إعادة المحاولة</button></p>
            </td></tr>`;
        $("retryLoad").addEventListener("click", firstLoad, { once: true });
        refreshIcons();
    }
}

// Runs a save with its button disabled, so a double click saves once.
// The server's message is already in a toast when it fails.
async function whileSaving(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    try {
        await work();
    } catch (error) {
        if (!(error instanceof MadarApiError)) throw error;
    } finally {
        button.disabled = false;
    }
}

// ========================================
// Product Status
// ========================================

function getStatus(product) {
    if (!product.active) return { key: "disabled", label: "معطّل", tone: "" };
    if (!isTracked(product)) return { key: "none", label: "بلا مخزون", tone: "info" };
    if (product.quantity === 0) return { key: "out", label: "نافد", tone: "danger" };
    if (product.quantity <= product.minimum) return { key: "low", label: "قارب على النفاد", tone: "warning" };
    return { key: "available", label: "متوفر", tone: "success" };
}

// "1.5 كغ"; pieces go without a unit.
const withUnit = (value, unit) => unit && unit !== DEFAULT_UNIT ? `${amount(value)} ${unit}` : amount(value);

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
    ? `<span class="thumb"><img src="${escapeHTML(madarAssetUrl(product.image))}" alt="" loading="lazy"></span>`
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

// Shrinks the photo to 400px on its longest side, compresses it to JPEG at
// 0.8, uploads it and returns its path on the server, to save with the
// product. The server checks the file again.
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

    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", IMAGE_QUALITY));
    if (!blob) throw new Error("The image could not be compressed.");

    const body = new FormData();
    body.append("image", blob, "photo.jpg");
    return (await madarApi("products.php?action=upload_image", { body, quiet: true })).path;
}

const formatBytes = bytes => bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} ك.ب`
    : `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;

// What the dialog will do with the image on save.
const imageState = {
    file: null,         // a newly chosen file, compressed and uploaded on save
    path: null,         // where that file was uploaded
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
    imageState.path = null;
    imageState.previewUrl = null;
    $("productImage").value = "";
}

// Puts the dialog's image field back to the product's current photo, or empty.
function resetImageField(currentImage = "") {
    clearChosenImage();
    imageState.removed = false;
    setImageError("");

    if (currentImage) {
        showImagePreview(madarAssetUrl(currentImage), "الصورة الحالية", "اضغط \"تغيير\" لاختيار صورة أخرى.");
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

    const active = products.filter(product => product.active);
    const counts = { available: 0, low: 0, out: 0, none: 0 };

    active.forEach(product => { counts[getStatus(product).key] += 1; });

    $("totalProducts").textContent = active.length;
    $("availableProducts").textContent = counts.available;
    $("lowProducts").textContent = counts.low;
    $("outProducts").textContent = counts.out;

    $("totalCaption").textContent = !active.length ? "لا توجد أصناف بعد"
        : counts.none ? `منها ${counts.none} بلا مخزون (مشروبات)`
        : "في كل التصنيفات";

    const values = { total: active.length, ...counts };

    // Let the rings draw in from zero on the next frame.
    requestAnimationFrame(() => {
        document.querySelectorAll("[data-stock-ring]").forEach(ring => {
            const share = active.length ? values[ring.dataset.stockRing] / active.length : 0;
            const length = share * RING_CIRCUMFERENCE;
            ring.style.strokeDasharray = `${length.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
        });
    });
}

// ========================================
// Render Products
// ========================================

function stockCell(product) {
    if (!isTracked(product)) return '<span class="cell-muted">—</span>';

    const status = getStatus(product);
    const fill = product.quantity === 0
        ? 0
        : Math.max(6, Math.min(100, (product.quantity / Math.max(1, product.minimum * 2)) * 100));
    const barTone = status.key === "available" ? "muted" : status.tone;

    return `
        <div class="stock-meter">
            <span class="num">${amount(product.quantity)} <small>/ ${escapeHTML(withUnit(product.minimum, product.unit))}</small></span>
            <div class="progress ${barTone}" role="img"
                aria-label="المتبقي ${amount(product.quantity)} من حد أدنى ${amount(product.minimum)}">
                <span style="width: ${fill.toFixed(0)}%"></span>
            </div>
        </div>`;
}

function productMenu(product) {
    const item = (action, icon, label, danger = "") => `
        <button type="button" class="menu-item ${danger}" role="menuitem" data-action="${action}" data-id="${product.id}">
            <i data-lucide="${icon}"></i> ${label}
        </button>`;

    const items = [
        canEdit() && item("edit", "pencil", "تعديل المنتج"),
        item("history", "history", "سجل الحركة"),
        canMove() && product.active && isTracked(product) && item("move", "arrow-left-right", "تسجيل حركة"),
        canEdit() && '<span class="menu-sep" role="separator"></span>',
        canEdit() && !product.active && item("activate", "circle-check", "إعادة التفعيل"),
        canEdit() && product.active && product.used && item("delete", "ban", "تعطيل المنتج", "danger"),
        canEdit() && !product.used && item("delete", "trash-2", "حذف المنتج", "danger")
    ];

    return `
        <div class="menu">
            <button type="button" class="menu-toggle" aria-haspopup="true" aria-expanded="false"
                aria-label="خيارات ${escapeHTML(product.name)}">
                <i data-lucide="ellipsis"></i>
            </button>
            <div class="menu-list" role="menu" hidden>${items.filter(Boolean).join("")}</div>
        </div>`;
}

function productRow(product) {

    const status = getStatus(product);
    const selected = product.id === selectedProductId ? "is-selected" : "";

    return `
        <tr data-id="${product.id}" class="${selected}">
            <td>
                <div class="cell-product">
                    ${thumb(product)}
                    <span>
                        <strong>${escapeHTML(product.name)}</strong>
                        <small>${escapeHTML(product.category || "بلا تصنيف")} · <bdi>${escapeHTML(product.sku)}</bdi></small>
                    </span>
                </div>
            </td>

            <td class="cell-num">${money(product.price)}</td>

            <td>${stockCell(product)}</td>

            <td>${statusBadge(status.tone, status.label)}</td>

            <td>${productMenu(product)}</td>
        </tr>
    `;
}

function renderProducts() {

    if (!loaded) return;

    const tbody = $("productsTableBody");

    const search = $("productSearch").value.trim().toLowerCase();
    const category = Number($("categoryFilter").value);
    const stock = $("stockFilter").value;

    // The disabled ones show only when asked for.
    const listed = products.filter(product => stock === "disabled" ? !product.active : product.active);

    const filtered = listed.filter(product =>
        `${product.name} ${product.sku} ${product.alias}`.toLowerCase().includes(search) &&
        (!category || product.category_id === category) &&
        (!stock || getStatus(product).key === stock));

    $("displayedProducts").textContent = filtered.length === listed.length
        ? `${listed.length} صنف`
        : `${filtered.length} من ${listed.length} صنف`;

    syncStatusTiles();

    if (products.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا توجد منتجات بعد",
            canEdit() ? "أضف أول منتج من زر \"منتج جديد\"، أو استوردها من Excel." : "يضيفها مسؤول المخزون.");
    } else if (filtered.length === 0) {
        tbody.innerHTML = emptyRow(5, "لا توجد منتجات مطابقة", "غيّر كلمة البحث أو التصنيف أو الحالة.");
    } else {
        tbody.innerHTML = filtered.map(productRow).join("");
    }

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
        $("displayedProducts").textContent = `${movements.total} حركة مسجلة، الأحدث أولاً`;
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
        row.classList.toggle("is-selected", Number(row.dataset.id) === id);
    });

    renderPanel();

    // Below 1280px the panel sits under the table.
    if (reveal && window.matchMedia("(max-width: 1280px)").matches) {
        $("productPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

const signedQuantity = movement =>
    `<span class="qty-signed ${movement.delta > 0 ? "in" : "out"}">${movement.delta > 0 ? "+" : "-"}${amount(Math.abs(movement.delta))}</span>`;

function timelineItem(movement) {
    return `
        <li class="timeline-item">
            <span class="timeline-dot ${MOVEMENT_TONES[movement.type]}" aria-hidden="true"></span>
            <div class="timeline-body">
                <strong>${movementNames[movement.type]}</strong>
                <small>${displayDate(movement.date)}، ${escapeHTML(movement.employee)}</small>
                ${movement.notes ? `<small>${escapeHTML(movement.notes)}</small>` : ""}
            </div>
            <div class="timeline-end">
                ${signedQuantity(movement)}
                <small>الرصيد ${amount(movement.balance)}</small>
            </div>
        </li>
    `;
}

async function renderPanel() {

    const product = productById(selectedProductId);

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

    $("panelTitle").innerHTML = `
        ${thumb(product)}
        <div>
            <h2>${escapeHTML(product.name)}</h2>
            <p>${escapeHTML(product.category || "بلا تصنيف")}، ${product.price === null ? KINDS[product.kind] : money(product.price)}</p>
        </div>`;

    if (!isTracked(product)) {
        $("panelBody").innerHTML = emptyState("مشروب بلا مخزون", "يُباع دون خصم من المخزون. سجّل استهلاك مواده، مثل البن والأكواب.");
        refreshIcons();
        return;
    }

    $("panelBody").innerHTML = `
        <dl class="kpi-grid">
            <div class="kpi">
                <dt><span class="dot ${status.key === "available" ? "navy" : status.tone}"></span>المتبقي</dt>
                <dd>${escapeHTML(withUnit(product.quantity, product.unit))}</dd>
                <small>${status.label}</small>
            </div>
            <div class="kpi is-net">
                <dt>الحد الأدنى</dt>
                <dd>${amount(product.minimum)}</dd>
                <small>ينبّه عند الوصول إليه</small>
            </div>
        </dl>

        <div id="panelHistory"><span class="skeleton w-80"></span></div>

        ${canMove() && product.active ? `
        <div class="form-actions">
            <button type="button" class="btn btn-secondary" data-action="move" data-id="${product.id}">
                <i data-lucide="arrow-left-right"></i>
                تسجيل حركة لهذا المنتج
            </button>
        </div>` : ""}`;

    refreshIcons();

    const box = $("panelHistory");
    let history;
    try {
        history = await madarApi(`inventory.php?action=movements&product_id=${product.id}`, { quiet: true });
    } catch (error) {
        box.innerHTML = emptyState("تعذّر تحميل الحركات", error.message);
        refreshIcons();
        return;
    }
    // Another product was chosen meanwhile: this box is no longer on the page.
    if (!box.isConnected) return;

    const shown = history.items.slice(0, PANEL_MOVEMENTS);
    box.innerHTML = shown.length
        ? `<ol class="timeline" aria-label="آخر الحركات">${shown.map(timelineItem).join("")}</ol>`
        : emptyState("لا حركات بعد", "تظهر هنا حركات هذا المنتج بعد تسجيلها.");
    if (history.total > shown.length) {
        box.insertAdjacentHTML("beforeend",
            `<p class="field-hint" style="margin-top: var(--sp-3)">يظهر آخر ${shown.length} من ${history.total} حركة. السجل الكامل في تبويب "الحركات".</p>`);
    }
    refreshIcons();
}

$("panelBody").addEventListener("click", event => {
    const button = event.target.closest('[data-action="move"]');
    if (button) openMovementDialog(button.dataset.id);
});

// ========================================
// Add / Edit Product
// ========================================

// A hidden field is disabled too, so it never stops the form.
function showField(inputId, visible) {
    $(inputId).disabled = !visible;
    $(inputId).closest(".field").hidden = !visible;
}

// The fields each kind of product has.
function fitProductForm() {
    const kind = $("productKind").value;
    const step = kind === "supply" ? "0.001" : "1";

    $("kindHint").textContent = KIND_HINTS[kind] ?? "";
    showField("productPrice", kind !== "supply");
    showField("productUnit", kind === "supply");
    showField("productQuantity", kind !== "drink");
    showField("productMinimum", kind !== "drink");
    $("productQuantity").step = step;
    $("productMinimum").step = step;
}

$("productKind").addEventListener("change", fitProductForm);

function openProductDialog(product = null) {
    const isEditing = product !== null;
    editingProductId = product?.id ?? null;

    $("productForm").reset();
    $("productModalTitle").textContent = isEditing ? "تعديل المنتج" : "منتج جديد";
    $("productModalLead").textContent = isEditing
        ? "الكمية لا تتغير من هنا، بل من \"تسجيل حركة مخزون\"."
        : "يظهر في المخزون فور حفظه، وفي الكاشير إن كان للبيع.";

    $("productName").value = product?.name ?? "";
    $("productKind").value = product?.kind ?? "ready";
    $("productCategory").value = product?.category_id ?? "";
    $("productPrice").value = product?.price ?? "";
    $("productUnit").value = product?.unit ?? DEFAULT_UNIT;
    $("productQuantity").value = product?.quantity ?? 0;
    $("productQuantity").readOnly = isEditing;
    $("quantityHint").hidden = !isEditing;
    $("productMinimum").value = product?.minimum ?? DEFAULT_MINIMUM;
    $("productSku").value = product?.sku ?? "";
    $("productAlias").value = product?.alias ?? "";
    resetImageField(product?.image);
    fitProductForm();

    $("productForm").querySelector('button[type="submit"]').innerHTML =
        `<i data-lucide="check"></i> ${isEditing ? "حفظ التعديلات" : "حفظ المنتج"}`;

    refreshIcons();
    openDialog("productModal");
}

$("newProductBtn").addEventListener("click", () => openProductDialog());

$("productForm").addEventListener("submit", event => {

    event.preventDefault();

    const isEditing = editingProductId !== null;
    const field = id => $(id).disabled ? null : $(id).value;

    const body = {
        name: $("productName").value,
        kind: $("productKind").value,
        category_id: Number($("productCategory").value),
        price: field("productPrice"),
        unit: field("productUnit") ?? DEFAULT_UNIT,
        minimum: field("productMinimum"),
        sku: $("productSku").value,
        alias: $("productAlias").value,
        ...(isEditing ? { id: editingProductId } : { quantity: field("productQuantity") })
    };

    whileSaving($("productForm").querySelector('button[type="submit"]'), async () => {
        if (imageState.file) {
            // Kept, so saving again after a refused field does not upload twice.
            try {
                imageState.path ??= await saveProductImage(imageState.file);
            } catch (error) {
                setImageError(error instanceof MadarApiError ? error.message : "تعذّرت قراءة الصورة. جرّب صورة أخرى.");
                return;
            }
            body.image = imageState.path;
        } else if (imageState.removed) {
            body.image = "";
        }

        const saved = await madarApi(`products.php?action=${isEditing ? "update" : "create"}`, { body });

        selectedProductId = saved.id;
        closeDialog("productModal");
        showToast(isEditing ? "تم حفظ تعديلات المنتج." : "تمت إضافة المنتج.");
        await refresh();
    });
});

$("productModal").addEventListener("dialog:close", () => {
    editingProductId = null;
    resetImageField();
});

// ========================================
// Row actions: select, edit, history, move, delete, activate
// ========================================

$("productsTableBody").addEventListener("click", event => {

    const button = event.target.closest("[data-action]");

    if (!button) {
        // A click anywhere else on a row selects it (the menu toggle aside).
        const row = event.target.closest("tr[data-id]");
        if (row && !event.target.closest(".menu")) selectProduct(Number(row.dataset.id), { reveal: true });
        return;
    }

    const product = productById(button.dataset.id);
    if (!product) return;

    const actions = {
        edit: () => openProductDialog(product),
        history: () => selectProduct(product.id, { reveal: true }),
        move: () => openMovementDialog(product.id),
        delete: () => deleteProduct(button, product),
        activate: () => activateProduct(button, product)
    };
    actions[button.dataset.action]?.();
});

function deleteProduct(button, product) {
    const question = product.used
        ? `هل تريد تعطيل "${product.name}"؟ يختفي من الكاشير والقائمة، وتبقى حركاته في السجل. يمكنك إعادة تفعيله لاحقاً.`
        : `هل تريد حذف "${product.name}" نهائياً؟`;
    if (!confirm(question)) return;

    whileSaving(button, async () => {
        const { result } = await madarApi("products.php?action=delete", { body: { id: product.id } });
        showToast(result === "deleted" ? "تم حذف المنتج." : "تم تعطيل المنتج، وسجل حركاته محفوظ.");
        await refresh();
    });
}

function activateProduct(button, product) {
    whileSaving(button, async () => {
        await madarApi("products.php?action=set_active", { body: { id: product.id, active: true } });
        showToast("تمت إعادة تفعيل المنتج.");
        await refresh();
    });
}

// ========================================
// Categories
// ========================================

function renderCategoryOptions() {
    const options = categories.map(({ id, name }) => `<option value="${id}">${escapeHTML(name)}</option>`).join("");

    for (const [id, first] of [["categoryFilter", "كل التصنيفات"], ["productCategory", "اختر التصنيف"]]) {
        const select = $(id);
        const previous = select.value;
        select.innerHTML = `<option value="">${first}</option>${options}`;
        select.value = categories.some(category => String(category.id) === previous) ? previous : "";
    }
}

function renderCategoryList() {
    $("categoryList").innerHTML = categories.map(({ id, name, products: count }) => `
        <li class="category-row">
            <form data-category="${id}">
                <input class="input" type="text" value="${escapeHTML(name)}" maxlength="60" required
                    aria-label="اسم التصنيف ${escapeHTML(name)}">
                <small>${count === 0 ? "فارغ" : count === 1 ? "منتج واحد" : `${count} منتجات`}</small>
                <button type="submit" class="btn btn-secondary btn-sm" disabled>حفظ</button>
                <button type="button" class="icon-btn" data-delete-category="${id}" ${count ? "disabled" : ""}
                    aria-label="حذف ${escapeHTML(name)}"
                    title="${count ? "لا يُحذف تصنيف فيه منتجات" : "حذف"}"><i data-lucide="trash-2"></i></button>
            </form>
        </li>`).join("");
}

$("categoriesBtn").addEventListener("click", () => {
    renderCategoryList();
    refreshIcons();
    openDialog("categoriesModal");
});

$("categoryList").addEventListener("input", event => {
    const input = event.target;
    input.form.querySelector('button[type="submit"]').disabled = input.value.trim() === input.defaultValue;
});

$("categoryList").addEventListener("submit", event => {
    event.preventDefault();
    const form = event.target;

    whileSaving(form.querySelector('button[type="submit"]'), async () => {
        await madarApi("categories.php?action=update", {
            body: { id: Number(form.dataset.category), name: form.querySelector("input").value }
        });
        showToast("تم حفظ اسم التصنيف.");
        await refresh();
    });
});

$("categoryList").addEventListener("click", event => {
    const button = event.target.closest("[data-delete-category]");
    if (!button) return;

    const category = categories.find(({ id }) => id === Number(button.dataset.deleteCategory));
    if (!confirm(`هل تريد حذف التصنيف "${category.name}"؟`)) return;

    whileSaving(button, async () => {
        await madarApi("categories.php?action=delete", { body: { id: category.id } });
        showToast("تم حذف التصنيف.");
        await refresh();
    });
});

$("categoryForm").addEventListener("submit", event => {
    event.preventDefault();

    whileSaving(event.target.querySelector('button[type="submit"]'), async () => {
        await madarApi("categories.php?action=create", { body: { name: $("newCategoryName").value } });
        $("newCategoryName").value = "";
        showToast("تمت إضافة التصنيف.");
        await refresh();
    });
});

// ========================================
// Register Stock Movement
// ========================================

function renderMovementOptions() {

    const select = $("movementProduct");
    const previous = select.value;

    select.innerHTML = `
        <option value="">اختر المنتج</option>
        ${stockedProducts().map(product => `
            <option value="${product.id}">
                ${escapeHTML(product.name)} (المتبقي ${escapeHTML(withUnit(product.quantity, product.unit))})
            </option>
        `).join("")}
    `;

    if (stockedProducts().some(product => String(product.id) === previous)) select.value = previous;
}

// A count takes what is on the shelf; the other two take what left it.
function fitMovementForm() {
    const isCount = $("movementType").value === "stock_count";
    const product = productById($("movementProduct").value);
    const input = $("movementQuantity");

    $("movementQuantityLabel").textContent = isCount ? "الكمية الموجودة فعلاً" : "الكمية الخارجة";
    $("movementQuantityHint").textContent = !product ? ""
        : isCount ? `المسجل الآن ${withUnit(product.quantity, product.unit)}. اكتب ما عددته، ويُحسب الفرق تلقائياً.`
        : `المتوفر ${withUnit(product.quantity, product.unit)}`;

    input.step = product?.kind === "supply" ? "0.001" : "1";
    input.min = isCount ? "0" : input.step;

    // A count is dated by the moment it is recorded.
    showField("movementDate", !isCount);
}

function openMovementDialog(productId = "") {
    $("movementForm").reset();
    $("movementDate").value = $("movementDate").max = madarIsoDaysAgo(0);
    $("movementEmployee").value = madarCurrentUser()?.name ?? "";
    $("movementProduct").value = productId;
    fitMovementForm();
    openDialog("movementModal");
}

$("newMovementBtn").addEventListener("click", () => openMovementDialog());
$("movementProduct").addEventListener("change", fitMovementForm);
$("movementType").addEventListener("change", fitMovementForm);

$("movementForm").addEventListener("submit", event => {

    event.preventDefault();

    const product = productById($("movementProduct").value);
    if (!product) return;

    const type = $("movementType").value;
    const quantity = $("movementQuantity").value;
    const notes = $("movementNotes").value;

    whileSaving($("movementForm").querySelector('button[type="submit"]'), async () => {
        let saved;
        try {
            saved = type === "stock_count"
                ? await madarApi("inventory.php?action=count", {
                    body: { product_id: product.id, counted: quantity, expected: product.quantity, notes }
                })
                : await madarApi("inventory.php?action=operation", {
                    body: { product_id: product.id, type, quantity, date: $("movementDate").value, notes }
                });
        } catch (error) {
            // The stock is not what this page shows: get it, keep the form.
            if (error.status === 409) await refresh();
            throw error;
        }

        selectedProductId = product.id;
        closeDialog("movementModal");
        showToast(saved.from === saved.quantity
            ? `الجرد مطابق. رصيد ${product.name} ${amount(saved.quantity)} كما هو.`
            : `تم تسجيل الحركة. رصيد ${product.name} الآن ${withUnit(saved.quantity, product.unit)}.`);
        await refresh();
    });
});

// ========================================
// Movement History
// ========================================

function renderMovements() {

    const tbody = $("movementTableBody");

    $("movementsCount").textContent = movements.total;
    $("moreMovementsBtn").hidden = !movements.more;

    if (movements.items.length === 0) {
        tbody.innerHTML = emptyRow(7, "لا توجد حركات بعد", "يظهر هنا كل ما دخل المخزون وخرج منه.");
        return;
    }

    tbody.innerHTML = movements.items.map(movement => `
        <tr>
            <td class="cell-strong">${escapeHTML(movement.product)}</td>

            <td>${statusBadge(MOVEMENT_TONES[movement.type], movementNames[movement.type])}</td>

            <td>${signedQuantity(movement)}</td>

            <td class="cell-num">${escapeHTML(withUnit(movement.balance, movement.unit))}</td>

            <td class="cell-muted">${displayDate(movement.date)}</td>

            <td>${escapeHTML(movement.employee)}</td>

            <td class="cell-muted">${escapeHTML(movement.notes || "—")}</td>
        </tr>
    `).join("");
}

$("moreMovementsBtn").addEventListener("click", event => {
    whileSaving(event.currentTarget, async () => {
        const next = await madarApi(`inventory.php?action=movements&before=${movements.items.at(-1).id}`);
        movements = { ...next, items: [...movements.items, ...next.items] };
        renderMovements();
    });
});

// ========================================
// Stock Alerts
// ========================================

function renderAlerts(alerts) {
    $("stockAlerts").innerHTML = alerts.length
        // Same item as the dashboard's "تحتاج انتباهك" list.
        ? alerts.map(stockAlert).join("")
        : emptyState("المخزون بخير", "كل الأصناف فوق الحد الأدنى.");
}

// ========================================
// Search & Filters
// ========================================

$("productSearch").addEventListener("input", renderProducts);

$("categoryFilter").addEventListener("change", renderProducts);

$("stockFilter").addEventListener("change", renderProducts);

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
    if (!productById(selectedProductId)) {
        const sorted = stockedProducts().sort((a, b) =>
            (a.quantity - a.minimum) - (b.quantity - b.minimum));
        selectedProductId = sorted[0]?.id ?? null;
    }

    const alerts = madarStockAlerts(stockedProducts());

    renderStatistics();
    renderCategoryOptions();
    renderCategoryList();
    renderProducts();
    renderMovementOptions();
    if ($("movementModal").classList.contains("show")) fitMovementForm();
    renderMovements();
    renderAlerts(alerts);
    renderPanel();

    if (!$("movementsPanel").hidden) showTab("movementsPanel");

    // The sidebar counter and the bell follow the stock (script.js).
    refreshStockIndicators(alerts);

    refreshIcons();
}

// ========================================
// Initialize
// ========================================

madarUserReady.then(() => {
    // Hidden in the page until the role is known; the server refuses them anyway.
    document.querySelectorAll("[data-needs]").forEach(element => {
        element.hidden = !madarCan(...element.dataset.needs.split(" "));
    });
    firstLoad();
});

return {
    products: () => products,
    categories: () => categories,
    refresh,
    whileSaving,
    escapeHTML,
    amount,
    money,
    KINDS
};

})();
