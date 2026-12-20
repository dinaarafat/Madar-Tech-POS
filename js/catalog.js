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
