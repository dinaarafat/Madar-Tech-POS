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

        const tbody = form.parentElement.querySelector("tbody");
        tbody.querySelector(".empty")?.remove();

        const row = tbody.insertRow();
        values.forEach(value => { row.insertCell().textContent = value; });

        form.reset();
        showToast("تمت الإضافة");
    });
});

$("confirmPay")?.addEventListener("click", () => {
    if (grandTotal === 0) {
        showToast("أضف بنداً إلى الفاتورة أولاً");
        return;
    }
    window.print();
});
