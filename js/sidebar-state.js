"use strict";

// Runs in <head>, before first paint, so the saved layout and theme
// are applied without a flash.
(function restoreUiState() {
    const root = document.documentElement;

    try {
        root.classList.toggle(
            "sidebar-collapsed",
            localStorage.getItem("madarSidebarCollapsed") === "true"
        );

        root.classList.toggle(
            "mobile-menu-open",
            localStorage.getItem("madarSidebarMobileOpen") === "true"
        );

        // An explicit choice wins; otherwise follow the operating system.
        const savedTheme = localStorage.getItem("madarTheme");
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;

        root.dataset.theme = savedTheme ?? (prefersDark ? "dark" : "light");
    } catch (error) {
        root.dataset.theme = "light";
        console.error("Unable to restore UI state from localStorage.", error);
    }
})();
