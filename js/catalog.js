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
