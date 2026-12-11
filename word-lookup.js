(() => {
  'use strict';
  const bankURL = new URL('dictionary/', document.currentScript.src);
  const storageKey = 'novel-reader-wordbook-v1';
  const reader = document.getElementById('reader');
  const peek = document.createElement('button');
  peek.type = 'button';
  peek.className = 'word-peek';
  peek.hidden = true;
  document.body.append(peek);
  const sheet = document.createElement('dialog');
  sheet.className = 'word-sheet';
  sheet.setAttribute('aria-labelledby', 'wordSheetTitle');
  document.body.append(sheet);
  const shards = new Map();
  const deferredParagraphs = new Set();
  let observer;
  let examIndex, anchor, active, previousTap, pressed;
  // Inflected forms share one card. Match phrases before individual headwords.
  const phraseRules = [
    ["ought to","ought","to","應該；照理會","ought to + 原形動詞，表示建議或合理預期。ought to have + 過去分詞，表示對過去的預期，也可表示本來該做卻沒做。"],
    ["used to","used","to(?= (?:be|have|do|go|live|work|think|believe|feel|say)\\b)","過去常常、曾經","used to + 原形動詞，表示過去的習慣或狀態。"],
    ["as if","as","if","彷彿、好像","as if + 子句，描述看起來像真的情況。"],
    ["even though","even","though","即使、儘管","even though + 子句，引出讓步的條件。"],
    ["other than","other","than","除了……之外","anyone other than her 除了她以外的任何人。"],
    ["as well","as","well(?! as\\b)","也、同樣","通常放句尾。You can come as well. 你也可以來。"],
    ["after all","after","all(?=\\s*[,.;!?…—”’]|$)","畢竟；結果還是……","當作補充理由時是「畢竟」。在結果出乎預料的句尾可譯為「結果還是」。"],
    ["take advantage of","take|takes|took|taken|taking","advantage of","善用；占……的便宜","take advantage of an opportunity 把握機會"],
    ["stand in someone’s way", "stand|stands|stood|standing", "in (?:my|your|his|her|our|their|its) way", "阻礙某人", "stand in the way of progress 阻礙進展"],
    ["take a toll on", "take|takes|taking|took|taken", "a toll on", "對……造成損耗", "take a heavy toll on someone’s health 嚴重損害某人的健康"],
    ["in the prime of one’s life","in","the prime of (?:my|your|his|her|our|their) (?:life|lives)","正值壯年","in the prime of her life 正值她人生的全盛期"],
    ["bring something to a halt","bring|brings|brought|bringing","(?:the [a-z]+|it|everything) to a halt","使……停下","bring traffic to a halt 使交通停擺"],
    ["go to someone’s head","go|goes|went|gone|going","to (?:my|your|his|her|their) head","讓某人得意忘形","Success went to his head. 成功讓他沖昏了頭。"],
    ["be bound to","am|is|are|was|were|be","bound to(?= (?!you\\b|him\\b|her\\b|me\\b|them\\b)[a-z]+)","勢必會、一定會","be bound to + 原形動詞，表示某件事幾乎必然發生"],
    ["out of prejudice","out","of prejudice","出於偏見","act out of prejudice 出於偏見而行動"],
    ["beyond recognition","beyond","recognition","變得認不出來","change beyond recognition 變得面目全非"],
    ["without hesitation","without","hesitation","毫不猶豫地","agree without hesitation 毫不猶豫地答應"],
    ["stand out","stand|stands|stood|standing","out","脫穎而出；格外顯眼","stand out from the crowd 在人群中脫穎而出"],
    ["bring up","bring|brings|bringing|brought","up","提起、提出（話題）","bring up a subject 提起一個話題"],
    ["back down","back|backs|backed|backing","down","退讓、讓步","refuse to back down 拒絕退讓"],
    ["take part","take|takes|took|taken|taking","part","參與、參加","take part in a competition 參加比賽"],
    ["lose one’s temper","lose|loses|lost|losing","(?:my|his|her|your|their|our) temper","發脾氣","lose one’s temper with someone 對某人發脾氣"],
    ["on top of that","on","top of that","除此之外；更何況","On top of that, … 用來補充另一個理由"],
    ["in an instant","in","an instant","一瞬間","disappear in an instant 瞬間消失"],
    ["come to one’s senses","come|comes|came|coming","to (?:my|your|his|her|their|our) senses","回過神來；恢復理智","finally come to one’s senses 終於清醒過來"],
    ["take revenge","take|takes|took|taken|taking","revenge","報仇","take revenge on someone for something 因某事向某人報仇"],
    ["break into a sweat","break|broke|breaks|breaking","into a sweat","突然冒汗","break into a cold sweat 突然冒冷汗"],
    ["make sense of","make|makes|made|making","sense of","弄懂、理解","make sense of a confusing situation 弄懂混亂的情況"],
    ["at the expense of","at","the expense of","以……為代價","at the expense of one’s health 以健康為代價"],
    ["a series of","a","series of","一連串的","a series of events 一連串事件"],
    ["beyond the scope of","beyond","the scope of","超出……的範圍","beyond the scope of this study 超出本研究的範圍"]
  ];
  const rules = phraseRules.map(([word,start,rest,meaning,usage]) => {
    const entry = {word, meaning, usage, pos:/^[A-Z]/.test(word) ? '角色名' : '片語'};
    return {pattern:new RegExp('\\b(?:' + start + ') ' + rest + '\\b','gi'), entry};
  });
  const cards = new WeakMap();
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
  }
  function book() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return Array.isArray(saved) ? saved.filter(x => x && typeof x.word === 'string' && typeof x.meaning === 'string') : [];
    } catch { return []; }
  }
  // Fetch only the initial letter the reader actually looks up.
  function shard(initial) {
    if (!/^[a-z]$/.test(initial)) return Promise.resolve({});
    if (!shards.has(initial)) {
      const request = fetch(new URL(initial + '.json?v=1', bankURL)).then(response => {
        if (!response.ok) throw new Error('dictionary unavailable');
        return response.json();
      }).catch(error => { shards.delete(initial); throw error; });
      shards.set(initial, request);
    }
    return shards.get(initial);
  }
  async function resolveWord(surface, example) {
    const original = surface.toLowerCase().replaceAll('’', "'");
    let key = original;
    const entries = await shard(key[0]);
    const find = k => Object.hasOwn(entries, k) ? entries[k] : null;
    let value = find(key);
    if (!value && key.endsWith("'s")) {
      key = key.slice(0,-2); value = find(key);
    }
    // The same spelling can represent different headwords in running text.
    if (key==='broke' && /broke (into|out|through|up|down|off)/i.test(example)) value='break';
    if (key==='arms' && !/take up arms|arms race|arms trade/i.test(example)) value='arm';
    if (key==='bound' && /bound (?:successfully|to (?:him|you))|successfully bound/i.test(example)) value='bind';
    if (key==='offering' && /offering him advice/i.test(example)) value='offer';
    if (typeof value==='string') {
      key = value;
      value = (await shard(key[0]))[key];
    }
    if (!value && key.includes('-')) {
      const parts = key.split('-');
      const members = await Promise.all(parts.map(part => resolveWord(part,example)));
      if (members.every(e=>!e.missing)) return {word:surface,pos:'複合詞拆解',meaning:members.map(e=>e.word+'：'+e.meaning.split(/[、；]/)[0]).join('；'),tokens:parts};
    }
    if (!Array.isArray(value)) return {word:surface,meaning:'尚未收錄，可查外部字典',pos:'查詞',missing:true};
    const [level,pos,meaning,usage] = value;
    if (key==='north' && /(?:seti|augulite|neil) north/i.test(example))
      return {word:'North',pos:'姓氏',meaning:'諾斯；瑟緹家族的姓氏'};
    if (key==='rolex' && /gothes|duchy|prince|king/i.test(example))
      return {word:'Rolex',pos:'小說專名',meaning:'羅列克斯；王室姓氏，也是公國名'};
    return {word:key,level,pos,meaning,usage,form:original!==key ? surface : ''};
  }
  function availableCharacters(chapterId) {
    const cast = window.NovelCharacters?.[document.documentElement.dataset.book] ?? [];
    return cast.filter(([, , , notes]) => notes[0][0] <= chapterId).map(([word, meaning, aliases, notes]) => ({
      word, meaning, aliases, pos: '小說角色',
      firstChapter: notes[0][0],
      profile: notes.filter(([chapter]) => chapter <= chapterId).map(([, detail]) => detail)
    }));
  }
  function chapterRules(chapter) {
    const names = availableCharacters(chapter.id).flatMap(entry => [entry.word, ...entry.aliases].map(name => ({
      pattern: new RegExp('\\b' + name.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&') + "(?:[’']s)?\\b", 'g'),
      entry
    })));
    const extra = new Map();
    for (const part of chapter.parts) for (const line of part.vocab) {
      const match = line.match(/^([a-z]+(?: [a-z]+){1,5}) \((?:n\. )?phr\.\) (.+)$/i);
      if (!match) continue;
      const word = match[1].toLowerCase();
      if (extra.has(word) || /\b(?:one|someone|something)\b/.test(word)) continue;
      extra.set(word, {
        pattern:new RegExp('\\b' + word + '\\b', 'gi'),
        entry:{word,meaning:match[2].split(/[（；。]/)[0],pos:'片語'}
      });
    }
    return names.concat(rules, Array.from(extra.values()));
  }
  const tokenPattern = /[A-Za-zÀ-ž]+(?:[-’'][A-Za-zÀ-ž]+)*/g;
  function annotate(p, patterns) {
    const text = p.textContent, phrases = new Map();
    for (const {pattern,entry} of patterns) {
      for (const match of text.matchAll(pattern)) {
        const end = match.index + match[0].length;
        if ((phrases.get(match.index)?.end ?? -1) < end)
          phrases.set(match.index,{end,entry});
      }
    }
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of text.matchAll(tokenPattern)) {
      if (match.index < offset) continue;
      fragment.append(text.slice(offset,match.index));
      const phrase = phrases.get(match.index);
      const end = phrase?.end ?? match.index + match[0].length;
      const surface = text.slice(match.index,end);
      const word = node('span','lookup-word',surface);
      word.tabIndex = offset === 0 ? 0 : -1;
      word.setAttribute('role','button');
      word.setAttribute('aria-haspopup','dialog');
      cards.set(word,phrase ? {...phrase.entry, tokens:surface.match(tokenPattern)} : {surface});
      fragment.append(word);
      offset = end;
    }
    if (offset) { fragment.append(text.slice(offset)); p.replaceChildren(fragment); }
  }
  function reset() {
    observer?.disconnect();
    observer = null;
    deferredParagraphs.clear();
    pressed = null;
    active = null;
    hidePeek();
  }
  function decorate(paragraphs, chapter) {
    const patterns = chapterRules(chapter);
    if (!('IntersectionObserver' in window)) {
      for (const paragraph of paragraphs) annotate(paragraph, patterns);
      return;
    }
    const nearReader = new IntersectionObserver(entries => {
      if (observer !== nearReader) return;
      const selection = getSelection();
      for (const {isIntersecting, target} of entries) {
        if (!isIntersecting) continue;
        if (selection && !selection.isCollapsed && selection.containsNode(target, true)) {
          deferredParagraphs.add(target);
          continue;
        }
        nearReader.unobserve(target);
        deferredParagraphs.delete(target);
        annotate(target, patterns);
      }
    }, {rootMargin: '850px 0px'});
    observer = nearReader;
    for (const paragraph of paragraphs) nearReader.observe(paragraph);
  }
  function hidePeek() {
    anchor?.classList.remove('lookup-active');
    anchor = null;
    peek.hidden = true;
    previousTap = null;
  }
  async function showPeek(word) {
    hidePeek();
    anchor = word;
    const pending = {expand:false};
    active = pending;
    word.classList.add('lookup-active');
    const card = cards.get(word);
    const example = word.closest('p').textContent;
    peek.removeAttribute('aria-label');
    peek.textContent = '查詞中…';
    positionPeek(word);
    let entry;
    try {
      entry = card.surface ? await resolveWord(card.surface,example) : card;
    } catch {
      entry = {word:card.surface || card.word,pos:'查詞',meaning:'字庫未載入，請再連點兩下重試',missing:true};
    }
    if (anchor!==word || active!==pending || !word.isConnected) return;
    if (entry.word==='ought to' && /ought to have been in the prime/i.test(example)) {
      entry = {...entry,meaning:'照理本該……',usage:'He ought to have been in the prime of his life. 他當時照理正值壯年。ought to have + 過去分詞在這裡表達預期，後文卻寫他已顯老態。'};
    }
    active = {...entry,example};
    peek.disabled = false;
    peek.textContent = entry.meaning.split('；').slice(0,2).join('；').split('、').slice(0,3).join('、');
    peek.setAttribute('aria-label',peek.textContent + (entry.profile ? '，展開角色資料' : '，展開用法與搭配'));
    if (pending.expand) showDetail(active); else positionPeek(word);
  }
  function positionPeek(word) {
    peek.hidden = false;
    const box = word.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight;
    peek.style.left = Math.max(8, Math.min(innerWidth-w-8, box.left+(box.width-w)/2)) + 'px';
    peek.style.top = (box.top>h+12 ? box.top-h-8 : Math.min(innerHeight-h-8,box.bottom+8)) + 'px';
  }
  function openSheet(title) {
    sheet.replaceChildren();
    const head = node('header','word-head','');
    const h = node('h2','word-title',title); h.id = 'wordSheetTitle';
    const close = node('button','word-close','×');
    close.setAttribute('aria-label','關閉'); close.onclick = () => sheet.close();
    head.append(h,close); sheet.append(head);
    if (!sheet.open) sheet.showModal();
    close.focus({preventScroll:true});
  }
  function examLink(title, url) {
    const link = node('a', 'word-exam-link', title);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
  async function showExam(container, entry) {
    if (!examIndex) {
      examIndex = fetch(new URL('gsat.json?v=2', bankURL)).then(response => {
        if (!response.ok) throw new Error('exam index unavailable');
        return response.json();
      }).catch(error => { examIndex = null; throw error; });
    }
    try {
      const {years, sources, words, phrases, checkedPhrases, correct} = await examIndex;
      if (!container.isConnected) return;
      const key = entry.word.toLowerCase().replaceAll('’', "'");
      const phrase = key.includes(' ');
      const index = phrase ? phrases : words;
      const range = years[0] + '–' + years.at(-1) + ' 學年度';
      const posts = Object.hasOwn(correct, key) ? correct[key] : [];
      const title = node('h3', 'word-label', '學測出題指標');
      if (phrase && !Object.hasOwn(index, key) && !checkedPhrases.includes(key)) {
        container.replaceChildren(title, node('p', 'word-exam-meta', '這個片語尚未納入統計。'));
        return;
      }
      const mask = Object.hasOwn(index, key) ? index[key] : 0;
      const hits = years.filter((_, i) => mask & (1 << i));
      const label = hits.length >= 3 ? '常見於題本' : hits.length ? '曾出現' : '這段期間未查到';
      const summary = node('div', 'word-exam-summary', '');
      summary.append(node('span', 'word-exam-badge', label),
        node('span', 'word-exam-meta', '題本出現 ' + hits.length + '/' + years.length + ' 屆'));
      container.replaceChildren(title, summary);
      if (posts.length) {
        const answers = node('div', 'word-exam-answers', '');
        answers.append(node('span','word-exam-meta','曾是正解'));
        for (const [year, question] of posts) {
          const type = question <= 10 ? '詞彙題' : '綜合測驗';
          answers.append(examLink(year + ' 年第 ' + question + ' 題 ' + type, sources[year].paper));
        }
        container.append(answers);
      }
      const timeline = node('div', 'word-exam-timeline', '');
      timeline.append(node('span', 'word-exam-meta', range));
      for (const year of hits) timeline.append(examLink(String(year), sources[year].paper));
      container.append(timeline, node('p', 'word-exam-meta', '含文章、題幹及選項。出現 3 屆以上標為常見，統計未區分義項。'));
    } catch {
      if (container.isConnected) container.replaceChildren(node('p', 'word-exam-meta', '學測資料暫時無法載入。'));
    }
  }
  function showDetail(entry, fromList = false) {
    hidePeek();
    openSheet(entry.word);
    sheet.append(node('div','word-meta',[entry.pos, entry.level ? '大考中心 · 第 '+entry.level+' 級' : ''].filter(Boolean).join('　·　')), node('p','word-meaning',entry.meaning));
    if (entry.profile) {
      sheet.append(node('h3', 'word-label', '身份與人設'));
      for (const detail of entry.profile) sheet.append(node('p', 'word-usage', detail));
      if (entry.example) sheet.append(node('h3', 'word-label', '小說原文'), node('blockquote', 'word-example', entry.example));
      const cast = node('button', 'navbtn', '本書人物字典');
      cast.type = 'button';
      cast.onclick = showCharacters;
      sheet.append(cast);
      return;
    }
    if (entry.form) sheet.append(node('p','word-meta','文中詞形　' + entry.form + ' → ' + entry.word));
    if (!entry.missing && !/角色名|地名|暱稱|姓氏|專名|人名/.test(entry.pos)) {
      const exam = node('section', 'word-exam', '');
      exam.append(node('p', 'word-exam-meta', '載入學測指標…'));
      sheet.append(exam);
      showExam(exam, entry);
    }
    if (entry.usage) {
      sheet.append(node('h3','word-label','用法與搭配'),node('p','word-usage',entry.usage));
    }
    if (entry.tokens?.length || entry.members?.length) {
      sheet.append(node('h3','word-label','逐字查看'));
      const members = entry.tokens || entry.members.map(m => m.word);
      for (const token of new Set(members)) {
        const link = node('button','word-chip',token);
        link.onclick = async () => {
          try {
            const member = await resolveWord(token,entry.example || '');
            if (link.isConnected && sheet.open) showDetail({...member,example:entry.example});
          } catch { window.NovelReader.notice('字庫未載入，請再試一次。'); }
        };
        sheet.append(link);
      }
    }
    if (entry.example) sheet.append(node('h3','word-label','小說原文'),node('blockquote','word-example',entry.example));
    if (!entry.tokens && !entry.members && !/角色名|地名|暱稱/.test(entry.pos)) {
      const dictionary = node('a','word-more',entry.missing ? '到劍橋字典查詢 ↗' : '更多釋義與例句 ↗');
      dictionary.href = 'https://dictionary.cambridge.org/dictionary/english-chinese-traditional/'+encodeURIComponent(entry.word);
      dictionary.target = '_blank'; dictionary.rel = 'noopener noreferrer'; sheet.append(dictionary);
    }
    if (entry.missing) return;
    const bar = node('div','word-actions',''), toggle = node('button','navbtn primary','');
    function refresh(){ const saved = book().some(x=>x.word===entry.word); toggle.textContent = saved ? '✓ 已收藏' : '＋ 收藏單字'; toggle.setAttribute('aria-pressed',String(saved)); }
    refresh();
    toggle.onclick = () => {
      const list = book(), exists = list.some(x=>x.word===entry.word);
      try { localStorage.setItem(storageKey,JSON.stringify(exists ? list.filter(x=>x.word!==entry.word) : [...list,entry])); refresh(); }
      catch { window.NovelReader.notice('此瀏覽器無法儲存收藏'); }
    };
    const saved = node('button','navbtn',fromList ? '返回單字本' : '我的單字本');
    saved.onclick = showBook;
    bar.append(toggle,saved); sheet.append(bar);
  }
  function showCharacters() {
    hidePeek();
    openSheet('本書人物字典');
    const chapter = window.NovelReader.getChapter();
    sheet.append(node('p', 'word-meta', '顯示至第 ' + chapter + ' 章已揭露的人物資料'));
    for (const entry of availableCharacters(chapter)) {
      const row = node('button', 'word-saved', '');
      row.type = 'button';
      row.append(node('strong', '', entry.word), node('span', '', entry.meaning + ' · 第 ' + entry.firstChapter + ' 章起'));
      row.onclick = () => showDetail(entry);
      sheet.append(row);
    }
  }
  function showBook() {
    hidePeek();
    openSheet('我的單字本');
    const saved = book().reverse();
    sheet.append(node('p','word-meta',saved.length+' 筆收藏 · 儲存在此瀏覽器'));
    if (!saved.length) sheet.append(node('p','word-usage','連點兩下正文中的英文，再點中文釋義，就能把它收藏在這裡。'));
    for (const entry of saved) {
      const row = node('button','word-saved','');
      row.append(node('strong','',entry.word), node('span','',entry.meaning));
      row.onclick = () => showDetail(entry,true); sheet.append(row);
    }
  }
  reader.addEventListener('pointerdown', event => {
    pressed = {word:event.target.closest('.lookup-word'),time:performance.now(),x:event.clientX,y:event.clientY};
  });
  reader.addEventListener('pointercancel', () => { pressed = previousTap = null; });
  reader.addEventListener('pointerup', event => {
    const word = event.target.closest('.lookup-word'), now = performance.now();
    if (!word || pressed?.word!==word || now-pressed.time>450 || Math.hypot(event.clientX-pressed.x,event.clientY-pressed.y)>12) { previousTap = null; return; }
    if (previousTap?.word===word && now-previousTap.time<450) {
      showPeek(word); getSelection()?.removeAllRanges();
    } else previousTap = {word,time:now};
    pressed = null;
  });
  reader.addEventListener('dblclick', event => {
    const word = event.target.closest('.lookup-word');
    if (word) { event.preventDefault(); showPeek(word); getSelection()?.removeAllRanges(); }
  });
  reader.addEventListener('keydown', event => {
    if (cards.has(event.target) && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      const next = event.key==='ArrowRight' ? event.target.nextElementSibling : event.target.previousElementSibling;
      if (cards.has(next)) { event.preventDefault(); event.target.tabIndex=-1; next.tabIndex=0; next.focus(); }
    }
    if (cards.has(event.target) && ['Enter',' '].includes(event.key)) {
      event.preventDefault(); showPeek(event.target); peek.focus({preventScroll:true});
    }
  });
  peek.onclick = () => { if (active?.meaning) showDetail(active); else if (active) active.expand=true; };
  sheet.onclick = event => {
    if(event.target!==sheet) return;
    const r=sheet.getBoundingClientRect();
    if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) sheet.close();
  };
  document.addEventListener('pointerdown',event => { if(anchor && event.target!==peek && !anchor.contains(event.target)) hidePeek(); });
  document.addEventListener('keydown',event => { if(event.key==='Escape' && anchor) {const word=anchor;hidePeek();word.focus({preventScroll:true});} });
  document.addEventListener('selectionchange', () => {
    if (!observer || !deferredParagraphs.size || !getSelection()?.isCollapsed) return;
    for (const paragraph of deferredParagraphs) {
      observer.unobserve(paragraph);
      observer.observe(paragraph);
    }
    deferredParagraphs.clear();
  });
  for (const event of ['scroll','resize','hashchange']) window.addEventListener(event, hidePeek,{passive:true});
  document.querySelectorAll('.open-wordbook').forEach(button => button.onclick = showBook);
  document.querySelectorAll('.open-characters').forEach(button => button.onclick = showCharacters);
  window.NovelWords = {decorate, reset};
})();
