(function () {
  'use strict';
  const speedKey = 'novel-audiobook-speed';
  let closePlayer;

  function read(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (_) {}
  }

  function sentenceRange(paragraph, start, end) {
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0, hasStart = false;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const next = offset + node.length;
      if (!hasStart && start >= offset && start < next) {
        range.setStart(node, start - offset);
        hasStart = true;
      }
      if (hasStart && end <= next) {
        range.setEnd(node, end - offset);
        return range;
      }
      offset = next;
    }
  }

  function cueAt(cues, time) {
    let low = 0, high = cues.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (cues[mid][0] <= time) low = mid + 1;
      else high = mid;
    }
    return cues[low - 1];
  }

  function mount(chapter, paragraphs) {
    close();
    if (!chapter.audio) return;

    const controller = new AbortController();
    const events = { signal: controller.signal };
    const book = document.documentElement.dataset.book;
    const key = 'novel-audiobook-position:' + book + ':' + chapter.id;
    const source = chapter.audio.src;
    const revision = new URL(source, location.href).searchParams.get('v');
    let resumeAt = 0;
    try {
      const position = JSON.parse(read(key));
      if (position?.revision === revision && Number.isFinite(position.seconds)) resumeAt = Math.max(0, position.seconds);
    } catch (_) {}

    const panel = document.createElement('section');
    panel.className = 'audiobook';
    panel.setAttribute('aria-label', '有聲書');
    panel.innerHTML = `
      <div class="audiobook-heading">
        <strong>有聲書</strong>
        <button type="button" class="navbtn" data-start>播放本章</button>
        <label>語速 <select aria-label="語速">
          <option value="0.75">0.75×</option><option value="0.9">0.9×</option>
          <option value="1" selected>1×</option><option value="1.1">1.1×</option>
          <option value="1.25">1.25×</option><option value="1.5">1.5×</option>
        </select></label>
      </div>
      <audio controls preload="none" hidden aria-label="本章朗讀"></audio>
      <div class="audiobook-actions" hidden>
        <button type="button" class="navbtn" data-back>後退 15 秒</button>
        <button type="button" class="navbtn" data-forward>前進 15 秒</button>
        <button type="button" class="navbtn" data-jump disabled>跳到朗讀句</button>
      </div>
      <p class="muted audiobook-status" role="status"></p>`;
    document.querySelector('.reading-tools').after(panel);

    const audio = panel.querySelector('audio');
    const start = panel.querySelector('[data-start]');
    const speed = panel.querySelector('select');
    const actions = panel.querySelector('.audiobook-actions');
    const jump = panel.querySelector('[data-jump]');
    const status = panel.querySelector('[role="status"]');
    const media = navigator.mediaSession;
    const highlight = window.CSS?.highlights;
    const highlightName = 'audiobook-sentence';
    let cues = [], activeCue, activeParagraph, range, ready = false, sessionActive = false;
    let lastSave = 0, lastSeconds = resumeAt, fetchingCues = false;
    const observer = new MutationObserver(drawHighlight);

    if (resumeAt >= 1) start.textContent = '繼續聽本章';
    speed.value = read(speedKey) || '1';
    if (!speed.value) speed.value = '1';
    audio.playbackRate = audio.defaultPlaybackRate = Number(speed.value);

    function drawHighlight() {
      highlight?.delete(highlightName);
      range = activeParagraph && sentenceRange(activeParagraph, activeCue[2], activeCue[3]);
      if (range && highlight && window.Highlight) highlight.set(highlightName, new Highlight(range));
    }

    function updateCue() {
      const next = audio.ended || !ready ? undefined : cueAt(cues, audio.currentTime);
      if (next === activeCue) return;
      observer.disconnect();
      activeParagraph?.classList.remove('is-narrating');
      activeCue = next;
      activeParagraph = next && paragraphs[next[1]];
      if (activeParagraph) {
        activeParagraph.classList.add('is-narrating');
        observer.observe(activeParagraph, { childList: true, characterData: true, subtree: true });
      }
      drawHighlight();
      jump.disabled = !activeParagraph;
    }

    function savePosition() {
      if (!ready) return;
      lastSave = Date.now();
      const seconds = audio.ended ? 0 : audio.currentTime;
      if (seconds === lastSeconds) return;
      lastSeconds = seconds;
      save(key, JSON.stringify({ revision, seconds }));
    }

    function seek(seconds) {
      if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(seconds, audio.duration));
    }

    function setAction(name, action) {
      try { media.setActionHandler(name, action); } catch (_) {}
    }

    const handlers = {
      play: () => audio.play().catch(showError), pause: () => audio.pause(),
      seekbackward: event => seek(audio.currentTime - (event.seekOffset ?? 15)),
      seekforward: event => seek(audio.currentTime + (event.seekOffset ?? 15)),
      seekto: event => seek(event.seekTime),
    };

    function updateMediaState() {
      if (!sessionActive) return;
      media.playbackState = audio.ended ? 'none' : audio.paused ? 'paused' : 'playing';
      if (Number.isFinite(audio.duration) && audio.duration > 0) media.setPositionState?.({
        duration: audio.duration, playbackRate: audio.playbackRate,
        position: Math.min(audio.currentTime, audio.duration),
      });
    }

    function showError() {
      if (controller.signal.aborted) return;
      savePosition();
      ready = false;
      updateCue();
      resumeAt = lastSeconds;
      status.textContent = '暫時無法播放音訊，請重試。';
      start.textContent = '重試播放';
      start.hidden = false;
      actions.hidden = audio.hidden = true;
    }

    async function loadCues() {
      if (cues.length || fetchingCues) return;
      fetchingCues = true;
      try {
        const response = await fetch(chapter.audio.cues, { signal: controller.signal });
        if (!response.ok) throw new Error('Sentence timings unavailable');
        const timing = await response.json();
        if (timing.audio !== revision || !Array.isArray(timing.cues) || !timing.cues.length) throw new Error('Sentence timings out of date');
        cues = timing.cues;
        updateCue();
      } catch (_) {
        if (!controller.signal.aborted && !audio.error) status.textContent = '句子提示暫時無法載入。';
      } finally {
        fetchingCues = false;
      }
    }

    start.addEventListener('click', () => {
      status.textContent = '音訊載入中…';
      const moveFocus = document.activeElement === start;
      start.hidden = true;
      actions.hidden = audio.hidden = false;
      if (moveFocus) audio.focus({ preventScroll: true });
      audio.src = source;
      audio.play().catch(showError);
      loadCues();
    }, events);
    speed.addEventListener('change', () => {
      audio.playbackRate = audio.defaultPlaybackRate = Number(speed.value);
      save(speedKey, speed.value);
    }, events);
    panel.querySelector('[data-back]').addEventListener('click', () => seek(audio.currentTime - 15), events);
    panel.querySelector('[data-forward]').addEventListener('click', () => seek(audio.currentTime + 15), events);
    jump.addEventListener('click', () => {
      const rect = range?.getClientRects()[0] ?? activeParagraph?.getBoundingClientRect();
      if (rect) window.scrollTo({ top: Math.max(0, scrollY + rect.top - innerHeight * 0.35), behavior: 'instant' });
    }, events);
    audio.addEventListener('loadedmetadata', () => {
      ready = true;
      if (resumeAt > 0) seek(resumeAt < audio.duration - 1 ? resumeAt : 0);
      resumeAt = 0;
      updateCue();
    }, events);
    audio.addEventListener('playing', () => {
      if (status.textContent === '音訊載入中…') status.textContent = '';
      if (media && !sessionActive) {
        sessionActive = true;
        if (window.MediaMetadata) media.metadata = new MediaMetadata({
          title: '第 ' + chapter.id + ' 章 · ' + (chapter.titleZh || chapter.title),
          album: document.querySelector('#readingView h1').textContent,
        });
        for (const [name, action] of Object.entries(handlers)) setAction(name, action);
      }
      updateMediaState();
    }, events);
    audio.addEventListener('waiting', () => { status.textContent = '音訊載入中…'; }, events);
    audio.addEventListener('error', showError, events);
    audio.addEventListener('timeupdate', () => {
      updateCue();
      if (Date.now() - lastSave >= 5000) savePosition();
    }, events);
    for (const event of ['pause', 'seeked', 'ended', 'ratechange']) audio.addEventListener(event, () => {
      updateCue();
      savePosition();
      updateMediaState();
    }, events);
    window.addEventListener('pagehide', savePosition, events);
    document.addEventListener('visibilitychange', () => { if (document.hidden) savePosition(); }, events);

    closePlayer = () => {
      savePosition();
      controller.abort();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      observer.disconnect();
      highlight?.delete(highlightName);
      activeParagraph?.classList.remove('is-narrating');
      if (sessionActive) {
        for (const name of Object.keys(handlers)) setAction(name, null);
        media.metadata = null;
        media.playbackState = 'none';
        media.setPositionState?.();
      }
      panel.remove();
    };
  }

  function close() {
    closePlayer?.();
    closePlayer = undefined;
  }

  window.NovelAudiobook = { mount, close };
})();
