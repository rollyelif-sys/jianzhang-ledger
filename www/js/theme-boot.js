(function () {
  try {
    var t = localStorage.getItem('mini_ledger_theme') || 'auto';
    var d = t === 'dark' || (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = d ? 'dark' : 'light';
  } catch (e) {}
})();
