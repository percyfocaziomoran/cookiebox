const KEY = 'cookieBoxPlanner.v1';
let state = load();
let editingCookie = null, editingRecipient = null;

function load(){
  try { return JSON.parse(localStorage.getItem(KEY)) || {cookies:[],recipients:[]}; }
  catch(e){ return {cookies:[],recipients:[]}; }
}
function save(){
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch(e){}
  render();
}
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
    <p class="meta">Your plan is saved in this browser. Use <b>Export backup</b> to keep a copy or move it to another device.</p>`;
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

render();
