"use strict";

// Changing one's own password. Forced after signing in with a temporary
// one (must_change_password): no other page or API opens before it. The server
// then signs the user out, so the new password is tried at once.

(() => {

    const $ = id => document.getElementById(id);

    function showError(message, field) {
        $("passwordError").textContent = message;
        $("passwordError").hidden = false;
        document.querySelectorAll(".login-form .input").forEach(input => input.removeAttribute("aria-invalid"));
        if (field) {
            $(field).setAttribute("aria-invalid", "true");
            $(field).focus();
        }
    }

    const goHome = user => location.replace(madarHomeOf(user) ?? "index.html");

    async function submit(event) {
        event.preventDefault();
        $("passwordError").hidden = true;

        const current = $("currentPassword").value;
        const next = $("newPassword").value;

        if (!current) return showError("اكتب كلمة المرور الحالية.", "currentPassword");
        if ([...next].length < 8) return showError("كلمة المرور الجديدة 8 أحرف على الأقل.", "newPassword");
        if (next === current) return showError("اختر كلمة مرور مختلفة عن الحالية.", "newPassword");
        if (next !== $("confirmPassword").value) return showError("كلمتا المرور غير متطابقتين.", "confirmPassword");

        const button = $("passwordSubmit");
        button.disabled = true;

        try {
            const user = await madarApi("auth.php?action=change_password", {
                body: { current_password: current, new_password: next },
                quiet: true
            });
            if (user.signed_out) {
                madarSetUser(null);
                madarKeepLoginName(user.username);
                madarGoToLogin({ passwordChanged: "1" });
                return;
            }
            madarSetUser(user);
            goHome(user);
        } catch (error) {
            showError(error.message);
        } finally {
            button.disabled = false;
        }
    }

    // The page guard has loaded the user: temporary password, or by choice.
    document.addEventListener("madar:user", ({ detail: user }) => {
        $("passwordUsername").value = user.username;
        if (user.must_change_password) return;
        $("passwordLead").textContent = "بعد الحفظ تنتهي جلساتك على الأجهزة الأخرى.";
        $("passwordBack").hidden = false;
        $("passwordBack").addEventListener("click", () => goHome(user));
    });

    $("passwordForm").addEventListener("submit", submit);
    $("passwordSignOut").addEventListener("click", async () => {
        if (!await madarSignOut()) showError("تعذّر تسجيل الخروج. حاول مرة أخرى.");
    });
    document.querySelectorAll(".login-form .input").forEach(input => {
        input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
    });

})();
