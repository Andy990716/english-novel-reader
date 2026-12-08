(() => {
  'use strict';

  const storageKey = 'novel-reader-appearance-v1';
  const themes = ['light', 'sepia', 'moss', 'dusk', 'dark'];
  const backgrounds = ['glow', 'paper', 'plain'];
  const root = document.documentElement;

  function normalize({ theme, background } = {}) {
    return {
      theme: themes.includes(theme) ? theme : 'light',
      background: backgrounds.includes(background) ? background : 'glow'
    };
  }

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return saved && typeof saved === 'object' ? normalize(saved) : null;
    } catch (_) {
      return null;
    }
  }

  function apply(settings) {
    const { theme, background } = normalize(settings);
    root.dataset.theme = theme;
    root.dataset.background = background;
    const dark = theme === 'dark' || theme === 'dusk';
    root.style.colorScheme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
  }

  function save(settings) {
    try { localStorage.setItem(storageKey, JSON.stringify(normalize(settings))); } catch (_) {}
  }

  window.NovelAppearance = { normalize, read, apply, save };
  apply(read() || {});
})();
