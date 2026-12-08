(() => {
  'use strict';
  const query = document.getElementById('study-query');
  const filters = document.getElementById('study-filters');
  const status = document.getElementById('study-status');
  const list = document.getElementById('study-results');
  const more = document.getElementById('study-more');
  const pageSize = 24;
  let requestedNote = new URLSearchParams(location.search).get('note');
  let filter = '全部';
  let limit = pageSize;
  let entries = [];
  let sources = {};
  let exams;

  function el(tag, className, text = '') {
    const item = document.createElement(tag);
    item.className = className;
    item.textContent = text;
    return item;
  }

  function link(title, href) {
    const item = el('a', '', title);
    item.href = href;
    item.target = '_blank';
    item.rel = 'noopener noreferrer';
    return item;
  }

  async function json(path) {
    const response = await fetch(path, {cache: 'no-cache'});
    if (!response.ok) throw new Error(path);
    return response.json();
  }

  function normalize(text) {
    return text.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'");
  }

  function card(data) {
    const {term, role, meaning, usage, kind, references, examWord, questions} = data;
    const item = el('details', 'bank-card');
    item.open = data.id === requestedNote;
    const summary = el('summary', '');
    const heading = el('span', 'bank-heading', term);
    summary.append(heading, el('span', 'bank-tag', questions.length ? '真題正解' : kind),
      el('span', 'bank-role', role), el('span', 'bank-meaning', meaning));
    const body = el('div', 'bank-details');
    body.append(el('p', '', usage));
    if (questions.length) {
      const reports = el('p', 'bank-links');
      reports.append(el('span', '', '正解詞或片語　' + examWord));
      for (const [year, number] of questions) {
        reports.append(link(year + ' 年第 ' + number + ' 題', exams.sources[year].paper));
      }
      body.append(reports);
    }
    if (references.length) {
      const refs = el('div', 'bank-links');
      for (const key of references) refs.append(link(...sources[key]));
      body.append(refs);
    }
    item.append(summary, body);
    return item;
  }

  function render() {
    const tokens = normalize(query.value).trim().split(/\s+/).filter(Boolean);
    const matches = requestedNote ? entries.filter(entry => entry.id === requestedNote) :
      entries.filter(entry => (filter === '全部' ||
        (filter === '真題' ? entry.questions.length : filter === entry.kind)) &&
        tokens.every(token => entry.search.includes(token)));
    status.textContent = matches.length ? '找到 ' + matches.length + ' 個考點' : '找不到相符的考點。';
    list.replaceChildren(...matches.slice(0, limit).map(card));
    more.hidden = matches.length <= limit;
  }

  Promise.all([json('dictionary/study.json'), json('dictionary/study-sources.json'), json('dictionary/gsat.json')])
    .then(([bank, references, examIndex]) => {
      sources = references;
      exams = examIndex;
      entries = Object.entries(bank).map(([id, [term, role, meaning, usage, meta = {}]]) => {
        const kind = meta.kind || (/句型|文法/.test(role) ? '文法' : /／.*名詞|／.*形容詞/.test(role) ? '詞性' : '搭配');
        const questions = meta.exam && Object.hasOwn(exams.correct, meta.exam) ? exams.correct[meta.exam] : [];
        return {id, term, role, meaning, usage, kind, references: meta.sources || [], examWord: meta.exam,
          questions, search: normalize([term, role, meaning, usage, kind, meta.exam].join(' '))};
      });
      const used = new Set(entries.flatMap(entry => entry.references));
      const citations = document.getElementById('study-sources');
      for (const [key, info] of Object.entries(sources)) {
        if (!used.has(key)) continue;
        const row = el('li', '');
        row.append(link(...info));
        citations.append(row);
      }
      const linked = entries.find(entry => entry.id === requestedNote);
      if (linked) query.value = linked.term;
      else requestedNote = null;
      query.addEventListener('input', () => {
        requestedNote = null;
        limit = pageSize;
        render();
      });
      filters.addEventListener('click', event => {
        const button = event.target.closest('button[data-filter]');
        if (!button) return;
        if (requestedNote) query.value = '';
        requestedNote = null;
        filter = button.dataset.filter;
        limit = pageSize;
        for (const option of filters.children) option.setAttribute('aria-pressed', String(option === button));
        render();
      });
      more.addEventListener('click', () => {
        const previous = list.children.length;
        limit += pageSize;
        render();
        list.children[previous]?.querySelector('summary')?.focus();
      });
      render();
    }).catch(() => { status.textContent = '考點庫暫時無法載入，請重新整理頁面。'; });
})();
