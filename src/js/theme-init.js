(function () {
  try {
    var saved = localStorage.getItem("fr_theme");
    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
    }
  } catch (e) { /* tema padrão: escuro */ }
  // Captura o convite de instalação o mais cedo possível: o evento pode
  // disparar antes de o app.js (módulo no fim da página) registrar o
  // ouvinte dele. O app.js lê window.__frDeferredInstall ao subir.
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    window.__frDeferredInstall = e;
  });
  window.addEventListener("appinstalled", function () {
    window.__frDeferredInstall = null;
  });
})();
