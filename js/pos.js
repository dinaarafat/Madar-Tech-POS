"use strict";

// Cashier screen: catalog, current invoice, payment and printed receipt.
// Depends on api.js, auth.js, script.js (showToast) and catalog.js (madarPlans).

// The subscription plans, then the products for sale from the server.
// A product's id here is its SKU.
let products = madarPlans();
let productsState = "loading";   // "loading" | "ready" | "failed"
let productsLoadedAt = 0;

const PRODUCTS_FRESH_MS = 60 * 1000;

const categoryTitles = { all: "جميع الأصناف", subscriptions: "الاشتراكات" };

let cart = [];
let selectedCategory = "all";
let lastFocusBeforeModal = null;

const byId = id => document.getElementById(id);

// Whole shekels without decimals; fractions (after a discount) keep two.
const priceFormatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const formatPrice = value => `${priceFormatter.format(value)} ₪`;
const currency = formatPrice;

const escapeText = value => String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

const pluralPieces = count => (count === 1 ? "قطعة واحدة" : count === 2 ? "قطعتان" : `${count} قطع`);

function showPosMessage(message, tone = "success", action) {
    if (typeof showToast === "function") {
        showToast(message, tone, action);
    } else {
        window.alert(message);
    }
}

// =========================
// Catalog
// =========================

async function loadProducts() {
    try {
        const data = await madarApi("products.php?action=pos", { quiet: true });

        data.categories.forEach(({ id, name }) => { categoryTitles[id] = name; });
        products = [
            ...madarPlans(),
            ...data.products.map(product => ({
                id: product.sku,
                name: product.name,
                alias: product.alias,
                category: String(product.category_id ?? ""),
                price: product.price,
                image: madarAssetUrl(product.image),
                // Drinks hold no stock of their own.
                quantity: product.kind === "ready" ? product.quantity : null,
                minimum: product.minimum
            }))
        ];
        productsState = "ready";
        productsLoadedAt = Date.now();
        renderCategories(data.categories);
    } catch (error) {
        // Already on screen: keep selling from the last list.
        if (productsState === "ready") return;
        productsState = "failed";
        showPosMessage(error.message, "error");
    }
    renderProducts();
}

function filteredProducts() {
    const search = byId("productSearch").value.trim().toLocaleLowerCase("ar");

    return products.filter(product =>
        (selectedCategory === "all" || product.category === selectedCategory) &&
        `${product.name} ${product.alias ?? ""}`.toLocaleLowerCase("ar").includes(search)
    );
}

const quantityInCart = id => cart.find(item => item.id === id)?.quantity ?? 0;

const subscriptionCard = product => {
    const inCart = quantityInCart(product.id);

    return `
    <button class="product-card sub-card" type="button" data-id="${escapeText(product.id)}"
        aria-label="أضف ${escapeText(product.name)}، ${formatPrice(product.price)}">
        <span class="sub-orbit" aria-hidden="true">${escapeText(product.short)}</span>
        <span class="sub-period">${escapeText(product.period)}</span>
        <span class="product-name">${escapeText(product.name)}</span>
        <span class="product-price">${formatPrice(product.price)}</span>
        <span class="in-cart" ${inCart ? "" : "hidden"}>${inCart}</span>
    </button>`;
};

function stockTag({ quantity, minimum }) {
    if (quantity === null || quantity > minimum) return "";
    return quantity === 0
        ? '<span class="low-tag is-out">نافد</span>'
        : '<span class="low-tag">كمية منخفضة</span>';
}

const productCard = product => {
    const inCart = quantityInCart(product.id);

    return `
    <button class="product-card" type="button" data-id="${escapeText(product.id)}"
        aria-label="أضف ${escapeText(product.name)}، ${formatPrice(product.price)}">
        <span class="product-photo${product.image ? "" : " no-photo"}">
            ${product.image
                ? `<img src="${escapeText(product.image)}" alt="" loading="lazy"
                    onerror="this.parentElement.classList.add('no-photo'); this.remove()">`
                : ""}
            <span class="product-initial" aria-hidden="true">${escapeText(product.name.trim().charAt(0))}</span>
            ${stockTag(product)}
        </span>
        <span class="product-name">${escapeText(product.name)}</span>
        ${product.quantity === null ? "" : `<span class="product-stock">المتبقي ${product.quantity}</span>`}
        <span class="product-foot">
            <span class="product-price">${formatPrice(product.price)}</span>
            <span class="add-dot" aria-hidden="true"><i data-lucide="plus"></i></span>
        </span>
        <span class="in-cart" ${inCart ? "" : "hidden"}>${inCart}</span>
    </button>`;
};

function renderProducts() {
    if (productsState === "loading") return; // The skeletons stay.

    if (productsState === "failed") {
        byId("productsCount").textContent = "";
        byId("productsGrid").innerHTML = `
            <div class="empty-state products-empty">
                <span class="orbit-icon"><i data-lucide="wifi-off"></i></span>
                <h3>تعذّر تحميل المنتجات</h3>
                <p>تأكد من تشغيل الخادم ثم أعد المحاولة.</p>
                <button type="button" class="btn btn-secondary" id="retryProducts">إعادة المحاولة</button>
            </div>`;
        window.lucide?.createIcons();
        return;
    }

    const list = filteredProducts();

    byId("catalogTitle").textContent = categoryTitles[selectedCategory] ?? "الأصناف المتاحة";
    byId("productsCount").textContent = list.length === 1 ? "صنف واحد" : `${list.length} أصناف`;

    if (!list.length) {
        byId("productsGrid").innerHTML = `
            <div class="empty-state products-empty">
                <span class="orbit-icon"><i data-lucide="search-x"></i></span>
                <h3>لا يوجد صنف بهذا الاسم</h3>
                <p>جرّب كلمة أقصر، أو اختر تصنيف «الكل».</p>
            </div>`;
    } else {
        byId("productsGrid").innerHTML = list
            .map(product => (product.category === "subscriptions" ? subscriptionCard(product) : productCard(product)))
            .join("");
    }

    window.lucide?.createIcons();
}

// "الكل", the subscriptions, then the categories that have something for sale.
function renderCategories(serverCategories) {
    const keys = ["all", "subscriptions", ...serverCategories.map(({ id }) => String(id))];
    if (!keys.includes(selectedCategory)) selectedCategory = "all";

    byId("categories").innerHTML = keys.map(key => {
        const active = key === selectedCategory;
        const count = key === "all"
            ? products.length
            : products.filter(product => product.category === key).length;

        return `
        <button type="button" class="category${active ? " active" : ""}" data-category="${key}"
            aria-pressed="${active}">${key === "all" ? "الكل" : escapeText(categoryTitles[key])}
            <span class="category-count">${count}</span></button>`;
    }).join("");
}

// Updates the "in cart" badges without re-rendering the grid.
function syncCardBadges() {
    document.querySelectorAll("#productsGrid .product-card").forEach(card => {
        const badge = card.querySelector(".in-cart");
        const quantity = quantityInCart(card.dataset.id);

        badge.hidden = quantity === 0;
        badge.textContent = quantity;
    });
}

// =========================
// Cart
// =========================

function addToCart(id) {
    const product = products.find(item => item.id === id);

    if (!product || !Number.isFinite(product.price) || product.price <= 0) {
        showPosMessage("لا يمكن بيع هذا الصنف قبل تحديد سعره من المخزون.", "error");
        return;
    }

    const existing = cart.find(item => item.id === id);

    if (existing) {
        existing.quantity += 1;
    } else {
        cart.push({ id: product.id, name: product.name, price: product.price, quantity: 1 });
    }

    renderCart(id);
}

function changeQuantity(id, amount) {
    const item = cart.find(product => product.id === id);
    if (!item) return;

    item.quantity += amount;

    if (item.quantity <= 0) {
        cart = cart.filter(product => product.id !== id);
    }

    renderCart(item.quantity > 0 ? id : null);
}

function removeItem(id) {
    cart = cart.filter(product => product.id !== id);
    renderCart();
}

function getTotals() {
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const enteredDiscount = Number(byId("discount").value) || 0;

    // The discount can never exceed the invoice.
    const discount = Math.min(Math.max(0, enteredDiscount), subtotal);

    return { count, subtotal, discount, total: subtotal - discount };
}

const cartRow = item => `
    <article class="cart-item" data-row="${escapeText(item.id)}">
        <div class="cart-item-info">
            <strong>${escapeText(item.name)}</strong>
            <small>${formatPrice(item.price)} للوحدة</small>
        </div>

        <div class="quantity-control" role="group" aria-label="كمية ${escapeText(item.name)}">
            <button type="button" data-action="decrease" data-id="${escapeText(item.id)}"
                aria-label="${item.quantity === 1 ? "حذف الصنف" : "تقليل الكمية"}">−</button>
            <span aria-live="polite">${item.quantity}</span>
            <button type="button" data-action="increase" data-id="${escapeText(item.id)}"
                aria-label="زيادة الكمية">+</button>
        </div>

        <strong class="cart-line-total">${formatPrice(item.price * item.quantity)}</strong>
    </article>`;

// changedId: the row to highlight after an add or a quantity change.
function renderCart(changedId = null) {
    const container = byId("cartItems");

    if (!cart.length) {
        container.innerHTML = `
            <div class="empty-state cart-empty">
                <span class="orbit-icon"><i data-lucide="shopping-basket"></i></span>
                <h3>الفاتورة فارغة</h3>
                <p>اضغط على أي صنف لإضافته هنا.</p>
            </div>`;
    } else {
        container.innerHTML = cart.map(cartRow).join("");
    }

    const totals = getTotals();

    byId("cartCount").textContent = pluralPieces(totals.count);
    byId("summaryCount").textContent = totals.count;
    byId("subtotal").textContent = formatPrice(totals.subtotal);
    byId("total").textContent = formatPrice(totals.total);
    byId("paymentTotal").textContent = formatPrice(totals.total);

    syncCheckoutState(totals);
    byId("clearCart").disabled = !cart.length;
    renderCustomerCard();

    const bar = byId("mobileCartBar");
    if (bar) {
        bar.hidden = !cart.length;
        byId("mobileCartCount").textContent = totals.count;
        byId("mobileCartTotal").textContent = formatPrice(totals.total);
    }

    syncCardBadges();
    window.lucide?.createIcons();

    if (changedId) {
        const row = container.querySelector(`[data-row="${CSS.escape(changedId)}"]`);
        if (!row) return;

        row.classList.add("is-changed");

        // Scroll inside the invoice panel only, never the page: on mobile
        // the cashier stays in the catalog while adding items.
        const panel = container.closest(".receipt");
        const view = panel.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        if (box.bottom > view.bottom) panel.scrollTop += box.bottom - view.bottom;
        else if (box.top < view.top) panel.scrollTop -= view.top - box.top;
    }
}

const selectedCartPayment = () =>
    document.querySelector('input[name="cartPayment"]:checked')?.value ?? null;

// Enabled only with items, a positive total and a chosen payment method.
function syncCheckoutState(totals = getTotals()) {
    const hasItems = cart.length > 0 && totals.total > 0;
    const hasPayment = selectedCartPayment() !== null;
    const hint = byId("checkoutHint");

    byId("checkoutBtn").disabled = !(hasItems && hasPayment);

    hint.hidden = hasItems && hasPayment;
    hint.textContent = !hasItems ? "أضف صنفاً لبدء الفاتورة." : "اختر وسيلة الدفع للمتابعة.";
}

// =========================
// Customer
// =========================

const CASH_CUSTOMER = "عميل نقدي";

function renderCustomerCard() {
    const name = byId("customerName").value.trim();
    const phone = byId("customerPhone").value.trim();
    const subscription = cart.find(item => item.id.startsWith("sub-"));

    byId("customerDisplayName").textContent = name || CASH_CUSTOMER;
    byId("customerInitial").textContent = (name || CASH_CUSTOMER).charAt(0);

    let detail;
    if (subscription) detail = `عميل · ${subscription.name}`;
    else if (name || phone) detail = phone ? `عميل · ${phone}` : "عميل";
    else detail = "بدون اسم أو رقم جوال";

    byId("customerDisplayType").textContent = detail;
}

function setCustomerEditing(isEditing) {
    const button = byId("customerEditBtn");

    byId("customerFields").hidden = !isEditing;
    button.setAttribute("aria-expanded", String(isEditing));
    button.textContent = isEditing ? "تم" : "تغيير";

    if (isEditing) byId("customerName").focus();
}

function clearCart() {
    if (!cart.length) return;

    const previous = { items: cart.map(item => ({ ...item })), discount: byId("discount").value };

    cart = [];
    byId("discount").value = "0";
    renderCart();

    showPosMessage("تم إفراغ الفاتورة", "info", {
        label: "تراجع",
        onClick: () => {
            cart = previous.items;
            byId("discount").value = previous.discount;
            renderCart();
        }
    });
}

// =========================
// Payment
// =========================

function openPaymentModal() {
    if (!cart.length) return;

    lastFocusBeforeModal = document.activeElement;
    byId("paymentError").hidden = true;
    byId("paymentModal").classList.add("show");
    byId("paymentModal").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    const chosen = selectedCartPayment();
    document.querySelectorAll('input[name="payment"]').forEach(input => {
        input.checked = input.value === chosen;
    });

    const checked = document.querySelector('input[name="payment"]:checked');
    (checked ?? document.querySelector('input[name="payment"]')).focus();
}

function closePaymentModal() {
    byId("paymentModal").classList.remove("show");
    byId("paymentModal").setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    lastFocusBeforeModal?.focus?.();
}

// The printed receipt is the shared .receipt-paper component (script.js).
function buildReceipt(invoice) {
    byId("receiptPrint").innerHTML = madarReceipt(invoice);
}

function confirmPayment() {
    const selectedPayment = document.querySelector('input[name="payment"]:checked');

    if (!selectedPayment) {
        byId("paymentError").hidden = false;
        document.querySelector('input[name="payment"]').focus();
        return;
    }

    const totals = getTotals();

    if (!cart.length || totals.total <= 0) {
        showPosMessage("لا يمكن تأكيد فاتورة فارغة أو بقيمة صفرية.", "error");
        return;
    }

    const invoice = {
        number: `MD-${Date.now()}`,
        customer: byId("customerName").value.trim(),
        phone: byId("customerPhone").value.trim(),
        items: cart.map(({ id, name, price, quantity }) => ({ id, name, price, quantity })),
        subtotal: totals.subtotal,
        discount: totals.discount,
        total: totals.total,
        payment: selectedPayment.value,
        date: new Date().toLocaleString("ar-PS-u-nu-latn"),
        createdAt: new Date().toISOString()
    };

    // Demo only: saved in this browser, not on a server.
    try {
        const savedInvoices = JSON.parse(localStorage.getItem("madarPosDemoInvoices") || "[]");
        savedInvoices.push(invoice);
        localStorage.setItem("madarPosDemoInvoices", JSON.stringify(savedInvoices));
    } catch (error) {
        console.warn("تعذر حفظ الفاتورة محلياً:", error);
    }

    buildReceipt(invoice);
    closePaymentModal();
    showPosMessage(`تم تسجيل الفاتورة بمبلغ ${formatPrice(invoice.total)}`);

    cart = [];
    byId("customerName").value = "";
    byId("customerPhone").value = "";
    byId("discount").value = "0";
    selectedPayment.checked = false;
    document.querySelectorAll('input[name="cartPayment"]').forEach(input => { input.checked = false; });
    setCustomerEditing(false);
    renderCart();

    window.setTimeout(() => madarPrintReceipt(`فاتورة ${invoice.number}`), 250);
}

// =========================
// Events
// =========================

function selectCategory(button) {
    document.querySelectorAll("#categories .category").forEach(item => {
        const isActive = item === button;
        item.classList.toggle("active", isActive);
        item.setAttribute("aria-pressed", String(isActive));
    });

    selectedCategory = button.dataset.category;
    renderProducts();
}

function bindPosEvents() {
    // Prices and quantities change during the day: refresh on coming back.
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && Date.now() - productsLoadedAt > PRODUCTS_FRESH_MS) loadProducts();
    });

    byId("productsGrid").addEventListener("click", event => {
        if (event.target.closest("#retryProducts")) {
            loadProducts();
            return;
        }

        const card = event.target.closest(".product-card");
        if (!card || card.disabled) return;

        addToCart(card.dataset.id);

        // A short pulse confirms the tap without a toast on every item.
        card.classList.remove("just-added");
        void card.offsetWidth;
        card.classList.add("just-added");
    });

    byId("cartItems").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        const { id, action } = button.dataset;

        if (action === "increase") changeQuantity(id, 1);
        if (action === "decrease") changeQuantity(id, -1);
        if (action === "remove") removeItem(id);
    });

    byId("categories").addEventListener("click", event => {
        const button = event.target.closest(".category");
        if (button) selectCategory(button);
    });

    byId("productSearch").addEventListener("input", renderProducts);

    // Enter adds the item when the search leaves exactly one match.
    byId("productSearch").addEventListener("keydown", event => {
        if (event.key !== "Enter") return;

        const matches = filteredProducts();
        if (matches.length === 1) {
            addToCart(matches[0].id);
            byId("productSearch").value = "";
            renderProducts();
        }
    });

    byId("discount").addEventListener("input", () => {
        const { subtotal } = getTotals();
        const value = Number(byId("discount").value);

        if (value > subtotal) byId("discount").value = String(subtotal);
        if (value < 0) byId("discount").value = "0";

        renderCart();
    });

    byId("clearCart").addEventListener("click", clearCart);

    byId("customerEditBtn").addEventListener("click", () => {
        setCustomerEditing(byId("customerFields").hidden);
    });

    ["customerName", "customerPhone"].forEach(id => {
        byId(id).addEventListener("input", renderCustomerCard);
        byId(id).addEventListener("keydown", event => {
            if (event.key === "Enter") setCustomerEditing(false);
        });
    });

    document.querySelectorAll('input[name="cartPayment"]').forEach(input => {
        input.addEventListener("change", () => syncCheckoutState());
    });
    byId("checkoutBtn").addEventListener("click", openPaymentModal);
    byId("closeModal").addEventListener("click", closePaymentModal);
    byId("confirmPayment").addEventListener("click", confirmPayment);

    document.querySelectorAll('input[name="payment"]').forEach(input => {
        input.addEventListener("change", () => {
            byId("paymentError").hidden = true;
            const twin = document.querySelector(`input[name="cartPayment"][value="${CSS.escape(input.value)}"]`);
            if (twin) twin.checked = true;
            syncCheckoutState();
        });
    });

    byId("paymentModal").addEventListener("click", event => {
        if (event.target === byId("paymentModal")) closePaymentModal();
    });

    document.addEventListener("keydown", event => {
        const modalOpen = byId("paymentModal").classList.contains("show");

        if (event.key === "Escape" && modalOpen) {
            closePaymentModal();
            return;
        }

        // Keep keyboard focus inside the open dialog.
        if (event.key === "Tab" && modalOpen) {
            const focusable = [...byId("paymentModal").querySelectorAll("button, input:checked, input[name='payment']")]
                .filter((el, i, all) => el.type !== "radio" || el.checked || !all.some(o => o.type === "radio" && o.checked));
            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
            return;
        }

        // "/" jumps to search from anywhere outside a text field.
        const typing = event.target.closest?.("input, textarea, select, [contenteditable]");
        if (event.key === "/" && !typing && !modalOpen) {
            event.preventDefault();
            byId("productSearch").focus();
        }
    });

    byId("posToday").textContent = new Date().toLocaleDateString("ar-PS-u-nu-latn", {
        weekday: "long",
        day: "numeric",
        month: "long"
    });
}

// The mobile bar is a shortcut to the total; hide it once the total is on screen.
function watchStub() {
    const bar = byId("mobileCartBar");
    const stub = document.querySelector(".total-block");
    if (!bar || !stub || !("IntersectionObserver" in window)) return;

    new IntersectionObserver(([entry]) => {
        bar.classList.toggle("is-away", entry.isIntersecting);
    }).observe(stub);
}

bindPosEvents();
watchStub();
renderCart();
madarUserReady.then(loadProducts);
