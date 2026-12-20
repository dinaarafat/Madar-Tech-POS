
"use strict";

// ملف إدارة نقطة البيع:
// يحتوي على بيانات المنتجات، عرضها حسب التصنيف، إدارة الفاتورة،
// حساب الإجمالي، واختبار خطوات الدفع وطباعة الإيصال.

const products = [
    // الاشتراكات
    {
        id: "sub-day",
        name: "اشتراك يومي",
        category: "subscriptions",
        price: 17,
        priceLabel: "17.00 ₪",
        stockLabel: "اشتراك",
        image: "",
        emoji: "📅"
    },
    {
        id: "sub-week",
        name: "اشتراك أسبوعي",
        category: "subscriptions",
        price: 120,
        priceLabel: "120.00 ₪",
        stockLabel: "اشتراك",
        image: "",
        emoji: "🗓️"
    },
    {
        id: "sub-month",
        name: "اشتراك شهري",
        category: "subscriptions",
        price: 400,
        priceLabel: "400.00 ₪",
        stockLabel: "اشتراك",
        image: "",
        emoji: "📆"
    },

    // المشروبات
    {
        id: "tea",
        name: "شاي",
        category: "drinks",
        price: 5,
        priceLabel: "5.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/tea.jpeg",
        emoji: "🍵"
    },
    {
        id: "coffee",
        name: "قهوة",
        category: "drinks",
        price: 1,
        priceLabel: "10.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Coffee.jpeg",
        emoji: "☕"
    },
    {
        id: "nescafe",
        name: "نسكافيه",
        category: "drinks",
        price: 1,
        priceLabel: "10.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Nescafe.jpeg",
        emoji: "🥤"
    },
   

    // الشيبسي
    {
        id: "chips-ketchup",
        name: "دوريتوس جبنة",
        category: "chips",
        price: 10,
        priceLabel: "10.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/doritos%201.jpeg",
        emoji: "🧀"
    },
    {
        id: "chips-cheese",
        name: "شيبسي",
        category: "chips",
        price: 10,
        priceLabel: "10.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/doritos%202.jpeg",
        emoji: "🍟"
    },
    {
        id: "chips-salt",
        name: "شيبسي ملح",
        category: "chips",
        price: 10,
        priceLabel: "10.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/doritos%203.jpeg",
        emoji: "🥔"
    },
    {
        id: "Pringles",
        name: " برنجلز بكريمة البصل",
        category: "chips",
        price: 1,
        priceLabel: "12.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Pringles%202.jpeg",
        emoji: "🌶️"
    },
    {
        id: "Pringles",
        name: " برنجلز بابركا",
        category: "chips",
        price: 1,
        priceLabel: "13.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Pringles%201.jpeg",
        emoji: "🌶️"
    },

    
    // الشوكولاتة والحلويات
    {
        id: "milka-plain",
        name: "Milka سادة",
        category: "sweets",
        price: 7,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/milka%201.jpeg",
        emoji: "🍫"
    },
    {
        id: "milka-hazelnut",
        name: "Milka بالبندق",
        category: "sweets",
        price: 7,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/milka%202.jpeg",
        emoji: "🍫"
    },
    {
        id: "milka-oreo",
        name: "Milka بالأوريو",
        category: "sweets",
        price: 7,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/milka%203.jpeg",
        emoji: "🍫"
    },
    {
        id: "milka-strawberry",
        name: "Milka بالفراولة",
        category: "sweets",
        price: 7,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/milka%204.jpeg",
        emoji: "🍫"
    },
    {
        id: "m-and-m-chocolate",
        name: "M&M بالشوكولاتة",
        category: "sweets",
        price: 4,
        priceLabel: "4.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/m%26m%201.jpeg",
        emoji: "🍬"
    },
    {
        id: "m-and-m-pistachio",
        name: "M&M بالفستق",
        category: "sweets",
        price: 3,
        priceLabel: "3.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/m%26m%202.jpeg",
        emoji: "🍬"
    },
    {
        id: "lavia",
        name: "lavia ",
        category: "sweets",
        price: 3,
        priceLabel: "2.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/laviva.jpeg",
        emoji: "🍬"
    },
     {
        id: "Cadbury Bubbly",
        name: "Cadbury Bubbly ",
        category: "sweets",
        price: 3,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Cadbury%20Bubbly.jpeg",
        emoji: "🍬"
    },
     {
        id: "Cadbury Milk",
        name: "Cadbury Milk ",
        category: "sweets",
        price: 3,
        priceLabel: "7.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Cadbury%20Milk.jpeg",
        emoji: "🍬"
    },
     {
        id: "Kinder",
        name: "Kinder ",
        category: "sweets",
        price: 3,
        priceLabel: "4.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Kinder.jpeg",
        emoji: "🍬"
    },

    // السناكات والبسكويت والإندومي
    {
        id: "Noodles-chicken",
        name: "إندومي كاري دجاج",
        category: "snacks",
        price: 10,
        priceLabel: "2.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Noodles%201.jpeg",
        emoji: "🍜"
    },
    {
        id: "Noodles-vegetables",
        name: "إندومي خضار",
        category: "snacks",
        price: 10,
        priceLabel: "2.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Noodles%202.jpeg",
        emoji: "🍜"
    },
    {
        id: "Noodles-Mi goreng",
        name:  "إندومي ابيض",
        category: "snacks",
        price: 10,
        priceLabel: "2.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Noodles%203.jpeg",
        emoji: "🍜"
    },
    
     {
        id: "Noodles-hot",
        name: "إندومي حار كوري",
        category: "snacks",
        price: 10,
        priceLabel: "2.00 ₪",
        stockLabel: "متوفر",
        image: "../assets/images/Products/Noodles%204.jpeg",
        emoji: "🍜"
    },
    
];

// المتغيرات الأساسية
let cart = [];
let selectedCategory = "all";

// اختصار للوصول إلى عناصر HTML باستخدام ID
const byId = id => document.getElementById(id);

// تنسيق السعر بالشيكل
const currency = value => `${Number(value).toFixed(2)} ₪`;

// حماية النصوص عند عرضها داخل HTML
const escapeText = value => String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[char]));

// عرض رسالة للمستخدم
function showPosMessage(message) {
    if (typeof showToast === "function") {
        showToast(message);
    } else {
        window.alert(message);
    }
}

// عرض المنتجات داخل الصفحة
function renderProducts() {

    const search = byId("productSearch").value.trim().toLocaleLowerCase("ar");

    // تصفية المنتجات حسب التصنيف والبحث
    const filtered = products.filter(product =>
        (selectedCategory === "all" || product.category === selectedCategory) &&
        product.name.toLocaleLowerCase("ar").includes(search)
    );

    // عناوين التصنيفات
    const categoryTitles = {
        all: "جميع الأصناف",
        subscriptions: "الاشتراكات",
        drinks: "المشروبات",
        chips: "الشيبسي",
        pastries: "المولتو والمعجنات",
        sweets: "الشوكولاتة والحلويات",
        snacks: "السناكات المتنوعة"
    };

    byId("catalogTitle").textContent =
        categoryTitles[selectedCategory] || "الأصناف المتاحة";

    byId("productsCount").textContent = `${filtered.length} أصناف`;

    // إنشاء بطاقة لكل منتج
    byId("productsGrid").innerHTML = filtered.map(product => {

        const canSell =
            Number.isFinite(product.price) && product.price > 0;

        return `
            <button class="product-card"
                type="button"
                data-id="${escapeText(product.id)}"
                ${canSell ? "" : "disabled"}
                aria-label="${escapeText(product.name)} ${escapeText(product.priceLabel)}">

                <div class="product-photo">

                    <span class="product-tag">
                        ${product.category === "subscriptions" ? "اشتراك" : "منتج"}
                    </span>

                    ${
                        product.image
                        ? `<img
                            src="${escapeText(product.image)}"
                            alt="${escapeText(product.name)}"
                            loading="lazy"
                            onerror="this.style.display='none'; this.nextElementSibling.style.display='grid'">`
                        : ""
                    }

                    <span class="photo-fallback"
                        ${product.image ? 'style="display:none"' : ""}
                        aria-hidden="true">
                        ${product.emoji}
                    </span>

                </div>

                <div class="product-details">

                    <h4>${escapeText(product.name)}</h4>

                    <div class="product-meta">

                        <strong class="product-price">
                            ${escapeText(product.priceLabel)}
                        </strong>

                        <small class="product-stock">
                            ${escapeText(product.stockLabel)}
                        </small>

                    </div>

                    <span class="product-add">
                        ${
                            canSell
                            ? '<i data-lucide="plus"></i> إضافة للفاتورة'
                            : '<i data-lucide="lock"></i> بانتظار السعر'
                        }
                    </span>

                </div>

            </button>
        `;

    }).join("");

    // تحديث الأيقونات
    window.lucide?.createIcons();
}

// إضافة منتج إلى الفاتورة
function addToCart(id) {

    const product = products.find(item => item.id === id);

    // التأكد من وجود المنتج وسعره
    if (!product || !Number.isFinite(product.price) || product.price <= 0) {
        showPosMessage("يجب إدخال سعر الصنف المعتمد أولاً من بيانات المنتجات.");
        return;
    }

    // التحقق إذا كان المنتج موجوداً مسبقاً
    const existing = cart.find(item => item.id === id);

    if (existing) {
        existing.quantity += 1;
    } else {
        cart.push({
            ...product,
            quantity: 1
        });
    }

    renderCart();

    showPosMessage(`تمت إضافة ${product.name} إلى الفاتورة`);
}

// تغيير كمية المنتج
function changeQuantity(id, amount) {

    const item = cart.find(product => product.id === id);

    if (!item) return;

    item.quantity += amount;

    // حذف المنتج إذا أصبحت الكمية صفراً
    if (item.quantity <= 0) {
        cart = cart.filter(product => product.id !== id);
    }

    renderCart();
}

// حذف منتج من الفاتورة
function removeItem(id) {

    cart = cart.filter(product => product.id !== id);

    renderCart();
}

// حساب إجمالي الفاتورة
function getTotals() {

    // حساب عدد القطع
    const count = cart.reduce(
        (sum, item) => sum + item.quantity,
        0
    );

    // حساب المجموع قبل الخصم
    const subtotal = cart.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
    );

    // قراءة قيمة الخصم
    const enteredDiscount = Number(byId("discount").value) || 0;

    // منع الخصم من تجاوز قيمة الفاتورة
    const discount = Math.min(
        Math.max(0, enteredDiscount),
        subtotal
    );

    return {
        count,
        subtotal,
        discount,
        total: subtotal - discount
    };
}

// تحديث عرض الفاتورة
function renderCart() {

    const container = byId("cartItems");

    // إذا كانت الفاتورة فارغة
    if (!cart.length) {

        container.innerHTML = `
            <div class="empty-cart">

                <span class="empty-cart-icon">
                    <i data-lucide="shopping-basket"></i>
                </span>

                <strong>الفاتورة فارغة</strong>

                <p>ابدأ بإضافة الأصناف من القائمة</p>

            </div>
        `;

    } else {

        // عرض المنتجات الموجودة في الفاتورة
        container.innerHTML = cart.map(item => `

            <article class="cart-item">

                <div class="cart-item-info">

                    <strong>${escapeText(item.name)}</strong>

                    <small>
                        ${currency(item.price)} للقطعة
                    </small>

                    <div class="quantity-control">

                        <button
                            type="button"
                            data-action="decrease"
                            data-id="${escapeText(item.id)}"
                            aria-label="تقليل الكمية">
                            −
                        </button>

                        <span>${item.quantity}</span>

                        <button
                            type="button"
                            data-action="increase"
                            data-id="${escapeText(item.id)}"
                            aria-label="زيادة الكمية">
                            +
                        </button>

                    </div>

                </div>

                <div class="cart-item-side">

                    <strong>
                        ${currency(item.price * item.quantity)}
                    </strong>

                    <button
                        type="button"
                        class="remove-item"
                        data-action="remove"
                        data-id="${escapeText(item.id)}"
                        aria-label="حذف الصنف">

                        <i data-lucide="trash-2"></i>

                    </button>

                </div>

            </article>

        `).join("");
    }

    // تحديث الحسابات
    const totals = getTotals();

    byId("cartCount").textContent = `${totals.count} قطع`;

    byId("summaryCount").textContent = totals.count;

    byId("subtotal").textContent = currency(totals.subtotal);

    byId("total").textContent = currency(totals.total);

    byId("paymentTotal").textContent = currency(totals.total);

    // تعطيل زر الدفع إذا كانت الفاتورة فارغة
    byId("checkoutBtn").disabled =
        !cart.length || totals.total <= 0;

    window.lucide?.createIcons();
}

// فتح نافذة الدفع
function openPaymentModal() {

    if (!cart.length) return;

    byId("paymentModal").classList.add("show");

    byId("paymentModal").setAttribute("aria-hidden", "false");

    document.body.style.overflow = "hidden";

    byId("closeModal").focus();
}

// إغلاق نافذة الدفع
function closePaymentModal() {

    byId("paymentModal").classList.remove("show");

    byId("paymentModal").setAttribute("aria-hidden", "true");

    document.body.style.overflow = "";
}

// إنشاء إيصال البيع
function buildReceipt(invoice) {

    // تجهيز صفوف المنتجات داخل الإيصال
    const rows = invoice.items.map(item => `

        <tr>

            <td>${escapeText(item.name)}</td>

            <td>${item.quantity}</td>

            <td>${currency(item.price)}</td>

            <td>${currency(item.price * item.quantity)}</td>

        </tr>

    `).join("");

    // إنشاء محتوى الإيصال
    byId("receiptPrint").innerHTML = `

        <h2>مدار تك</h2>

        <p>إيصال بيع تجريبي</p>

        <p>
            رقم الفاتورة:
            ${escapeText(invoice.number)}
        </p>

        <p>
            التاريخ:
            ${escapeText(invoice.date)}
        </p>

        <p>
            العميل:
            ${escapeText(invoice.customer || "عميل نقدي")}
        </p>

        <table>

            <thead>

                <tr>
                    <th>الصنف</th>
                    <th>الكمية</th>
                    <th>السعر</th>
                    <th>الإجمالي</th>
                </tr>

            </thead>

            <tbody>
                ${rows}
            </tbody>

        </table>

        <p>
            المجموع الفرعي:
            ${currency(invoice.subtotal)}
        </p>

        <p>
            الخصم:
            ${currency(invoice.discount)}
        </p>

        <p class="receipt-total">
            الإجمالي:
            ${currency(invoice.total)}
        </p>

        <p>
            وسيلة الدفع:
            ${escapeText(invoice.payment)}
        </p>

        <p>شكراً لزيارتكم</p>

    `;
}

// تأكيد عملية الدفع
function confirmPayment() {

    // قراءة وسيلة الدفع المختارة
    const selectedPayment =
        document.querySelector('input[name="payment"]:checked');

    if (!selectedPayment) {
        showPosMessage("يرجى اختيار وسيلة الدفع.");
        return;
    }

    const totals = getTotals();

    // التأكد من أن الفاتورة تحتوي على منتجات
    if (!cart.length || totals.total <= 0) {

        showPosMessage(
            "لا يمكن تأكيد فاتورة فارغة أو بقيمة صفرية."
        );

        return;
    }

    // تجهيز بيانات الفاتورة
    const invoice = {

        number: `MD-${Date.now()}`,

        customer: byId("customerName").value.trim(),

        phone: byId("customerPhone").value.trim(),

        items: cart.map(item => ({
            id: item.id,
            name: item.name,
            price: item.price,
            quantity: item.quantity
        })),

        subtotal: totals.subtotal,

        discount: totals.discount,

        total: totals.total,

        payment: selectedPayment.value,

        date: new Date().toLocaleString("ar-PS")
    };

    // حفظ الفاتورة محلياً في المتصفح
    // هذا الحفظ تجريبي وليس في قاعدة بيانات الخادم
    try {

        const savedInvoices = JSON.parse(
            localStorage.getItem("madarPosDemoInvoices") || "[]"
        );

        savedInvoices.push(invoice);

        localStorage.setItem(
            "madarPosDemoInvoices",
            JSON.stringify(savedInvoices)
        );

    } catch (error) {

        console.warn(
            "تعذر حفظ الفاتورة محلياً:",
            error
        );

    }

    // إنشاء الإيصال
    buildReceipt(invoice);

    // إغلاق نافذة الدفع
    closePaymentModal();

    showPosMessage(
        "تم تسجيل الفاتورة في النسخة التجريبية. يمكنك طباعة الإيصال."
    );

    // تفريغ الفاتورة بعد إتمام العملية
    cart = [];

    byId("customerName").value = "";

    byId("customerPhone").value = "";

    byId("discount").value = "0";

    selectedPayment.checked = false;

    renderCart();

    // فتح نافذة الطباعة
    window.setTimeout(() => window.print(), 250);
}

// ربط الأحداث بعناصر الصفحة
function bindPosEvents() {

    // الضغط على بطاقة المنتج
    byId("productsGrid").addEventListener("click", event => {

        const card = event.target.closest(".product-card");

        if (card && !card.disabled) {
            addToCart(card.dataset.id);
        }

    });

    // التحكم في الكميات والحذف داخل الفاتورة
    byId("cartItems").addEventListener("click", event => {

        const button = event.target.closest("[data-action]");

        if (!button) return;

        const { id, action } = button.dataset;

        if (action === "increase") {
            changeQuantity(id, 1);
        }

        if (action === "decrease") {
            changeQuantity(id, -1);
        }

        if (action === "remove") {
            removeItem(id);
        }

    });

    // تغيير تصنيف المنتجات
    byId("categories").addEventListener("click", event => {

        const button = event.target.closest(".category");

        if (!button) return;

        document.querySelectorAll(".category").forEach(item => {
            item.classList.remove("active");
        });

        button.classList.add("active");

        selectedCategory = button.dataset.category;

        renderProducts();

    });

    // البحث عن المنتجات
    byId("productSearch").addEventListener(
        "input",
        renderProducts
    );

    // تحديث الفاتورة عند تغيير الخصم
    byId("discount").addEventListener("input", () => {

        const totals = getTotals();

        if (Number(byId("discount").value) > totals.subtotal) {

            byId("discount").value =
                totals.subtotal.toFixed(2);

        }

        if (Number(byId("discount").value) < 0) {
            byId("discount").value = "0";
        }

        renderCart();

    });

    // تفريغ الفاتورة
    byId("clearCart").addEventListener("click", () => {

        if (
            cart.length &&
            window.confirm("هل تريد تفريغ الفاتورة الحالية؟")
        ) {

            cart = [];

            byId("discount").value = "0";

            renderCart();

        }

    });

    // فتح نافذة الدفع
    byId("checkoutBtn").addEventListener(
        "click",
        openPaymentModal
    );

    // إغلاق نافذة الدفع
    byId("closeModal").addEventListener(
        "click",
        closePaymentModal
    );

    // تأكيد الدفع
    byId("confirmPayment").addEventListener(
        "click",
        confirmPayment
    );

    // إغلاق النافذة عند الضغط خارجها
    byId("paymentModal").addEventListener("click", event => {

        if (event.target === byId("paymentModal")) {
            closePaymentModal();
        }

    });

    // إغلاق النافذة عند الضغط على Escape
    document.addEventListener("keydown", event => {

        if (
            event.key === "Escape" &&
            byId("paymentModal").classList.contains("show")
        ) {
            closePaymentModal();
        }

    });

    // عرض تاريخ اليوم
    byId("posToday").textContent =
        new Date().toLocaleDateString("ar-PS", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });

}

// تشغيل وظائف صفحة الكاشير
bindPosEvents();

renderProducts();

renderCart();
