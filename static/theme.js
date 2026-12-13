/* Apply the saved color theme before the stylesheet paints. */
(() => {
  'use strict';
  let theme = '';
  try {
    theme = localStorage.getItem('hlfs:theme') || '';
  } catch {
    /* storage unavailable */
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  }
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#eff1f5' : '#1e1e2e');
})();
