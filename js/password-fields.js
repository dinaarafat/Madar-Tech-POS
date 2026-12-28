"use strict";

// Every .password-field on the page: an eye button that shows what was typed,
// and a warning under the field for Arabic letters or Caps Lock. What is
// typed is hidden, so a wrong keyboard would otherwise go unnoticed.

(() => {

    const icon = paths => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    // The state now: open while the password is hidden, crossed out while it shows.
    const EYE = icon('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>');
    const EYE_OFF = icon('<path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.3 17.3 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>');

    // Letters, digits and marks, with the joined forms.
    const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFC]/;

    const refreshers = [];
    let capsLock = false;

    function setUp(field) {
        const input = field.querySelector("input");
        const name = input.labels[0]?.textContent.trim() || "كلمة المرور";

        const button = document.createElement("button");
        button.type = "button";
        button.className = "icon-btn";
        button.setAttribute("aria-controls", input.id);

        const show = visible => {
            input.type = visible ? "text" : "password";
            button.innerHTML = visible ? EYE_OFF : EYE;
            button.setAttribute("aria-label", `${visible ? "إخفاء" : "إظهار"} ${name}`);
        };
        show(false);
        button.addEventListener("click", () => show(input.type === "password"));

        const warning = document.createElement("small");
        warning.className = "password-warning";
        warning.id = `${input.id}Warning`;
        warning.setAttribute("role", "status");
        input.setAttribute("aria-describedby",
            [input.getAttribute("aria-describedby"), warning.id].filter(Boolean).join(" "));
        // A shown password is not text to correct.
        input.spellcheck = false;
        input.setAttribute("autocapitalize", "none");

        const refresh = () => {
            const text = [
                ARABIC.test(input.value) && "تكتب بأحرف عربية. تأكد من لغة لوحة المفاتيح.",
                capsLock && document.activeElement === input && "مفتاح Caps Lock مفعّل."
            ].filter(Boolean).join(" ");
            if (warning.textContent !== text) warning.textContent = text;
        };
        for (const type of ["input", "focus", "blur"]) input.addEventListener(type, refresh);
        refreshers.push(refresh);

        field.append(button);
        field.after(warning);
    }

    document.querySelectorAll(".password-field").forEach(setUp);

    // The browser tells the Caps Lock state only with a key or a click.
    for (const type of ["keydown", "keyup", "pointerdown"]) {
        document.addEventListener(type, event => {
            // Filling in a saved password sends a key event without a key.
            if (!event.getModifierState) return;
            capsLock = event.getModifierState("CapsLock");
            refreshers.forEach(refresh => refresh());
        });
    }

})();
