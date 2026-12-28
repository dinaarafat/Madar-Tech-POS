"use strict";

// The pieces of a sale, shared by the cashier (pos.js) and the subscriptions
// screen (subscriptions.js); the purchases screen uses the sending: choosing the customer, the payment methods, the
// discount, and sending the sale so that a retry never sells twice.
// Depends on api.js, auth.js and script.js ($, showToast, escapeHtml,
// openDialog, closeDialog).

// Money is added up in agorot (whole numbers), so 0.1 + 0.2 is 0.3.
const madarAgorot = shekels => Math.round(shekels * 100);

// crypto.randomUUID needs https; an employee may open the server by its address.
function madarNewKey() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("")
        .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

// What is wrong with a typed discount, or "". subtotal in shekels.
function madarDiscountProblem(amountInput, reasonInput, subtotal) {
    const typed = Number(amountInput.value);
    const isWhole = Math.abs(typed * 100 - Math.round(typed * 100)) <= 1e-6;

    if (!amountInput.validity.valid || typed < 0 || !isWhole) return "الخصم رقم من صفر فأكثر.";
    if (madarAgorot(typed) > madarAgorot(subtotal)) return "الخصم أكبر من مجموع الفاتورة.";
    if (typed > 0 && !reasonInput.value.trim()) return "اكتب سبب الخصم.";
    return "";
}

// =========================
// Payment methods: [{code, name, account, holder, logo}] from the server
// =========================

const madarPayOptions = (methods, { name, chosen = null, labelClass = "pay-tile", cardClass = "" }) => methods.map(method => `
    <label class="${labelClass}">
        <input type="radio" name="${name}" value="${escapeHtml(method.code)}" ${method.code === chosen ? "checked" : ""}>
        <span class="${cardClass}">${method.logo
            ? `<img src="${escapeHtml(madarAssetUrl(method.logo))}" alt="">`
            : '<b class="pay-cash" aria-hidden="true"><i data-lucide="banknote"></i></b>'}<strong>${escapeHtml(method.name)}</strong></span>
    </label>`).join("");

// The account the customer sends the money to; nothing for cash.
function madarShowPayAccount(element, method) {
    element.hidden = !method?.account;
    element.innerHTML = method?.account ? `
        <span>${method.code === "BANK_OF_PALESTINE" ? "رقم الحساب" : "رقم المحفظة"}</span>
        <strong dir="ltr">${escapeHtml(method.account)}</strong>
        ${method.holder ? `<span>باسم ${escapeHtml(method.holder)}</span>` : ""}` : "";
}

// =========================
// Customer: a search until one is chosen, then their card. Fills `root` and
// adds the "عميل جديد" dialog to the page. One picker in a page.
// =========================

function madarCustomerPicker(root, { onChange }) {
    const SEARCH_DELAY_MS = 220;

    root.innerHTML = `
        <div class="customer-picker" id="customerPicker">
            <div class="customer-search">
                <label class="search" for="customerSearch">
                    <i data-lucide="user-search"></i>
                    <span class="sr-only">بحث عن عميل</span>
                    <input type="search" id="customerSearch" placeholder="رقم جوال العميل أو اسمه"
                        autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false"
                        aria-autocomplete="list" aria-controls="customerResults">
                </label>
                <button class="customer-edit" id="newCustomerBtn" type="button" hidden>عميل جديد</button>
            </div>
            <ul class="customer-results" id="customerResults" role="listbox" aria-label="العملاء" hidden></ul>
            <p class="customer-empty" id="customerEmpty" role="status" hidden></p>
        </div>

        <div class="customer-card" id="customerCard" hidden>
            <span class="customer-avatar" id="customerInitial" aria-hidden="true"></span>
            <span class="customer-text">
                <strong id="customerDisplayName"></strong>
                <small id="customerDisplayPhone" dir="ltr"></small>
            </span>
            <button class="customer-edit" id="customerChangeBtn" type="button">تغيير</button>
        </div>`;

    document.body.insertAdjacentHTML("beforeend", `
        <div class="modal-overlay" id="newCustomerModal" data-dialog aria-hidden="true">
            <section class="modal" role="dialog" aria-modal="true" aria-labelledby="newCustomerTitle">

                <button type="button" class="icon-btn modal-close" data-dialog-close aria-label="إغلاق">
                    <i data-lucide="x"></i>
                </button>

                <h2 id="newCustomerTitle">عميل جديد</h2>
                <p class="modal-lead">يُختار للفاتورة فور حفظه.</p>

                <form id="newCustomerForm" novalidate>
                    <div class="form-grid">
                        <label class="field field-full" for="newCustomerName" id="newNameField">
                            <span>اسم العميل</span>
                            <input class="input" type="text" id="newCustomerName" maxlength="100" autocomplete="off"
                                aria-describedby="newCustomerError">
                        </label>

                        <label class="field field-full" for="newCustomerPhone" id="newPhoneField">
                            <span>رقم الجوال</span>
                            <input class="input" type="tel" id="newCustomerPhone" placeholder="05XXXXXXXX" dir="ltr"
                                inputmode="tel" maxlength="30" autocomplete="off" aria-describedby="newCustomerError">
                        </label>
                    </div>

                    <p class="field-error" id="newCustomerError" role="alert" hidden></p>

                    <div class="form-actions">
                        <button type="submit" class="btn btn-primary" id="newCustomerSubmit">
                            <i data-lucide="check"></i>
                            حفظ واختيار
                        </button>
                        <button type="button" class="btn btn-secondary" id="pickExisting" hidden>اختيار العميل المسجل</button>
                        <button type="button" class="btn btn-secondary" data-dialog-close>إلغاء</button>
                    </div>
                </form>
            </section>
        </div>`);

    let customer = null;    // {id, name, phone}
    let timer = 0;
    let turn = 0;
    let results = [];
    let active = -1;

    function set(next, { focus = false } = {}) {
        customer = next;
        closeResults();
        $("customerSearch").value = "";
        $("customerEmpty").hidden = true;

        $("customerPicker").hidden = Boolean(customer);
        $("customerCard").hidden = !customer;

        if (customer) {
            $("customerDisplayName").textContent = customer.name;
            $("customerDisplayPhone").textContent = customer.phone;
            $("customerInitial").textContent = customer.name.charAt(0);
            if (focus) $("customerChangeBtn").focus();
        } else if (focus) {
            $("customerSearch").focus();
        }
        onChange(customer);
    }

    function closeResults() {
        clearTimeout(timer);
        turn += 1;    // A reply on its way is no longer wanted.
        results = [];
        active = -1;
        renderResults();
    }

    function renderResults() {
        const input = $("customerSearch");
        const list = $("customerResults");

        list.hidden = !results.length;
        input.setAttribute("aria-expanded", String(results.length > 0));
        list.innerHTML = results.map((result, index) => `
            <li role="option" id="customerOption${index}" data-index="${index}" aria-selected="${index === active}">
                <strong>${escapeHtml(result.name)}</strong>
                <small dir="ltr">${escapeHtml(result.phone)}</small>
            </li>`).join("");

        if (active >= 0) {
            input.setAttribute("aria-activedescendant", `customerOption${active}`);
            $(`customerOption${active}`).scrollIntoView({ block: "nearest" });
        } else {
            input.removeAttribute("aria-activedescendant");
        }
    }

    async function search() {
        const text = $("customerSearch").value.trim();
        const empty = $("customerEmpty");
        const current = ++turn;

        if (!text) {
            empty.hidden = true;
            closeResults();
            return;
        }

        let found;
        try {
            found = await madarApi(`customers.php?action=search&q=${encodeURIComponent(text)}`, { quiet: true });
        } catch (error) {
            if (current !== turn) return;
            closeResults();
            empty.textContent = error.message;
            empty.hidden = false;
            return;
        }
        if (current !== turn) return;

        results = found;
        active = found.length ? 0 : -1;
        renderResults();

        empty.hidden = found.length > 0;
        empty.textContent = $("newCustomerBtn").hidden
            ? "لا يوجد عميل بهذا الاسم أو الرقم."
            : "لا يوجد عميل بهذا الاسم أو الرقم. أضفه من «عميل جديد».";
    }

    function onSearchKey(event) {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];

        if (step && results.length) {
            event.preventDefault();
            active = (active + step + results.length) % results.length;
            renderResults();
        } else if (event.key === "Enter") {
            // Never sends the form around the picker.
            event.preventDefault();
            if (results[active]) set(results[active], { focus: true });
        } else if (event.key === "Escape" && results.length) {
            // Closes the list, not the dialog around it.
            event.preventDefault();
            event.stopPropagation();
            closeResults();
        }
    }

    // ----- New customer: starts with what was typed in the search -----

    function openNew() {
        const typed = $("customerSearch").value.trim();
        const isPhone = /^[+\d٠-٩][\d٠-٩\s().-]*$/.test(typed);

        closeResults();
        $("newCustomerForm").reset();
        showNewError("");
        $("newCustomerName").value = isPhone ? "" : typed;
        $("newCustomerPhone").value = isPhone ? typed : "";
        openDialog("newCustomerModal");
    }

    function showNewError(message, code) {
        $("newCustomerError").textContent = message;
        $("newCustomerError").hidden = !message;
        $("newNameField").classList.toggle("is-invalid", code === "name");
        $("newPhoneField").classList.toggle("is-invalid", code === "phone" || code === "phone_taken");
        $("pickExisting").hidden = code !== "phone_taken";
    }

    async function submitNew(event) {
        event.preventDefault();
        const button = $("newCustomerSubmit");
        if (button.disabled) return;

        showNewError("");
        button.disabled = true;
        try {
            const created = await madarApi("customers.php?action=create", {
                body: { name: $("newCustomerName").value, phone: $("newCustomerPhone").value },
                quiet: true
            });
            closeDialog("newCustomerModal");
            set(created);
            showToast(`تمت إضافة ${created.name} واختياره للفاتورة.`);
        } catch (error) {
            showNewError(error.message, error.code);
            if (error.code) $(error.code === "name" ? "newCustomerName" : "newCustomerPhone").focus();
        } finally {
            button.disabled = false;
        }
    }

    // The phone is registered already: take its owner.
    async function pickExisting() {
        try {
            const phone = $("newCustomerPhone").value.trim();
            const [owner] = await madarApi(`customers.php?action=search&q=${encodeURIComponent(phone)}`, { quiet: true });
            if (!owner) return;
            closeDialog("newCustomerModal");
            set(owner);
        } catch (error) {
            showNewError(error.message);
        }
    }

    $("customerSearch").addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(search, SEARCH_DELAY_MS);
    });
    $("customerSearch").addEventListener("keydown", onSearchKey);
    // Before the input loses focus.
    $("customerResults").addEventListener("mousedown", event => event.preventDefault());
    $("customerResults").addEventListener("click", event => {
        const option = event.target.closest("[data-index]");
        if (option) set(results[Number(option.dataset.index)], { focus: true });
    });
    $("customerSearch").addEventListener("blur", closeResults);
    $("customerSearch").addEventListener("focus", () => {
        if ($("customerSearch").value.trim()) search();
    });
    $("customerChangeBtn").addEventListener("click", () => set(null, { focus: true }));

    $("newCustomerBtn").addEventListener("mousedown", event => event.preventDefault());
    $("newCustomerBtn").addEventListener("click", openNew);
    $("newCustomerForm").addEventListener("submit", submitNew);
    $("pickExisting").addEventListener("click", pickExisting);

    madarUserReady.then(() => { $("newCustomerBtn").hidden = !madarCan("customers.create"); });
    window.lucide?.createIcons();

    return {
        get customer() { return customer; },
        set,
        // A renewal stays with its customer.
        setFixed(isFixed) { $("customerChangeBtn").hidden = isFixed; }
    };
}

// =========================
// Sending a sale
//
// Each sale carries a key made here (body.key). The server records a key once,
// so sending the same sale again returns the invoice it already made. A sale
// whose reply was lost is "locked": it can only be sent again, or given back
// for editing once the server says that nothing was recorded. It is kept in
// the browser until then.
//
// api: "invoices.php", with the actions create and by_key.
// storageName: the key in localStorage, one for each user.
// toStore(sale): what may be kept in localStorage; a sale stored without some
//   of its data has isPartial: true, and is only looked up, never sent again.
// onState(): isSending or isLocked changed.
// onDone(result, {resumed}), onFailed(error, isLost), onUnlocked(sale).
// =========================

function madarSaleSender({ api, storageName, toStore = sale => sale, onState, onDone, onFailed, onUnlocked }) {
    const TIMEOUT_MS = 30 * 1000;

    let pending = null;     // {body, ...}
    let isSending = false;

    const isLocked = () => pending?.isLost === true;
    const storageKey = () => `${storageName}:${madarCurrentUser()?.id}`;

    function keep(sale) {
        pending = sale;
        try {
            if (sale) localStorage.setItem(storageKey(), JSON.stringify(toStore(sale)));
            else localStorage.removeItem(storageKey());
        } catch {
            // Kept in this page only.
        }
    }

    function read() {
        try {
            return JSON.parse(localStorage.getItem(storageKey()));
        } catch {
            return null;
        }
    }

    function setSending(value) {
        isSending = value;
        onState();
    }

    // What the waiting sale made, or null when the server has nothing.
    const find = () => madarApi(`${api}?action=by_key&key=${pending.body.key}`, { quiet: true, timeout: TIMEOUT_MS });

    function finish(result, options = {}) {
        keep(null);
        setSending(false);
        onDone(result, options);
    }

    async function post() {
        setSending(true);

        let result = null;
        let failure = null;
        let isLost = false;

        try {
            result = await madarApi(`${api}?action=create`, { body: pending.body, quiet: true, timeout: TIMEOUT_MS });
        } catch (error) {
            failure = error;
            // No reply: it may have been recorded, or may be still on its way.
            isLost = error.status === 0;
            // A sale that was lost before may have been recorded, whatever this reply says.
            if (error.status >= 500 || (pending.isLost && !isLost)) {
                try {
                    result = await find();
                } catch {
                    isLost = true;
                }
            }
        }

        if (result) {
            finish(result);
            return;
        }
        keep(isLost ? { ...pending, isLost: true } : null);
        setSending(false);
        onFailed(failure, isLost);
    }

    // Back to editing, only once the server says that nothing was recorded.
    async function unlock() {
        if (isSending || !isLocked()) return;
        setSending(true);
        try {
            const result = await find();
            if (result) {
                finish(result);
                return;
            }
            const sale = pending;
            keep(null);
            setSending(false);
            onUnlocked(sale);
        } catch (error) {
            setSending(false);
            showToast(error.message, "error");
        }
    }

    return {
        get pending() { return pending; },
        get isSending() { return isSending; },
        get isLocked() { return isLocked(); },

        send(sale) {
            if (isSending || isLocked()) return;
            keep(sale);
            post();
        },

        retry() {
            if (isSending || !isLocked()) return;
            if (pending.isPartial) unlock();
            else post();
        },

        unlock,

        // The page was closed or reloaded before the reply of a sale.
        // restore(sale) puts it back on the page before the server is asked.
        async resume(restore) {
            const sale = read();
            if (!sale?.body?.key) return;

            pending = { ...sale, isLost: true };
            restore(pending);

            setSending(true);
            const result = await find().catch(() => undefined);
            if (result) {
                finish(result, { resumed: true });
                return;
            }
            setSending(false);
            // Nothing was recorded, and it cannot be sent again as it is.
            if (result === null && sale.isPartial) {
                keep(null);
                onState();
                onUnlocked(sale);
            }
        }
    };
}
