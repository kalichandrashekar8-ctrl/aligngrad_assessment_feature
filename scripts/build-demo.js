// Builds demo.html: the same app in one file, running against an in-browser copy of the server logic.
// Usage: node scripts/build-demo.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const seed = JSON.parse(read('data/seed.json'));
const demoApi = `
(function () {
  var KEY = 'ag-demo-db-v1';
  var db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  if (!db || !db.jobs) db = { jobs: SEED.jobs, questions: SEED.questions, attempts: [] };
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* demo still works without storage */ } }
  // Cameras cannot run inside the demo page, so the camera is optional here and photos stay in memory.
  var photos = {};
  var core = AssessCore.create(db, save, undefined, {
    requireCamera: false,
    storeImage: function (token, n, b64) { photos[token + '/' + n] = b64; },
    loadImage: function (token, n) { return photos[token + '/' + n] || null; }
  });
  window.DEMO_API = function (route, body, admin) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          var auth = { admin: admin === 'demo', partner: false, selfApply: true };
          resolve(JSON.parse(JSON.stringify(core.handle(route, JSON.parse(JSON.stringify(body)), auth))));
        } catch (e) { reject(e); }
      }, 60);
    });
  };
})();`;

// Restores typed name and email if the demo page reloads.
const hot = `<script type="module">const h=self.claude?.hot,$=i=>document.getElementById(i),v=e=>/checkbox|radio/.test(e.type)?e.checked:e.value,was={},t={},L=new Promise(r=>addEventListener('DOMContentLoaded',r)).then(()=>document.querySelectorAll('#ap-name,#ap-email').forEach(e=>{was[e.id]=v(e)}));let n=0;for(const x of['keydown','pointerdown'])addEventListener(x,e=>e.isTrusted&&(n=0),true);addEventListener('input',e=>{t[e.target.id]=1;h?.snapshot(()=>({_:Object.keys(t).filter(i=>i in was&&$(i)).map(i=>[i,was[i],v($(i))]),n:n+1}))},true);h?.ready(async d=>{await L;if((n=d.n|0)<9)d._?.forEach(([i,a,b])=>{const e=$(i),c=e&&v(e);if(e&&was[i]===a&&c!==b)if(b===!!b)e.click();else if(e.value=b,e.value!==b)e.value=c;else for(const x of['input','change'])e.dispatchEvent(new Event(x,{bubbles:true}))})})</script>`;

const safe = s => s.replace(/<\/script/gi, '<\\/script');
let html = read('public/index.html')
  .replace('<title>AlignGrad assessment</title>', '<title>AlignGrad assessment demo</title>')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('public/style.css')}\n</style>`)
  .replace('<script src="core.js"></script>', () => `<script>\n${safe(read('public/core.js'))}\n</script>`)
  .replace('<script src="app.js"></script>', () =>
    `<script>\nvar SEED = ${safe(JSON.stringify(seed))};\n${demoApi}\n</script>\n<script>\n${safe(read('public/app.js'))}\n</script>\n${hot}`);

fs.writeFileSync(path.join(root, 'demo.html'), html);
console.log('Wrote demo.html (' + Math.round(html.length / 1024) + ' KB)');
