"use strict";

// Excel files with SheetJS, loaded on first use only. For the inventory and the
// reports. Depends on script.js (showToast).

const MADAR_SHEETJS = {
    src: "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
    integrity: "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT"
};

let madarSheetJs = null;

function loadMadarSheetJs() {
    madarSheetJs ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = MADAR_SHEETJS.src;
        script.integrity = MADAR_SHEETJS.integrity;
        script.crossOrigin = "anonymous";
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
            script.remove();
            madarSheetJs = null; // The next click tries again.
            reject(new Error("SheetJS was not loaded."));
        };
        document.head.append(script);
    });
    return madarSheetJs;
}

// The library, or null after telling the user why not.
async function madarExcelLibrary() {
    try {
        return await loadMadarSheetJs();
    } catch {
        showToast("تعذّر تحميل مكتبة Excel. تأكد من الاتصال بالإنترنت ثم أعد المحاولة.", "error");
        return null;
    }
}

function madarExcelSheet(XLSX, rows, widths) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = widths.map(wch => ({ wch }));
    return sheet;
}

function madarSaveWorkbook(XLSX, sheets, fileName) {
    const book = XLSX.utils.book_new();
    sheets.forEach(([name, sheet]) => XLSX.utils.book_append_sheet(book, sheet, name));
    book.Workbook = { Views: [{ RTL: true }] };
    XLSX.writeFile(book, fileName);
}
