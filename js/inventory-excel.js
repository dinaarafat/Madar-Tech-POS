"use strict";

// Excel on the inventory screen: the template, the export and the import.
// The file is read here with SheetJS; api/import.php checks every row, for the
// preview and again when confirming. Depends on inventory.js (madarInventory).

(() => {

const $ = id => document.getElementById(id);
const { escapeHTML, amount, money, KINDS } = madarInventory;

// ========================================
// SheetJS: loaded on first use only
// ========================================

const SHEETJS = {
    src: "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
    integrity: "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT"
};

let sheetJs = null;

function loadSheetJs() {
    sheetJs ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = SHEETJS.src;
        script.integrity = SHEETJS.integrity;
        script.crossOrigin = "anonymous";
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
            script.remove();
            sheetJs = null; // The next click tries again.
            reject(new Error("SheetJS was not loaded."));
        };
        document.head.append(script);
    });
    return sheetJs;
}

// The library, or null after telling the user why not.
async function excelLibrary() {
    try {
        return await loadSheetJs();
    } catch {
        showToast("تعذّر تحميل مكتبة Excel. تأكد من الاتصال بالإنترنت ثم أعد المحاولة.", "error");
        return null;
    }
}

// ========================================
// Columns: the same in the template, the export and the import
// ========================================

const COLUMNS = [
    { key: "sku", title: "SKU", width: 20 },
    { key: "name", title: "الاسم", width: 28, also: ["اسم المنتج"] },
    { key: "category", title: "التصنيف", width: 24 },
    { key: "kind", title: "النوع", width: 16 },
    { key: "price", title: "السعر", width: 10, also: ["سعر البيع"] },
    { key: "minimum", title: "الحد الأدنى", width: 12 },
    { key: "quantity", title: "الكمية", width: 10 }
];

const titleKey = text => String(text).replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/\s+/g, " ").trim().toLowerCase();

const COLUMN_OF_TITLE = Object.fromEntries(COLUMNS.flatMap(({ key, title, also = [] }) =>
    [title, ...also].map(text => [titleKey(text), key])));

function sheetOf(XLSX, rows, widths) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = widths.map(wch => ({ wch }));
    return sheet;
}

function saveWorkbook(XLSX, sheets, fileName) {
    const book = XLSX.utils.book_new();
    sheets.forEach(([name, sheet]) => XLSX.utils.book_append_sheet(book, sheet, name));
    book.Workbook = { Views: [{ RTL: true }] };
    XLSX.writeFile(book, fileName);
}

const columnTitles = COLUMNS.map(({ title }) => title);
const columnWidths = COLUMNS.map(({ width }) => width);

// ========================================
// Template
// ========================================

async function downloadTemplate() {
    const XLSX = await excelLibrary();
    if (!XLSX) return;

    const names = madarInventory.categories().map(({ name }) => name);
    const help = [
        ["العمود", "الشرح"],
        ["SKU", "رمز المنتج، إجباري ولا يتكرر. أحرف إنجليزية وأرقام و . _ - دون مسافات. إن كان موجوداً يُحدَّث منتجه، وإلا يُضاف منتج جديد. إن كان يبدأ بصفر فاجعل تنسيق العمود \"نص\" قبل الكتابة."],
        ["الاسم", "إجباري للمنتج الجديد."],
        ["التصنيف", "إجباري للمنتج الجديد، بالاسم نفسه الموجود في النظام (القائمة أدناه)."],
        ["النوع", `${Object.values(KINDS).join("، أو ")}. إن تركته فارغاً لمنتج جديد يقترح النظام نوعاً ويعرضه في المعاينة.`],
        ["السعر", "إجباري للجاهز والمشروب. يُترك فارغاً لمادة المشروبات."],
        ["الحد الأدنى", "حد التنبيه. الفارغ لمنتج جديد يعني 10."],
        ["الكمية", "الكمية الموجودة فعلاً، وتُسجَّل كجرد وتسوية. الصفر يعني نافد. تُترك فارغة للمشروب."],
        [],
        ["خلية فارغة لمنتج موجود", "تعني: لا تغيّر هذه القيمة."],
        [],
        ["التصنيفات الموجودة", names[0] ?? ""],
        ...names.slice(1).map(name => ["", name]),
        [],
        ["مثال", ""],
        columnTitles,
        ["kitkat", "كيت كات", names[2] ?? names[0] ?? "", KINDS.ready, 3.5, 10, 24],
        ["supply-milk", "حليب", names.at(-1) ?? "", KINDS.supply, "", 2, 6.5]
    ];

    saveWorkbook(XLSX, [
        ["المنتجات", sheetOf(XLSX, [columnTitles], columnWidths)],
        ["تعليمات", sheetOf(XLSX, help, [24, 60, 24, 16, 10, 12, 10])]
    ], "قالب المنتجات.xlsx");
}

// ========================================
// Export: the active products, in the template's columns first, so the file
// can be edited and imported back.
// ========================================

function stockLabel(product) {
    if (product.kind === "drink") return "بلا مخزون";
    return { out: "نافد", low: "قارب على النفاد", available: "متوفر" }[madarStockState(product)];
}

async function exportProducts() {
    const XLSX = await excelLibrary();
    if (!XLSX) return;

    const products = madarInventory.products().filter(product => product.active);
    if (!products.length) {
        showToast("لا توجد منتجات لتصديرها.", "info");
        return;
    }

    const rows = products.map(product => {
        const stocked = product.kind !== "drink";
        return [
            product.sku, product.name, product.category, KINDS[product.kind],
            product.price ?? "",
            stocked ? product.minimum : "",
            stocked ? product.quantity : "",
            product.unit, stockLabel(product)
        ];
    });

    saveWorkbook(XLSX, [
        ["المخزون", sheetOf(XLSX, [[...columnTitles, "الوحدة", "الحالة"], ...rows], [...columnWidths, 10, 16])]
    ], `مخزون مدار ${madarIsoDaysAgo(0)}.xlsx`);
    showToast(`تم تصدير ${products.length} منتجاً.`);
}

// ========================================
// Reading the file
// ========================================

const FILE_MAX_BYTES = 5 * 1024 * 1024;
const HEADER_WITHIN_ROWS = 10;

// The cell as text: 3.5 -> "3.5"; a formula error stays visible as "#N/A".
function cellText(cell) {
    if (!cell || cell.v === undefined || cell.v === null) return cell?.t === "e" ? String(cell.w ?? "#خطأ") : "";
    if (cell.t === "e") return String(cell.w ?? "#خطأ");
    // Formulas leave tails like 0.30000000000000004.
    if (cell.t === "n") return String(Number(cell.v.toPrecision(15)));
    return String(cell.v).trim();
}

// The rows under the header as the server expects them, with their numbers in the file.
function readRows(XLSX, data) {
    const book = XLSX.read(data);
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet?.["!ref"]) throw new Error("الملف فارغ.");

    const { s: start, e: end } = XLSX.utils.decode_range(sheet["!ref"]);
    const textAt = (r, c) => cellText(sheet[XLSX.utils.encode_cell({ r, c })]);

    let header = null;
    for (let r = start.r; r <= Math.min(end.r, start.r + HEADER_WITHIN_ROWS) && !header; r++) {
        const columns = new Map();
        for (let c = start.c; c <= end.c; c++) {
            const key = COLUMN_OF_TITLE[titleKey(textAt(r, c))];
            if (key && !columns.has(key)) columns.set(key, c);
        }
        if (columns.has("sku")) header = { row: r, columns };
    }
    if (!header) throw new Error("لم أجد عمود SKU في الورقة الأولى. استخدم القالب.");

    const rows = [];
    for (let r = header.row + 1; r <= end.r; r++) {
        const row = Object.fromEntries([...header.columns].map(([key, c]) => [key, textAt(r, c)]));
        if (Object.values(row).some(Boolean)) rows.push({ row: r + 1, ...row });
    }
    if (!rows.length) throw new Error("لا توجد منتجات تحت صف العناوين.");
    return rows;
}

// ========================================
// Import dialog: choose a file, preview, confirm
// ========================================

const ACTIONS = {
    create: { label: "جديد", tone: "success" },
    update: { label: "سيُحدَّث", tone: "info" },
    error: { label: "خطأ", tone: "danger" },
    same: { label: "بلا تغيير", tone: "" }
};

let current = null;     // { file, rows, preview }
let shownAction = "";   // The chosen filter; "" shows all.

function showStep(preview) {
    $("importChoose").hidden = preview;
    $("importPreview").hidden = !preview;
    $("importModal").querySelector(".modal").classList.toggle("modal-xl", preview);
}

function setImportError(message) {
    $("importError").textContent = message;
    $("importError").hidden = !message;
}

function resetImport() {
    current = null;
    shownAction = "";
    $("importFile").value = "";
    setImportError("");
    showStep(false);
}

async function chooseFile(file) {
    if (!file) return;
    setImportError("");

    if (!/\.(xlsx|xls)$/i.test(file.name)) {
        setImportError("اختر ملف Excel بامتداد xlsx أو xls.");
        return;
    }
    if (file.size > FILE_MAX_BYTES) {
        setImportError("الملف أكبر من 5 ميغابايت.");
        return;
    }

    const XLSX = await excelLibrary();
    if (!XLSX) return;

    let rows;
    try {
        rows = readRows(XLSX, await file.arrayBuffer());
    } catch (error) {
        // Our own messages are in Arabic; the library's are not for the user.
        setImportError(/[\u0600-\u06FF]/.test(error.message) ? error.message : "تعذّرت قراءة الملف. تأكد أنه ملف Excel سليم وغير محمي بكلمة مرور.");
        return;
    } finally {
        $("importFile").value = "";
    }

    try {
        await loadPreview(file.name, rows);
    } catch (error) {
        setImportError(error.message);
    }
}

async function loadPreview(file, rows) {
    const preview = await madarApi("import.php?action=preview", { body: { rows }, quiet: true });
    current = { file, rows, preview };
    shownAction = preview.counts.error ? "error" : "";
    renderPreview();
    showStep(true);
}

function changeText({ field, from, to }) {
    const text = value => value === null || value === "" ? "فارغ" : typeof value === "number" ? amount(value) : value;
    return `<span class="import-change"><b>${escapeHTML(field)}:</b> من ${escapeHTML(text(from))} إلى ${escapeHTML(text(to))}</span>`;
}

function detailsOf(row) {
    if (row.action === "error") {
        return row.errors.map(error => `<span class="import-change is-error">${escapeHTML(error)}</span>`).join("");
    }
    if (row.action === "same") return '<span class="cell-muted">القيم مطابقة</span>';
    if (row.action === "update") return row.changes.map(changeText).join("");

    const facts = [
        escapeHTML(row.category),
        row.price === null ? "" : money(row.price),
        row.kind === "drink" ? "بلا مخزون" : `الكمية ${amount(row.quantity.to)}، الحد الأدنى ${amount(row.minimum)}`
    ];
    return `<span class="import-change">${facts.filter(Boolean).join("، ")}</span>`;
}

function kindCell(row) {
    if (!row.kind) return "—";
    return `${KINDS[row.kind]}${row.kind_suggested && row.action === "create"
        ? ' <span class="suggested" title="عمود النوع فارغ، وهذا اقتراح النظام">مقترح</span>' : ""}`;
}

function renderPreview() {
    const { file, preview: { rows, counts } } = current;
    const changing = counts.create + counts.update;
    const suggested = rows.filter(row => row.kind_suggested && row.action === "create").length;

    $("importFileName").innerHTML = `<bdi>${escapeHTML(file)}</bdi>، ${rows.length} صف`;

    $("importFilters").innerHTML = [["", "الكل", rows.length],
        ...Object.entries(ACTIONS).map(([key, { label }]) => [key, label, counts[key]])]
        .filter(([key, , count]) => key === "" || count)
        .map(([key, label, count]) => `
            <button type="button" class="chip${key === shownAction ? " active" : ""}" data-import-filter="${key}"
                aria-pressed="${key === shownAction}">${label} <span class="chip-count">${count}</span></button>`)
        .join("");

    $("importRows").innerHTML = rows
        .filter(row => !shownAction || row.action === shownAction)
        .map(row => `
            <tr>
                <td class="cell-num">${row.row}</td>
                <td class="cell-strong">${escapeHTML(row.name || "—")}<br><small class="cell-muted"><bdi>${escapeHTML(row.sku || "—")}</bdi></small></td>
                <td>${statusBadge(ACTIONS[row.action].tone, ACTIONS[row.action].label)}</td>
                <td>${kindCell(row)}</td>
                <td>${detailsOf(row)}</td>
            </tr>`)
        .join("");

    $("importNote").textContent = counts.error
        ? "صحّح الصفوف الخاطئة في الملف ثم أعد رفعه. لا يُستورد شيء ما دام فيه خطأ."
        : !changing ? "كل القيم مطابقة لما في النظام، فلا شيء للاستيراد."
        : suggested ? "راجع الأنواع التي عليها \"مقترح\". إن كان أحدها خاطئاً فاكتب النوع في الملف وأعد رفعه."
        : "تُسجَّل الكميات كحركة جرد وتسوية باسمك.";
    $("importNote").classList.toggle("is-error", counts.error > 0);

    $("confirmImportBtn").disabled = counts.error > 0 || !changing;
    $("confirmImportLabel").textContent = changing ? `تأكيد الاستيراد (${changing})` : "تأكيد الاستيراد";
}

function confirmImport() {
    const { file, rows, preview: { token } } = current;

    // Not whileSaving(): after an outdated preview the button follows the new one.
    const button = $("confirmImportBtn");
    if (button.disabled) return;
    button.disabled = true;

    madarApi("import.php?action=confirm", { body: { file, rows, token } })
        .then(async counts => {
            closeDialog("importModal");
            showToast(`تم الاستيراد: ${counts.create} جديد و${counts.update} محدَّث.`);
            await madarInventory.refresh();
        })
        .catch(async error => {
            if (!(error instanceof MadarApiError)) throw error;
            button.disabled = false;
            if (error.code === "preview_outdated" && current) await loadPreview(file, rows).catch(() => {});
        });
}

// ========================================
// Events
// ========================================

$("exportBtn").addEventListener("click", event => madarInventory.whileSaving(event.currentTarget, exportProducts));
document.querySelectorAll("[data-excel-template]").forEach(button =>
    button.addEventListener("click", downloadTemplate));

$("importBtn").addEventListener("click", () => {
    resetImport();
    openDialog("importModal");
});
$("importModal").addEventListener("dialog:close", resetImport);

$("importFile").addEventListener("change", event => chooseFile(event.target.files[0]));
$("importAgainBtn").addEventListener("click", resetImport);
$("confirmImportBtn").addEventListener("click", confirmImport);

$("importFilters").addEventListener("click", event => {
    const chip = event.target.closest("[data-import-filter]");
    if (!chip) return;
    shownAction = chip.dataset.importFilter;
    renderPreview();
});

const dropzone = $("importDropzone");
dropzone.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        $("importFile").click();
    }
});
dropzone.addEventListener("dragover", event => {
    event.preventDefault();
    $("importChoose").classList.add("is-dragover");
});
dropzone.addEventListener("dragleave", () => $("importChoose").classList.remove("is-dragover"));
dropzone.addEventListener("drop", event => {
    event.preventDefault();
    $("importChoose").classList.remove("is-dragover");
    chooseFile(event.dataTransfer.files[0]);
});

})();
