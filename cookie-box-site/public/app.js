/* ===== Storage =====
   Your plan is stored online (Netlify Blobs, via the /.netlify/functions/plan function),
   tied to your Netlify Identity account. A copy is also cached in this browser so the
   page opens instantly and survives a brief loss of connection. */
const LEGACY_KEY = 'cookieBoxPlanner.v1';          // where the plan lived before accounts
const AUTH_KEY = 'cookieBoxPlanner.auth';
const IDENTITY = '/.netlify/identity';
const PLAN_API = '/.netlify/functions/plan';
const emptyPlan = () => ({cookies:[], recipients:[]});
const isPlan = d => d && Array.isArray(d.cookies) && Array.isArray(d.recipients);

let state = emptyPlan();
let editingCookie = null, editingRecipient = null;
let auth = null;              // {access_token, refresh_token, expires_at, id, email}
const cacheKey = () => 'cookieBoxPlanner.cache.' + auth.id;

function lsGet(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } }
function lsSet(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
function lsDel(k){ try { localStorage.removeItem(k); } catch(e){} }

function save(){
  if (auth) lsSet(cacheKey(), state);
  render();
  scheduleSync();
}

/* ===== Account (Netlify Identity) ===== */
function decodeJwt(t){
  const p = t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  return JSON.parse(decodeURIComponent(atob(p).split('').map(c=>'%'+('00'+c.charCodeAt(0).toString(16)).slice(-2)).join('')));
}
function setAuth(tok){
  const claims = decodeJwt(tok.access_token);
  auth = {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
    id: claims.sub,
    email: claims.email
  };
  lsSet(AUTH_KEY, auth);
}
async function identity(path, {method='POST', body, form, token}={}){
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (form){ headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form); }
  else if (body){ headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(IDENTITY + path, {method, headers, body: payload});
  const d = await r.json().catch(()=> ({}));
  if (!r.ok){
    if (r.status === 404) throw new Error("Accounts aren't switched on for this site yet. Enable Identity in your Netlify project settings.");
    throw new Error(d.error_description || d.msg || d.error || 'Something went wrong. Please try again.');
  }
  return d;
}
async function getToken(){
  if (!auth) throw new Error('Not logged in');
  if (Date.now() > auth.expires_at - 60_000){
    try { setAuth(await identity('/token', {form:{grant_type:'refresh_token', refresh_token:auth.refresh_token}})); }
    catch(e){ logout('Your session expired. Please log in again.'); throw e; }
  }
  return auth.access_token;
}
function logout(msg){
  clearTimeout(syncTimer); dirty = false;
  if (auth) lsDel(cacheKey());
  auth = null; lsDel(AUTH_KEY);
  state = emptyPlan();
  showAuth('loginForm', msg);
}

/* ----- Login screen ----- */
const authScreen = document.getElementById('authScreen');
const appEl = document.getElementById('app');
const authMsg = document.getElementById('authMsg');
let pendingSetPassword = null;   // 'invite' | 'recovery'

function showAuth(formId, msg, isError){
  appEl.hidden = true; authScreen.hidden = false;
  authScreen.querySelectorAll('.auth-form').forEach(f=>f.hidden = f.id !== formId);
  showMsg(msg, isError);
}
function showMsg(msg, isError){
  authMsg.hidden = !msg; authMsg.textContent = msg || '';
  authMsg.classList.toggle('error', !!isError);
}
authScreen.querySelectorAll('[data-show]').forEach(b=>b.onclick=()=>showAuth(b.dataset.show));

async function busy(form, fn){
  const btn = form.querySelector('.btn'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Please wait…'; showMsg('');
  try { await fn(); }
  catch(e){ showMsg(e.message, true); }
  finally { btn.disabled = false; btn.textContent = label; }
}

document.getElementById('loginForm').onsubmit = e => { e.preventDefault(); const f = e.target;
  busy(f, async ()=>{
    setAuth(await identity('/token', {form:{grant_type:'password', username:f.email.value.trim(), password:f.password.value}}));
    f.reset(); await enterApp();
  });
};
document.getElementById('forgotForm').onsubmit = e => { e.preventDefault(); const f = e.target;
  busy(f, async ()=>{
    await identity('/recover', {body:{email:f.email.value.trim()}});
    showAuth('loginForm', 'If that email has an account, a reset link is on its way. Check your inbox.');
  });
};
document.getElementById('setPasswordForm').onsubmit = e => { e.preventDefault(); const f = e.target;
  if (f.password.value !== f.confirm.value){ showMsg("Those passwords don't match.", true); return; }
  busy(f, async ()=>{
    if (pendingSetPassword.type === 'invite'){
      setAuth(await identity('/verify', {body:{type:'signup', token:pendingSetPassword.token, password:f.password.value}}));
    } else {
      await identity('/user', {method:'PUT', token: await getToken(), body:{password:f.password.value}});
    }
    pendingSetPassword = null; f.reset(); await enterApp();
  });
};

/* Links from Netlify's emails arrive as #invite_token=…, #recovery_token=… or #confirmation_token=… */
async function handleEmailLink(){
  const h = new URLSearchParams(location.hash.slice(1));
  const invite = h.get('invite_token'), recovery = h.get('recovery_token'), confirm = h.get('confirmation_token');
  if (!invite && !recovery && !confirm) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    if (invite){
      pendingSetPassword = {type:'invite', token:invite};
      document.getElementById('setPasswordIntro').textContent = "Welcome! Choose a password to finish setting up your account.";
      showAuth('setPasswordForm');
    } else if (recovery){
      setAuth(await identity('/verify', {body:{type:'recovery', token:recovery}}));
      pendingSetPassword = {type:'recovery'};
      document.getElementById('setPasswordIntro').textContent = 'Choose a new password.';
      showAuth('setPasswordForm');
    } else {
      setAuth(await identity('/verify', {body:{type:'signup', token:confirm}}));
      await enterApp();
    }
  } catch(e){
    showAuth('loginForm', 'That link has expired or was already used. ' + e.message, true);
  }
  return true;
}

/* ===== Syncing with the server ===== */
let syncTimer = null, syncing = false, dirty = false;
const syncEl = document.getElementById('syncStatus');
function setSync(text, isError){ syncEl.textContent = text; syncEl.classList.toggle('error', !!isError); }

async function planApi(method, body){
  const r = await fetch(PLAN_API, {
    method,
    headers: {Authorization: 'Bearer ' + await getToken(), 'Content-Type':'application/json'},
    body
  });
  if (r.status === 401){ logout('Please log in again.'); throw new Error('Logged out'); }
  if (!r.ok) throw new Error('Server error ' + r.status);
  return method === 'GET' ? r.json() : null;
}
function scheduleSync(){
  if (!auth) return;
  dirty = true; setSync('Saving…');
  clearTimeout(syncTimer); syncTimer = setTimeout(pushPlan, 700);
}
async function pushPlan(){
  if (!auth) return;
  if (syncing){ clearTimeout(syncTimer); syncTimer = setTimeout(pushPlan, 400); return; }
  syncing = true; dirty = false;
  try { await planApi('PUT', JSON.stringify(state)); if (!dirty) setSync('All changes saved'); }
  catch(e){ if (!auth) return; dirty = true; setSync("Couldn't save — retrying", true); clearTimeout(syncTimer); syncTimer = setTimeout(pushPlan, 5000); }
  finally { syncing = false; }
}
async function pullPlan(){
  if (!auth || dirty || syncing) return;
  try {
    const data = await planApi('GET');
    if (dirty) return;                        // you edited while it loaded; keep your edits
    if (isPlan(data)){
      state = data; lsSet(cacheKey(), state); render();
      setSync('All changes saved');
    } else {
      // Nothing online yet: bring across a plan made in this browser before accounts existed.
      const legacy = lsGet(LEGACY_KEY);
      if (isPlan(legacy) && (legacy.cookies.length || legacy.recipients.length)){
        state = legacy; render(); save();
        lsDel(LEGACY_KEY);
      } else {
        setSync('All changes saved');
      }
    }
  } catch(e){ if (auth) setSync('Offline — showing last saved copy', true); }
}
async function enterApp(){
  authScreen.hidden = true; appEl.hidden = false;
  document.getElementById('userEmail').textContent = auth.email || '';
  const cached = lsGet(cacheKey());
  state = isPlan(cached) ? cached : emptyPlan();
  render();
  setSync('Loading…');
  await pullPlan();
}
// Pick up changes made on another device when you come back to this tab.
document.addEventListener('visibilitychange', ()=>{ if (document.visibilityState === 'visible') pullPlan(); });
window.addEventListener('beforeunload', e=>{ if (dirty || syncing){ e.preventDefault(); e.returnValue = ''; } });
const uid = () => Math.random().toString(36).slice(2,10);
const num = v => (v===''||v==null||isNaN(+v)) ? 0 : +v;
const money = v => '€' + (v||0).toFixed(2);
const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtMins = m => { m=Math.round(m); if(!m) return '0m'; const h=Math.floor(m/60), r=m%60; return (h?h+'h ':'')+(r?r+'m':'').trim(); };
const perCookie = c => num(c.yield) ? num(c.batchCost)/num(c.yield) : 0;
const batchTime = c => num(c.prep)+num(c.bake)+num(c.rest);
const cookieById = id => state.cookies.find(c=>c.id===id);

/* Tabs */
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===b));
  document.querySelectorAll('section').forEach(s=>s.classList.toggle('active',s.id===b.dataset.tab));
});

/* Cookies */
const cookieDlg = document.getElementById('cookieDlg');
function openCookie(id){
  editingCookie = id||null;
  const f = cookieDlg.querySelector('form'); f.reset();
  const c = id ? cookieById(id) : {};
  for (const k of ['name','source','prep','bake','rest','yield','batchCost','mods','notes']) f.elements[k].value = c[k] ?? '';
  document.getElementById('cookieDlgTitle').textContent = id ? 'Edit cookie' : 'Add cookie';
  updateHint(); cookieDlg.showModal();
}
function updateHint(){
  const f = cookieDlg.querySelector('form');
  const pc = perCookie({yield:f.elements.yield.value,batchCost:f.elements.batchCost.value});
  document.getElementById('perCookieHint').textContent = pc ? `≈ ${money(pc)} per cookie` : '';
}
cookieDlg.querySelector('form').addEventListener('input', updateHint);
function saveCookie(e){
  e.preventDefault();
  const f = e.target, d = Object.fromEntries(new FormData(f));
  if (editingCookie) Object.assign(cookieById(editingCookie), d);
  else state.cookies.push({id:uid(), ...d});
  cookieDlg.close(); save();
}
function deleteCookie(id){
  const c = cookieById(id);
  if (!confirm(`Delete "${c.name}"? It will also be removed from everyone's boxes.`)) return;
  state.cookies = state.cookies.filter(c=>c.id!==id);
  state.recipients.forEach(r=>delete r.items[id]);
  save();
}

/* Recipients */
const recipientDlg = document.getElementById('recipientDlg');
function openRecipient(id){
  editingRecipient = id||null;
  const f = recipientDlg.querySelector('form'); f.reset();
  const r = id ? state.recipients.find(r=>r.id===id) : {items:{}};
  f.elements.name.value = r.name||''; f.elements.status.value = r.status||'planning';
  f.elements.delivery.value = r.delivery||''; f.elements.notes.value = r.notes||'';
  const pick = document.getElementById('pickList');
  pick.innerHTML = state.cookies.length
    ? `<div class="hint" style="margin-bottom:6px">How many of each cookie go in this box (leave 0 to skip)</div>` +
      state.cookies.map(c=>`<div class="pick"><span>${esc(c.name)}</span>
        <input type="number" min="0" step="1" data-cookie="${c.id}" value="${r.items?.[c.id]||0}"></div>`).join('')
    : `<div class="hint">Add some cookies in the Cookies tab first, then come back to fill this box.</div>`;
  document.getElementById('recipientDlgTitle').textContent = id ? 'Edit recipient' : 'Add recipient';
  recipientDlg.showModal();
}
function saveRecipient(e){
  e.preventDefault();
  const f = e.target, items = {};
  f.querySelectorAll('[data-cookie]').forEach(i=>{ const n=num(i.value); if(n>0) items[i.dataset.cookie]=n; });
  const d = {name:f.elements.name.value,status:f.elements.status.value,delivery:f.elements.delivery.value,notes:f.elements.notes.value,items};
  if (editingRecipient) Object.assign(state.recipients.find(r=>r.id===editingRecipient), d);
  else state.recipients.push({id:uid(), ...d});
  recipientDlg.close(); save();
}
function deleteRecipient(id){
  const r = state.recipients.find(r=>r.id===id);
  if (!confirm(`Remove ${r.name}?`)) return;
  state.recipients = state.recipients.filter(r=>r.id!==id); save();
}
function setStatus(id, s){ state.recipients.find(r=>r.id===id).status = s; save(); }

/* Render */
function render(){
  // cookies
  const cl = document.getElementById('cookieList');
  cl.innerHTML = state.cookies.length ? state.cookies.map(c=>{
    const isLink = /^https?:\/\//i.test(c.source||'');
    return `<div class="card">
      <h3>${esc(c.name)}</h3>
      ${c.source ? `<div class="meta">${isLink?`<a href="${esc(c.source)}" target="_blank" rel="noopener">Original recipe ↗</a>`:esc(c.source)}</div>`:''}
      <div class="stats">
        <span class="pill">⏱ ${fmtMins(batchTime(c))} / batch</span>
        ${num(c.yield)?`<span class="pill gold">${num(c.yield)} per batch</span>`:''}
        ${perCookie(c)?`<span class="pill red">${money(perCookie(c))} each</span>`:''}
      </div>
      <div class="meta">Prep ${fmtMins(num(c.prep))} · Bake ${fmtMins(num(c.bake))}${num(c.rest)?` · Chill ${fmtMins(num(c.rest))}`:''}${num(c.batchCost)?` · ${money(num(c.batchCost))} per batch`:''}</div>
      ${c.mods?`<div class="mods"><b>Modifications:</b>\n${esc(c.mods)}</div>`:''}
      ${c.notes?`<div class="meta" style="white-space:pre-wrap">${esc(c.notes)}</div>`:''}
      <div class="actions">
        <button class="btn ghost small" onclick="openCookie('${c.id}')">Edit</button>
        <button class="btn danger small" onclick="deleteCookie('${c.id}')">Delete</button>
      </div></div>`;
  }).join('') : `<div class="empty" style="grid-column:1/-1">No cookies yet. Add the first one you're planning to bake.</div>`;

  // recipients
  const rl = document.getElementById('recipientList');
  rl.innerHTML = state.recipients.length ? state.recipients.map(r=>{
    const lines = Object.entries(r.items||{}).filter(([id])=>cookieById(id));
    const count = lines.reduce((a,[,n])=>a+n,0);
    const cost = lines.reduce((a,[id,n])=>a+n*perCookie(cookieById(id)),0);
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
        <h3>${esc(r.name)}</h3>
        <select onchange="setStatus('${r.id}',this.value)" class="status s-${r.status||'planning'}" style="width:auto;border:0">
          ${['planning','packed','delivered'].map(s=>`<option value="${s}" ${r.status===s?'selected':''}>${s[0].toUpperCase()+s.slice(1)}</option>`).join('')}
        </select>
      </div>
      ${r.delivery?`<div class="meta">📦 ${esc(r.delivery)}</div>`:''}
      ${lines.length?`<ul class="cookie-list">${lines.map(([id,n])=>`<li><span>${esc(cookieById(id).name)}</span><b>× ${n}</b></li>`).join('')}</ul>`
        :`<div class="meta" style="margin:10px 0">No cookies picked yet.</div>`}
      <div class="stats"><span class="pill">${count} cookies</span>${cost?`<span class="pill red">${money(cost)}</span>`:''}</div>
      ${r.notes?`<div class="meta" style="white-space:pre-wrap">📝 ${esc(r.notes)}</div>`:''}
      <div class="actions">
        <button class="btn ghost small" onclick="openRecipient('${r.id}')">Edit box</button>
        <button class="btn danger small" onclick="deleteRecipient('${r.id}')">Remove</button>
      </div></div>`;
  }).join('') : `<div class="empty" style="grid-column:1/-1">No recipients yet. Add who's getting a box.</div>`;

  // summary
  const rows = state.cookies.map(c=>{
    const needed = state.recipients.reduce((a,r)=>a+(r.items?.[c.id]||0),0);
    const y = num(c.yield);
    const batches = y ? Math.ceil(needed/y) : 0;
    return {c,needed,batches,made:batches*y,time:batches*batchTime(c),cost:batches*num(c.batchCost)};
  });
  const tot = rows.reduce((a,r)=>({needed:a.needed+r.needed,time:a.time+r.time,cost:a.cost+r.cost,batches:a.batches+r.batches}),{needed:0,time:0,cost:0,batches:0});
  const boxes = state.recipients.length;
  const done = state.recipients.filter(r=>r.status==='delivered').length;
  const missingYield = rows.filter(r=>r.needed && !num(r.c.yield));
  document.getElementById('summaryBody').innerHTML = `
    <div class="kpis">
      <div class="kpi"><b>${boxes}</b><span>boxes · ${done} delivered</span></div>
      <div class="kpi"><b>${tot.needed}</b><span>cookies needed</span></div>
      <div class="kpi"><b>${tot.batches}</b><span>batches to bake</span></div>
      <div class="kpi"><b>${fmtMins(tot.time)}</b><span>total kitchen time</span></div>
      <div class="kpi"><b>${money(tot.cost)}</b><span>ingredient cost${boxes?` · ${money(tot.cost/boxes)}/box`:''}</span></div>
    </div>
    ${state.cookies.length ? `<div class="card" style="overflow-x:auto"><table>
      <thead><tr><th>Cookie</th><th class="num">Needed</th><th class="num">Batches</th><th class="num">Will make</th><th class="num">Spare</th><th class="num">Time</th><th class="num">Cost</th></tr></thead>
      <tbody>${rows.map(r=>`<tr><td>${esc(r.c.name)}</td><td class="num">${r.needed}</td><td class="num">${num(r.c.yield)?r.batches:'—'}</td>
        <td class="num">${num(r.c.yield)?r.made:'—'}</td><td class="num">${num(r.c.yield)?r.made-r.needed:'—'}</td>
        <td class="num">${fmtMins(r.time)}</td><td class="num">${money(r.cost)}</td></tr>`).join('')}</tbody>
    </table></div>` : `<div class="empty">Add cookies and recipients to see your bake plan.</div>`}
    ${missingYield.length?`<p class="meta">⚠️ Add a "cookies per batch" figure for ${missingYield.map(r=>esc(r.c.name)).join(', ')} to work out batches, time and cost.</p>`:''}
    <p class="meta">Your plan is saved to your account, so it's the same on every device you log in from. <b>Export backup</b> downloads a copy to keep.</p>`;
}

/* Backup */
function exportData(){
  const blob = new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'cookie-box-plan.json'; a.click(); URL.revokeObjectURL(a.href);
}
function importData(e){
  const file = e.target.files[0]; if(!file) return;
  file.text().then(t=>{
    try{ const d = JSON.parse(t); if(!Array.isArray(d.cookies)||!Array.isArray(d.recipients)) throw 0;
      if(confirm('Replace your current plan with this backup?')){ state = d; save(); } }
    catch(_){ alert("That file doesn't look like a Cookie Box Planner backup."); }
    e.target.value='';
  });
}

window.addEventListener('hashchange', handleEmailLink);

/* ===== Start up ===== */
(async ()=>{
  if (await handleEmailLink()) return;
  const saved = lsGet(AUTH_KEY);
  if (saved && saved.refresh_token && saved.id){ auth = saved; await enterApp(); }
  else showAuth('loginForm');
})();
