"use strict";

let grandTotal = 0;

// Last day covered by a daily, weekly or monthly subscription.
function endDate(start, kind) {
    const [y, m, d] = start.split("-").map(Number);
    let last = d;
    let month = m - 1;

    if (kind === "أسبوعي") last = d + 6;
    if (kind === "شهري") {
        month = m;
        const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        last = d > days ? days : d - 1;
    }

    return new Date(Date.UTC(y, month, last)).toISOString().slice(0, 10);
}

document.querySelectorAll("form[data-mode]").forEach(form => {
    form.addEventListener("submit", event => {
        event.preventDefault();

        const fields = [...form.querySelectorAll("input, select")];
        const values = fields.map(field =>
            field.type === "password" ? "••••••" : field.value);
        const { mode } = form.dataset;

        if (mode) {
            // Quantity and price are the two number fields.
            const [quantity, price] = fields
                .filter(field => field.type === "number")
                .map(field => Number(field.value));
            const total = quantity * price;

            values.push(formatCurrency(total));
            if (mode === "sub") values.push(endDate(values[5], values[1]));

            if ($("grandTotal")) {
                grandTotal += total;
                $("grandTotal").textContent = formatCurrency(grandTotal);
            }
        }

        // A form inside a dialog names its table: data-target="#tbodyId".
        // Otherwise the table sits next to the form, as before.
        const tbody = form.dataset.target
            ? document.querySelector(form.dataset.target)
            : form.parentElement.querySelector("tbody");
        tbody.querySelector(".empty")?.remove();

        const row = tbody.insertRow();
        values.forEach(value => { row.insertCell().textContent = value; });

        form.reset();

        const dialog = form.closest(".modal-overlay[data-dialog]");
        if (dialog) closeDialog(dialog);

        showToast(form.dataset.success || "تمت الإضافة");
        form.dispatchEvent(new CustomEvent("row:added", { bubbles: true, detail: { row, values } }));
    });
});

$("confirmPay")?.addEventListener("click", () => {
    if (grandTotal === 0) {
        showToast("أضف بنداً إلى الفاتورة أولاً");
        return;
    }
    window.print();
});
