"use strict";

// Sign-in page. Checks the users saved in the settings (catalog.js:
// madarLoadUsers, madarCheckPassword, MADAR_ROLES, MADAR_ROLE_SCREENS,
// MADAR_SESSION_KEY) and keeps the session for this tab, or on this
// device with "تذكّرني". A demo in the browser: nothing is checked by a server.

(() => {

    const $ = id => document.getElementById(id);

    // Where to go after signing in: ?next=html/pos.html, kept inside this app.
    function nextPage(role) {
        const next = new URLSearchParams(location.search).get("next") ?? "";
        const safe = /^(index\.html|html\/[a-z]+\.html)$/.test(next) ? next : "";
        if (safe) return safe;
        // A cashier starts at the till; everyone else at the dashboard.
        return role === "cashier" ? "html/pos.html" : "index.html";
    }

    function showError(message, field) {
        $("loginError").textContent = message;
        $("loginError").hidden = false;
        document.querySelectorAll(".login-form .input").forEach(input => input.removeAttribute("aria-invalid"));
        if (field) {
            $(field).setAttribute("aria-invalid", "true");
            $(field).focus();
        }
    }

    async function submit(event) {
        event.preventDefault();
        $("loginError").hidden = true;

        const username = $("loginUsername").value.trim().toLowerCase();
        const password = $("loginPassword").value;

        if (!username) return showError("اكتب اسم المستخدم.", "loginUsername");
        if (!password) return showError("اكتب كلمة المرور.", "loginPassword");

        const button = $("loginSubmit");
        button.disabled = true;
        button.textContent = "جارٍ التحقق…";

        try {
            const users = await madarLoadUsers();
            const user = users.find(item => item.username === username);
            const valid = user && await madarCheckPassword(password, user.password);

            if (!valid) {
                $("loginPassword").value = "";
                return showError("اسم المستخدم أو كلمة المرور غير صحيحة.", "loginPassword");
            }
            if (!user.active) {
                return showError("هذا الحساب موقوف. اطلب من مدير النظام تفعيله.", "loginUsername");
            }

            const session = JSON.stringify({ id: user.id, name: user.name, role: user.role, at: new Date().toISOString() });
            sessionStorage.setItem(MADAR_SESSION_KEY, session);
            if ($("rememberMe").checked) localStorage.setItem(MADAR_SESSION_KEY, session);
            else localStorage.removeItem(MADAR_SESSION_KEY);

            location.href = nextPage(user.role);
        } catch {
            showError("تعذّر تسجيل الدخول في هذا المتصفح. تأكد من السماح بحفظ البيانات.");
        } finally {
            button.disabled = false;
            button.textContent = "تسجيل الدخول";
        }
    }

    function bindEvents() {
        $("loginForm").addEventListener("submit", submit);

        $("togglePassword").addEventListener("click", () => {
            const input = $("loginPassword");
            const show = input.type === "password";
            input.type = show ? "text" : "password";
            $("togglePassword").setAttribute("aria-pressed", String(show));
            $("togglePassword").setAttribute("aria-label", show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
        });

        $("forgotBtn").addEventListener("click", () => {
            const note = $("forgotNote");
            note.hidden = !note.hidden;
            $("forgotBtn").setAttribute("aria-expanded", String(!note.hidden));
        });

        document.querySelectorAll(".login-form .input").forEach(input => {
            input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
        });
    }

    function init() {
        const business = madarLoadSettings().business;
        $("brandName").textContent = business.name;

        // Signed out from a page: say so.
        if (new URLSearchParams(location.search).has("signedOut")) {
            $("loginLead").textContent = "سجّلت الخروج. سجّل الدخول لبدء وردية جديدة.";
        }

        bindEvents();
        madarLoadUsers();   // Seeds the demo accounts before the first try.
        $("loginUsername").focus();
    }

    init();

})();
