(function () {
  try {
    var saved = localStorage.getItem("fr_theme");
    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
    }
  } catch (e) { /* tema padrão: escuro */ }
})();
