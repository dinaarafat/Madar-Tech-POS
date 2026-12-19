
const products = [
    { id: 1, name: "اشتراك يومي", category: "subscriptions", price: 20, icon: "fa-id-card" },
    { id: 2, name: "اشتراك أسبوعي", category: "subscriptions", price: 70, icon: "fa-calendar-week" },
    { id: 3, name: "اشتراك شهري", category: "subscriptions", price: 150, icon: "fa-calendar-days" },
    { id: 4, name: "قهوة أمريكية", category: "drinks", price: 10, icon: "fa-mug-hot" },
    { id: 5, name: "مياه معدنية", category: "drinks", price: 2, icon: "fa-bottle-water" },
    { id: 6, name: "عصير", category: "drinks", price: 5, icon: "fa-glass-water" },
    { id: 7, name: "شوكولاتة كادبوري", category: "products", price: 7, icon: "fa-candy-cane" },
    { id: 8, name: "اكواب كرتون", category: "products", price: 3, icon: "fa-mug-hot" },
    { id: 9, name: "خدمة طباعة", category: "services", price: 2, icon: "fa-print" }
];

let cart = [];
let selectedCategory = "all";

const posById = id => document.getElementById(id);

function renderProducts() {
    const search = posById("productSearch").value.trim().toLowerCase();

    const filtered = products.filter(product =>
        (selectedCategory === "all" || product.category === selectedCategory) &&
        product.name.toLowerCase().includes(search)
    );

    posById("productsCount").textContent = `${filtered.length} أصناف`;

    posById("productsGrid").innerHTML = filtered.map(product => `
        <div class="product-card" data-id="${product.id}">
            <div class="product-icon">
                <i class="fa-solid ${product.icon}"></i>
            </div>
            <h4>${product.name}</h4>
            <strong>${product.price.toFixed(2)} ₪</strong>
        </div>
    `).join("");
}

function addToCart(id) {
    const product = products.find(p => p.id === id);
    const existing = cart.find(item => item.id === id);

    if (existing) {
        existing.quantity++;
    } else {
        cart.push({ ...product, quantity: 1 });
    }

    renderCart();
}

function changeQuantity(id, amount) {
    const item = cart.find(p => p.id === id);
    if (!item) return;

    item.quantity += amount;

    if (item.quantity <= 0) {
        cart = cart.filter(p => p.id !== id);
    }

    renderCart();
}

function removeItem(id) {
    cart = cart.filter(p => p.id !== id);
    renderCart();
}

function renderCart() {
    const container = posById("cartItems");

    if (!cart.length) {
        container.innerHTML = `
            <div class="empty-cart">
                <i class="fa-solid fa-basket-shopping"></i>
                <p>الفاتورة فارغة</p>
                <span>اختر المنتجات لإضافتها إلى الفاتورة</span>
            </div>`;
    } else {
        container.innerHTML = cart.map(item => `
            <div class="cart-item">
                <div class="cart-item-info">
                    <strong>${item.name}</strong>
                    <small>${item.price.toFixed(2)} ₪</small>
                    <div class="quantity-control">
                        <button data-action="decrease" data-id="${item.id}">−</button>
                        <span>${item.quantity}</span>
                        <button data-action="increase" data-id="${item.id}">+</button>
                    </div>
                </div>
                <div>
                    <strong>${(item.price * item.quantity).toFixed(2)} ₪</strong>
                    <button class="remove-item" data-action="remove" data-id="${item.id}">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>
        `).join("");
    }

    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const discount = Math.max(0, Number(posById("discount").value) || 0);
    const total = Math.max(0, subtotal - discount);

    posById("cartCount").textContent = `${count} أصناف`;
    posById("summaryCount").textContent = count;
    posById("subtotal").textContent = `${subtotal.toFixed(2)} ₪`;
    posById("total").textContent = `${total.toFixed(2)} ₪`;
    posById("paymentTotal").textContent = `${total.toFixed(2)} ₪`;
}

posById("productsGrid").addEventListener("click", e => {
    const card = e.target.closest(".product-card");
    if (card) addToCart(Number(card.dataset.id));
});

posById("cartItems").addEventListener("click", e => {
    const button = e.target.closest("[data-action]");
    if (!button) return;

    const id = Number(button.dataset.id);
    const action = button.dataset.action;

    if (action === "increase") changeQuantity(id, 1);
    if (action === "decrease") changeQuantity(id, -1);
    if (action === "remove") removeItem(id);
});

posById("categories").addEventListener("click", e => {
    const button = e.target.closest(".category");
    if (!button) return;

    document.querySelectorAll(".category").forEach(btn =>
        btn.classList.remove("active")
    );

    button.classList.add("active");
    selectedCategory = button.dataset.category;
    renderProducts();
});

posById("productSearch").addEventListener("input", renderProducts);
posById("discount").addEventListener("input", renderCart);

posById("clearCart").addEventListener("click", () => {
    if (cart.length && confirm("هل تريد تفريغ الفاتورة؟")) {
        cart = [];
        renderCart();
    }
});

posById("checkoutBtn").addEventListener("click", () => {
    if (!cart.length) {
        alert("يرجى إضافة أصناف إلى الفاتورة أولاً");
        return;
    }

    posById("paymentModal").classList.add("show");
});

posById("closeModal").addEventListener("click", () => {
    posById("paymentModal").classList.remove("show");
});

posById("confirmPayment").addEventListener("click", () => {
    const payment = document.querySelector('input[name="payment"]:checked');

    if (!payment) {
        alert("يرجى اختيار وسيلة الدفع");
        return;
    }

    const customer = posById("customerName").value.trim();

    if (!customer) {
        alert("يرجى إدخال اسم العميل");
        return;
    }

    const total = cart.reduce(
        (sum, item) => sum + item.price * item.quantity, 0
    );

    const discount = Math.max(0, Number(posById("discount").value) || 0);

    const invoice = {
        number: Date.now(),
        customer,
        phone: posById("customerPhone").value,
        items: [...cart],
        payment: payment.value,
        total: Math.max(0, total - discount),
        date: new Date().toLocaleString("ar")
    };

    // نموذج تجريبي: لا يحفظ العملية في قاعدة بيانات.
    console.log("Invoice:", invoice);

    alert("تم إنشاء الفاتورة التجريبية بنجاح");

    cart = [];
    posById("customerName").value = "";
    posById("customerPhone").value = "";
    posById("discount").value = 0;
    payment.checked = false;

    posById("paymentModal").classList.remove("show");
    renderCart();
});

renderProducts();
renderCart();
