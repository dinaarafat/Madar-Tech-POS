"use strict";

// The signed-in user on every page. Runs in <head> after api.js: hides the
// page until the server confirms the session, then fits the sidebar to the
// user's permissions. This only decides what is shown; the server checks
// every request itself (require_permission).

// Each screen opens with any one of its permissions.
const MADAR_SCREENS = {
    index: { label: "لوحة التحكم", path: "index.html", permissions: ["reports.revenue", "invoices.cafe.read", "invoices.subscription.read", "purchases.read"] },
    pos: { label: "الكاشير", path: "html/pos.html", permissions: ["pos.sell"] },
    customers: { label: "العملاء", path: "html/customers.html", permissions: ["customers.manage"] },
    subscriptions: { label: "الاشتراكات", path: "html/subscriptions.html", permissions: ["subscriptions.read"] },
    inventory: { label: "المخزون", path: "html/inventory.html", permissions: ["inventory.read"] },
    purchases: { label: "المشتريات", path: "html/purchases.html", permissions: ["purchases.read"] },
    expenses: { label: "المصروفات", path: "html/expenses.html", permissions: ["expenses.read"] },
    invoices: { label: "الفواتير", path: "html/invoices.html", permissions: ["invoices.cafe.read", "invoices.subscription.read"] },
    reports: { label: "التقارير", path: "html/reports.html", permissions: [
        "reports.sales", "reports.revenue", "reports.subscriptions", "reports.payments",
        "reports.purchases", "reports.expenses", "reports.inventory", "reports.employee_operations"
    ] },
    settings: { label: "الإعدادات", path: "html/settings.html", permissions: ["settings.manage"] }
};

// Where each role starts.
const MADAR_ROLE_HOME = {
    admin: "index",
    finance: "index",
    cafe_cashier: "pos",
    subscriptions_clerk: "subscriptions",
    stock: "inventory"
};

const MADAR_USER_KEY = "madarSession";

const madarCanOpen = (screen, permissions = madarCurrentUser()?.permissions ?? []) =>
    MADAR_SCREENS[screen]?.permissions.some(code => permissions.includes(code)) ?? false;

// What the user may do inside a page. For showing only: the server checks too.
const madarCan = (...codes) => {
    const permissions = madarCurrentUser()?.permissions ?? [];
    return codes.every(code => permissions.includes(code));
};

// Resolves with the user once the server confirms the session and the page is allowed.
let madarResolveUser;
const madarUserReady = new Promise(resolve => { madarResolveUser = resolve; });

// "html/pos.html" -> "pos"; null for a page that is not a screen.
const madarScreenOf = path =>
    Object.keys(MADAR_SCREENS).find(key => MADAR_SCREENS[key].path === path) ?? null;

// The first page after signing in; null when the role opens no screen.
function madarHomeOf(user) {
    const home = MADAR_ROLE_HOME[user.role];
    if (home && madarCanOpen(home, user.permissions)) return MADAR_SCREENS[home].path;
    return Object.values(MADAR_SCREENS)
        .find(screen => screen.permissions.some(code => user.permissions.includes(code)))?.path ?? null;
}

// ----- The user, kept for this tab so the scripts can read it at once -----

let madarUser = null;

function madarCurrentUser() {
    if (madarUser) return madarUser;
    try {
        const saved = JSON.parse(sessionStorage.getItem(MADAR_USER_KEY) || "null");
        return Array.isArray(saved?.permissions) ? saved : null;
    } catch {
        return null;
    }
}

function madarSetUser(user) {
    madarUser = user;
    try {
        if (user) sessionStorage.setItem(MADAR_USER_KEY, JSON.stringify(user));
        else sessionStorage.removeItem(MADAR_USER_KEY);
        // Left from the browser-only sign-in.
        localStorage.removeItem(MADAR_USER_KEY);
        localStorage.removeItem("madarUsers");
    } catch {
        // Kept in memory for this page only.
    }
}

// The name to fill in on the sign-in page, once, in this tab only.
const MADAR_LOGIN_NAME_KEY = "madarLoginName";

function madarKeepLoginName(username) {
    try {
        sessionStorage.setItem(MADAR_LOGIN_NAME_KEY, username);
    } catch {
        // Typed by hand then.
    }
}

function madarTakeLoginName() {
    try {
        const username = sessionStorage.getItem(MADAR_LOGIN_NAME_KEY) ?? "";
        sessionStorage.removeItem(MADAR_LOGIN_NAME_KEY);
        return username;
    } catch {
        return "";
    }
}

// False when the server was not reached: still signed in, and a toast says why.
async function madarSignOut() {
    try {
        await madarApi("auth.php?action=logout", { body: {} });
    } catch {
        return false;
    }
    madarSetUser(null);
    madarGoToLogin({ signedOut: "1" });
    return true;
}

// =========================
// Page guard
// =========================

(() => {

    const PING_EVERY = 5 * 60 * 1000;
    const root = document.documentElement;
    const page = madarPagePath();

    if (page === "login.html") return;

    root.classList.add("auth-checking");

    // A page restored by the Back button may belong to a session that ended.
    window.addEventListener("pageshow", event => {
        if (event.persisted) location.reload();
    });

    const domReady = new Promise(resolve => {
        if (document.readyState !== "loading") resolve();
        else document.addEventListener("DOMContentLoaded", resolve, { once: true });
    });

    // ----- Sidebar -----

    // The screen a link opens, from its full address.
    function screenOfLink(link) {
        if (!link.getAttribute("href")) return null;
        const url = new URL(link.href);
        if (url.origin !== MADAR_ROOT.origin || !url.pathname.startsWith(MADAR_ROOT.pathname)) return null;
        return madarScreenOf(url.pathname.slice(MADAR_ROOT.pathname.length));
    }

    function fitLinks(user) {
        document.querySelectorAll(".navigation .nav-link").forEach(link => {
            link.hidden = !madarCanOpen(screenOfLink(link));
        });

        // A section title without any link under it.
        document.querySelectorAll(".navigation .nav-title").forEach(title => {
            let next = title.nextElementSibling;
            let any = false;
            while (next && !next.matches(".nav-title")) {
                any ||= !next.hidden;
                next = next.nextElementSibling;
            }
            title.hidden = !any;
        });

        const home = madarHomeOf(user);
        const brand = document.querySelector(".sidebar .brand");
        if (brand && home) {
            brand.href = new URL(home, MADAR_ROOT);
            brand.setAttribute("aria-label", `مدار تك، ${MADAR_SCREENS[madarScreenOf(home)].label}`);
        }

        // Shortcuts inside the page: a number stays, without its link; a button goes.
        document.querySelectorAll(".main-content a[href]").forEach(link => {
            const screen = screenOfLink(link);
            if (!screen || madarCanOpen(screen)) return;
            if (link.matches(".btn, .action-tile, .card-link, .chip")) link.hidden = true;
            else link.removeAttribute("href");
        });
    }

    // ----- Messages in place of the page -----

    function showMessage({ title, text, action, onClick }) {
        const card = document.createElement("section");
        card.className = "card access-message";
        card.setAttribute("role", "alert");

        const heading = document.createElement("h1");
        heading.textContent = title;
        const paragraph = document.createElement("p");
        paragraph.textContent = text;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-primary";
        button.textContent = action;
        button.addEventListener("click", onClick);

        card.append(heading, paragraph, button);
        root.classList.add("access-blocked");
        (document.querySelector(".main-content") ?? document.body).append(card);
        button.focus();
    }

    function showDenied(user) {
        const home = madarHomeOf(user);
        document.title = "ليس لديك صلاحية | مدار تك";
        showMessage({
            title: "ليس لديك صلاحية",
            text: `هذه الشاشة غير متاحة لدور "${user.role_label}". إن كنت تحتاجها، اطلبها من مدير النظام.`,
            action: home ? `العودة إلى ${MADAR_SCREENS[madarScreenOf(home)].label}` : "تسجيل الخروج",
            onClick: () => (home ? location.assign(new URL(home, MADAR_ROOT)) : madarSignOut())
        });
    }

    // ----- Activity: the server ends an idle session, but most work on a
    // page (a sale, a form) sends it nothing yet. -----

    function keepAlive() {
        let lastPing = Date.now();
        const onActivity = () => {
            if (Date.now() - lastPing < PING_EVERY) return;
            lastPing = Date.now();
            madarApi("auth.php?action=me", { quiet: true }).catch(() => {});
        };
        for (const type of ["pointerdown", "keydown", "scroll"]) {
            window.addEventListener(type, onActivity, { passive: true, capture: true });
        }
    }

    async function guard() {
        let user;
        try {
            user = await madarApi("auth.php?action=me", { quiet: true });
        } catch (error) {
            await domReady;
            showMessage({
                title: "تعذّر فتح الصفحة",
                text: error.message,
                action: "إعادة المحاولة",
                onClick: () => location.reload()
            });
            root.classList.remove("auth-checking");
            return;
        }

        madarSetUser(user);

        if (user.must_change_password && page !== "change-password.html") {
            location.replace(new URL("change-password.html", MADAR_ROOT));
            return;
        }

        await domReady;
        fitLinks(user);

        const screen = madarScreenOf(page);
        if (screen && !madarCanOpen(screen)) showDenied(user);
        else madarResolveUser(user);

        document.dispatchEvent(new CustomEvent("madar:user", { detail: user }));
        root.classList.remove("auth-checking");
        keepAlive();
    }

    guard();

})();
