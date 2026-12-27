// Runs before the first paint, so the page never flashes the wrong colours.
(() => {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = () => {
    const choice = localStorage.getItem('sahispend.theme') || 'auto';
    const on = choice === 'dark' || (choice === 'auto' && dark.matches);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = on ? '#11131d' : '#f4f5f9';
  };
  window.applyTheme();
  dark.addEventListener('change', window.applyTheme);
})();
