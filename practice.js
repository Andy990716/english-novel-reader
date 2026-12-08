(() => {
  'use strict';
  const sources = new URL('study.html', document.currentScript.src);
  const host = document.getElementById('chapterPractice');
  const shortcut = document.getElementById('practiceShortcut');
  const book = document.documentElement.dataset.book;
  const labels = ['A', 'B', 'C', 'D'];
  let cleanup;

  function clear() {
    cleanup?.();
    cleanup = undefined;
    host.replaceChildren();
    host.hidden = true;
    shortcut.hidden = true;
    shortcut.onclick = null;
  }

  function records(chapter) {
    let offset = 0;
    const questions = [];
    for (const part of chapter.parts) {
      for (const item of part.practice || []) {
        const line = part.paragraphs.findIndex(text => text.includes(item.quote));
        if (line < 0) continue;
        const id = JSON.stringify([item.quote, item.question, item.answer]);
        questions.push({ ...item, id, paragraph: offset + line });
      }
      offset += part.paragraphs.length;
    }
    return questions;
  }

  function readHistory(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      return new Map(Array.isArray(saved) ? saved.filter(row =>
        Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'boolean') : []);
    } catch {
      return new Map();
    }
  }

  function shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function mount(chapter) {
    clear();
    const questions = records(chapter);
    if (!questions.length) return;

    const make = window.NovelReader.make;
    const key = 'novel-reader-practice-v1-' + book + '-' + chapter.id;
    let history = readHistory(key);
    let session, sourceParagraph;
    let savedLocally = true;

    const button = (label, action, style = 'navbtn') => {
      const control = make('button', style, label);
      control.type = 'button';
      control.onclick = action;
      return control;
    };
    const dialog = make('dialog', 'practice-dialog');
    dialog.setAttribute('aria-labelledby', 'practiceDialogTitle');
    const returnButton = button('↩ 回到練習', resume, 'navbtn primary practice-return');
    returnButton.hidden = true;
    document.body.append(dialog, returnButton);

    const heading = make('h3', '', '本章學測練習');
    const detail = make('p', 'practice-detail', '用本章原句練詞性、搭配、文法和篇章理解。');
    const stat = make('p', 'practice-stat');
    const actions = make('div', 'practice-actions');
    const play = button('開始練習', resume, 'navbtn primary');
    const retry = button('重練錯題', () => begin(incorrect()));
    actions.append(play, retry);
    const description = make('div', 'practice-description');
    description.append(heading, detail, stat);
    host.append(description, actions);
    host.hidden = false;
    shortcut.onclick = resume;
    shortcut.hidden = false;

    function incorrect() {
      return questions.filter(item => history.get(item.id) === false);
    }

    function updatePanel() {
      const done = questions.filter(item => history.has(item.id)).length;
      const missed = incorrect().length;
      const inProgress = session && session.index < session.round.length;
      play.textContent = inProgress ? '繼續練習' :
        done === questions.length ? '再練一輪' : done ? '練剩下的題目' : '開始練習';
      retry.hidden = !missed;
      retry.textContent = '重練錯題（' + missed + '）';
      stat.textContent = done ? '已作答 ' + done + '/' + questions.length + ' 題 · ' + missed + ' 題待複習' :
        '共 ' + questions.length + ' 題';
      if (!savedLocally) stat.textContent += ' · 本次進度只保留在頁面中';
    }

    function begin(items) {
      if (!items.length) return;
      session = { index: 0, round: items.map(question => ({
        question, choices: shuffled([question.answer, ...question.distractors])
      })) };
      updatePanel();
      resume();
    }

    function resume() {
      if (!session || session.index === session.round.length) {
        const remaining = questions.filter(item => !history.has(item.id));
        begin(remaining.length ? remaining : questions);
        return;
      }
      sourceParagraph?.classList.remove('practice-target');
      sourceParagraph = undefined;
      returnButton.hidden = true;
      render();
      if (!dialog.open) dialog.showModal();
      dialog.querySelector('h2')?.focus({ preventScroll: true });
    }

    function remember(item, correct) {
      // Merge each answer with those recorded in another tab since this chapter opened.
      if (savedLocally) history = readHistory(key);
      history.set(item.id, correct);
      try { localStorage.setItem(key, JSON.stringify([...history])); }
      catch { savedLocally = false; }
      updatePanel();
    }

    function jump(item) {
      const paragraph = document.querySelector('#reader p[data-paragraph="' + item.paragraph + '"]');
      if (!paragraph) return;
      sourceParagraph = paragraph;
      dialog.close();
      requestAnimationFrame(() => {
        if (sourceParagraph !== paragraph || !paragraph.isConnected) return;
        paragraph.classList.add('practice-target');
        paragraph.tabIndex = -1;
        paragraph.focus({ preventScroll: true });
        paragraph.scrollIntoView({ block: 'center', behavior: 'instant' });
        returnButton.hidden = false;
      });
    }

    function showAnswer(item, selection) {
      const correct = selection === item.answer;
      const result = make('div', 'practice-feedback');
      result.tabIndex = -1;
      result.append(make('h3', '', correct ? '答對了' : '正解是 ' + item.answer));
      const original = make('blockquote', 'practice-quote', item.quote);
      original.lang = 'en';
      result.append(original, make('p', '', item.explanation));
      const review = make('div', 'practice-review');
      review.append(button('回正文看上下文', () => jump(item)));
      if (item.study) {
        const url = new URL(sources);
        url.searchParams.set('note', item.study);
        const link = make('a', 'navbtn', '看相關考點');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        review.append(link);
      }
      result.append(review);
      return result;
    }

    function render() {
      const { index, round } = session;
      const step = round[index];
      const title = make('h2', '', step ? '本章學測練習' : '這輪練習完成');
      title.id = 'practiceDialogTitle';
      title.tabIndex = -1;
      const close = button('×', () => dialog.close(), 'practice-close');
      close.setAttribute('aria-label', '關閉練習');
      const header = make('header', 'practice-heading');
      const body = make('div', 'practice-body');
      header.append(title, close);
      dialog.replaceChildren(header, body);
      if (!step) {
        const missed = round.filter(entry => entry.selection !== entry.question.answer).map(entry => entry.question);
        body.append(make('p', 'practice-score', '答對 ' + (round.length - missed.length) + '/' + round.length + ' 題'),
          make('p', 'practice-detail', missed.length ? '可以再做一次這輪答錯的題目。' : '這輪每一題都答對了。'));
        const end = make('div', 'practice-actions practice-footer');
        if (missed.length) end.append(button('重練這輪錯題', () => begin(missed), 'navbtn primary'));
        end.append(button('關閉練習', () => dialog.close()));
        dialog.append(end);
        return;
      }

      const { question } = step;
      const task = make('p', 'practice-task', question.question || '選出最適合填入原句的選項。');
      const quote = make('blockquote', 'practice-quote');
      quote.lang = 'en';
      if (question.question) {
        quote.textContent = question.quote;
      } else {
        const [before, after] = question.quote.split(question.answer);
        const blank = make('span', 'practice-blank', '______');
        blank.setAttribute('aria-label', '空格');
        quote.append(before, blank, after);
      }
      const progress = make('div', 'practice-progress', '第 ' + (index + 1) + '/' + round.length + ' 題 · ' + question.kind);
      body.append(progress, task, quote);

      const field = make('fieldset', 'practice-choices');
      field.append(make('legend', 'practice-sr-only', '答案選項'));
      const submitted = step.selection !== undefined;
      const confirm = button('確認答案', () => {
        if (step.selection !== undefined || !step.choice) return;
        step.selection = step.choice;
        remember(question, step.selection === question.answer);
        render();
        dialog.querySelector('.practice-feedback')?.focus();
      }, 'navbtn primary');
      confirm.disabled = !step.choice;
      step.choices.forEach((choice, i) => {
        const option = make('label', 'practice-choice');
        const radio = make('input');
        radio.type = 'radio';
        radio.name = 'practice-option';
        radio.checked = choice === step.choice;
        radio.disabled = submitted;
        radio.addEventListener('change', () => { step.choice = choice; confirm.disabled = false; });
        if (submitted && choice === question.answer) option.dataset.result = 'correct';
        else if (submitted && choice === step.selection) option.dataset.result = 'incorrect';
        const label = make('span', 'practice-choice-letter', labels[i]);
        label.setAttribute('aria-hidden', 'true');
        const text = make('span', 'practice-choice-text', choice);
        if (!/[\u3400-\u9fff]/.test(choice)) text.lang = 'en';
        option.append(radio, label, text);
        field.append(option);
      });
      body.append(field);
      const footer = make('div', 'practice-actions practice-footer');
      if (submitted) {
        body.append(showAnswer(question, step.selection));
        footer.append(button(index === round.length - 1 ? '看本輪結果' : '下一題', () => {
          session.index++;
          updatePanel();
          render();
          dialog.querySelector('h2')?.focus({ preventScroll: true });
        }, 'navbtn primary'));
      } else {
        footer.append(confirm);
      }
      dialog.append(footer);
    }

    cleanup = () => {
      sourceParagraph?.classList.remove('practice-target');
      sourceParagraph = undefined;
      if (dialog.open) dialog.close();
      dialog.remove();
      returnButton.remove();
    };
    updatePanel();
  }

  window.NovelPractice = { mount, clear };
})();
