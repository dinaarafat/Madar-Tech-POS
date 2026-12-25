"use strict";

// The one way to call the server:
//   const users = await madarApi("users.php?action=list");
//   await madarApi("users.php?action=create", { body: { name } });
// Returns the reply's data. On failure it shows the message in a toast and
// throws; { quiet: true } leaves showing it to the caller. A lost session
// goes to the sign-in page. A request with a body is a POST; a FormData body
// is sent as it is, for files. { timeout } gives up after that many
// milliseconds, as if the server was not reached.

// The project root, from this file's own address (js/api.js).
const MADAR_ROOT = new URL("../", document.currentScript.src);

class MadarApiError extends Error {
    constructor(message, status, code) {
        super(message);
        this.status = status;   // 0: the server was not reached.
        this.code = code;
    }
}

// "html/pos.html", "index.html": this page from the project root.
const madarPagePath = () =>
    location.pathname.slice(MADAR_ROOT.pathname.length) || "index.html";

function madarGoToLogin(params = {}) {
    const url = new URL("login.html", MADAR_ROOT);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    location.replace(url);
}

// "assets/images/Products/m&m 1.jpeg", as the database keeps it -> a full address.
const madarAssetUrl = path =>
    path ? new URL(path.split("/").map(encodeURIComponent).join("/"), MADAR_ROOT).href : "";

async function madarApi(path, { method, body, quiet = false, timeout } = {}) {
    const isForm = body instanceof FormData;
    const verb = method ?? (body === undefined ? "GET" : "POST");
    let response = null;
    let reply = null;

    try {
        response = await fetch(new URL(`api/${path}`, MADAR_ROOT), {
            method: verb,
            credentials: "same-origin",
            cache: "no-store",
            ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}),
            headers: {
                "X-Requested-With": "madar",
                ...(body === undefined || isForm ? {} : { "Content-Type": "application/json" })
            },
            body: body === undefined || isForm ? body : JSON.stringify(body)
        });
        reply = await response.json();
    } catch {
        // Not reached, or not a reply of ours: handled below.
    }

    if (response?.ok && reply?.ok === true) return reply.data;

    const error = typeof reply?.error === "string"
        ? new MadarApiError(reply.error, response.status, reply.code)
        : new MadarApiError("تعذّر الاتصال بالخادم. تأكد من تشغيل Apache و MySQL ثم حاول مرة أخرى.", 0);

    // Leaving the page: never settle, so the caller does nothing more.
    // On the sign-in page itself a 401 is only a wrong password.
    if (error.status === 401 && madarPagePath() !== "login.html") {
        madarGoToLogin({ expired: "1", next: madarPagePath() });
        return new Promise(() => {});
    }
    if (error.code === "password_change_required") {
        location.replace(new URL("change-password.html", MADAR_ROOT));
        return new Promise(() => {});
    }

    if (!quiet && typeof showToast === "function") showToast(error.message, "error");
    throw error;
}
