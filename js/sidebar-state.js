"use strict";

(function restoreSidebarState() {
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
    } catch (error) {
        console.error("Unable to restore sidebar state from localStorage.", error);
    }
})();
