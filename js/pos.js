"use strict";

// Cashier screen: catalog, customer, current invoice, payment and receipt.
// The server makes the invoice (api/invoices.php): the prices and totals here
// are only shown, and compared by the server with its own.
// Depends on api.js, auth.js, catalog.js (madarFetchSettings) and script.js
// (showToast, openDialog, closeDialog, madarReceipt, madarPrintReceipt).

// The products for sale. A product's id here is the server's, as text.
let products = [];
let productsState = "loading";   // "loading" | "ready" | "failed"
let productsLoadedAt = 0;

let paymentMethods = [];         // [{code, name, account, holder, logo}]
let customer = null;             // {id, name, phone}

// A sale sent to the server whose reply has not arrived. It is kept in the
// browser until the server confirms it or refuses it.
let pendingSale = null;          // {body, cart, customer, discount, reason}
let isSending = false;

const PRODUCTS_FRESH_MS = 60 * 1000;
const SALE_TIMEOUT_MS = 30 * 1000;

const categoryTitles = { all: "جميع الأصناف" };

let cart = [];
let selectedCategory = "all";
let lastFocusBeforeModal = null;

const byId = id => document.getElementById(id);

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
    if (!product || isLocked()) return;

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
    if (isLocked() || isSending) return;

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

// Money is added up in agorot (whole numbers), so 0.1 + 0.2 is 0.3.
const agorot = shekels => Math.round(shekels * 100);

function getTotals() {
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = cart.reduce((sum, item) => sum + agorot(item.price) * item.quantity, 0);
    const discount = agorot(Number(byId("discount").value) || 0);

    return { count, subtotal: subtotal / 100, discount: discount / 100, total: Math.max(0, subtotal - discount) / 100 };
}

function discountProblem({ subtotal, discount } = getTotals()) {
    const input = byId("discount");
    const typed = Number(input.value);

    if (!input.validity.valid || typed < 0 || Math.abs(typed * 100 - Math.round(typed * 100)) > 1e-6) return "الخصم رقم من صفر فأكثر.";
    if (discount > subtotal) return "الخصم أكبر من مجموع الفاتورة.";
    if (discount > 0 && !byId("discountReason").value.trim()) return "اكتب سبب الخصم.";
    return "";
}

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

        <strong class="cart-line-total">${formatPrice(agorot(item.price) * item.quantity / 100)}</strong>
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
    byId("clearCart").disabled = !cart.length || isLocked();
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
    if (!customer) return "اختر العميل للمتابعة.";
    if (discountProblem(totals)) return discountProblem(totals);
    if (!selectedCartPayment()) return "اختر وسيلة الدفع للمتابعة.";
    return "";
}

// While a sale waits for the server, its button only sends it again.
function syncCheckoutState(totals = getTotals()) {
    const locked = isLocked();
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

// =========================
// Customer
// =========================

const SEARCH_DELAY_MS = 220;
let searchTimer = 0;
let searchTurn = 0;
let searchResults = [];
let activeResult = -1;

function setCustomer(next, { focus = false } = {}) {
    customer = next;
    closeResults();
    byId("customerSearch").value = "";
    byId("customerEmpty").hidden = true;

    byId("customerPicker").hidden = Boolean(customer);
    byId("customerCard").hidden = !customer;

    if (customer) {
        byId("customerDisplayName").textContent = customer.name;
        byId("customerDisplayPhone").textContent = customer.phone;
        byId("customerInitial").textContent = customer.name.charAt(0);
        if (focus) byId("customerChangeBtn").focus();
    } else if (focus) {
        byId("customerSearch").focus();
    }
    syncCheckoutState();
}

function closeResults() {
    clearTimeout(searchTimer);
    searchTurn += 1;    // A reply on its way is no longer wanted.
    searchResults = [];
    activeResult = -1;
    renderResults();
}

function renderResults() {
    const input = byId("customerSearch");
    const list = byId("customerResults");

    list.hidden = !searchResults.length;
    input.setAttribute("aria-expanded", String(searchResults.length > 0));
    list.innerHTML = searchResults.map((result, index) => `
        <li role="option" id="customerOption${index}" data-index="${index}" aria-selected="${index === activeResult}">
            <strong>${escapeText(result.name)}</strong>
            <small dir="ltr">${escapeText(result.phone)}</small>
        </li>`).join("");

    if (activeResult >= 0) {
        input.setAttribute("aria-activedescendant", `customerOption${activeResult}`);
        byId(`customerOption${activeResult}`).scrollIntoView({ block: "nearest" });
    } else {
        input.removeAttribute("aria-activedescendant");
    }
}

async function searchCustomers() {
    const text = byId("customerSearch").value.trim();
    const turn = ++searchTurn;
    const empty = byId("customerEmpty");

    if (!text) {
        empty.hidden = true;
        closeResults();
        return;
    }

    let found;
    try {
        found = await madarApi(`customers.php?action=search&q=${encodeURIComponent(text)}`, { quiet: true });
    } catch (error) {
        if (turn !== searchTurn) return;
        closeResults();
        empty.textContent = error.message;
        empty.hidden = false;
        return;
    }
    if (turn !== searchTurn) return;

    searchResults = found;
    activeResult = found.length ? 0 : -1;
    renderResults();

    empty.hidden = found.length > 0;
    empty.textContent = byId("newCustomerBtn").hidden
        ? "لا يوجد عميل بهذا الاسم أو الرقم."
        : "لا يوجد عميل بهذا الاسم أو الرقم. أضفه من «عميل جديد».";
}

function onSearchKey(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];

    if (step && searchResults.length) {
        event.preventDefault();
        activeResult = (activeResult + step + searchResults.length) % searchResults.length;
        renderResults();
    } else if (event.key === "Enter" && searchResults[activeResult]) {
        event.preventDefault();
        setCustomer(searchResults[activeResult], { focus: true });
    } else if (event.key === "Escape" && searchResults.length) {
        event.preventDefault();
        closeResults();
    }
}

// The dialog starts with what was typed in the search.
function openNewCustomer() {
    const typed = byId("customerSearch").value.trim();
    const isPhone = /^[+\d٠-٩][\d٠-٩\s().-]*$/.test(typed);

    closeResults();
    byId("newCustomerForm").reset();
    showNewCustomerError("");
    byId("newCustomerName").value = isPhone ? "" : typed;
    byId("newCustomerPhone").value = isPhone ? typed : "";
    openDialog("newCustomerModal");
}

function showNewCustomerError(message, code) {
    byId("newCustomerError").textContent = message;
    byId("newCustomerError").hidden = !message;
    byId("newNameField").classList.toggle("is-invalid", code === "name");
    byId("newPhoneField").classList.toggle("is-invalid", code === "phone" || code === "phone_taken");
    byId("pickExisting").hidden = code !== "phone_taken";
}

async function submitNewCustomer(event) {
    event.preventDefault();
    const button = byId("newCustomerSubmit");
    if (button.disabled) return;

    showNewCustomerError("");
    button.disabled = true;
    try {
        const created = await madarApi("customers.php?action=create", {
            body: { name: byId("newCustomerName").value, phone: byId("newCustomerPhone").value },
            quiet: true
        });
        closeDialog("newCustomerModal");
        setCustomer(created);
        showPosMessage(`تمت إضافة ${created.name} واختياره للفاتورة.`);
    } catch (error) {
        showNewCustomerError(error.message, error.code);
        if (error.code) byId(error.code === "name" ? "newCustomerName" : "newCustomerPhone").focus();
    } finally {
        button.disabled = false;
    }
}

// The phone is registered already: take its owner.
async function pickExistingCustomer() {
    try {
        const phone = byId("newCustomerPhone").value.trim();
        const [owner] = await madarApi(`customers.php?action=search&q=${encodeURIComponent(phone)}`, { quiet: true });
        if (!owner) return;
        closeDialog("newCustomerModal");
        setCustomer(owner);
    } catch (error) {
        showNewCustomerError(error.message);
    }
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
            if (cart.length || isLocked()) return;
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

const methodImage = method => method.logo
    ? `<img src="${escapeText(madarAssetUrl(method.logo))}" alt="">`
    : '<b class="pay-cash" aria-hidden="true"><i data-lucide="banknote"></i></b>';

// The same choices in the invoice and in the payment dialog.
function renderPaymentMethods() {
    const chosen = pendingSale?.body.payment_method ?? selectedCartPayment();
    const option = (name, labelClass, cardClass) => method => `
        <label class="${labelClass}">
            <input type="radio" name="${name}" value="${escapeText(method.code)}" ${method.code === chosen ? "checked" : ""}>
            <span class="${cardClass}">${methodImage(method)}<strong>${escapeText(method.name)}</strong></span>
        </label>`;

    byId("cartPaymentGrid").innerHTML = paymentMethods.map(option("cartPayment", "pay-tile", "")).join("");
    byId("paymentGrid").innerHTML = paymentMethods.map(option("payment", "payment-option", "payment-card")).join("");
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

    ["cartAccount", "paymentAccount"].forEach(id => {
        byId(id).hidden = !method?.account;
        byId(id).innerHTML = method?.account ? `
            <span>${method.code === "BANK_OF_PALESTINE" ? "رقم الحساب" : "رقم المحفظة"}</span>
            <strong dir="ltr">${escapeText(method.account)}</strong>
            ${method.holder ? `<span>باسم ${escapeText(method.holder)}</span>` : ""}` : "";
    });
}

function openPaymentModal() {
    if (checkoutProblem()) return;

    lastFocusBeforeModal = document.activeElement;
    byId("paymentCustomer").textContent = customer.name;
    byId("paymentError").hidden = true;
    byId("paymentModal").classList.add("show");
    byId("paymentModal").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    document.querySelector('input[name="payment"]:checked')?.focus();
}

function closePaymentModal() {
    if (isSending && !isLocked()) return;
    byId("paymentModal").classList.remove("show");
    byId("paymentModal").setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    lastFocusBeforeModal?.focus?.();
}

// =========================
// Sending the sale
//
// Each sale carries a key made here. The server records a key once, so
// sending the same sale again returns the invoice it already made.
// =========================

const isLocked = () => pendingSale?.isLost === true;

const pendingKey = () => `posPendingSale:${madarCurrentUser()?.id}`;

function savePending(sale) {
    pendingSale = sale;
    try {
        if (sale) localStorage.setItem(pendingKey(), JSON.stringify(sale));
        else localStorage.removeItem(pendingKey());
    } catch {
        // Kept in this page only.
    }
}

function readPending() {
    try {
        return JSON.parse(localStorage.getItem(pendingKey()));
    } catch {
        return null;
    }
}

// crypto.randomUUID needs https; a cashier may open the server by its address.
function newKey() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("")
        .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

function setSending(value) {
    isSending = value;
    byId("confirmPayment").disabled = value;
    byId("closeModal").disabled = value;
    byId("confirmPaymentText").textContent = value ? "جارٍ تسجيل الفاتورة…" : "تأكيد استلام المبلغ وطباعة الإيصال";
    syncCheckoutState();
}

function confirmPayment() {
    if (isSending || isLocked()) return;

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
    savePending({
        body: {
            key: newKey(),
            customer_id: customer.id,
            lines: cart.map(({ id, quantity }) => ({ product_id: Number(id), quantity })),
            discount: totals.discount,
            discount_reason: totals.discount > 0 ? byId("discountReason").value.trim() : "",
            payment_method: selectedCartPayment(),
            expected_total: totals.total
        },
        cart,
        customer,
        discount: byId("discount").value,
        reason: byId("discountReason").value
    });
    sendSale();
}

async function sendSale() {
    if (isSending) return;
    setSending(true);

    let invoice = null;
    let failure = null;
    let isLost = false;

    try {
        invoice = await madarApi("invoices.php?action=create", {
            body: pendingSale.body, quiet: true, timeout: SALE_TIMEOUT_MS
        });
    } catch (error) {
        failure = error;
        // No reply: the invoice may have been recorded, or may be still on its way.
        isLost = error.status === 0;
        // A sale that was lost before may have been recorded, whatever this reply says.
        if (error.status >= 500 || (pendingSale.isLost && !isLost)) {
            try {
                invoice = await findSale();
            } catch {
                isLost = true;
            }
        }
    }

    if (invoice) {
        setSending(false);
        finishSale(invoice);
        return;
    }

    if (isLost) savePending({ ...pendingSale, isLost: true });
    else savePending(null);

    setSending(false);
    closePaymentModal();
    renderCart();
    showPosMessage(isLost ? "لم يصل رد الخادم. أعد المحاولة من الفاتورة." : failure.message, "error");

    // A price or a quantity changed since the products were read.
    if (["price_changed", "stock", "product"].includes(failure.code)) loadProducts();
    if (failure.code === "customer") setCustomer(null);
}

// The invoice of the waiting sale, or null when the server has none.
const findSale = () => madarApi(`invoices.php?action=by_key&key=${pendingSale.body.key}`, {
    quiet: true, timeout: SALE_TIMEOUT_MS
});

function finishSale(invoice, { print = true } = {}) {
    savePending(null);
    closePaymentModal();

    byId("receiptPrint").innerHTML = madarReceipt(invoice);
    const printReceipt = () => madarPrintReceipt(`فاتورة ${invoice.number}`);

    cart = [];
    setDiscount();
    setCustomer(null);
    choosePayment(null);
    renderCart();
    loadProducts();

    showPosMessage(`تم تسجيل الفاتورة ${invoice.number} بمبلغ ${formatPrice(invoice.total)}`, "success",
        print ? undefined : { label: "طباعة", onClick: printReceipt });
    if (print) window.setTimeout(printReceipt, 250);
}

// Back to editing, only once the server says that nothing was recorded.
async function unlockSale() {
    if (isSending || !isLocked()) return;
    setSending(true);
    try {
        const invoice = await findSale();
        setSending(false);
        if (invoice) {
            finishSale(invoice);
            return;
        }
        savePending(null);
        refreshCartPrices();
        showPosMessage("لم تُسجَّل الفاتورة. يمكنك تعديلها.", "info");
    } catch (error) {
        setSending(false);
        showPosMessage(error.message, "error");
    }
}

// The page was closed or reloaded before the reply of a sale.
async function resumePending() {
    const sale = readPending();
    if (!sale?.body?.key || !Array.isArray(sale.cart)) return;

    pendingSale = { ...sale, isLost: true };
    cart = sale.cart;
    setDiscount(sale.discount, sale.reason);
    setCustomer(sale.customer);
    renderCart();

    setSending(true);
    const invoice = await findSale().catch(() => null);
    setSending(false);
    // Without an invoice it stays locked: the cashier tries again or edits it.
    if (invoice) finishSale(invoice, { print: false });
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

    byId("customerSearch").addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(searchCustomers, SEARCH_DELAY_MS);
    });
    byId("customerSearch").addEventListener("keydown", onSearchKey);
    // Before the input loses focus.
    byId("customerResults").addEventListener("mousedown", event => event.preventDefault());
    byId("customerResults").addEventListener("click", event => {
        const option = event.target.closest("[data-index]");
        if (option) setCustomer(searchResults[Number(option.dataset.index)], { focus: true });
    });
    byId("customerSearch").addEventListener("blur", closeResults);
    byId("customerSearch").addEventListener("focus", () => {
        if (byId("customerSearch").value.trim()) searchCustomers();
    });
    byId("customerChangeBtn").addEventListener("click", () => setCustomer(null, { focus: true }));

    byId("newCustomerBtn").addEventListener("mousedown", event => event.preventDefault());
    byId("newCustomerBtn").addEventListener("click", openNewCustomer);
    byId("newCustomerForm").addEventListener("submit", submitNewCustomer);
    byId("pickExisting").addEventListener("click", pickExistingCustomer);

    ["cartPaymentGrid", "paymentGrid"].forEach(id => {
        byId(id).addEventListener("change", event => choosePayment(event.target.value));
    });
    byId("checkoutBtn").addEventListener("click", () => (isLocked() ? sendSale() : openPaymentModal()));
    byId("unlockSale").addEventListener("click", unlockSale);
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
    byId("newCustomerBtn").hidden = !madarCan("customers.create");
    byId("discountLine").hidden = !madarCan("discounts.apply");
    loadProducts();
    resumePending();
});
