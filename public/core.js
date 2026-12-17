// AlignGrad Assessment core: all test rules live here.
// The Node server uses it (server.js), and so does the in-browser demo.
// Correct answers never leave this module, except in admin results.
(function (root) {
  'use strict';

  const MAX_STRIKES = 3;        // serious violations before auto-submit
  const GRACE_MS = 5000;        // network slack after the timer ends
  const MAX_SNAPSHOTS = 80;     // per attempt
  const SNAP_GAP_FLAG = 120;    // seconds without a camera photo before it is flagged
  const MAJOR = new Set(['left_test', 'fullscreen_exit', 'camera_off']);
  const EVENTS = new Set(['left_test', 'returned', 'fullscreen_exit', 'fullscreen_unsupported',
    'copy', 'cut', 'paste', 'right_click', 'blocked_key', 'resumed', 'devtools_suspected',
    'camera_off', 'camera_back', 'camera_unavailable', 'no_face', 'multiple_faces']);
  const SNAP_KINDS = new Set(['reference', 'periodic', 'no_face', 'multiple_faces']);

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (s, m) => { throw new HttpError(s, m); };

  function uid() {
    const c = globalThis.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    if (c && c.getRandomValues) return Array.from(c.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

  // opts.storeImage(token, n, base64) and opts.loadImage(token, n) keep camera photos;
  // opts.requireCamera makes the webcam compulsory.
  function create(db, save, now, opts) {
    now = now || (() => Date.now());
    opts = opts || {};
    const requireCamera = !!opts.requireCamera;

    const findJob = id => db.jobs.find(j => j.id === id) || fail(404, 'Job not found.');
    const findQ = id => db.questions.find(q => q.id === id);
    const strikes = a => a.events.filter(e => MAJOR.has(e.type)).length;
    const QUIET = new Set(['returned', 'resumed', 'camera_back']);
    const minors = a => a.events.filter(e => !MAJOR.has(e.type) && !QUIET.has(e.type)).length;
    const has = (a, type) => a.events.some(e => e.type === type);

    // Longest stretch of the test, in seconds, with no camera photo received.
    function cameraGap(a) {
      if (!a.startedAt) return null;
      const end = a.submittedAt || Math.min(now(), a.deadline);
      const times = [a.startedAt].concat((a.snapshots || []).map(x => x.t), [end]).sort((x, y) => x - y);
      let gap = 0;
      for (let i = 1; i < times.length; i++) gap = Math.max(gap, times[i] - times[i - 1]);
      return Math.round(gap / 1000);
    }
    const publicJob = j => ({ id: j.id, title: j.title, company: j.company, skill: j.skill, minutes: j.minutes, count: j.count });

    function log(a, type, detail) {
      a.events.push({ t: now(), type, detail: detail ? str(detail, 200) : undefined });
    }

    function finish(a, reason) {
      if (a.status === 'submitted') return;
      a.status = 'submitted';
      a.submittedAt = Math.min(now(), a.deadline);
      a.endReason = reason;
      a.score = a.questionIds.reduce((s, id) => { const q = findQ(id); return s + (q && a.answers[id] === q.answer ? 1 : 0); }, 0);
      a.total = a.questionIds.length;
      a.clientId = null;
      save();
    }

    function expire(a) {
      if (a.status === 'in_progress' && now() > a.deadline + GRACE_MS) finish(a, 'time_up');
    }

    function byToken(token) {
      const a = db.attempts.find(x => x.token === token) || fail(404, 'This assessment link is not valid.');
      expire(a);
      return a;
    }

    // An attempt that can still take answers, from the newest window only.
    function live(token, clientId) {
      const a = byToken(token);
      if (a.status !== 'in_progress') fail(409, a.endReason === 'time_up' ? 'Time is up. Your answers were submitted.' : 'This assessment is closed.');
      if (a.clientId !== clientId) fail(409, 'This assessment was opened in another window or tab. Only one window can be used.');
      return a;
    }

    function integrity(a) {
      if (a.status === 'ready') return null;
      const s = strikes(a);
      if (a.endReason === 'too_many_violations' || s >= MAX_STRIKES || has(a, 'multiple_faces')) return 'Low';
      const gap = cameraGap(a);
      if (s > 0 || minors(a) > 3 || has(a, 'no_face') || has(a, 'camera_unavailable') || (requireCamera && gap > SNAP_GAP_FLAG)) return 'Medium';
      return 'High';
    }

    function createAttempt(b) {
      const name = str(b.name, 80);
      const email = str(b.email, 120).toLowerCase();
      if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Enter your name and a valid email address.');
      const job = findJob(b.jobId);
      const existing = db.attempts.find(a => a.email === email && a.jobId === job.id);
      if (existing) return { token: existing.token, existing: true };
      const pool = db.questions.filter(q => q.jobId === job.id);
      if (pool.length < job.count) fail(500, 'The question bank for this job is too small.');
      const a = {
        token: uid(), name, email, jobId: job.id, applicationId: str(b.applicationId, 80) || null,
        createdAt: now(), status: 'ready', clientId: null,
        questionIds: shuffle(pool).slice(0, job.count).map(q => q.id),
        optionOrder: {}, answers: {}, events: [], snapshots: []
      };
      a.questionIds.forEach(id => { a.optionOrder[id] = shuffle(findQ(id).options.map((_, i) => i)); });
      db.attempts.push(a);
      save();
      return { token: a.token, existing: false };
    }

    const routes = {
      jobs: () => db.jobs.map(j => Object.assign(publicJob(j), { bank: db.questions.filter(q => q.jobId === j.id).length })),

      // Self-service apply, for the demo. In production AlignGrad calls handoff instead.
      apply: (b, auth) => { if (!auth.selfApply) fail(403, 'Please apply through AlignGrad.'); return createAttempt(b); },

      // Called server-to-server by AlignGrad when a student clicks Apply.
      handoff: (b, auth) => { if (!auth.partner) fail(401, 'Invalid API key.'); return createAttempt(b); },

      session: b => {
        const a = byToken(b.token);
        return { name: a.name, job: publicJob(findJob(a.jobId)), status: a.status, endReason: a.endReason || null, maxStrikes: MAX_STRIKES, cameraRequired: requireCamera };
      },

      start: b => {
        const a = byToken(b.token);
        if (a.status === 'submitted') fail(409, 'You have already completed this assessment.');
        const job = findJob(a.jobId);
        if (a.status === 'ready') {
          a.status = 'in_progress';
          a.startedAt = now();
          a.deadline = now() + job.minutes * 60000;
        } else {
          log(a, 'resumed', 'Test reopened (refresh or new window)');
        }
        a.clientId = uid();
        save();
        return {
          clientId: a.clientId, deadline: a.deadline, serverNow: now(),
          strikes: strikes(a), maxStrikes: MAX_STRIKES, answers: a.answers, cameraRequired: requireCamera,
          questions: a.questionIds.map(id => {
            const q = findQ(id);
            return { id: q.id, text: q.text, code: q.code || null, options: a.optionOrder[id].map(i => ({ i, text: q.options[i] })) };
          })
        };
      },

      answer: b => {
        const a = live(b.token, b.clientId);
        if (!a.questionIds.includes(b.qid)) fail(400, 'Unknown question.');
        const choice = Number(b.choice);
        if (!Number.isInteger(choice) || choice < 0 || choice >= findQ(b.qid).options.length) fail(400, 'Invalid answer.');
        a.answers[b.qid] = choice;
        save();
        return { saved: Object.keys(a.answers).length };
      },

      event: b => {
        if (!EVENTS.has(b.type)) fail(400, 'Unknown event.');
        const a = live(b.token, b.clientId);
        log(a, b.type, b.detail);
        const s = strikes(a);
        if (s >= MAX_STRIKES) { finish(a, 'too_many_violations'); return { strikes: s, maxStrikes: MAX_STRIKES, terminated: true }; }
        save();
        return { strikes: s, maxStrikes: MAX_STRIKES, terminated: false };
      },

      // A webcam photo: a reference at the start, then random ones, plus one whenever the face check fails.
      snapshot: b => {
        const a = live(b.token, b.clientId);
        if (!SNAP_KINDS.has(b.kind)) fail(400, 'Unknown photo type.');
        const img = String(b.image || '');
        const prefix = 'data:image/jpeg;base64,';
        if (!img.startsWith(prefix) || img.length > 400000 || !/^[A-Za-z0-9+/=]+$/.test(img.slice(prefix.length))) fail(400, 'Invalid photo.');
        a.snapshots = a.snapshots || [];
        if (a.snapshots.length >= MAX_SNAPSHOTS) return { stored: false };
        const faces = Number.isInteger(b.faces) && b.faces >= -1 && b.faces <= 20 ? b.faces : -1;
        const n = a.snapshots.length;
        if (opts.storeImage) opts.storeImage(a.token, n, img.slice(prefix.length));
        a.snapshots.push({ n, t: now(), kind: b.kind, faces });
        save();
        return { stored: true };
      },

      submit: b => {
        const a = live(b.token, b.clientId);
        finish(a, b.reason === 'time_up' ? 'time_up' : 'submitted');
        return { ok: true };
      },

      'admin/check': (b, auth) => { if (!auth.admin) fail(401, 'Wrong admin password.'); return { ok: true }; },

      'admin/results': (b, auth) => {
        if (!auth.admin) fail(401, 'Wrong admin password.');
        db.attempts.forEach(expire);
        return db.attempts.slice().sort((x, y) => y.createdAt - x.createdAt).map(a => {
          const job = db.jobs.find(j => j.id === a.jobId);
          return {
            token: a.token, name: a.name, email: a.email, applicationId: a.applicationId,
            job: job ? job.title : a.jobId, status: a.status, endReason: a.endReason || null,
            score: a.score == null ? null : a.score, total: a.total || a.questionIds.length,
            createdAt: a.createdAt, startedAt: a.startedAt || null, submittedAt: a.submittedAt || null,
            strikes: strikes(a), minors: minors(a), integrity: integrity(a), events: a.events,
            snapshots: a.snapshots || [], cameraGap: cameraGap(a), cameraRequired: requireCamera,
            questions: a.questionIds.map(id => {
              const q = findQ(id) || { text: '(deleted question)', options: [], answer: -1 };
              const given = a.answers[id];
              return { text: q.text, given: given == null ? null : q.options[given], correct: q.options[q.answer], ok: given === q.answer };
            })
          };
        });
      },

      'admin/snapshot': (b, auth) => {
        if (!auth.admin) fail(401, 'Wrong admin password.');
        const a = db.attempts.find(x => x.token === b.token) || fail(404, 'Candidate not found.');
        const n = Number(b.n);
        if (!Number.isInteger(n) || n < 0 || n >= (a.snapshots || []).length) fail(404, 'Photo not found.');
        const data = opts.loadImage ? opts.loadImage(a.token, n) : null;
        if (!data) fail(404, 'Photo not found.');
        return { image: 'data:image/jpeg;base64,' + data };
      },

      'admin/question': (b, auth) => {
        if (!auth.admin) fail(401, 'Wrong admin password.');
        const job = findJob(b.jobId);
        const text = str(b.text, 500);
        const options = (Array.isArray(b.options) ? b.options : []).map(o => str(o, 200)).filter(Boolean);
        const answer = Number(b.answer);
        if (!text) fail(400, 'Write the question.');
        if (options.length < 2) fail(400, 'Give at least two options.');
        if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) fail(400, 'Choose which option is correct.');
        const q = { id: uid(), jobId: job.id, text, code: str(b.code, 1500) || undefined, options, answer };
        db.questions.push(q);
        save();
        return { ok: true, bank: db.questions.filter(x => x.jobId === job.id).length };
      }
    };

    // route name, request body, auth = { admin, partner, selfApply }
    function handle(route, body, auth) {
      const fn = Object.prototype.hasOwnProperty.call(routes, route) ? routes[route] : null;
      if (!fn) fail(404, 'Not found.');
      return fn(body || {}, auth || {});
    }

    return { handle };
  }

  const api = { create, HttpError, MAX_STRIKES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AssessCore = api;
})(typeof self !== 'undefined' ? self : this);
