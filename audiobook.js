(function () {
  'use strict';
  const speedKey = 'novel-audiobook-speed';
  const followKey = 'novel-audiobook-follow';
  const manualScrollDelay = 7000;
  const positionPrefix = 'novel-audiobook-position:' + document.documentElement.dataset.book + ':';
  let closePlayer, resumePlayer, recentTimings;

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

  function formatTime(seconds) {
    const whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }

  function recordingRevision(chapter) {
    return new URL(chapter.audio.src, location.href).searchParams.get('v');
  }

  function listeningPosition(chapter) {
    if (!chapter.audio) return;
    try {
      const position = JSON.parse(read(positionPrefix + chapter.id));
      const revision = position?.revision;
      const sameProse = chapter.audio.source && position?.source === chapter.audio.source && Number.isInteger(position.paragraph);
      if (Number.isFinite(position?.seconds) && position.seconds > 0 &&
          (revision === recordingRevision(chapter) || chapter.audio.previous?.includes(revision) || sameProse)) return position;
    } catch (_) {}
  }

  function lastPosition(chapters) {
    let last;
    for (const chapter of chapters) {
      const position = listeningPosition(chapter);
      if (position && (!last || (position.savedAt || 0) >= (last.position.savedAt || 0))) last = { chapter, position };
    }
    return last;
  }

  async function fetchTimings(chapter, signal) {
    const url = chapter.audio.cues;
    const revision = recordingRevision(chapter);
    if (recentTimings?.url === url && recentTimings.data.audio === revision) return recentTimings.data;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Sentence timings unavailable');
    const timing = await response.json();
    if (timing.audio !== revision || !Array.isArray(timing.cues) || !timing.cues.length) throw new Error('Sentence timings out of date');
    if (!signal?.aborted) recentTimings = { url, data: timing };
    return timing;
  }

  function moveListeningPosition(timing, position) {
    if (position.revision === timing.audio) {
      return { ...position, paragraph: cueAt(timing.cues, position.seconds)?.[1] ?? position.paragraph };
    }
    const earlier = timing.previous?.[position.revision];
    let newCue;
    if (Array.isArray(earlier)) {
      const oldCue = cueAt(earlier, position.seconds);
      if (!oldCue) return;
      const paragraph = oldCue[1];
      let sentence = 0;
      for (let i = earlier.indexOf(oldCue) - 1; earlier[i]?.[1] === paragraph; i--) sentence++;
      const matches = timing.cues.filter(cue => cue[1] === paragraph);
      newCue = matches[sentence] ?? matches[0];
    } else if (position.source === timing.source) {
      const matches = timing.cues.filter(cue => cue[1] === position.paragraph);
      newCue = matches.find(cue => cue[2] === position.start) ?? matches[0];
    }
    if (newCue) return { ...position, revision: timing.audio, paragraph: newCue[1], seconds: newCue[0] };
  }

  function positionLabel(position) {
    return Number.isInteger(position.paragraph) && position.paragraph >= 0
      ? '第 ' + (position.paragraph + 1) + ' 段'
      : formatTime(position.seconds);
  }

  async function positionDetails(chapter, position) {
    if (Number.isInteger(position.paragraph)) return position;
    try {
      return moveListeningPosition(await fetchTimings(chapter), position) ?? position;
    } catch (_) {
      return position;
    }
  }

  function mount(chapter, paragraphs, scrollForNarration) {
    close();
    if (!chapter.audio) return;

    const controller = new AbortController();
    const events = { signal: controller.signal };
    const key = positionPrefix + chapter.id;
    const source = chapter.audio.src;
    const revision = recordingRevision(chapter);
    const position = listeningPosition(chapter);
    let previousPosition = position?.revision !== revision ? position : undefined;
    let resumeAt = previousPosition ? 0 : position?.seconds ?? 0;

    const panel = document.createElement('section');
    panel.className = 'audiobook';
    panel.setAttribute('aria-label', '有聲書');
    panel.innerHTML = `
      <button type="button" class="navbtn" data-start>播放有聲書</button>
      <audio preload="none" hidden></audio>
      <div class="audiobook-dock" hidden>
        <div class="audiobook-timeline">
          <input type="range" aria-label="播放進度" min="0" max="1" value="0" step="0.1" disabled>
          <span class="audiobook-time">0:00 / –:––</span>
        </div>
        <div class="audiobook-actions">
          <button type="button" class="navbtn primary" data-play>暫停</button>
          <button type="button" class="navbtn" data-stop>停止</button>
          <button type="button" class="navbtn" data-jump disabled>回到朗讀</button>
          <details class="control-menu audio-options">
            <summary class="navbtn">選項</summary>
            <div class="control-menu-items">
              <label>語速 <select aria-label="語速">
                <option value="0.75">0.75×</option><option value="0.9">0.9×</option>
                <option value="1" selected>1×</option><option value="1.1">1.1×</option>
                <option value="1.25">1.25×</option><option value="1.5">1.5×</option>
              </select></label>
              <label><input type="checkbox" data-follow checked> 自動跟讀</label>
              <div class="audiobook-skip">
                <button type="button" class="navbtn" data-back>後退 15 秒</button>
                <button type="button" class="navbtn" data-forward>前進 15 秒</button>
              </div>
            </div>
          </details>
        </div>
        <p class="muted audiobook-status" role="status"></p>
      </div>`;
    document.querySelector('.reader-actions').prepend(panel);

    const audio = panel.querySelector('audio');
    const start = panel.querySelector('[data-start]');
    const dock = panel.querySelector('.audiobook-dock');
    const play = panel.querySelector('[data-play]');
    const slider = panel.querySelector('input[type="range"]');
    const time = panel.querySelector('.audiobook-time');
    const speed = panel.querySelector('select');
    const follow = panel.querySelector('[data-follow]');
    const jump = panel.querySelector('[data-jump]');
    const status = panel.querySelector('[role="status"]');
    const media = navigator.mediaSession;
    const highlight = window.CSS?.highlights;
    const highlightName = 'audiobook-sentence';
    let cues = [], activeCue, activeParagraph, range, ready = false, sessionActive = false;
    let lastSave = 0, lastSeconds = resumeAt, lastParagraph = position?.paragraph, cueRequest, playbackRequest = 0;
    let failed = false, scrubbing = false, followFrame = 0, returnTimer = 0, lastScroll = scrollY;
    const observer = new MutationObserver(drawHighlight);
    const dockSize = new ResizeObserver(() => {
      if (!dock.hidden) document.documentElement.style.setProperty('--audiobook-space', dock.offsetHeight + 20 + 'px');
    });
    dockSize.observe(dock);

    function setResumeLabel() {
      if (previousPosition) start.textContent = '繼續聽本章 · ' + positionLabel(previousPosition);
      else if (resumeAt > 0) {
        const paragraph = cueAt(cues, resumeAt)?.[1] ?? lastParagraph;
        start.textContent = '繼續聽本章 · ' + positionLabel({ seconds: resumeAt, paragraph });
      } else start.textContent = '播放有聲書';
    }

    setResumeLabel();
    if (previousPosition || (resumeAt > 0 && !Number.isInteger(lastParagraph))) loadCues();
    speed.value = read(speedKey) || '1';
    if (!speed.value) speed.value = '1';
    audio.playbackRate = audio.defaultPlaybackRate = Number(speed.value);
    follow.checked = read(followKey) !== 'off';

    function cancelFollow() {
      cancelAnimationFrame(followFrame);
      followFrame = 0;
    }

    function revealCue(force = false) {
      if (!activeParagraph || dock.hidden || document.hidden || document.querySelector('dialog[open]')) return;
      if (!force && (!follow.checked || returnTimer || audio.paused || scrubbing || followFrame)) return;
      const lines = range?.getClientRects();
      const first = lines?.[0] ?? activeParagraph.getBoundingClientRect();
      const last = lines?.[lines.length - 1] ?? first;
      const header = document.querySelector('.topbar').getBoundingClientRect();
      const topEdge = Math.max(0, header.bottom) + 16;
      const bottomEdge = dock.getBoundingClientRect().top - 22;
      if (!force && first.top >= topEdge && last.bottom <= bottomEdge) return;
      const from = scrollY;
      const anchor = topEdge + Math.max(0, bottomEdge - topEdge) * 0.28;
      const target = Math.max(0, Math.min(from + first.top - anchor, document.documentElement.scrollHeight - innerHeight));
      if (Math.abs(target - from) < 3) return;

      cancelFollow();
      const move = top => {
        scrollForNarration(top);
        lastScroll = scrollY;
      };
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        move(target);
        return;
      }
      const began = performance.now();
      function step(now) {
        if (Math.abs(scrollY - lastScroll) > 2) {
          lastScroll = scrollY;
          deferFollow();
          return;
        }
        const fraction = Math.max(0, Math.min(1, (now - began) / 260));
        move(from + (target - from) * (1 - (1 - fraction) ** 3));
        followFrame = fraction < 1 ? requestAnimationFrame(step) : 0;
      }
      lastScroll = from;
      followFrame = requestAnimationFrame(step);
    }

    function clearFollowDelay() {
      clearTimeout(returnTimer);
      returnTimer = 0;
      jump.textContent = '回到朗讀';
    }

    function deferFollow() {
      cancelFollow();
      if (dock.hidden || !follow.checked) return;
      clearTimeout(returnTimer);
      jump.textContent = '恢復跟讀';
      returnTimer = setTimeout(() => {
        clearFollowDelay();
        if (!audio.paused) revealCue(true);
      }, manualScrollDelay);
    }

    function updateTimeline(seconds = audio.currentTime) {
      const duration = ready && Number.isFinite(audio.duration) ? audio.duration : 0;
      const max = String(duration || 1);
      if (slider.max !== max) slider.max = max;
      if (slider.disabled === Boolean(duration)) slider.disabled = !duration;
      slider.value = seconds;
      const display = formatTime(seconds) + ' / ' + (duration ? formatTime(duration) : '–:––');
      if (time.textContent !== display) {
        time.textContent = display;
        slider.setAttribute('aria-valuetext', display);
      }
    }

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
      revealCue();
    }

    function savePosition() {
      if (!ready) return;
      lastSave = Date.now();
      const seconds = audio.ended ? 0 : audio.currentTime;
      const cue = seconds > 0 ? cueAt(cues, seconds) : undefined;
      const paragraph = cue?.[1];
      if (seconds === lastSeconds && (paragraph === undefined || paragraph === lastParagraph)) return;
      lastSeconds = seconds;
      lastParagraph = paragraph;
      save(key, JSON.stringify({ revision, source: chapter.audio.source, seconds, paragraph, start: cue?.[2], savedAt: lastSave }));
    }

    function seek(seconds) {
      if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(seconds, audio.duration));
    }

    function setAction(name, action) {
      try { media.setActionHandler(name, action); } catch (_) {}
    }

    const handlers = {
      play: () => audio.play().catch(showError), pause: () => audio.pause(),
      stop: stopPlayback,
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

    function showError(error) {
      if (dock.hidden || controller.signal.aborted || error?.name === 'AbortError') return;
      savePosition();
      failed = true;
      ready = false;
      updateCue();
      updateTimeline();
      resumeAt = lastSeconds;
      const needsTap = error?.name === 'NotAllowedError';
      status.textContent = needsTap ? '點一下播放，即可從上次位置繼續。' : '暫時無法播放音訊，請重試。';
      play.disabled = false;
      play.textContent = needsTap ? '播放' : '重試';
    }

    function loadCues() {
      if (cues.length) return;
      cueRequest ??= fetchTimings(chapter, controller.signal).then(timing => {
        cues = timing.cues;
        if (previousPosition) {
          const moved = moveListeningPosition(timing, previousPosition);
          if (moved) {
            lastSeconds = resumeAt = moved.seconds;
            lastParagraph = moved.paragraph;
          }
          previousPosition = undefined;
        }
        if (dock.hidden) setResumeLabel();
        updateCue();
        savePosition();
      }).catch(() => {
        if (!controller.signal.aborted && !audio.error) status.textContent = '句子提示暫時無法載入。';
      }).finally(() => { cueRequest = undefined; });
      return cueRequest;
    }

    async function startPlayback() {
      const request = ++playbackRequest;
      status.textContent = '音訊載入中…';
      if (failed) {
        resumeAt = lastSeconds;
        ready = false;
        updateCue();
      }
      failed = false;
      start.hidden = true;
      dock.hidden = false;
      lastScroll = scrollY;
      if (previousPosition) {
        play.disabled = true;
        play.textContent = '載入中';
        await loadCues();
        if (request !== playbackRequest || controller.signal.aborted) return;
        if (previousPosition) {
          showError();
          status.textContent = '續聽位置暫時無法載入，請重試。';
          return;
        }
      }
      play.disabled = false;
      play.textContent = '暫停';
      audio.src = source;
      audio.play().catch(error => { if (request === playbackRequest) showError(error); });
      loadCues();
    }

    start.addEventListener('click', () => {
      startPlayback();
      play.focus({ preventScroll: true });
    }, events);
    resumePlayer = () => start.click();
    play.addEventListener('click', () => {
      if (failed) startPlayback();
      else if (audio.paused) audio.play().catch(showError);
      else audio.pause();
    }, events);
    panel.querySelector('[data-stop]').addEventListener('click', stopPlayback, events);
    speed.addEventListener('change', () => {
      audio.playbackRate = audio.defaultPlaybackRate = Number(speed.value);
      save(speedKey, speed.value);
    }, events);
    follow.addEventListener('change', () => {
      save(followKey, follow.checked ? 'on' : 'off');
      clearFollowDelay();
      if (follow.checked) revealCue(true);
      else cancelFollow();
    }, events);
    slider.addEventListener('input', () => {
      scrubbing = true;
      cancelFollow();
      updateTimeline(Number(slider.value));
    }, events);
    slider.addEventListener('change', () => {
      scrubbing = false;
      seek(Number(slider.value));
    }, events);
    slider.addEventListener('pointercancel', () => {
      scrubbing = false;
      updateTimeline();
    }, events);
    panel.querySelector('[data-back]').addEventListener('click', () => seek(audio.currentTime - 15), events);
    panel.querySelector('[data-forward]').addEventListener('click', () => seek(audio.currentTime + 15), events);
    jump.addEventListener('click', () => {
      clearFollowDelay();
      revealCue(true);
    }, events);
    audio.addEventListener('loadedmetadata', () => {
      if (dock.hidden) return;
      ready = true;
      if (resumeAt > 0) seek(resumeAt < audio.duration - 1 ? resumeAt : 0);
      resumeAt = 0;
      updateCue();
      updateTimeline();
    }, events);
    audio.addEventListener('playing', () => {
      if (dock.hidden) return;
      play.textContent = '暫停';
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
      revealCue();
    }, events);
    audio.addEventListener('waiting', () => { if (!dock.hidden) status.textContent = '音訊載入中…'; }, events);
    audio.addEventListener('error', showError, events);
    audio.addEventListener('timeupdate', () => {
      updateCue();
      if (!scrubbing) updateTimeline();
      if (Date.now() - lastSave >= 5000) savePosition();
    }, events);
    for (const event of ['pause', 'seeked', 'ended', 'ratechange']) audio.addEventListener(event, () => {
      updateCue();
      savePosition();
      updateMediaState();
      if (event === 'pause' || event === 'ended') {
        cancelFollow();
        if (status.textContent === '音訊載入中…') status.textContent = '';
        if (!failed) play.textContent = audio.ended ? '重新播放' : '繼續播放';
      }
    }, events);
    window.addEventListener('scroll', () => {
      if (Math.abs(scrollY - lastScroll) < 2) return;
      lastScroll = scrollY;
      deferFollow();
    }, { ...events, passive: true });
    for (const type of ['touchmove', 'wheel']) window.addEventListener(type, event => {
      if (!dock.hidden && !dock.contains(event.target) && !event.ctrlKey && (event.touches?.length ?? 1) === 1) deferFollow();
    }, { ...events, passive: true });
    window.addEventListener('pagehide', savePosition, events);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelFollow();
        savePosition();
      } else revealCue();
    }, events);

    function stopPlayback() {
      const moveFocus = !controller.signal.aborted && dock.contains(document.activeElement);
      playbackRequest++;
      savePosition();
      resumeAt = lastSeconds;
      ready = false;
      failed = false;
      scrubbing = false;
      play.disabled = false;
      dock.hidden = true;
      dock.querySelector('details').open = false;
      start.hidden = false;
      setResumeLabel();
      if (moveFocus) start.focus({ preventScroll: true });
      document.documentElement.style.removeProperty('--audiobook-space');
      clearFollowDelay();
      cancelFollow();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      updateCue();
      updateTimeline(0);
      if (sessionActive) {
        sessionActive = false;
        for (const name of Object.keys(handlers)) setAction(name, null);
        media.metadata = null;
        media.playbackState = 'none';
        media.setPositionState?.();
      }
    }

    closePlayer = () => {
      controller.abort();
      stopPlayback();
      dockSize.disconnect();
      panel.remove();
    };
  }

  function close() {
    closePlayer?.();
    closePlayer = undefined;
    resumePlayer = undefined;
  }

  window.NovelAudiobook = {
    mount, close, lastPosition, positionLabel, positionDetails,
    resume: () => resumePlayer?.(),
    isPositionKey: key => key?.startsWith(positionPrefix),
  };
})();
