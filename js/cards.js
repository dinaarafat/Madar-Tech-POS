"use strict";

// Subscriptions as the pages show them: their states, the member card
// (.member-card in style.css), and the dialog that prints the cards and the
// receipt. Shared by the subscriptions and the customers screens.
// A subscription here is what api/lib/subscriptions.php sends, with its cards.
// Depends on api.js, auth.js, catalog.js (dates) and script.js.

const MADAR_SUBSCRIPTION_STATUS = {
    active: { label: "فعّال", tone: "success" },
    soon: { label: "ينتهي قريباً", tone: "warning" },
    expired: { label: "منتهٍ", tone: "danger" },
    voided: { label: "لاغٍ", tone: "danger" },
    none: { label: "بدون اشتراك", tone: "" }
};

// "اشتراك شهري" -> "شهري", for places that already say it is a subscription.
const madarPlanShort = name => name.replace(/^اشتراك\s+/, "");

// Days left including today, and the words for it.
function madarSubscriptionLeft({ starts, ends, status, days }) {
    const today = madarIsoDaysAgo(0);
    const left = madarDaysBetween(today, ends);

    if (status === "voided") return { days: 0, share: 0, text: "لاغٍ، أُلغيت فاتورته" };
    if (left < 0) {
        const text = left === -1 ? "انتهى أمس" : left === -2 ? "انتهى منذ يومين" : `انتهى منذ ${madarDaysWord(-left)}`;
        return { days: 0, share: 0, text };
    }
    if (starts > today) return { days, share: 1, text: `يبدأ ${madarDisplayDate(starts)}` };
    return {
        days: left + 1,
        share: Math.min(1, (left + 1) / days),
        text: left === 0 ? "ينتهي اليوم" : `متبقٍ ${madarDaysWord(left + 1)}`
    };
}

function madarMemberCard(card, subscription) {
    const left = madarSubscriptionLeft(subscription);
    const holder = card.holder || subscription.customer;
    const isOver = subscription.status === "expired" || subscription.status === "voided";
    const tone = isOver ? "expired" : subscription.status;

    return `
        <article class="member-card is-${tone}" aria-label="بطاقة ${escapeHtml(holder)}">
            <span class="member-orbit" aria-hidden="true"></span>
            <div class="member-card-top">
                <div>
                    <span class="member-eyebrow" dir="ltr">MADAR TECH · MEMBER</span>
                    <strong class="member-plan">${escapeHtml(subscription.plan)}</strong>
                </div>
                <span class="member-logo" aria-hidden="true"></span>
            </div>
            <div class="member-number" dir="ltr">${escapeHtml(card.number.replaceAll("-", " · "))}</div>
            <div class="member-creds">
                <div class="member-cred">
                    <span class="member-cred-label">اسم المستخدم</span>
                    <span class="member-cred-value" dir="ltr">${escapeHtml(card.username)}</span>
                </div>
                <div class="member-cred is-secret">
                    <span class="member-cred-label">كلمة المرور</span>
                    <span class="member-cred-value" dir="ltr">${escapeHtml(card.password)}</span>
                </div>
            </div>
            <div class="member-foot">
                <div class="member-meta">
                    <strong>${escapeHtml(holder)}</strong>
                    <span>صالحة حتى ${madarDisplayDate(subscription.ends)}</span>
                </div>
                <div class="member-bar" aria-hidden="true"><span style="width: ${isOver ? 100 : Math.max(4, Math.round(left.share * 100))}%"></span></div>
                <span class="member-left">${escapeHtml(left.text)}</span>
            </div>
        </article>`;
}

// The dialog with the cards of one subscription. open(subscription, {invoice}):
// with an invoice (just after a sale) its receipt can be printed too.
// onPrinted(subscription): the print counts changed.
function madarCardDialog({ onPrinted = () => {} } = {}) {
    document.body.insertAdjacentHTML("beforeend", `
        <div class="modal-overlay" id="cardModal" data-dialog aria-hidden="true">
            <section class="modal" role="dialog" aria-modal="true" aria-labelledby="cardModalTitle">

                <button type="button" class="icon-btn modal-close" data-dialog-close aria-label="إغلاق">
                    <i data-lucide="x"></i>
                </button>

                <h2 id="cardModalTitle"></h2>
                <p class="modal-lead" id="cardModalLead"></p>

                <div class="member-print" id="cardPreview"></div>

                <div class="form-actions">
                    <button type="button" class="btn btn-primary" id="printCardBtn">
                        <i data-lucide="printer"></i>
                        <span id="printCardText"></span>
                    </button>
                    <button type="button" class="btn btn-secondary" id="printReceiptBtn">
                        <i data-lucide="receipt-text"></i>
                        طباعة الإيصال
                    </button>
                    <button type="button" class="btn btn-secondary" data-dialog-close>إغلاق</button>
                </div>
            </section>
        </div>
        <section class="receipt-print" id="receiptPrint" aria-hidden="true"></section>`);

    let subscription = null;
    let invoice = null;

    const printsText = card => {
        if (!card.prints) return "لم تُطبع بعد";
        const times = card.prints === 1 ? "مرة واحدة" : card.prints === 2 ? "مرتين" : `${card.prints} مرات`;
        return `طُبعت ${times}، آخرها ${madarInvoiceWhen({ createdAt: card.last_printed })}`;
    };

    // skipped: the ids of the cards left out of the print.
    function render(skipped = []) {
        const several = subscription.cards.length > 1;
        const canPrint = madarCan("cards.print") && subscription.status !== "voided";

        $("cardModalTitle").textContent = invoice ? `سُجّل الاشتراك، الفاتورة ${invoice.number}` : `بطاقات ${subscription.customer}`;
        $("cardModalLead").textContent = invoice
            ? "اطبع البطاقات وسلّمها للعميل، ثم اطبع الإيصال على طابعة الإيصالات."
            : `${subscription.plan}، من ${madarDisplayDate(subscription.starts)} حتى ${madarDisplayDate(subscription.ends)}.`;

        $("cardPreview").innerHTML = subscription.cards.map(card => {
            const isOut = skipped.includes(card.id);
            return `
            <div class="print-card${isOut ? " is-skipped" : ""}">
                ${madarMemberCard(card, subscription)}
                ${several && canPrint
                    ? `<label class="print-note"><input type="checkbox" data-print-card="${card.id}" ${isOut ? "" : "checked"}>
                        <span>اطبع هذه البطاقة، ${printsText(card)}</span></label>`
                    : `<p class="print-note">${printsText(card)}</p>`}
            </div>`;
        }).join("");

        $("printCardBtn").hidden = !canPrint;
        $("printReceiptBtn").hidden = !invoice;
        syncButton();
        window.lucide?.createIcons();
    }

    const skippedIds = () => [...document.querySelectorAll("[data-print-card]:not(:checked)")]
        .map(input => Number(input.dataset.printCard));

    function syncButton() {
        const count = subscription.cards.length - skippedIds().length;
        $("printCardBtn").disabled = count === 0;
        $("printCardText").textContent = count === 0 ? "اختر بطاقة" : count === 1 ? "طباعة البطاقة" : `طباعة ${count} بطاقات`;
    }

    // Counted on the server first: a card is never printed without a record.
    async function printCards() {
        const skipped = skippedIds();
        const cards = subscription.cards.map(card => card.id).filter(id => !skipped.includes(id));

        $("printCardBtn").disabled = true;
        try {
            subscription = await madarApi("subscriptions.php?action=print", { body: { id: subscription.id, cards } });
        } catch {
            syncButton();   // The toast shows why.
            return;
        }
        render(skipped);
        onPrinted(subscription);

        $("receiptPrint").innerHTML = "";   // Or the page would print the receipt instead.
        document.body.classList.add("is-printing-card");
        window.print();
    }

    $("cardPreview").addEventListener("change", event => {
        event.target.closest(".print-card").classList.toggle("is-skipped", !event.target.checked);
        syncButton();
    });
    $("printCardBtn").addEventListener("click", printCards);
    $("printReceiptBtn").addEventListener("click", () => {
        $("receiptPrint").innerHTML = madarReceipt(invoice);
        madarPrintReceipt(`فاتورة ${invoice.number}`);
    });
    window.addEventListener("afterprint", () => document.body.classList.remove("is-printing-card"));
    // The sign-ins do not stay in a closed dialog.
    $("cardModal").addEventListener("dialog:close", () => { $("cardPreview").innerHTML = ""; });

    return {
        open(next, options = {}) {
            subscription = next;
            invoice = options.invoice ?? null;
            render();
            openDialog("cardModal");
        }
    };
}
