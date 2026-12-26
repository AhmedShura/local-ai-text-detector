(() => {
  const root = document.documentElement;
  const storageKey = "color-scheme";
  let theme = "light";
  let toggle;

  try {
    const stored = localStorage.getItem(storageKey);
    if (stored === "light" || stored === "dark") theme = stored;
  } catch {
    // The switch still works when the browser blocks storage.
  }

  function updateTheme() {
    root.dataset.theme = theme;
    toggle?.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }

  updateTheme();

  document.addEventListener("DOMContentLoaded", () => {
    toggle = document.getElementById("theme-toggle");
    if (!toggle) return;

    updateTheme();
    toggle.hidden = false;
    toggle.addEventListener("click", () => {
      theme = theme === "dark" ? "light" : "dark";
      updateTheme();
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // Keep the selected theme for this page.
      }
    });
  });
})();
