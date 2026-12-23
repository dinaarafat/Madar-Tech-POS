"use strict";

// Sign-in page. The server checks the name and password (api/auth.php) and
// keeps the session in a cookie the page cannot read. "تذكّر اسم المستخدم"
// saves the username only, on this device.

(() => {

    const $ = id => document.getElementById(id);
    const REMEMBER_KEY = "madarLastUsername";
    const params = new URLSearchParams(location.search);

    function goInside(user) {
        madarSetUser(user);
        if (user.must_change_password) {
            location.replace("change-password.html");
            return;
        }
        // Back to the page that asked for the sign-in, when the role opens it.
        const next = params.get("next") ?? "";
        const screen = madarScreenOf(next);
        // A role with no screens still gets a page that explains it.
        location.replace(screen && madarCanOpen(screen, user.permissions)
            ? next
            : madarHomeOf(user) ?? "index.html");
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

    function rememberUsername(username) {
        try {
            if ($("rememberMe").checked) localStorage.setItem(REMEMBER_KEY, username);
            else localStorage.removeItem(REMEMBER_KEY);
        } catch {
            // Not remembered; signing in still works.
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
            const user = await madarApi("auth.php?action=login", { body: { username, password }, quiet: true });
            rememberUsername(username);
            goInside(user);
        } catch (error) {
            if (error.status === 401) $("loginPassword").value = "";
            showError(error.message, error.status === 401 ? "loginPassword" : null);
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

        if (params.has("signedOut")) {
            $("loginLead").textContent = "سجّلت الخروج. سجّل الدخول لبدء وردية جديدة.";
        } else if (params.has("expired") && madarCurrentUser()) {
            $("loginLead").textContent = "انتهت الجلسة. سجّل الدخول للمتابعة.";
        }

        let remembered = "";
        try {
            remembered = localStorage.getItem(REMEMBER_KEY) ?? "";
        } catch {
            // Nothing remembered.
        }
        $("loginUsername").value = remembered;
        $("rememberMe").checked = remembered !== "";

        bindEvents();
        $(remembered ? "loginPassword" : "loginUsername").focus();

        // Already signed in: straight to work.
        madarApi("auth.php?action=me", { quiet: true }).then(goInside, () => {});
    }

    init();

})();
