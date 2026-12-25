"use strict";

// Cashier screen: catalog, customer, current invoice, payment and receipt.
// The server makes the invoice (api/invoices.php): the prices and totals here
// are only shown, and compared by the server with its own.
// Depends on api.js, auth.js, catalog.js (madarFetchSettings), script.js
// (showToast, madarReceipt, madarPrintReceipt) and sale.js (the customer, the
// payment methods, the discount and sending the sale).

// The products for sale. A product's id here is the server's, as text.
let products = [];
let productsState = "loading";   // "loading" | "ready" | "failed"
let productsLoadedAt = 0;

let paymentMethods = [];         // [{code, name, account, holder, logo}]

const PRODUCTS_FRESH_MS = 60 * 1000;

const categoryTitles = { all: "جميع الأصناف" };

let cart = [];
let selectedCategory = "all";
let lastFocusBeforeModal = null;

const byId = id => document.getElementById(id);

const customerPicker = madarCustomerPicker(byId("saleCustomer"), { onChange: () => syncCheckoutState() });

// A sale: {body, cart, customer, discount, reason}.
const sender = madarSaleSender({
    api: "invoices.php",
    storageName: "posPendingSale",
    onState: showSending,
    onDone: finishSale,
    onFailed: saleFailed,
    onUnlocked: () => {
        refreshCartPrices();
        showPosMessage("لم تُسجَّل الفاتورة. يمكنك تعديلها.", "info");
    }
});

// Whole shekels without decimals; fractions (after a discount) keep two.
const priceFormatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const formatPrice = value => `${priceFormatter.format(value)} ₪`;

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
        const [data, settings] = await Promise.all([
            madarApi("products.php?action=pos", { quiet: true }),
            madarFetchSettings({ quiet: true })
        ]);

        data.categories.forEach(({ id, name }) => { categoryTitles[id] = name; });
        products = data.products.map(product => ({
            id: String(product.id),
            name: product.name,
            alias: product.alias,
            category: String(product.category_id ?? ""),
            price: product.price,
            image: madarAssetUrl(product.image),
            // Drinks hold no stock of their own.
            quantity: product.kind === "ready" ? product.quantity : null,
            minimum: product.minimum
        }));
        paymentMethods = settings.payments;
        productsState = "ready";
        productsLoadedAt = Date.now();
        renderCategories(data.categories);
        renderPaymentMethods();
        refreshCartPrices();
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

function stockTag({ quantity, minimum }) {
    if (quantity === null || (quantity > 0 && quantity > minimum)) return "";
    return quantity <= 0
        ? '<span class="low-tag is-out">نافد</span>'
        : '<span class="low-tag">كمية منخفضة</span>';
}

const productCard = product => {
    const inCart = quantityInCart(product.id);
    const isOut = product.quantity !== null && product.quantity <= 0;

    return `
    <button class="product-card" type="button" data-id="${escapeText(product.id)}" ${isOut ? "disabled" : ""}
        aria-label="${isOut ? `${escapeText(product.name)}، نافد` : `أضف ${escapeText(product.name)}، ${formatPrice(product.price)}`}">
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
            .map(productCard)
            .join("");
    }

    window.lucide?.createIcons();
}

// "الكل", then the categories that have something for sale.
function renderCategories(serverCategories) {
    const keys = ["all", ...serverCategories.map(({ id }) => String(id))];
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

const productById = id => products.find(product => product.id === id);

// How many can still be sold; no limit for drinks.
const availableOf = id => productById(id)?.quantity ?? Infinity;

function addToCart(id) {
    const product = productById(id);
    if (!product || sender.isLocked) return;

    if (quantityInCart(id) + 1 > availableOf(id)) {
        showPosMessage(product.quantity > 0
            ? `المتوفر من ${product.name} هو ${product.quantity} فقط.`
            : `${product.name} نافد.`, "error");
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
    if (!item || (amount > 0 && item.quantity + amount > availableOf(id))) return;

    item.quantity += amount;

    if (item.quantity <= 0) {
        cart = cart.filter(product => product.id !== id);
    }

    renderCart(item.quantity > 0 ? id : null);
}

// After the products are read again: the cart shows the prices of now.
function refreshCartPrices() {
    if (sender.isLocked || sender.isSending) return;

    const changed = [];
    cart.forEach(item => {
        const product = productById(item.id);
        if (!product || product.price === item.price) return;
        item.price = product.price;
        changed.push(product.name);
    });
    renderCart();
    if (changed.length) showPosMessage(`تغيّر سعر ${changed.join("، ")}. راجع المبلغ.`, "info");
}

// Why a line cannot be sold, or "".
function lineProblem(item) {
    if (productsState !== "ready") return "";
    if (!productById(item.id)) return "لم يعد متاحاً للبيع";
    const available = availableOf(item.id);
    if (item.quantity <= available) return "";
    return available > 0 ? `المتوفر ${available} فقط` : "نافد";
}

function removeItem(id) {
    cart = cart.filter(product => product.id !== id);
    renderCart();
}

function getTotals() {
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = cart.reduce((sum, item) => sum + madarAgorot(item.price) * item.quantity, 0);
    const discount = madarAgorot(Number(byId("discount").value) || 0);

    return { count, subtotal: subtotal / 100, discount: discount / 100, total: Math.max(0, subtotal - discount) / 100 };
}

const discountProblem = ({ subtotal } = getTotals()) =>
    madarDiscountProblem(byId("discount"), byId("discountReason"), subtotal);

const cartRow = item => `
    <article class="cart-item" data-row="${escapeText(item.id)}">
        <div class="cart-item-info">
            <strong>${escapeText(item.name)}</strong>
            ${lineProblem(item)
                ? `<small class="item-problem">${escapeText(lineProblem(item))}</small>`
                : `<small>${formatPrice(item.price)} للوحدة</small>`}
        </div>

        <div class="quantity-control" role="group" aria-label="كمية ${escapeText(item.name)}">
            <button type="button" data-action="decrease" data-id="${escapeText(item.id)}"
                aria-label="${item.quantity === 1 ? "حذف الصنف" : "تقليل الكمية"}">−</button>
            <span aria-live="polite">${item.quantity}</span>
            <button type="button" data-action="increase" data-id="${escapeText(item.id)}"
                aria-label="زيادة الكمية" ${item.quantity >= availableOf(item.id) ? "disabled" : ""}>+</button>
        </div>

        <strong class="cart-line-total">${formatPrice(madarAgorot(item.price) * item.quantity / 100)}</strong>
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
    byId("clearCart").disabled = !cart.length || sender.isLocked;
    byId("discountReasonField").hidden = !(totals.discount > 0) || !madarCan("discounts.apply");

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

// What is still missing before the payment, or "".
function checkoutProblem(totals = getTotals()) {
    if (!cart.length) return "أضف صنفاً لبدء الفاتورة.";
    if (cart.some(lineProblem)) return "عدّل الأصناف المعلّمة بالأحمر أولاً.";
    if (!customerPicker.customer) return "اختر العميل للمتابعة.";
    if (discountProblem(totals)) return discountProblem(totals);
    if (!selectedCartPayment()) return "اختر وسيلة الدفع للمتابعة.";
    return "";
}

// While a sale waits for the server, its button only sends it again.
function syncCheckoutState(totals = getTotals()) {
    const { isLocked: locked, isSending } = sender;
    const problem = locked ? "" : checkoutProblem(totals);
    const button = byId("checkoutBtn");

    button.disabled = isSending || Boolean(problem);
    button.textContent = isSending && locked ? "جارٍ التحقق…" : locked ? "إعادة المحاولة" : "تأكيد الدفع وإصدار الإيصال";

    byId("unlockSale").hidden = !locked;
    byId("unlockSale").disabled = isSending;
    document.querySelector(".receipt").inert = locked;

    const hint = byId("checkoutHint");
    hint.hidden = !problem && !locked;
    hint.textContent = locked
        ? "لم يصل رد الخادم، وقد تكون الفاتورة سُجّلت. أعد المحاولة: لن تُسجَّل مرتين."
        : problem;
}

function clearCart() {
    if (!cart.length) return;

    const previous = {
        items: cart.map(item => ({ ...item })),
        discount: byId("discount").value,
        reason: byId("discountReason").value
    };

    cart = [];
    setDiscount();
    renderCart();

    showPosMessage("تم إفراغ الفاتورة", "info", {
        label: "تراجع",
        onClick: () => {
            // Not over a new invoice that was started since.
            if (cart.length || sender.isLocked) return;
            cart = previous.items;
            setDiscount(previous.discount, previous.reason);
            renderCart();
        }
    });
}

function setDiscount(amount = "0", reason = "") {
    byId("discount").value = amount;
    byId("discountReason").value = reason;
}

// =========================
// Payment
// =========================

const methodOf = code => paymentMethods.find(method => method.code === code);

// The same choices in the invoice and in the payment dialog.
function renderPaymentMethods() {
    const chosen = sender.pending?.body.payment_method ?? selectedCartPayment();

    byId("cartPaymentGrid").innerHTML = madarPayOptions(paymentMethods, { name: "cartPayment", chosen });
    byId("paymentGrid").innerHTML = madarPayOptions(paymentMethods, {
        name: "payment", chosen, labelClass: "payment-option", cardClass: "payment-card"
    });
    renderAccounts();
    window.lucide?.createIcons();
}

function choosePayment(code) {
    document.querySelectorAll('input[name="cartPayment"], input[name="payment"]').forEach(input => {
        input.checked = input.value === code;
    });
    byId("paymentError").hidden = true;
    renderAccounts();
    syncCheckoutState();
}

// The account the customer sends the money to.
function renderAccounts() {
    const method = methodOf(selectedCartPayment());

    ["cartAccount", "paymentAccount"].forEach(id => madarShowPayAccount(byId(id), method));
}

function openPaymentModal() {
    if (checkoutProblem()) return;

    lastFocusBeforeModal = document.activeElement;
    byId("paymentCustomer").textContent = customerPicker.customer.name;
    byId("paymentError").hidden = true;
    byId("paymentModal").classList.add("show");
    byId("paymentModal").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    document.querySelector('input[name="payment"]:checked')?.focus();
}

function closePaymentModal() {
    if (sender.isSending && !sender.isLocked) return;
    byId("paymentModal").classList.remove("show");
    byId("paymentModal").setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    lastFocusBeforeModal?.focus?.();
}

// =========================
// Sending the sale (madarSaleSender in sale.js)
// =========================

function showSending() {
    const { isSending } = sender;
    byId("confirmPayment").disabled = isSending;
    byId("closeModal").disabled = isSending;
    byId("confirmPaymentText").textContent = isSending ? "جارٍ تسجيل الفاتورة…" : "تأكيد استلام المبلغ وطباعة الإيصال";
    syncCheckoutState();
}

function confirmPayment() {
    if (sender.isSending || sender.isLocked) return;

    if (!selectedCartPayment()) {
        byId("paymentError").hidden = false;
        return;
    }
    const problem = checkoutProblem();
    if (problem) {
        showPosMessage(problem, "error");
        return;
    }

    const totals = getTotals();
    sender.send({
        body: {
            key: madarNewKey(),
            customer_id: customerPicker.customer.id,
            lines: cart.map(({ id, quantity }) => ({ product_id: Number(id), quantity })),
            discount: totals.discount,
            discount_reason: totals.discount > 0 ? byId("discountReason").value.trim() : "",
            payment_method: selectedCartPayment(),
            expected_total: totals.total
        },
        cart,
        customer: customerPicker.customer,
        discount: byId("discount").value,
        reason: byId("discountReason").value
    });
}

function saleFailed(error, isLost) {
    closePaymentModal();
    renderCart();
    showPosMessage(isLost ? "لم يصل رد الخادم. أعد المحاولة من الفاتورة." : error.message, "error");

    // A price or a quantity changed since the products were read.
    if (["price_changed", "stock", "product"].includes(error.code)) loadProducts();
    if (error.code === "customer") customerPicker.set(null);
}

// resumed: recorded before the page was opened; it is not printed by itself.
function finishSale(invoice, { resumed = false } = {}) {
    closePaymentModal();

    byId("receiptPrint").innerHTML = madarReceipt(invoice);
    const printReceipt = () => madarPrintReceipt(`فاتورة ${invoice.number}`);

    cart = [];
    setDiscount();
    customerPicker.set(null);
    choosePayment(null);
    renderCart();
    loadProducts();

    showPosMessage(`تم تسجيل الفاتورة ${invoice.number} بمبلغ ${formatPrice(invoice.total)}`, "success",
        !resumed ? undefined : { label: "طباعة", onClick: printReceipt });
    if (!resumed) window.setTimeout(printReceipt, 250);
}

// A sale whose reply was lost, back in the invoice.
function restoreSale(sale) {
    cart = sale.cart;
    setDiscount(sale.discount, sale.reason);
    customerPicker.set(sale.customer);
    renderCart();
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

    byId("discount").addEventListener("input", () => renderCart());
    byId("discountReason").addEventListener("input", () => syncCheckoutState());

    byId("clearCart").addEventListener("click", clearCart);

    ["cartPaymentGrid", "paymentGrid"].forEach(id => {
        byId(id).addEventListener("change", event => choosePayment(event.target.value));
    });
    byId("checkoutBtn").addEventListener("click", () => (sender.isLocked ? sender.retry() : openPaymentModal()));
    byId("unlockSale").addEventListener("click", () => sender.unlock());
    byId("closeModal").addEventListener("click", closePaymentModal);
    byId("confirmPayment").addEventListener("click", confirmPayment);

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
madarUserReady.then(() => {
    byId("discountLine").hidden = !madarCan("discounts.apply");
    loadProducts();
    sender.resume(restoreSale);
});
