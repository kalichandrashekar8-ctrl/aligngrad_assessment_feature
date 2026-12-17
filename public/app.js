// AlignGrad Assessment: candidate test screen, proctoring and admin view.
{
  const DEMO = typeof window.DEMO_API === 'function';
  const $ = id => document.getElementById(id);
  const app = $('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* storage blocked */ } }
  };

  async function api(route, body, admin) {
    if (DEMO) return window.DEMO_API(route, body || {}, admin);
    const headers = { 'content-type': 'application/json' };
    if (admin) headers['x-admin-password'] = admin;
    const r = await fetch('/api/' + route, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
    return d;
  }

  const S = { token: store.get('ag-token'), adminPw: store.get('ag-admin') };
  let T = null; // the running test
  const guard = { on: false, away: false, awayAt: 0, blurTimer: 0 };

  const setTop = html => { $('top-right').innerHTML = html; };
  const fmtClock = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  const initials = s => { const w = String(s).split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase(); };

  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function showOverlay(html, calm) {
    const o = $('overlay');
    o.innerHTML = html;
    o.classList.toggle('calm', !!calm);
    o.hidden = false;
  }
  function hideOverlay() { $('overlay').hidden = true; $('overlay').innerHTML = ''; }

  function fatal(msg) {
    setTop('');
    app.innerHTML = `<section class="band"><div class="panel" style="max-width:640px;margin:0 auto"><h2>Something is not right</h2><p>${esc(msg)}</p><button class="btn" id="f-home">Back to jobs</button></div></section>`;
    $('f-home').onclick = () => { S.token = null; store.set('ag-token', null); home(); };
  }

  // ---------- landing: stands in for AlignGrad's Apply button ----------
  const GUARDS = [
    ['Full screen only', 'Leaving full screen counts as a warning and the test asks to go back.'],
    ['Tab and window checks', 'Switching tabs or apps is recorded. The third warning submits the test.'],
    ['No copy or paste', 'Copy, paste, right-click and developer shortcuts are blocked and logged.'],
    ['Shuffled questions', 'Each candidate gets different questions from a bank, with options in a new order.'],
    ['Server-side timer', 'The clock runs on the server, so changing the computer’s time does nothing.'],
    ['One attempt, one window', 'One attempt per job, and only the newest window can answer.']
  ];

  async function home() {
    document.body.classList.remove('recruiter');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    setTop('');
    let jobs;
    try { jobs = await api('jobs'); } catch (e) { return fatal(e.message); }
    let pick = jobs[0] && jobs[0].id;
    app.innerHTML = `
      <section class="band hero">
        <div>
          <h1>Apply, then <b>prove your skills</b> in one short test</h1>
          <p class="mute">Choose a job and enter your details. The assessment runs in full screen and checks for tab switching, copying and pasting.</p>
          <div class="jobs" id="jobs">${jobs.map(j => `
            <button type="button" class="job" data-id="${esc(j.id)}" aria-pressed="${j.id === pick}">
              <span class="ic">${esc(initials(j.skill))}</span>
              <span><span class="t">${esc(j.title)}</span><span class="c">${esc(j.company)} · ${j.count} questions · ${j.minutes} min</span></span>
            </button>`).join('')}</div>
          <p class="demo-note">Sample jobs. On the live site, students arrive here straight from the Apply button on AlignGrad.</p>
        </div>
        <form class="panel" id="apply-form" novalidate>
          <h2>Start your assessment</h2>
          <p class="mute">You get one attempt for each job.</p>
          <label for="ap-name">Full name</label>
          <input id="ap-name" name="name" autocomplete="name" required>
          <label for="ap-email">Email</label>
          <input id="ap-email" name="email" type="email" autocomplete="email" required>
          <p class="err" id="ap-err"></p>
          <button class="btn" id="ap-go" style="width:100%">Apply and continue</button>
          <p class="mute small" style="margin:12px 0 0">Recruiter? <button type="button" class="link" id="to-admin">Open the results page</button></p>
        </form>
      </section>
      <section class="band">
        <h2>How the test stays fair</h2>
        <div class="guards">${GUARDS.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('')}</div>
      </section>`;

    $('jobs').querySelectorAll('.job').forEach(btn => btn.onclick = () => {
      pick = btn.dataset.id;
      $('jobs').querySelectorAll('.job').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    });
    $('to-admin').onclick = () => admin();
    $('apply-form').onsubmit = async e => {
      e.preventDefault();
      $('ap-go').disabled = true;
      $('ap-err').textContent = '';
      try {
        const r = await api('apply', { name: $('ap-name').value, email: $('ap-email').value, jobId: pick });
        S.token = r.token;
        store.set('ag-token', r.token);
        rules();
      } catch (err) {
        $('ap-err').textContent = err.message;
        $('ap-go').disabled = false;
      }
    };
  }

  // ---------- rules and consent ----------
  async function rules() {
    document.body.classList.remove('recruiter');
    setTop('');
    let s;
    try { s = await api('session', { token: S.token }); } catch (e) { return fatal(e.message); }
    if (s.status === 'submitted') return done(s.endReason, 'You have already completed this assessment.');
    const resume = s.status === 'in_progress';
    app.innerHTML = `
      <section class="band"><div class="panel" style="max-width:780px;margin:0 auto">
        <p class="mute" style="margin:0">${esc(s.job.company)}</p>
        <h1 style="font-size:clamp(28px,4vw,40px);font-weight:600">${esc(s.job.title)} assessment</h1>
        <p>Hi ${esc(s.name)}. ${resume
          ? '<b>Your test is already running.</b> The timer did not stop, so go back in now.'
          : `You have <b>${s.job.minutes} minutes</b> for <b>${s.job.count} questions</b>. The timer starts when you press Start and cannot be paused.`}</p>
        <ul class="rules">
          <li><b>Stay in full screen.</b>Leaving full screen is recorded as a warning.</li>
          <li><b>Do not switch tabs, windows or apps.</b>Each time you leave is a warning. On warning ${s.maxStrikes}, the test is submitted automatically.</li>
          <li><b>Copy, paste and right-click are turned off.</b>Every attempt is recorded for the recruiter.</li>
          <li><b>Your answers save as you go.</b>The test submits itself when the time runs out.</li>
          <li><b>Use one window.</b>Refreshing does not pause the timer, and opening the test elsewhere closes this window.</li>
        </ul>
        <label class="check" for="agree"><input type="checkbox" id="agree"><span>I will take this test on my own, without other tabs, apps, notes or help from anyone.</span></label>
        <p class="err" id="st-err"></p>
        <button class="btn" id="start" disabled>${resume ? 'Return to the test' : 'Start in full screen'}</button>
      </div></section>`;
    $('agree').onchange = () => { $('start').disabled = !$('agree').checked; };
    $('start').onclick = async () => {
      $('start').disabled = true;
      const fs = enterFs(); // must start inside the click
      try {
        const d = await api('start', { token: S.token });
        startTest(d, await fs);
      } catch (e) {
        exitFs();
        $('st-err').textContent = e.message;
        $('start').disabled = false;
      }
    };
  }

  async function enterFs() {
    const el = document.documentElement;
    if (!el.requestFullscreen) return false;
    try { await el.requestFullscreen({ navigationUI: 'hide' }); return true; } catch { return false; }
  }
  function exitFs() { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); }

  // ---------- the test ----------
  function startTest(d, fsOk) {
    T = {
      q: d.questions, ans: Object.assign({}, d.answers), idx: 0, clientId: d.clientId,
      deadline: d.deadline, offset: d.serverNow - Date.now(),
      strikes: d.strikes, max: d.maxStrikes, fsOk, fsActive: !!document.fullscreenElement, ended: false, timer: 0
    };
    const firstOpen = T.q.findIndex(q => !(q.id in T.ans));
    T.idx = firstOpen < 0 ? 0 : firstOpen;
    guard.on = true;
    guard.away = false;
    setTop(`<span class="strikes" id="strikes" aria-label="Warnings"></span><span class="timer" id="timer" aria-label="Time left">--:--</span>`);
    app.innerHTML = `
      <div class="test">
        <section class="panel" id="qpanel" aria-live="polite"></section>
        <aside class="side">
          <h3>Questions</h3>
          <div class="pal" id="pal"></div>
          <p class="legend">Filled squares are answered.</p>
          <button class="btn warn" id="finish">Submit test</button>
        </aside>
      </div>`;
    $('finish').onclick = confirmSubmit;
    renderQ();
    renderStrikes();
    tick();
    T.timer = setInterval(tick, 250);
    if (!fsOk) {
      report('fullscreen_unsupported', 'Browser refused full screen');
      toast('Full screen is not available here. Stay on this page until you submit.');
    }
  }

  function renderQ() {
    const q = T.q[T.idx], n = T.q.length;
    const answered = Object.keys(T.ans).length;
    $('qpanel').innerHTML = `
      <div class="qhead"><span>Question ${T.idx + 1} of ${n}</span><span id="count">${answered} of ${n} answered</span></div>
      <p class="qtext" id="qtext">${esc(q.text)}</p>
      ${q.code ? `<pre><code>${esc(q.code)}</code></pre>` : ''}
      <fieldset class="opts" aria-labelledby="qtext">${q.options.map((o, k) => `
        <label class="opt" for="opt-${k}"><input type="radio" name="opt" id="opt-${k}" value="${o.i}" ${T.ans[q.id] === o.i ? 'checked' : ''}><span>${esc(o.text)}</span></label>`).join('')}
      </fieldset>
      <p class="save" id="save"></p>
      <div class="nav">
        <button class="btn ghost" id="prev" ${T.idx ? '' : 'disabled'}>Previous</button>
        <button class="btn" id="next">${T.idx < n - 1 ? 'Next' : 'Review and submit'}</button>
      </div>`;
    $('qpanel').querySelectorAll('input[name=opt]').forEach(r => { r.onchange = () => choose(q.id, Number(r.value)); });
    $('prev').onclick = () => go(T.idx - 1);
    $('next').onclick = () => (T.idx < n - 1 ? go(T.idx + 1) : confirmSubmit());
    renderPalette();
  }

  function renderPalette() {
    $('pal').innerHTML = T.q.map((x, k) => {
      const done = x.id in T.ans;
      return `<button type="button" class="${done ? 'done' : ''} ${k === T.idx ? 'cur' : ''}" data-k="${k}" aria-label="Question ${k + 1}${done ? ', answered' : ''}">${k + 1}</button>`;
    }).join('');
    $('pal').querySelectorAll('button').forEach(b => { b.onclick = () => go(Number(b.dataset.k)); });
    const c = $('count');
    if (c) c.textContent = `${Object.keys(T.ans).length} of ${T.q.length} answered`;
  }

  function go(i) { if (i >= 0 && i < T.q.length) { T.idx = i; renderQ(); } }

  function choose(qid, choice) {
    T.ans[qid] = choice;
    renderPalette();
    saveAnswer(qid, 0);
  }

  async function saveAnswer(qid, tries) {
    const choice = T.ans[qid];
    const msg = t => { const el = $('save'); if (el && T.q[T.idx].id === qid) el.textContent = t; };
    msg('Saving…');
    try {
      await api('answer', { token: S.token, clientId: T.clientId, qid, choice });
      if (T.ans[qid] === choice) msg('Saved');
    } catch (e) {
      if (e.status === 409) return closed(e.message);
      if (tries < 3) { msg('Not saved yet. Trying again…'); setTimeout(() => !T.ended && saveAnswer(qid, tries + 1), 1500); }
      else msg('Could not save. Check your internet connection.');
    }
  }

  function tick() {
    if (!T || T.ended) return;
    const left = T.deadline - (Date.now() + T.offset);
    const s = Math.max(0, Math.ceil(left / 1000));
    const el = $('timer');
    if (el) { el.textContent = fmtClock(s); el.classList.toggle('low', s <= 60); }
    if (left <= 0) submit('time_up');
  }

  function renderStrikes() {
    if (!T) return;
    const dots = Array.from({ length: T.max }, (_, i) => `<i class="${i < T.strikes ? 'hit' : ''}"></i>`).join('');
    const label = `${T.strikes} of ${T.max} warnings`;
    ['strikes', 'wstrikes'].forEach(id => { const el = $(id); if (el) el.innerHTML = dots + ' ' + label; });
  }

  function confirmSubmit() {
    const left = T.q.length - Object.keys(T.ans).length;
    showOverlay(`
      <div class="panel" role="dialog" aria-modal="true" aria-labelledby="c-t">
        <h2 id="c-t">Submit your test?</h2>
        <p>${left ? `You have <b>${left} unanswered question${left > 1 ? 's' : ''}</b>.` : 'You have answered every question.'} You cannot change your answers after you submit.</p>
        <div class="row"><button class="btn ghost" id="c-no">Keep working</button><button class="btn warn" id="c-yes">Submit test</button></div>
      </div>`, true);
    $('c-no').onclick = hideOverlay;
    $('c-yes').onclick = () => submit('submitted');
    $('c-no').focus();
  }

  function stopTest() {
    T.ended = true;
    clearInterval(T.timer);
    guard.on = false;
    hideOverlay();
    exitFs();
  }

  async function submit(reason) {
    if (!T || T.ended) return;
    stopTest();
    try { await api('submit', { token: S.token, clientId: T.clientId, reason }); } catch { /* already closed by the server */ }
    done(reason);
  }

  function closed(msg) {
    if (!T || T.ended) return;
    stopTest();
    done('closed', msg);
  }

  function done(reason, msg) {
    setTop('');
    const bad = reason === 'too_many_violations';
    const title = bad ? 'Your test was submitted automatically'
      : reason === 'time_up' ? 'Time is up, and your answers are submitted'
      : reason === 'closed' ? 'This test is closed'
      : msg ? 'Assessment already completed' : 'Your answers are submitted';
    const text = bad ? 'You left the test window or full screen too many times. Your answers up to that point were saved, and the recruiter can see what happened.'
      : msg || 'Thank you. The recruiter will review your result and contact you through AlignGrad.';
    app.innerHTML = `
      <section class="band"><div class="panel" style="max-width:640px;margin:0 auto">
        <div class="done-mark ${bad ? 'bad' : ''}" aria-hidden="true">${bad ? '!' : '✓'}</div>
        <h1 style="font-size:clamp(28px,4vw,38px);font-weight:600">${esc(title)}</h1>
        <p>${esc(text)}</p>
        ${DEMO ? `<div class="nav"><button class="btn" id="d-admin">See the recruiter view</button><button class="btn ghost" id="d-home">Try another job</button></div>`
               : '<p class="mute">You can close this window now.</p>'}
      </div></section>`;
    if (DEMO) {
      $('d-admin').onclick = () => admin();
      $('d-home').onclick = () => { S.token = null; store.set('ag-token', null); home(); };
    }
  }

  // ---------- proctoring ----------
  function report(type, detail) {
    if (!guard.on || !T) return;
    api('event', { token: S.token, clientId: T.clientId, type, detail })
      .then(r => {
        if (!T || T.ended) return;
        T.strikes = r.strikes;
        renderStrikes();
        if (r.terminated) { stopTest(); done('too_many_violations'); }
      })
      .catch(e => { if (e.status === 409) closed(e.message); });
  }

  function warn(title, text) {
    if (!guard.on || !T) return;
    showOverlay(`
      <div class="panel" role="alertdialog" aria-modal="true" aria-labelledby="w-t">
        <h2 id="w-t">${esc(title)}</h2>
        <p>${esc(text)} This has been recorded for the recruiter.</p>
        <p class="strikes" id="wstrikes"></p>
        <p class="mute small">On warning ${T.max} your test is submitted automatically. The timer keeps running.</p>
        <div class="row"><button class="btn" id="w-back">${T.fsOk ? 'Return to full screen' : 'Return to the test'}</button></div>
      </div>`);
    renderStrikes();
    $('w-back').onclick = async () => {
      if (T && T.fsOk && !document.fullscreenElement) T.fsOk = await enterFs();
      hideOverlay();
    };
    $('w-back').focus();
  }

  function leave(why) {
    if (!guard.on || guard.away) return;
    guard.away = true;
    guard.awayAt = Date.now();
    report('left_test', why);
  }
  function back() {
    if (!guard.on || !guard.away) return;
    guard.away = false;
    report('returned', `Away for ${Math.max(1, Math.round((Date.now() - guard.awayAt) / 1000))} s`);
    warn('You left the test window', 'Switching tabs, windows or apps is not allowed.');
  }

  document.addEventListener('visibilitychange', () => (document.hidden ? leave('Switched tab or minimised the browser') : back()));
  addEventListener('blur', () => {
    clearTimeout(guard.blurTimer);
    guard.blurTimer = setTimeout(() => { if (!document.hasFocus()) leave('Clicked outside the test window'); }, 400);
  });
  addEventListener('focus', () => { clearTimeout(guard.blurTimer); back(); });
  document.addEventListener('fullscreenchange', () => {
    if (!guard.on || !T || T.ended) return;
    if (document.fullscreenElement) { T.fsActive = true; return; }
    if (!T.fsActive) return;
    T.fsActive = false;
    if (!guard.away) report('fullscreen_exit', 'Left full screen');
    warn('You left full screen', 'The test must stay in full screen.');
  });

  ['copy', 'cut', 'paste'].forEach(type => document.addEventListener(type, e => {
    if (!guard.on) return;
    e.preventDefault();
    report(type);
    toast('Copy and paste are turned off during the test.');
  }));
  document.addEventListener('contextmenu', e => {
    if (!guard.on) return;
    e.preventDefault();
    report('right_click');
    toast('Right-click is turned off during the test.');
  });
  document.addEventListener('dragstart', e => { if (guard.on) e.preventDefault(); });
  document.addEventListener('keydown', e => {
    if (!guard.on) return;
    const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const devtools = k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) || (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(k));
    const clip = mod && !e.shiftKey && ['c', 'v', 'x'].includes(k);
    const other = mod && ['u', 'p', 's', 'a', 'f'].includes(k);
    if (!devtools && !clip && !other) return;
    e.preventDefault();
    if (clip) report(k === 'c' ? 'copy' : k === 'v' ? 'paste' : 'cut', 'Keyboard shortcut');
    else report('blocked_key', (e.metaKey ? 'Cmd+' : mod ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + e.key);
    toast('That shortcut is turned off during the test.');
  });
  document.addEventListener('keyup', e => {
    if (guard.on && e.key === 'PrintScreen') { report('blocked_key', 'PrintScreen'); toast('Screenshots are recorded.'); }
  });
  addEventListener('beforeunload', e => { if (guard.on) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- admin ----------
  const STATUS = { ready: 'Not started', in_progress: 'In progress', submitted: 'Submitted', time_up: 'Time ran out', too_many_violations: 'Auto-submitted', closed: 'Closed' };
  const statusOf = r => (r.status === 'submitted' ? STATUS[r.endReason] || 'Submitted' : STATUS[r.status]);
  const EVENT_LABEL = {
    left_test: 'Left the test window', returned: 'Came back', fullscreen_exit: 'Left full screen',
    fullscreen_unsupported: 'Full screen not available', copy: 'Tried to copy', cut: 'Tried to cut', paste: 'Tried to paste',
    right_click: 'Right-clicked', blocked_key: 'Blocked shortcut', resumed: 'Reopened the test', devtools_suspected: 'Developer tools suspected'
  };
  const MAJOR = new Set(['left_test', 'fullscreen_exit']);
  const when = t => (t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');

  function admin() {
    document.body.classList.add('recruiter');
    if (!DEMO && location.pathname !== '/admin') history.replaceState(null, '', '/admin');
    if (DEMO) location.hash = 'admin';
    setTop('<button class="link" id="top-home">Candidate view</button>');
    $('top-home').onclick = () => home();
    if (S.adminPw) return adminView();
    app.innerHTML = `
      <section class="band"><form class="panel" id="adm-form" style="max-width:440px;margin:0 auto" novalidate>
        <h2>Recruiter sign in</h2>
        <label for="adm-pw">Admin password</label>
        <input id="adm-pw" type="password" autocomplete="current-password" value="${DEMO ? 'demo' : ''}">
        ${DEMO ? '<p class="mute small">The demo password is filled in for you.</p>' : ''}
        <p class="err" id="adm-err"></p>
        <button class="btn" style="width:100%">Sign in</button>
      </form></section>`;
    $('adm-form').onsubmit = async e => {
      e.preventDefault();
      const pw = $('adm-pw').value;
      try { await api('admin/check', {}, pw); S.adminPw = pw; store.set('ag-admin', pw); adminView(); }
      catch (err) { $('adm-err').textContent = err.message; }
    };
  }

  async function adminView() {
    let rows, jobs;
    try { [rows, jobs] = await Promise.all([api('admin/results', {}, S.adminPw), api('jobs')]); }
    catch (e) {
      if (e.status === 401) { S.adminPw = null; store.set('ag-admin', null); return admin(); }
      return fatal(e.message);
    }
    const fin = rows.filter(r => r.status === 'submitted');
    const avg = fin.length ? Math.round(100 * fin.reduce((s, r) => s + r.score / r.total, 0) / fin.length) : null;
    const flagged = rows.filter(r => r.integrity === 'Low' || r.integrity === 'Medium').length;
    app.innerHTML = `
      <section class="band">
        <div class="qhead"><h1 style="margin:0">Assessment results</h1><button class="btn ghost" id="refresh">Refresh</button></div>
        <div class="stats">
          <div><b>${rows.length}</b><span>candidates</span></div>
          <div><b>${fin.length}</b><span>finished</span></div>
          <div><b>${avg == null ? '–' : avg + '%'}</b><span>average score</span></div>
          <div class="${flagged ? 'hot' : ''}"><b>${flagged}</b><span>flagged for integrity</span></div>
        </div>
        <div class="panel">${rows.length ? `
          <table class="stack"><thead><tr><th>Candidate</th><th>Job</th><th>Score</th><th>Integrity</th><th>Status</th><th>Finished</th></tr></thead>
          <tbody>${rows.map((r, i) => `
            <tr data-i="${i}" tabindex="0">
              <td><b>${esc(r.name)}</b><br><span class="mute small">${esc(r.email)}</span></td>
              <td>${esc(r.job)}</td>
              <td>${r.score == null ? '–' : `${r.score} / ${r.total}`}</td>
              <td>${r.integrity ? `<span class="pill ${r.integrity}">${r.integrity}</span>` : '–'}</td>
              <td>${esc(statusOf(r))}</td>
              <td>${when(r.submittedAt)}</td>
            </tr>`).join('')}</tbody></table>
          <p class="mute small" style="margin:12px 0 0">Select a candidate to see their activity timeline and answers.</p>`
          : `<h2>No candidates yet</h2><p class="mute">When a student takes a test, their score and activity appear here.</p>`}
        </div>
        <div id="detail"></div>
      </section>
      <section class="band">
        <h2>Question bank</h2>
        <div class="stats">${jobs.map(j => `<div><b>${j.bank}</b><span>${esc(j.title)} questions · ${j.count} per test</span></div>`).join('')}</div>
        <form class="panel" id="aq" novalidate>
          <h3>Add a question</h3>
          <div class="cols">
            <div><label for="aq-job">Job</label><select id="aq-job">${jobs.map(j => `<option value="${esc(j.id)}">${esc(j.title)}</option>`).join('')}</select></div>
            <div><label for="aq-ans">Correct option</label><select id="aq-ans"><option value="0">Option A</option><option value="1">Option B</option><option value="2">Option C</option><option value="3">Option D</option></select></div>
          </div>
          <label for="aq-text">Question</label><textarea id="aq-text"></textarea>
          <label for="aq-code">Code snippet (optional)</label><textarea id="aq-code" style="font-family:'JetBrains Mono',monospace"></textarea>
          <div class="cols">${['A', 'B', 'C', 'D'].map((l, i) => `<div><label for="aq-o${i}">Option ${l}</label><input id="aq-o${i}"></div>`).join('')}</div>
          <p class="err" id="aq-err"></p>
          <button class="btn">Add question</button>
        </form>
      </section>`;
    $('refresh').onclick = adminView;
    app.querySelectorAll('tbody tr').forEach(tr => {
      const open = () => showDetail(rows[Number(tr.dataset.i)]);
      tr.onclick = open;
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    });
    $('aq').onsubmit = async e => {
      e.preventDefault();
      const err = $('aq-err');
      err.style.color = '';
      try {
        const r = await api('admin/question', {
          jobId: $('aq-job').value, text: $('aq-text').value, code: $('aq-code').value,
          options: [0, 1, 2, 3].map(i => $('aq-o' + i).value), answer: Number($('aq-ans').value)
        }, S.adminPw);
        ['aq-text', 'aq-code', 'aq-o0', 'aq-o1', 'aq-o2', 'aq-o3'].forEach(id => { $(id).value = ''; });
        const job = jobs.find(j => j.id === $('aq-job').value);
        err.style.color = 'var(--ok)';
        err.textContent = `Added. ${job ? job.title : 'This job'} now has ${r.bank} questions.`;
      } catch (x) { err.textContent = x.message; }
    };
  }

  function showDetail(r) {
    const start = r.startedAt;
    const rel = t => (start ? fmtClock(Math.max(0, Math.round((t - start) / 1000))) : '–');
    const items = [];
    if (start) items.push(`<li><time>00:00</time><span>Started the test</span></li>`);
    r.events.forEach(e => items.push(`<li><time>${rel(e.t)}</time><span class="${MAJOR.has(e.type) ? 'major' : ''}">${esc(EVENT_LABEL[e.type] || e.type)}${e.detail ? ` <span class="mute">· ${esc(e.detail)}</span>` : ''}</span></li>`));
    if (r.submittedAt) items.push(`<li><time>${rel(r.submittedAt)}</time><span>${esc(statusOf(r))}</span></li>`);
    $('detail').innerHTML = `
      <div class="panel" style="margin-top:20px" id="detail-panel">
        <div class="qhead"><h2 style="margin:0">${esc(r.name)}</h2><button class="link" id="dt-close">Close</button></div>
        <p class="mute">${esc(r.email)} · ${esc(r.job)} · ${r.score == null ? 'Not finished' : `Score ${r.score} / ${r.total}`} · ${r.strikes} warnings, ${r.minors} blocked actions ${r.integrity ? `· <span class="pill ${r.integrity}">${r.integrity} integrity</span>` : ''}</p>
        <div class="detail">
          <div><h3>Activity timeline</h3>${items.length ? `<ol class="tl">${items.join('')}</ol>` : '<p class="mute">Not started yet.</p>'}</div>
          <div><h3>Answers</h3><ol class="ans">${r.questions.map((q, i) => `
            <li class="${q.ok ? '' : 'no'}"><b>${i + 1}. ${esc(q.text)}</b><br>
            Answer: ${q.given == null ? '<i>Not answered</i>' : esc(q.given)}${q.ok ? '' : `<br><span class="mute">Correct: ${esc(q.correct)}</span>`}</li>`).join('')}</ol></div>
        </div>
      </div>`;
    $('dt-close').onclick = () => { $('detail').innerHTML = ''; };
    $('detail-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- start ----------
  $('home-link').onclick = e => { e.preventDefault(); if (!guard.on) home(); };
  const qs = new URLSearchParams(location.search);
  if (!DEMO && qs.get('t')) {
    S.token = qs.get('t');
    store.set('ag-token', S.token);
    history.replaceState(null, '', location.pathname);
  }
  if (location.pathname === '/admin' || location.hash === '#admin') admin();
  else if (S.token) rules();
  else home();
}
