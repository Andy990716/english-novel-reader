(() => {
  'use strict';
  const book = document.documentElement.dataset.book;
  const key = 'novel-reader-continuation-mail-v1';
  const panel = document.getElementById('continuation');
  const gmail = document.getElementById('requestChapters');
  const app = document.getElementById('requestInApp');
  const settings = document.getElementById('mailSettings');
  const hint = document.getElementById('mailHint');
  const dialog = document.createElement('dialog');
  dialog.className = 'mail-dialog';
  dialog.setAttribute('aria-labelledby', 'mailDialogTitle');
  dialog.innerHTML = `
    <form>
      <h2 id="mailDialogTitle">章末續翻信箱</h2>
      <p class="muted">使用續翻任務已綁定的兩個信箱。兩本書共用這組設定。</p>
      <label>寄件 Gmail<input type="email" name="sender" required autocomplete="off" spellcheck="false"></label>
      <label>收件 Gmail<input type="email" name="recipient" required autocomplete="off" spellcheck="false"></label>
      <p class="muted">地址儲存在這個瀏覽器。讀完後開啟 Gmail，就會帶入本書及章號。</p>
      <div class="mail-actions"><button type="button" class="navbtn">取消</button><button class="navbtn primary">使用這組信箱</button></div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const {sender, recipient} = form.elements;
  let profile, chapter, targets = [];

  function valid(pair) {
    const address = /^[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}$/i;
    return pair && address.test(pair.from) && address.test(pair.to) &&
      pair.from.toLowerCase() !== pair.to.toLowerCase();
  }

  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (valid(saved)) profile = saved;
  } catch (_) {}

  function refresh() {
    const ready = Boolean(profile && targets.length);
    gmail.hidden = app.hidden = !ready;
    settings.textContent = profile ? '信箱設定' : '設定續翻信箱';
    hint.textContent = profile ? 'Gmail 會填好書名代號和章號。按「傳送」後，任務會檢查並續翻缺少的章節。'
      : '先連結本機的續翻信箱，之後可直接送出章節通知。';
    if (!ready) {
      gmail.removeAttribute('href');
      app.removeAttribute('href');
      return;
    }
    const subject = 'Novel English｜讀完章節';
    const body = JSON.stringify({type: 'novel.chapter_finished', book, chapter});
    const url = new URL('https://mail.google.com/mail/');
    url.search = new URLSearchParams({authuser: profile.from, view: 'cm', fs: '1', to: profile.to, su: subject, body});
    gmail.href = url.href;
    gmail.textContent = '讀完了，續翻第 ' + targets.join('、') + ' 章';
    app.href = 'mailto:' + encodeURIComponent(profile.to).replace('%40', '@') +
      '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    app.title = '請用 ' + profile.from + ' 寄出';
  }

  function edit(pair) {
    sender.value = pair?.from || '';
    recipient.value = pair?.to || '';
    recipient.setCustomValidity('');
    if (!dialog.open) dialog.showModal();
  }

  settings.onclick = () => edit(profile);
  dialog.querySelector('[type="button"]').onclick = () => dialog.close();
  form.oninput = () => recipient.setCustomValidity('');
  form.onsubmit = event => {
    event.preventDefault();
    const pair = {from: sender.value.trim(), to: recipient.value.trim()};
    if (!valid(pair)) {
      recipient.setCustomValidity('請填寫任務綁定的兩個不同信箱。');
      recipient.reportValidity();
      return;
    }
    profile = pair;
    let notice = '已儲存續翻信箱。';
    try { localStorage.setItem(key, JSON.stringify(profile)); }
    catch (_) { notice = '這次閱讀已連結信箱。瀏覽器暫時無法儲存設定。'; }
    dialog.close();
    refresh();
    window.NovelReader.notice(notice);
  };

  // Personal setup links keep addresses in the fragment, outside HTTP requests.
  // A link can prefill the form. Only submitting the form saves the addresses.
  function openSetupLink() {
    const match = location.hash.match(/^#chapter-([1-9]\d{0,3})\?(.+)$/);
    if (!match) return;
    const params = new URLSearchParams(match[2]);
    if (!params.has('mail')) return;
    const pair = {from: params.get('from'), to: params.get('to')};
    history.replaceState(null, '', '#chapter-' + match[1]);
    if (valid(pair) && (profile?.from !== pair.from || profile?.to !== pair.to)) edit(pair);
  }

  window.NovelContinuation = {
    hide() {
      targets = [];
      chapter = null;
      panel.hidden = true;
      gmail.removeAttribute('href');
      app.removeAttribute('href');
    },
    show(id, catalog) {
      chapter = id;
      targets = [id + 1, id + 2].filter(n => !catalog.some(item => item.id === n));
      panel.hidden = targets.length === 0;
      refresh();
    }
  };
  openSetupLink();
  window.addEventListener('hashchange', openSetupLink);
})();
