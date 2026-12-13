(function () {
  'use strict';
  const book = document.documentElement.dataset.book;
  const appearance = window.NovelAppearance;
  const studyURL = new URL('dictionary/study.json', document.currentScript.src);
  const key = book ? 'novel-reader-progress-v2-' + book : 'novel-reader-progress-v2';
  const data = new Map(), loads = new Map();
  let studyBank;
  let list = [], current = null, loaded = false, navigation = 0, gesture = 0;
  let saveTimer = 0, noticeTimer = 0, paragraphs = [];
  let lastSaved, narrationScrollTop, listeningEntry = false;
  const state = { theme: 'light', background: 'glow', size: 18, vocab: true, chapter: 1, positions: {}, anchors: {}, percentages: {}, font: 'serif', lineHeight: '1.9', art: true };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    if (saved && typeof saved === 'object') Object.assign(state, saved);
  } catch (_) {}
  for (const field of ['positions', 'anchors', 'percentages']) {
    if (!state[field] || typeof state[field] !== 'object' || Array.isArray(state[field])) state[field] = {};
  }
  state.size = Math.max(15, Math.min(28, Number(state.size) || 18));
  Object.assign(state, appearance.read() || appearance.normalize(state));
  if (!['1.7', '1.9', '2.2'].includes(String(state.lineHeight))) state.lineHeight = '1.9';
  if (!['serif', 'sans'].includes(state.font)) state.font = 'serif';
  const $ = id => document.getElementById(id);
  const themeOptions = document.querySelectorAll('[data-theme-choice]');
  function make(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function save() {
    try {
      const snapshot = JSON.stringify(state);
      if (snapshot === lastSaved) return;
      localStorage.setItem(key, snapshot);
      lastSaved = snapshot;
    } catch (_) {}
  }
  function notice(text) {
    $('readerNotice').textContent = text;
    $('readerNotice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('readerNotice').hidden = true; }, 2800);
  }
  function applySettings() {
    appearance.apply(state);
    document.documentElement.dataset.font = state.font;
    document.documentElement.style.setProperty('--size', state.size + 'px');
    document.documentElement.style.setProperty('--leading', state.lineHeight);
    $('reader').classList.toggle('vocab-hidden', !state.vocab);
    $('reader').classList.toggle('art-hidden', !state.art);
    $('vocabToggle').setAttribute('aria-pressed', String(state.vocab));
    $('vocabSymbol').textContent = state.vocab ? 'ON' : 'OFF';
    $('fontSizeLabel').textContent = state.size + ' px';
    $('fontMinus').disabled = state.size <= 15;
    $('fontPlus').disabled = state.size >= 28;
    $('fontFamily').value = state.font;
    $('lineHeight').value = state.lineHeight;
    $('backgroundSelect').value = state.background;
    for (const option of themeOptions) {
      option.setAttribute('aria-pressed', String(option.dataset.themeChoice === state.theme));
    }
    $('artToggle').checked = state.art;
    const themeAction = state.theme === 'dark' || state.theme === 'dusk' ? '切換暖白模式' : '切換深色模式';
    $('themeBtn').textContent = themeAction;
  }
  function position() {
    if (!paragraphs.length) return null;
    const edge = innerWidth > 850 ? 100 : 20;
    let low = 0, high = paragraphs.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (paragraphs[mid].getBoundingClientRect().bottom <= edge) low = mid + 1;
      else high = mid;
    }
    const rect = paragraphs[low].getBoundingClientRect();
    return { paragraph: low, fraction: Math.max(0, Math.min(1, (edge - rect.top) / Math.max(rect.height, 1))) };
  }
  function progress() {
    if (!loaded || current === null || $('readingView').hidden || listeningEntry) return;
    if (narrationScrollTop === scrollY) return;
    narrationScrollTop = undefined;
    state.chapter = current;
    const box = $('reader').getBoundingClientRect();
    const start = box.top + scrollY;
    const distance = Math.max(box.height - innerHeight, 1);
    const pct = Math.max(0, Math.min(100, Math.round((scrollY - start) / distance * 100)));
    state.positions[current] = scrollY;
    state.anchors[current] = paragraphs.length && paragraphs[0].getBoundingClientRect().top <= (innerWidth > 850 ? 100 : 20) ? position() : null;
    state.percentages[current] = pct;
    $('progress').style.width = pct + '%';
    $('readingPercent').textContent = '本章 ' + pct + '%';
  }
  function scrollForNarration(top) {
    window.scrollTo({ top, behavior: 'instant' });
    narrationScrollTop = scrollY;
  }
  function showStudy(refs) {
    const panel = make('details', 'vocab-card study-panel');
    const summary = make('summary', 'study-summary', '本節學測重點');
    const body = make('div', 'study-list');
    summary.append(make('span', 'study-count', refs.length + ' 個考點'));
    panel.append(summary, body);
    let loadedNotes = false;
    panel.addEventListener('toggle', async () => {
      if (!panel.open || loadedNotes) return;
      body.textContent = '正在載入……';
      try {
        studyBank ??= fetch(studyURL, {cache: 'no-cache'}).then(response => {
          if (!response.ok) throw new Error('Study notes unavailable');
          return response.json();
        }).catch(error => {
          studyBank = null;
          throw error;
        });
        const entries = await studyBank;
        if (!panel.isConnected) return;
        body.replaceChildren();
        for (const ref of refs) {
          const [term, role, meaning, usage] = entries[ref];
          const row = make('div', 'study-entry');
          const label = make('h4', 'study-term', term);
          label.lang = 'en';
          row.append(label, make('span', 'study-role', role), make('p', 'study-meaning', meaning), make('p', 'study-usage', usage));
          body.append(row);
        }
        loadedNotes = true;
      } catch {
        body.textContent = '暫時無法載入學測重點，收合後再打開可重試。';
      }
    });
    return panel;
  }

  function paint(chapter) {
    const box = $('reader');
    const content = document.createDocumentFragment();
    const partLinks = document.createDocumentFragment();
    const intro = make('div', 'chapter-intro');
    intro.append(make('div', 'chapter-kicker', 'CHAPTER ' + String(chapter.id).padStart(2, '0')), make('h2', '', chapter.title));
    content.append(intro);
    const item = list.find(item => item.id === chapter.id);
    if (item.image) {
      const image = make('img', 'chapter-illustration');
      image.src = item.image;
      image.alt = 'Chapter ' + chapter.id + ' — ' + chapter.title + ' illustration';
      image.width = 1672; image.height = 941; image.decoding = 'async';
      content.append(image);
    }
    const nextParagraphs = [];
    chapter.parts.forEach((part, index) => {
      const section = make('section', 'part');
      section.id = 'part-' + index;
      section.append(make('h3', '', part.title));
      const jump = make('button', 'part-link', part.title);
      jump.onclick = () => {
        listeningEntry = false;
        section.scrollIntoView({ behavior: 'instant', block: 'start' });
        progress();
      };
      partLinks.append(jump);
      const body = make('div', 'paragraphs');
      part.paragraphs.forEach(text => {
        const row = make('div', 'paragraph-row');
        const p = make('p', /^[“"‘]/.test(text) ? 'dialogue' : '', text);
        const id = nextParagraphs.length;
        p.dataset.paragraph = id;
        nextParagraphs.push(p);
        const mark = make('button', 'paragraph-mark', '＋');
        mark.type = 'button';
        mark.dataset.paragraph = id;
        mark.setAttribute('aria-label', '第 ' + (id + 1) + ' 段書籤');
        row.append(p, mark); body.append(row);
      });
      section.append(body);
      if (part.study?.length) section.append(showStudy(part.study));
      if (part.vocab.length) {
        const card = make('div', 'vocab-card'), grid = make('div', 'vocab-grid');
        card.append(make('h4', '', 'KEY VOCABULARY · 重點單字'));
        part.vocab.forEach(text => {
          const match = text.match(/^(.+?)(?:\s+([\u3400-\u9fff].*))$/);
          const item = make('div', 'vocab-item');
          item.append(make('div', 'vocab-en', match ? match[1] : text), make('div', 'vocab-cn', match ? match[2] : ''));
          grid.append(item);
        });
        card.append(grid); section.append(card);
      }
      content.append(section);
    });
    box.replaceChildren(content);
    $('partList').replaceChildren(partLinks);
    paragraphs = nextParagraphs;
    window.NovelLibrary.refreshBookmarkButtons();
    const words = chapter.parts.flatMap(p => p.paragraphs).join(' ').trim().split(/\s+/).length;
    $('readingTime').textContent = words.toLocaleString() + ' words · 約 ' + Math.ceil(words / 180) + ' 分鐘';
    $('currentTitle').textContent = 'Chapter ' + chapter.id + ' — ' + chapter.title;
    $('chapterSelect').value = chapter.id;
    $('bookmarkStatus').textContent = '';
    document.querySelectorAll('#chapterList .chapter-link').forEach(link => {
      const active = Number(link.dataset.id) === chapter.id;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
    const index = list.findIndex(item => item.id === chapter.id);
    $('prevBtn').disabled = index === 0;
    $('nextBtn').disabled = index === list.length - 1;
    $('nextBtn').textContent = index === list.length - 1 ? '已讀到最新章' : '下一章 →';
    document.title = 'Chapter ' + chapter.id + ' · ' + chapter.title + ' | English Reader';
    applySettings();
    window.NovelAudiobook?.mount(item, paragraphs, scrollForNarration);
  }
  function load(item) {
    if (data.has(item.id)) return Promise.resolve(data.get(item.id));
    if (loads.has(item.id)) return loads.get(item.id);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = item.file;
      script.onload = () => {
        script.remove(); loads.delete(item.id);
        if (data.has(item.id)) resolve(data.get(item.id)); else reject(new Error('Missing chapter'));
      };
      script.onerror = () => { script.remove(); loads.delete(item.id); reject(new Error('Network error')); };
      document.head.append(script);
    });
    loads.set(item.id, promise);
    return promise;
  }
  async function open(id, resume = false, options = {}) {
    const item = list.find(item => item.id === Number(id));
    if (!item) { notice('找不到這個章節，請從目錄選擇。'); return false; }
    progress(); save();
    window.NovelAudiobook?.close();
    narrationScrollTop = undefined;
    listeningEntry = Boolean(options.listening);
    const token = ++navigation, startGesture = gesture;
    const savedTop = state.positions[item.id];
    const anchor = state.anchors[item.id] ? { ...state.anchors[item.id] } : null;
    current = item.id; loaded = false; paragraphs = [];
    window.NovelWords?.reset();
    if (!options.listening) { state.chapter = current; save(); }
    $('libraryHome').hidden = true; $('readingView').hidden = false;
    if (location.hash !== '#chapter-' + current) history.pushState(null, '', '#chapter-' + current);
    $('reader').textContent = '正在載入章節…';
    $('reader').setAttribute('aria-busy', 'true');
    try {
      const chapter = await load(item);
      if (token !== navigation || $('readingView').hidden) return false;
      paint(chapter);
      $('reader').removeAttribute('aria-busy');
      if (gesture === startGesture) {
        let top;
        const target = Number.isInteger(options.paragraph) ? { paragraph: options.paragraph, fraction: 0 } : resume ? anchor : null;
        if (target && paragraphs[target.paragraph]) {
          const rect = paragraphs[target.paragraph].getBoundingClientRect();
          top = rect.top + scrollY + rect.height * (Number(target.fraction) || 0) - (innerWidth > 850 ? 100 : 20);
        } else if (resume && Number.isFinite(savedTop)) top = savedTop;
        else top = $('readingView').getBoundingClientRect().top + scrollY - (innerWidth > 850 ? 85 : 12);
        if (options.listening) scrollForNarration(Math.max(0, top));
        else window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
      }
      window.NovelWords?.decorate(paragraphs, chapter);
      loaded = true; progress();
      return true;
    } catch (_) {
      if (token !== navigation || $('readingView').hidden) return false;
      $('reader').removeAttribute('aria-busy');
      $('reader').replaceChildren(make('p', '', '章節暫時無法載入，請確認網路後再試一次。'));
      const retry = make('button', 'navbtn', '重新載入');
      retry.onclick = () => open(item.id, resume, options);
      $('reader').append(retry);
      return false;
    }
  }
  function leave() {
    progress(); save();
    window.NovelAudiobook?.close();
    narrationScrollTop = undefined;
    listeningEntry = false;
    navigation++;
    loaded = false;
    window.NovelWords?.reset();
  }
  function next(delta) {
    const index = list.findIndex(item => item.id === current);
    if (list[index + delta]) open(list[index + delta].id);
  }
  function init() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    list = window.NOVEL_CATALOG || [];
    if (!list.some(item => item.id === Number(state.chapter))) state.chapter = list[0]?.id || 1;
    $('countLabel').textContent = list.length + (list.length === 1 ? ' chapter' : ' chapters');
    list.forEach(chapter => {
      const option = make('option', '', 'Chapter ' + chapter.id); option.value = chapter.id;
      $('chapterSelect').append(option);
      const link = make('a', 'chapter-link'); link.href = '#chapter-' + chapter.id; link.dataset.id = chapter.id;
      link.append(make('span', 'number', String(chapter.id).padStart(2, '0')), make('span', '', chapter.title));
      $('chapterList').append(link);
    });
    $('chapterSelect').onchange = event => open(Number(event.target.value));
    $('prevBtn').onclick = () => next(-1); $('nextBtn').onclick = () => next(1);
    const update = (field, value) => {
      state[field] = value;
      if (field === 'theme' || field === 'background') appearance.save(state);
      applySettings();
      save();
    };
    $('themeBtn').onclick = () => update('theme', state.theme === 'dark' || state.theme === 'dusk' ? 'light' : 'dark');
    $('fontPlus').onclick = () => update('size', Math.min(28, state.size + 1));
    $('fontMinus').onclick = () => update('size', Math.max(15, state.size - 1));
    $('vocabToggle').onclick = () => update('vocab', !state.vocab);
    $('fontFamily').onchange = event => update('font', event.target.value);
    $('lineHeight').onchange = event => update('lineHeight', event.target.value);
    for (const option of themeOptions) {
      option.onclick = () => update('theme', option.dataset.themeChoice);
    }
    $('backgroundSelect').onchange = event => update('background', event.target.value);
    $('artToggle').onchange = event => update('art', event.target.checked);
    $('settingsBtn').onclick = () => $('settingsDialog').showModal();
    document.addEventListener('click', event => {
      for (const menu of document.querySelectorAll('.control-menu[open]')) {
        if (!menu.contains(event.target) || (menu.closest('.audiobook-dock') === null && event.target.closest('button, a'))) menu.open = false;
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const menu = event.target.closest('.control-menu[open]');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
    });
    document.querySelector('.skip-link').onclick = event => {
      event.preventDefault();
      listeningEntry = false;
      const target = $('readingView').hidden ? $('contents') : $('reader');
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: 'instant', block: 'start' });
    };
    $('jumpTop').onclick = () => {
      listeningEntry = false;
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    for (const type of ['wheel', 'touchmove']) window.addEventListener(type, event => {
      if (!event.ctrlKey && (event.touches?.length ?? 1) === 1 && !event.target.closest?.('.audiobook-dock, dialog')) listeningEntry = false;
    }, { passive: true });
    window.addEventListener('keydown', event => {
      if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(event.key) &&
          !event.target.closest?.('button, input, select, textarea, summary, dialog, [contenteditable]')) listeningEntry = false;
    });
    window.addEventListener('pointerdown', event => {
      if (event.clientX >= document.documentElement.clientWidth) listeningEntry = false;
    });
    window.addEventListener('scroll', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { progress(); save(); }, 140);
    }, { passive: true });
    ['touchstart', 'touchmove', 'pointerdown', 'wheel', 'keydown'].forEach(type => window.addEventListener(type, () => { gesture++; }, { passive: true }));
    window.addEventListener('pagehide', () => { progress(); save(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { progress(); save(); } });
    applySettings();
  }
  window.NovelReader = { init, open, leave, position, notice, make, getState: () => state, getChapter: () => current, registerChapter: chapter => data.set(chapter.id, chapter) };
})();
