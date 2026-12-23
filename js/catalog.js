"use strict";

// The one product catalog, shared by the cashier (pos.js) and the
// inventory demo data (inventory.js). Image paths are relative to html/.
// One numeric price per item; every label is built from it.
// alias: extra search words, so Latin-named items can be found by typing Arabic.
const MADAR_CATALOG = [
    // Subscriptions (services, not stock)
    { id: "sub-day", name: "اشتراك يومي", category: "subscriptions", price: 17, period: "يوم واحد", short: "ي" },
    { id: "sub-week", name: "اشتراك أسبوعي", category: "subscriptions", price: 120, period: "7 أيام", short: "أ" },
    { id: "sub-month", name: "اشتراك شهري", category: "subscriptions", price: 400, period: "30 يوماً", short: "ش" },

    // Hot drinks
    { id: "tea", name: "شاي", category: "drinks", price: 5, image: "../assets/images/Products/tea.jpeg" },
    { id: "coffee", name: "قهوة", category: "drinks", price: 10, image: "../assets/images/Products/Coffee.jpeg", lowStock: true },
    { id: "nescafe", name: "نسكافيه", category: "drinks", price: 10, image: "../assets/images/Products/Nescafe.jpeg" },

    // Chips
    { id: "chips-ketchup", name: "دوريتوس جبنة", category: "chips", price: 10, image: "../assets/images/Products/doritos%201.jpeg", alias: "doritos" },
    { id: "chips-cheese", name: "شيبسي", category: "chips", price: 10, image: "../assets/images/Products/doritos%202.jpeg" },
    { id: "chips-salt", name: "شيبسي ملح", category: "chips", price: 10, image: "../assets/images/Products/doritos%203.jpeg" },
    { id: "pringles-onion", name: "برنجلز بكريمة البصل", category: "chips", price: 12, image: "../assets/images/Products/Pringles%202.jpeg" },
    { id: "pringles-paprika", name: "برنجلز بابركا", category: "chips", price: 13, image: "../assets/images/Products/Pringles%201.jpeg" },

    // Chocolate and sweets
    { id: "milka-plain", name: "Milka سادة", category: "sweets", price: 7, image: "../assets/images/Products/milka%201.jpeg", alias: "ميلكا" },
    { id: "milka-hazelnut", name: "Milka بالبندق", category: "sweets", price: 7, image: "../assets/images/Products/milka%202.jpeg", alias: "ميلكا" },
    { id: "milka-oreo", name: "Milka بالأوريو", category: "sweets", price: 7, image: "../assets/images/Products/milka%203.jpeg", alias: "ميلكا اوريو" },
    { id: "milka-strawberry", name: "Milka بالفراولة", category: "sweets", price: 7, image: "../assets/images/Products/milka%204.jpeg", alias: "ميلكا" },
    { id: "m-and-m-chocolate", name: "M&M بالشوكولاتة", category: "sweets", price: 4, image: "../assets/images/Products/m%26m%201.jpeg", alias: "ام اند ام" },
    { id: "m-and-m-pistachio", name: "M&M بالفستق", category: "sweets", price: 3, image: "../assets/images/Products/m%26m%202.jpeg", alias: "ام اند ام" },
    { id: "lavia", name: "Lavia", category: "sweets", price: 2, image: "../assets/images/Products/laviva.jpeg", alias: "لافيا" },
    { id: "cadbury-bubbly", name: "Cadbury Bubbly", category: "sweets", price: 7, image: "../assets/images/Products/Cadbury%20Bubbly.jpeg", alias: "كادبوري" },
    { id: "cadbury-milk", name: "Cadbury Milk", category: "sweets", price: 7, image: "../assets/images/Products/Cadbury%20Milk.jpeg", alias: "كادبوري" },
    { id: "kinder", name: "Kinder", category: "sweets", price: 4, image: "../assets/images/Products/Kinder.jpeg", alias: "كندر كيندر" },

    // Noodles
    { id: "noodles-chicken", name: "إندومي كاري دجاج", category: "snacks", price: 2, image: "../assets/images/Products/Noodles%201.jpeg" },
    { id: "noodles-vegetables", name: "إندومي خضار", category: "snacks", price: 2, image: "../assets/images/Products/Noodles%202.jpeg" },
    { id: "noodles-mi-goreng", name: "إندومي أبيض", category: "snacks", price: 2, image: "../assets/images/Products/Noodles%203.jpeg" },
    { id: "noodles-hot", name: "إندومي حار كوري", category: "snacks", price: 2, image: "../assets/images/Products/Noodles%204.jpeg" }
];

const MADAR_CATEGORY_TITLES = {
    subscriptions: "الاشتراكات",
    drinks: "المشروبات الساخنة",
    chips: "الشيبس",
    sweets: "الشوكولاتة والحلويات",
    snacks: "الإندومي"
};

// ========================================
// Stock: the inventory's products and movements in localStorage.
// Every page reads stock from here: the inventory screen, the cashier,
// the dashboard, the notifications and the sidebar counter.
// ========================================

const MADAR_PRODUCTS_KEY = "madarProducts";
const MADAR_MOVEMENTS_KEY = "madarMovements";

// Demo data: seeded once, on the first open of any page.
// Every seeded record carries isDemo so it can be cleared on its own.

// id: [quantity, minimum]
const MADAR_DEMO_STOCK = {
    "tea": [4, 10], "coffee": [3, 10], "nescafe": [22, 10],
    "chips-ketchup": [15, 8], "chips-cheese": [12, 8], "chips-salt": [9, 8],
    "pringles-onion": [6, 6], "pringles-paprika": [18, 8],
    "milka-plain": [36, 12], "milka-hazelnut": [20, 12], "milka-oreo": [14, 12], "milka-strawberry": [16, 12],
    "m-and-m-chocolate": [25, 10], "m-and-m-pistachio": [30, 10], "lavia": [40, 15],
    "cadbury-bubbly": [11, 10], "cadbury-milk": [13, 10], "kinder": [24, 10],
    "noodles-chicken": [0, 6], "noodles-vegetables": [18, 6], "noodles-mi-goreng": [20, 6], "noodles-hot": [2, 6]
};

// Oldest first: [days ago, type, quantity, employee, notes]
const MADAR_DEMO_HISTORY = {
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

const MADAR_INCOMING = ["purchase", "return"];

function madarIsoDaysAgo(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function madarBuildDemoStock() {
    const products = MADAR_CATALOG
        .filter(item => item.category !== "subscriptions" && MADAR_DEMO_STOCK[item.id])
        .map(item => ({
            id: item.id,
            name: item.name,
            category: MADAR_CATEGORY_TITLES[item.category],
            price: item.price,
            quantity: MADAR_DEMO_STOCK[item.id][0],
            minimum: MADAR_DEMO_STOCK[item.id][1],
            image: item.image,
            isDemo: true
        }));

    const movements = [];

    for (const [productId, history] of Object.entries(MADAR_DEMO_HISTORY)) {
        const product = products.find(p => p.id === productId);
        if (!product) continue;

        // Work out the opening balance so the history ends at today's quantity.
        const net = history.reduce((sum, [, type, qty]) => sum + (MADAR_INCOMING.includes(type) ? qty : -qty), 0);
        let balance = product.quantity - net;

        history.forEach(([daysAgo, type, quantity, employee, notes], index) => {
            balance += MADAR_INCOMING.includes(type) ? quantity : -quantity;
            movements.push({
                id: `demo-${productId}-${index}`,
                productId,
                productName: product.name,
                type,
                quantity,
                balance,
                date: madarIsoDaysAgo(daysAgo),
                employee,
                notes,
                isDemo: true
            });
        });
    }

    // Newest first, as new movements are added.
    movements.sort((a, b) => b.date.localeCompare(a.date));

    return { products, movements };
}

function madarReadJSON(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(value) ? value : [];
    } catch {
        return [];
    }
}

// Returns { products, movements }, seeding the demo data on the very first open.
function madarLoadStock() {
    const firstOpen =
        localStorage.getItem(MADAR_PRODUCTS_KEY) === null &&
        localStorage.getItem(MADAR_MOVEMENTS_KEY) === null;

    if (firstOpen) {
        const demo = madarBuildDemoStock();
        try {
            localStorage.setItem(MADAR_PRODUCTS_KEY, JSON.stringify(demo.products));
            localStorage.setItem(MADAR_MOVEMENTS_KEY, JSON.stringify(demo.movements));
        } catch {
            return demo;
        }
    }

    return {
        products: madarReadJSON(MADAR_PRODUCTS_KEY),
        movements: madarReadJSON(MADAR_MOVEMENTS_KEY)
    };
}

// "out" at zero, "low" at or under the minimum, otherwise "available".
function madarStockState(product) {
    if (product.quantity === 0) return "out";
    if (product.quantity <= product.minimum) return "low";
    return "available";
}

// Items at or under their minimum, the emptiest first.
function madarStockAlerts(products = madarLoadStock().products) {
    return products
        .filter(product => madarStockState(product) !== "available")
        .sort((a, b) => a.quantity - b.quantity);
}

// ========================================
// The cashier sells what the inventory holds: names, prices and photos
// edited in the inventory replace the catalog's, and products added there
// join the catalog. A product unknown to the cashier's categories is listed
// under "الكل" only.
// ========================================

(function applyStockToCatalog() {
    const categoryKeys = Object.fromEntries(
        Object.entries(MADAR_CATEGORY_TITLES).map(([key, title]) => [title, key]));

    for (const stored of madarLoadStock().products) {
        const lowStock = madarStockState(stored) !== "available";
        const item = MADAR_CATALOG.find(entry => entry.id === stored.id);

        if (item) {
            item.name = stored.name;
            item.price = stored.price;
            item.image = stored.image || "";
            item.lowStock = lowStock;
        } else {
            MADAR_CATALOG.push({
                id: stored.id,
                name: stored.name,
                category: categoryKeys[stored.category] ?? "other",
                price: stored.price,
                image: stored.image || "",
                lowStock
            });
        }
    }
})();

// ========================================
// Customers and their subscriptions in localStorage, shared by the
// customers and subscriptions screens and by the sidebar counter and
// the bell on every page.
// ========================================

const MADAR_CUSTOMERS_KEY = "madarCustomers";
const MADAR_SOON_DAYS = 3;

// Subscription plans come from the catalog (sub-day / sub-week / sub-month).
const MADAR_PLAN_DAYS = { "sub-day": 1, "sub-week": 7, "sub-month": 30 };
const MADAR_PLAN_SHORT = { "sub-day": "يومي", "sub-week": "أسبوعي", "sub-month": "شهري" };

const madarPlans = () => MADAR_CATALOG.filter(item => item.category === "subscriptions");
const madarPlanById = id => madarPlans().find(plan => plan.id === id);

// Dates are ISO yyyy-mm-dd in local time.
function madarToDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function madarToIso(date) {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function madarAddDays(iso, days) {
    const date = madarToDate(iso);
    date.setDate(date.getDate() + days);
    return madarToIso(date);
}

const madarDaysBetween = (from, to) => Math.round((madarToDate(to) - madarToDate(from)) / 86400000);

// 2026-12-14 -> 14/12/2026, as on the dashboard.
const madarDisplayDate = iso => iso.split("-").reverse().join("/");
const madarMonthYear = iso => iso.split("-").slice(0, 2).reverse().join("/");

const madarDaysWord = n => (n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يوماً`);

// Demo data: 8 customers, seeded once, every record isDemo.
function madarBuildDemoCustomers() {
    const catalogItem = id => MADAR_CATALOG.find(item => item.id === id);

    const sub = (planId, daysAgo, payment, invoice, renewal = false) => {
        const start = madarIsoDaysAgo(daysAgo);
        return {
            type: "subscription", planId, renewal, date: start, start,
            end: madarAddDays(start, MADAR_PLAN_DAYS[planId] - 1),
            amount: madarPlanById(planId).price, payment, invoice
        };
    };

    // items: [[catalog id, quantity], ...]
    const buy = (items, daysAgo, payment, invoice) => ({
        type: "purchase",
        date: madarIsoDaysAgo(daysAgo),
        title: items.map(([id, qty]) => `${catalogItem(id).name} × ${qty}`).join("، "),
        items: items.map(([id, qty]) => ({ id, qty })),
        amount: items.reduce((sum, [id, qty]) => sum + catalogItem(id).price * qty, 0),
        payment, invoice
    });

    const visit = (daysAgo, note) => ({ type: "visit", date: madarIsoDaysAgo(daysAgo), note });
    const join = daysAgo => ({ type: "join", date: madarIsoDaysAgo(daysAgo) });

    const people = [
        ["أحمد محمد", "0590000001", "ahmad@example.com", 75, [
            join(75),
            sub("sub-month", 45, "بنك فلسطين", "#0871"),
            sub("sub-month", 15, "جوال باي", "#0950", true),
            buy([["coffee", 3], ["chips-cheese", 2]], 2, "جوال باي", "#1001"),
            visit(1, "5 ساعات في مساحة العمل"),
            visit(3, "3 ساعات في مساحة العمل")
        ]],
        ["سارة خالد", "0590000002", "", 20, [
            join(20),
            sub("sub-week", 5, "بال باي", "#0990"),
            buy([["nescafe", 2], ["kinder", 1]], 5, "بال باي", "#0991"),
            visit(2, "4 ساعات في مساحة العمل")
        ]],
        ["محمد علي", "0590000003", "", 50, [
            join(50),
            sub("sub-day", 49, "جوال باي", "#0912"),
            sub("sub-day", 2, "نقداً", "#1003", true),
            buy([["tea", 2], ["noodles-hot", 2]], 2, "نقداً", "#1004")
        ]],
        ["نور أحمد", "0590000004", "nour@example.com", 9, [
            join(9),
            sub("sub-month", 9, "جوال باي", "#1005"),
            buy([["coffee", 1], ["milka-hazelnut", 1]], 1, "جوال باي", "#1012"),
            visit(0, "منذ الصباح")
        ]],
        ["ليان يوسف", "0591234567", "", 35, [
            join(35),
            sub("sub-week", 13, "بال باي", "#0960"),
            sub("sub-week", 6, "بنك فلسطين", "#0998", true),
            visit(1, "6 ساعات في مساحة العمل")
        ]],
        ["خالد عمر", "0597654321", "khaled@example.com", 70, [
            join(70),
            buy([["pringles-paprika", 1], ["coffee", 1]], 40, "نقداً", "#0902"),
            sub("sub-month", 32, "نقداً", "#0930")
        ]],
        ["رهف سمير", "0592223344", "", 3, [
            join(3),
            sub("sub-month", 3, "جوال باي", "#1010"),
            visit(0, "قاعة الاجتماعات، ساعتان")
        ]],
        ["يوسف حسن", "0598887766", "", 1, [
            join(1),
            buy([["coffee", 1], ["lavia", 2]], 1, "نقداً", "#1011")
        ]]
    ];

    return people.map(([name, phone, email, joinedAgo, history], index) => {
        const entries = history
            .map((entry, i) => ({ id: `demo-${index + 1}-${i + 1}`, isDemo: true, ...entry }))
            .reverse()
            .sort(madarByNewest);

        const current = entries.find(entry => entry.type === "subscription");

        return {
            id: `demo-customer-${index + 1}`,
            name,
            phone,
            email,
            joined: madarIsoDaysAgo(joinedAgo),
            cardNo: 140 + index * 67,
            planId: current?.planId ?? "",
            start: current?.start ?? "",
            end: current?.end ?? "",
            history: entries,
            isDemo: true
        };
    }).map(madarWithDemoInternet);
}

// Demo cards get a sample internet sign-in, like mdr-m-0475 / 4829 7316.
// Real ones are typed by the subscriptions employee.
const MADAR_PLAN_LETTER = { "sub-day": "d", "sub-week": "w", "sub-month": "m" };

function madarWithDemoInternet(customer) {
    if (!customer.isDemo || !customer.planId || customer.internet_username) return customer;

    const group = offset => String(1000 + (Math.imul(customer.cardNo * 31 + offset, 2654435761) >>> 0) % 9000);

    customer.internet_username = `mdr-${MADAR_PLAN_LETTER[customer.planId] ?? "m"}-${String(customer.cardNo).padStart(4, "0")}`;
    customer.internet_password = `${group(1)} ${group(2)}`;
    return customer;
}

// Newest first; the same day keeps the order it was recorded in.
function madarByNewest(a, b) {
    return b.date.localeCompare(a.date);
}

// Returns the customers, seeding the demo set on the very first open.
function madarLoadCustomers() {
    const saved = localStorage.getItem(MADAR_CUSTOMERS_KEY);

    if (saved !== null) {
        try {
            const list = JSON.parse(saved);
            if (Array.isArray(list)) {
                // Demo cards saved before the internet sign-in existed.
                if (list.some(customer => customer.isDemo && customer.planId && !customer.internet_username)) {
                    list.forEach(madarWithDemoInternet);
                    madarSaveCustomers(list);
                }
                return list;
            }
        } catch {
            // Damaged data: start again from the demo set below.
        }
    }

    const demo = madarBuildDemoCustomers();
    try {
        localStorage.setItem(MADAR_CUSTOMERS_KEY, JSON.stringify(demo));
    } catch {
        // Storage refused: the page still works for this visit.
    }
    return demo;
}

// Returns false when the browser refuses (storage full).
function madarSaveCustomers(customers) {
    try {
        localStorage.setItem(MADAR_CUSTOMERS_KEY, JSON.stringify(customers));
        return true;
    } catch {
        return false;
    }
}

// "active" = more than 3 days left, "soon" = 0 to 3 days, "expired" = ended.
function madarSubscriptionStatus(customer) {
    if (!customer.planId || !customer.end) {
        return { key: "none", label: "بدون اشتراك", tone: "", left: null };
    }

    const left = madarDaysBetween(madarIsoDaysAgo(0), customer.end);

    if (left < 0) return { key: "expired", label: "منتهٍ", tone: "danger", left };
    if (left <= MADAR_SOON_DAYS) return { key: "soon", label: "قريب الانتهاء", tone: "warning", left };
    return { key: "active", label: "نشط", tone: "success", left };
}

// Customers whose subscription ends within 3 days or has ended, the most urgent first.
function madarSubscriptionAlerts(customers = madarLoadCustomers()) {
    return customers
        .map(customer => ({ customer, status: madarSubscriptionStatus(customer) }))
        .filter(({ status }) => status.key === "soon" || status.key === "expired")
        .sort((a, b) => (a.status.key === b.status.key
            ? (a.status.key === "soon" ? a.status.left - b.status.left : b.status.left - a.status.left)
            : a.status.key === "soon" ? -1 : 1));
}

// The new period starts the day after the current one ends, or today
// when it has already ended.
function madarRenewalStart(customer) {
    const now = madarIsoDaysAgo(0);
    return customer.end && customer.end >= now ? madarAddDays(customer.end, 1) : now;
}

function madarNextInvoiceNumber(customers) {
    const numbers = customers.flatMap(customer => customer.history)
        .map(entry => Number(String(entry.invoice || "").replace("#", "")))
        .filter(Number.isFinite);
    return `#${String(Math.max(1000, ...numbers) + 1).padStart(4, "0")}`;
}

const madarNextCardNo = customers => Math.max(100, ...customers.map(customer => customer.cardNo || 0)) + 1;

// Adds a plan to a customer (renewal or first subscription) and records it in the history.
// internet: { internet_username, internet_password }, typed in the form.
function madarAddSubscription(customers, customer, planId, payment, internet) {
    const plan = madarPlanById(planId);
    const start = madarRenewalStart(customer);
    const end = madarAddDays(start, MADAR_PLAN_DAYS[planId] - 1);
    const renewal = customer.history.some(entry => entry.type === "subscription");

    customer.history.unshift({
        id: `${customer.id}-${Date.now()}`,
        type: "subscription",
        planId,
        renewal,
        date: madarIsoDaysAgo(0),
        start,
        end,
        amount: plan.price,
        payment,
        invoice: madarNextInvoiceNumber(customers),
        ...internet
    });

    customer.planId = planId;
    customer.start = start;
    customer.end = end;
    Object.assign(customer, internet);
}

// ========================================
// Invoices: the cashier's (madarPosDemoInvoices, saved by pos.js) plus a
// demo set (madarInvoices), read together by the invoices screen.
// status: "paid" | "pending" | "refunded"; createdAt: ISO timestamp.
// ========================================

const MADAR_INVOICES_KEY = "madarInvoices";
const MADAR_POS_INVOICES_KEY = "madarPosDemoInvoices";

const MADAR_INVOICE_STATUS = {
    paid: { label: "مدفوعة", tone: "success" },
    pending: { label: "قيد الانتظار", tone: "warning" },
    refunded: { label: "مستردة", tone: "danger" }
};

// Demo invoices reuse the demo customers' invoice numbers where they bought
// something, so a customer's file and this list tell the same story.
function madarBuildDemoInvoices() {
    const catalogItem = id => MADAR_CATALOG.find(item => item.id === id);
    const phoneOf = name => madarLoadCustomers().find(customer => customer.name === name)?.phone ?? "";

    // [number, customer, days ago, "hh:mm", [[id, qty]...], payment, status, discount]
    const rows = [
        ["#1006", "", 0, "09:40", [["coffee", 2], ["kinder", 1]], "نقداً", "paid", 0],
        ["#1007", "خالد عمر", 0, "11:15", [["pringles-paprika", 1], ["coffee", 1], ["cadbury-milk", 1]], "بنك فلسطين", "pending", 0],
        ["#1012", "نور أحمد", 1, "10:15", [["coffee", 1], ["milka-hazelnut", 1]], "جوال باي", "paid", 0],
        ["#1011", "يوسف حسن", 1, "16:40", [["coffee", 1], ["lavia", 2]], "نقداً", "paid", 0],
        ["#1003", "محمد علي", 2, "09:05", [["sub-day", 1]], "نقداً", "paid", 0],
        ["#1004", "محمد علي", 2, "13:10", [["tea", 2], ["noodles-hot", 2]], "نقداً", "paid", 0],
        ["#1001", "أحمد محمد", 2, "15:20", [["coffee", 3], ["chips-cheese", 2]], "جوال باي", "paid", 0],
        ["#1010", "رهف سمير", 3, "09:30", [["sub-month", 1]], "جوال باي", "paid", 0],
        ["#1002", "", 3, "18:10", [["nescafe", 2], ["pringles-onion", 1], ["milka-plain", 2]], "بال باي", "paid", 4],
        ["#1008", "", 4, "14:00", [["milka-oreo", 2], ["tea", 1]], "جوال باي", "refunded", 0],
        ["#0990", "سارة خالد", 5, "12:25", [["sub-week", 1]], "بال باي", "paid", 0],
        ["#0991", "سارة خالد", 5, "12:30", [["nescafe", 2], ["kinder", 1]], "بال باي", "paid", 0],
        ["#0998", "ليان يوسف", 6, "08:45", [["sub-week", 1]], "بنك فلسطين", "paid", 0],
        ["#1009", "ليان يوسف", 7, "17:30", [["noodles-chicken", 3], ["nescafe", 1]], "بال باي", "pending", 2],
        ["#1005", "نور أحمد", 9, "11:00", [["sub-month", 1]], "جوال باي", "paid", 0]
    ];

    return rows.map(([number, customer, daysAgo, time, lines, payment, status, discount]) => {
        const created = madarToDate(madarIsoDaysAgo(daysAgo));
        const [hours, minutes] = time.split(":").map(Number);
        created.setHours(hours, minutes, 0, 0);

        const items = lines.map(([id, quantity]) => {
            const item = catalogItem(id);
            return { id, name: item.name, price: item.price, quantity };
        });
        const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

        return {
            number,
            customer,
            phone: customer ? phoneOf(customer) : "",
            items,
            subtotal,
            discount,
            total: subtotal - discount,
            payment,
            status,
            cashier: "موظف الكاشير",
            createdAt: created.toISOString(),
            date: created.toLocaleString("ar-PS-u-nu-latn"),
            isDemo: true
        };
    });
}

// Invoices saved before createdAt existed: the cashier's number is
// MD-<milliseconds>; otherwise read the localized date ("21/12/2026، 3:45:12 م").
function madarInvoiceCreatedAt(invoice) {
    if (invoice.createdAt && !Number.isNaN(Date.parse(invoice.createdAt))) return invoice.createdAt;

    const stamp = Number(String(invoice.number ?? "").replace(/^MD-/, ""));
    if (Number.isFinite(stamp) && stamp > 1e12) return new Date(stamp).toISOString();

    const text = String(invoice.date ?? "");
    const match = text.match(/(\d{1,2})\D+(\d{1,2})\D+(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/);
    if (!match) return "";

    const [, day, month, year, hourText = "0", minute = "0"] = match;
    let hour = Number(hourText);
    if (/م|PM/i.test(text) && hour < 12) hour += 12;
    if (/ص|AM/i.test(text) && hour === 12) hour = 0;

    const date = new Date(Number(year), Number(month) - 1, Number(day), hour, Number(minute));
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function madarNormalizeInvoice(invoice, source) {
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const subtotal = Number(invoice.subtotal) ||
        items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
    const discount = Number(invoice.discount) || 0;

    return {
        ...invoice,
        items,
        subtotal,
        discount,
        total: Number.isFinite(Number(invoice.total)) ? Number(invoice.total) : subtotal - discount,
        payment: invoice.payment || "نقداً",
        status: MADAR_INVOICE_STATUS[invoice.status] ? invoice.status : "paid",
        createdAt: madarInvoiceCreatedAt(invoice),
        source
    };
}

// All invoices, newest first; seeds the demo set on the very first open.
function madarLoadInvoices() {
    if (localStorage.getItem(MADAR_INVOICES_KEY) === null) {
        try {
            localStorage.setItem(MADAR_INVOICES_KEY, JSON.stringify(madarBuildDemoInvoices()));
        } catch {
            // Storage refused: the cashier's invoices are still listed.
        }
    }

    return [
        ...madarReadJSON(MADAR_POS_INVOICES_KEY).map(invoice => madarNormalizeInvoice(invoice, "pos")),
        ...madarReadJSON(MADAR_INVOICES_KEY).map(invoice => madarNormalizeInvoice(invoice, "list"))
    ].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

// Changes one invoice's status where it is stored. Returns false when the
// invoice is missing or the browser refuses to save.
function madarSetInvoiceStatus(number, status) {
    for (const key of [MADAR_POS_INVOICES_KEY, MADAR_INVOICES_KEY]) {
        const list = madarReadJSON(key);
        const invoice = list.find(item => item.number === number);
        if (!invoice) continue;

        invoice.status = status;
        try {
            localStorage.setItem(key, JSON.stringify(list));
            return true;
        } catch {
            return false;
        }
    }
    return false;
}

// Removes the demo invoices; the cashier's own invoices stay.
function madarClearDemoInvoices() {
    const kept = madarReadJSON(MADAR_INVOICES_KEY).filter(invoice => !invoice.isDemo);
    try {
        localStorage.setItem(MADAR_INVOICES_KEY, JSON.stringify(kept));
        return true;
    } catch {
        return false;
    }
}

// ========================================
// Suppliers and purchases. A purchase raises the stock of each item it
// holds and adds a "purchase" movement, so the inventory screen shows it.
// Purchase status: "paid" | "due" (owed to the supplier).
// ========================================

const MADAR_SUPPLIERS_KEY = "madarSuppliers";
const MADAR_PURCHASES_KEY = "madarPurchases";

const MADAR_PURCHASE_STATUS = {
    paid: { label: "مدفوعة", tone: "success" },
    due: { label: "آجلة", tone: "warning" }
};

function madarBuildDemoSuppliers() {
    return [
        { id: "sup-amin", name: "شركة الأمين للتوزيع", phone: "0599123456", supplies: "قهوة وشاي ونسكافيه", notes: "يورّد صباح الأحد والأربعاء" },
        { id: "sup-rayyan", name: "مؤسسة الريان للمواد الغذائية", phone: "0598456123", supplies: "شيبس وبرنجلز وإندومي", notes: "" },
        { id: "sup-hadith", name: "موزع الشوكولاتة الحديث", phone: "0597789012", supplies: "Milka وKinder وCadbury", notes: "الدفع خلال 14 يوماً" },
        { id: "sup-nour", name: "مستلزمات النور", phone: "0592345678", supplies: "أكواب ورقية ومستلزمات ضيافة", notes: "" }
    ].map(supplier => ({ ...supplier, isDemo: true }));
}

// These match the demo "purchase" movements in MADAR_DEMO_HISTORY, so the
// stock they brought in is already counted.
function madarBuildDemoPurchases() {
    // [number, supplierId, days ago, [[productId, quantity, unit cost]...], status, supplier's invoice]
    const rows = [
        ["ش-0101", "sup-rayyan", 10, [["noodles-chicken", 24, 1.2]], "paid", "R-5521"],
        ["ش-0102", "sup-amin", 9, [["coffee", 40, 6]], "paid", "A-1180"],
        ["ش-0103", "sup-rayyan", 9, [["pringles-onion", 12, 8]], "paid", "R-5540"],
        ["ش-0104", "sup-amin", 8, [["tea", 30, 2.5]], "paid", "A-1186"],
        ["ش-0105", "sup-hadith", 7, [["milka-plain", 48, 4.5]], "due", "H-302"],
        ["ش-0106", "sup-hadith", 3, [["kinder", 24, 2.5]], "due", "H-317"]
    ];

    return rows.map(([number, supplierId, daysAgo, lines, status, reference]) => {
        const items = lines.map(([productId, quantity, cost]) => ({
            productId,
            name: MADAR_CATALOG.find(item => item.id === productId)?.name ?? productId,
            quantity,
            cost
        }));
        return {
            number,
            supplierId,
            reference,
            date: madarIsoDaysAgo(daysAgo),
            items,
            total: items.reduce((sum, item) => sum + item.quantity * item.cost, 0),
            status,
            notes: "",
            isDemo: true
        };
    });
}

function madarSeedOnce(key, build) {
    if (localStorage.getItem(key) !== null) return;
    try {
        localStorage.setItem(key, JSON.stringify(build()));
    } catch {
        // Storage refused: the page shows an empty list.
    }
}

function madarLoadSuppliers() {
    madarSeedOnce(MADAR_SUPPLIERS_KEY, madarBuildDemoSuppliers);
    return madarReadJSON(MADAR_SUPPLIERS_KEY);
}

// Newest first.
function madarLoadPurchases() {
    madarSeedOnce(MADAR_PURCHASES_KEY, madarBuildDemoPurchases);
    return madarReadJSON(MADAR_PURCHASES_KEY)
        .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
}

// Saves several keys together: if one write fails, the earlier ones are
// put back, so stock, movements and purchases never disagree.
function madarSaveAll(entries) {
    const previous = entries.map(([key]) => [key, localStorage.getItem(key)]);
    try {
        entries.forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value)));
        return true;
    } catch {
        previous.forEach(([key, value]) => {
            try {
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
            } catch {
                // Nothing more can be done.
            }
        });
        return false;
    }
}

function madarNextPurchaseNumber(purchases) {
    const last = Math.max(100, ...purchases.map(purchase => Number(String(purchase.number).replace(/\D/g, "")) || 0));
    return `ش-${String(last + 1).padStart(4, "0")}`;
}

// Records a purchase: raises each item's stock and logs a movement.
// purchase = { supplierId, reference, date, items: [{ productId, quantity, cost }], status, notes }
// Returns the saved purchase, or null when the browser refuses to save.
function madarRecordPurchase(purchase, employee) {
    const { products, movements } = madarLoadStock();
    const purchases = madarLoadPurchases();
    const supplier = madarLoadSuppliers().find(item => item.id === purchase.supplierId);
    const number = madarNextPurchaseNumber(purchases);

    const items = purchase.items.map(line => {
        const product = products.find(item => item.id === line.productId);
        product.quantity += line.quantity;
        movements.unshift({
            id: `${Date.now()}-${line.productId}`,
            productId: product.id,
            productName: product.name,
            type: "purchase",
            quantity: line.quantity,
            balance: product.quantity,
            date: purchase.date,
            employee,
            notes: `مشتريات ${number}${supplier ? ` من ${supplier.name}` : ""}`
        });
        return { productId: product.id, name: product.name, quantity: line.quantity, cost: line.cost };
    });

    const saved = {
        number,
        supplierId: purchase.supplierId,
        reference: purchase.reference || "",
        date: purchase.date,
        items,
        total: items.reduce((sum, item) => sum + item.quantity * item.cost, 0),
        status: purchase.status === "due" ? "due" : "paid",
        notes: purchase.notes || "",
        createdAt: new Date().toISOString()
    };
    purchases.unshift(saved);

    const ok = madarSaveAll([
        [MADAR_PRODUCTS_KEY, products],
        [MADAR_MOVEMENTS_KEY, movements],
        [MADAR_PURCHASES_KEY, purchases]
    ]);
    return ok ? saved : null;
}

// ========================================
// Expenses: running costs (rent, bills, salaries...). They do not touch
// the stock. recurring: true marks a cost expected every month.
// ========================================

const MADAR_EXPENSES_KEY = "madarExpenses";

const MADAR_EXPENSE_CATEGORIES = {
    rent: { label: "إيجار", icon: "house" },
    utilities: { label: "كهرباء ومياه", icon: "zap" },
    internet: { label: "إنترنت واتصالات", icon: "wifi" },
    salaries: { label: "رواتب", icon: "users" },
    maintenance: { label: "صيانة", icon: "wrench" },
    supplies: { label: "نظافة وضيافة", icon: "sparkles" },
    other: { label: "أخرى", icon: "receipt" }
};

// ISO date of a day in the month `monthsAgo` months before this one.
function madarIsoInMonth(monthsAgo, day) {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, last));
    return madarToIso(date);
}

function madarBuildDemoExpenses() {
    // [months ago, day, title, category, amount, payment, recurring, notes]
    const rows = [
        [1, 1, "إيجار المكان", "rent", 1500, "بنك فلسطين", true, ""],
        [1, 3, "اشتراك الإنترنت", "internet", 180, "جوال باي", true, "خط الألياف 100 ميغا"],
        [1, 9, "فاتورة الكهرباء", "utilities", 390, "نقداً", false, ""],
        [1, 12, "مياه الشرب", "utilities", 60, "نقداً", false, "6 جالونات"],
        [1, 16, "مواد تنظيف", "supplies", 70, "نقداً", false, ""],
        [1, 22, "صيانة الطابعة", "maintenance", 120, "نقداً", false, "تغيير رأس الطباعة"],
        [1, 28, "راتب موظف الكاشير", "salaries", 2000, "بنك فلسطين", true, ""],
        [0, 1, "إيجار المكان", "rent", 1500, "بنك فلسطين", true, ""],
        [0, 3, "اشتراك الإنترنت", "internet", 180, "جوال باي", true, "خط الألياف 100 ميغا"],
        [0, 8, "مياه الشرب", "utilities", 55, "نقداً", false, ""],
        [0, 10, "فاتورة الكهرباء", "utilities", 420, "نقداً", false, "ارتفاع بسبب التدفئة"],
        [0, 14, "ضيافة اجتماع العملاء", "supplies", 85, "بال باي", false, ""],
        [0, 17, "صيانة المكيف", "maintenance", 250, "نقداً", false, ""],
        [0, 19, "مواد تنظيف", "supplies", 60, "نقداً", false, ""]
    ];
    const todayIso = madarToIso(new Date());

    return rows
        .map(([monthsAgo, day, title, category, amount, payment, recurring, notes], index) => ({
            id: `demo-exp-${index}`,
            title, category, amount, payment, recurring, notes,
            date: madarIsoInMonth(monthsAgo, day),
            isDemo: true
        }))
        .filter(expense => expense.date <= todayIso);
}

// Newest first.
function madarLoadExpenses() {
    madarSeedOnce(MADAR_EXPENSES_KEY, madarBuildDemoExpenses);
    return madarReadJSON(MADAR_EXPENSES_KEY).sort((a, b) => b.date.localeCompare(a.date));
}

// ========================================
// Settings, users and the settings change log.
// Prices of the three plans saved here replace the catalog's, as the
// inventory's product prices do above.
// Users and passwords live in this browser only: a demo, not real security.
// ========================================

const MADAR_SETTINGS_KEY = "madarSettings";
const MADAR_USERS_KEY = "madarUsers";
const MADAR_SETTINGS_LOG_KEY = "madarSettingsLog";
const MADAR_SESSION_KEY = "madarSession";

const MADAR_PAYMENT_METHODS = ["نقداً", "جوال باي", "بال باي", "بنك فلسطين"];

const MADAR_ROLES = {
    admin: { label: "مدير النظام", note: "كل الشاشات والإعدادات" },
    cashier: { label: "كاشير", note: "الكاشير والعملاء والاشتراكات والفواتير" },
    stock: { label: "مسؤول المخزون", note: "المخزون والمشتريات والموردون" },
    finance: { label: "المالية", note: "الفواتير والمصروفات والتقارير" }
};

// Which screens each role opens (by file name).
const MADAR_ROLE_SCREENS = {
    admin: ["index", "pos", "customers", "subscriptions", "inventory", "purchases", "expenses", "invoices", "reports", "settings"],
    cashier: ["index", "pos", "customers", "subscriptions", "invoices"],
    stock: ["index", "inventory", "purchases"],
    finance: ["index", "invoices", "expenses", "purchases", "reports"]
};

const MADAR_DEFAULT_SETTINGS = {
    business: {
        name: "مدار تك",
        tagline: "مساحة عمل وكافيه",
        phone: "0599000000",
        address: "غزة، شارع الثلاثيني",
        receiptNote: "شكراً لزيارتكم"
    },
    prices: {},
    payments: {
        "جوال باي": { account: "0599000000", holder: "مدار تك" },
        "بال باي": { account: "0599000000", holder: "مدار تك" },
        "بنك فلسطين": { account: "PS92 PALS 0000 0000 0000 0000 000", holder: "شركة مدار تك" }
    }
};

function madarLoadSettings() {
    let saved = {};
    try {
        saved = JSON.parse(localStorage.getItem(MADAR_SETTINGS_KEY) || "{}") || {};
    } catch {
        saved = {};
    }
    return {
        business: { ...MADAR_DEFAULT_SETTINGS.business, ...saved.business },
        prices: { ...saved.prices },
        payments: { ...MADAR_DEFAULT_SETTINGS.payments, ...saved.payments }
    };
}

// Plan prices from the settings.
(function applySettingsToCatalog() {
    const { prices } = madarLoadSettings();
    for (const [id, price] of Object.entries(prices)) {
        const plan = MADAR_CATALOG.find(item => item.id === id);
        if (plan && Number(price) > 0) plan.price = Number(price);
    }
})();

// A one-way hash, so the password itself is never stored. SHA-256 where
// the browser offers it (https, localhost); a simple hash otherwise.
function madarSimpleHash(text) {
    let hash = 5381;
    for (const char of text) hash = ((hash << 5) + hash + char.codePointAt(0)) >>> 0;
    return "djb2:" + hash.toString(16);
}

async function madarHashPassword(password) {
    const text = `madar:${password}`;
    if (!window.crypto?.subtle) return madarSimpleHash(text);
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return "s256:" + [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Compares with a stored hash of either kind. A SHA-256 hash cannot be
// checked where the browser lacks it (a page opened from a file).
async function madarCheckPassword(password, stored) {
    if (!stored) return false;
    if (stored.startsWith("djb2:")) return stored === madarSimpleHash(`madar:${password}`);
    if (!window.crypto?.subtle) return false;
    return stored === await madarHashPassword(password);
}

// Demo accounts; every demo password is 1234.
async function madarBuildDemoUsers() {
    const hash = await madarHashPassword("1234");
    return [
        { id: "user-admin", name: "مدير النظام", username: "admin", role: "admin", active: true },
        { id: "user-cashier", name: "موظف الكاشير", username: "cashier", role: "cashier", active: true },
        { id: "user-stock", name: "مسؤول المخزون", username: "stock", role: "stock", active: true },
        { id: "user-finance", name: "سلمى المحاسبة", username: "finance", role: "finance", active: false }
    ].map(user => ({ ...user, password: hash, isDemo: true }));
}

async function madarLoadUsers() {
    if (localStorage.getItem(MADAR_USERS_KEY) === null) {
        try {
            localStorage.setItem(MADAR_USERS_KEY, JSON.stringify(await madarBuildDemoUsers()));
        } catch {
            // Storage refused: no users can sign in.
        }
    }
    return madarReadJSON(MADAR_USERS_KEY);
}

// The signed-in user, or null.
function madarCurrentUser() {
    try {
        return JSON.parse(sessionStorage.getItem(MADAR_SESSION_KEY) || localStorage.getItem(MADAR_SESSION_KEY) || "null");
    } catch {
        return null;
    }
}

// Adds an entry to the settings change log (newest first, at most 200).
function madarLogChange(action) {
    const log = madarReadJSON(MADAR_SETTINGS_LOG_KEY);
    log.unshift({ user: madarCurrentUser()?.name ?? "مدير النظام", action, at: new Date().toISOString() });
    try {
        localStorage.setItem(MADAR_SETTINGS_LOG_KEY, JSON.stringify(log.slice(0, 200)));
    } catch {
        // The change itself was saved; only its log entry is lost.
    }
}
