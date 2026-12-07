(() => {
  'use strict';
  const bankURL = new URL('wordbank.json?v=1', document.currentScript.src);
  const storageKey = 'novel-reader-wordbook-v1';
  const reader = document.getElementById('reader');
  const hint = document.getElementById('lookupHint');
  const peek = document.createElement('button');
  peek.type = 'button';
  peek.className = 'word-peek';
  peek.hidden = true;
  document.body.append(peek);
  const sheet = document.createElement('dialog');
  sheet.className = 'word-sheet';
  sheet.setAttribute('aria-labelledby', 'wordSheetTitle');
  document.body.append(sheet);
  let bankPromise, anchor, active, previousTap, pressed;
  // Inflected forms share one card. Match phrases before individual headwords.
  const phraseRules = [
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
    const entry = {word, meaning, usage, pos:'片語'};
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
  function getBank() {
    if (!bankPromise) bankPromise = fetch(bankURL).then(response => {
      if (!response.ok) throw new Error('wordbank');
      return response.json();
    }).catch(error => { bankPromise = null; throw error; });
    return bankPromise;
  }
  function chapterRules(chapter) {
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
    return rules.concat(Array.from(extra.values()));
  }
  function annotate(p, bank, patterns) {
    const text = p.textContent, hits = [];
    for (const {pattern, entry} of patterns) {
      for (const m of text.matchAll(pattern)) hits.push({start:m.index, end:m.index+m[0].length, entry});
    }
    for (const m of text.matchAll(/[A-Za-zÀ-ž]+(?:[-’'][A-Za-zÀ-ž]+)*/g)) {
      let surface = m[0].toLowerCase().replace(/['’]s$/, '');
      // Hyphenated compounds may themselves be listed, or contain eligible words.
      const chunks = Object.hasOwn(bank.entries,surface) ? [surface] : surface.split('-');
      let start = m.index;
      for (const chunk of chunks) {
        const word = Object.hasOwn(bank.forms,chunk) ? bank.forms[chunk] : chunk;
        if (Object.hasOwn(bank.entries,word)) {
          const [level,pos,meaning,usage] = bank.entries[word];
          let gloss = meaning;
          if (word === 'bound' && /system|mask|bound to (you|him)/i.test(text)) gloss = '已綁定、連結在一起';
          if (word === 'arms' && !/take up arms|arms race|arms trade/i.test(text)) { start += chunk.length+1; continue; }
          if (word === 'broke' && /broke (into|out|through|up|down|off)/i.test(text)) { start += chunk.length+1; continue; }
          if (word === 'offering' && /offering him advice/i.test(text)) { start += chunk.length+1; continue; }
          hits.push({start,end:start+chunk.length,entry:{word,level,pos,meaning:gloss,usage}});
        }
        start += chunk.length+1;
      }
    }
    hits.sort((a,b) => a.start-b.start || b.end-a.end);
    let offset = 0;
    const fragment = document.createDocumentFragment();
    for (const hit of hits) {
      if (hit.start < offset) continue;
      fragment.append(text.slice(offset,hit.start));
      const word = node('span','lookup-word',text.slice(hit.start,hit.end));
      word.tabIndex = 0;
      word.setAttribute('role','button');
      word.setAttribute('aria-haspopup','dialog');
      if (!hit.entry.level) {
        const members = hits.filter(h => h.entry.level && h.start >= hit.start && h.end <= hit.end);
        cards.set(word,{...hit.entry,members:members.map(h => h.entry)});
      } else cards.set(word,hit.entry);
      fragment.append(word);
      offset = hit.end;
    }
    if (offset) { fragment.append(text.slice(offset)); p.replaceChildren(fragment); }
  }
  async function decorate(paragraphs,chapter) {
    hidePeek();
    try {
      const bank = await getBank();
      const patterns = chapterRules(chapter);
      for (const p of paragraphs) if (p.isConnected) annotate(p,bank,patterns);
    } catch { if (paragraphs[0]?.isConnected) hint.textContent = '字庫暫時無法載入，重新整理可再試一次。'; }
  }
  function hidePeek() {
    anchor?.classList.remove('lookup-active');
    anchor = null;
    peek.hidden = true;
    previousTap = null;
  }
  function showPeek(word) {
    hidePeek();
    anchor = word;
    const entry = cards.get(word);
    active = {...entry, example:word.closest('p').textContent};
    anchor.classList.add('lookup-active');
    peek.textContent = entry.meaning.split('；').slice(0,2).join('；').split('、').slice(0,3).join('、');
    peek.setAttribute('aria-label',peek.textContent + '，展開用法與搭配');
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
  function showDetail(entry, fromList = false) {
    hidePeek();
    openSheet(entry.word);
    sheet.append(node('div','word-meta',[entry.pos, entry.level ? '大考中心 · 第 '+entry.level+' 級' : '常用搭配'].join('　·　')), node('p','word-meaning',entry.meaning));
    if (entry.usage) {
      sheet.append(node('h3','word-label','用法與搭配'),node('p','word-usage',entry.usage));
    }
    if (entry.members?.length) {
      sheet.append(node('h3','word-label','片語中的單字'));
      for (const member of entry.members) {
        const link = node('button','navbtn',member.word + ' · 第 ' + member.level + ' 級');
        link.onclick = () => showDetail({...member,example:entry.example});
        sheet.append(link);
      }
    }
    if (entry.example) sheet.append(node('h3','word-label','小說原文'),node('blockquote','word-example',entry.example));
    if (entry.level) {
      const dictionary = node('a','word-more','更多釋義與例句 ↗');
      dictionary.href = 'https://dictionary.cambridge.org/dictionary/english-chinese-traditional/'+encodeURIComponent(entry.word);
      dictionary.target = '_blank'; dictionary.rel = 'noopener noreferrer'; sheet.append(dictionary);
    }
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
  function showBook() {
    hidePeek();
    openSheet('我的單字本');
    const saved = book().reverse();
    sheet.append(node('p','word-meta',saved.length+' 筆收藏 · 儲存在此瀏覽器'));
    if (!saved.length) sheet.append(node('p','word-usage','連點兩下正文中有點線的詞，再點中文釋義，就能把它收藏在這裡。'));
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
    if (cards.has(event.target) && ['Enter',' '].includes(event.key)) {
      event.preventDefault(); showPeek(event.target); peek.focus({preventScroll:true});
    }
  });
  peek.onclick = () => showDetail(active);
  sheet.onclick = event => {
    if(event.target!==sheet) return;
    const r=sheet.getBoundingClientRect();
    if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) sheet.close();
  };
  document.addEventListener('pointerdown',event => { if(anchor && event.target!==peek && !anchor.contains(event.target)) hidePeek(); });
  document.addEventListener('keydown',event => { if(event.key==='Escape' && anchor) {const word=anchor;hidePeek();word.focus({preventScroll:true});} });
  for (const event of ['scroll','resize','hashchange']) window.addEventListener(event, hidePeek,{passive:true});
  document.querySelectorAll('.open-wordbook').forEach(button => button.onclick = showBook);
  window.NovelWords = {decorate};
})();
