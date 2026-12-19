'use strict';
{
const $=id=>document.getElementById(id);
const MES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MC=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const TIPO={aporte:'Aporte',retiro:'Retiro',invertir:'A inversiones'};
const pad=n=>String(n).padStart(2,'0');
const now=new Date();
const today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
const CM=today.slice(0,7);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Números: los que vienen de la base o de la API ya son números; lo escrito a mano admite "1.500" y "0,5".
const num=v=>{if(typeof v==='number')return isFinite(v)?v:0;const n=parseFloat(String(v??'').replace(/\s/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.'));return isFinite(n)?n:0};
const apiNum=v=>{const n=typeof v==='number'?v:parseFloat(String(v??''));return isFinite(n)?n:0};

let sb=null,user=null,HID=null,household=null,chan=null;
let cfg={},movs=[],lotes=[],cot={},loaded=false,editing=null,undo=null,sel=CM;

/* ---------- utilidades de dominio ---------- */
const cur=()=>/^[A-Z]{3}$/.test(cfg.cur||'')?cfg.cur:'EUR';
const fmt=v=>{try{return new Intl.NumberFormat('es-ES',{style:'currency',currency:cur(),maximumFractionDigits:0}).format(v)}catch(e){return Math.round(v)+' '+cur()}};
const addM=(ym,k)=>{let[y,m]=ym.split('-').map(Number);m+=k;while(m>12){m-=12;y++}while(m<1){m+=12;y--}return y+'-'+pad(m)};
const lab=ym=>{const[y,m]=String(ym).split('-').map(Number);return MES[m-1]+' '+y};
const dim=ym=>{const[y,m]=ym.split('-').map(Number);return new Date(y,m,0).getDate()};
const dm=d=>{const x=String(d||'').split('-');return x.length===3?x[2]+'/'+x[1]+'/'+x[0].slice(2):''};
const ymOf=x=>/^\d{4}-\d{2}$/.test(x.mes||'')?x.mes:'';
const users=()=>Array.isArray(cfg.usuarios)&&cfg.usuarios.length?cfg.usuarios:[{id:'a',nombre:'Persona 1'},{id:'b',nombre:'Persona 2'}];
const activos=()=>users().filter(u=>!u.baja);
const who=q=>q==='j'||!q?'En conjunto':(users().find(u=>u.id===q)?.nombre||'Usuario quitado');
const qOpts=v=>{const l=activos().map(u=>[u.id,u.nombre]);if(v&&v!=='j'&&!l.some(x=>x[0]===v))l.push([v,who(v)]);l.push(['j','En conjunto']);return l.map(([k,t])=>`<option value="${esc(k)}"${v===k?' selected':''}>${esc(t)}</option>`).join('')};
const sumOf=(ym,t)=>movs.filter(x=>x.tipo===t&&(!ym||ymOf(x)===ym)).reduce((a,x)=>a+num(x.monto),0);
const net=ym=>sumOf(ym,'aporte')-sumOf(ym,'retiro');
const netQ=(ym,q)=>movs.filter(x=>ymOf(x)===ym&&(x.quien||'j')===q).reduce((a,x)=>a+(x.tipo==='aporte'?num(x.monto):x.tipo==='retiro'?-num(x.monto):0),0);
const cashUp=ym=>num(cfg.saldo)+movs.filter(x=>ymOf(x)<=ym).reduce((a,x)=>a+(x.tipo==='aporte'?num(x.monto):x.tipo==='retiro'||x.tipo==='invertir'?-num(x.monto):0),0);
const FREQ={diaria:'Diaria',semanal:'Semanal',mensual:'Mensual',trimestral:'Trimestral',semestral:'Semestral',anual:'Anual'};
const STEP={trimestral:3,semestral:6,anual:12};
const plans=()=>Array.isArray(cfg.planes)?cfg.planes:[];
const planIn=(p,ym)=>{const m=+ym.slice(5),a=num(p.monto);if(p.frec==='diaria')return a*dim(ym);if(p.frec==='semanal')return a*dim(ym)/7;if(p.frec==='mensual')return a;const st=STEP[p.frec];if(!st)return 0;const an=+p.ancla||st;return((m-an)%st+st)%st===0?a:0};
const goalOf=(ym,q,list)=>(list||plans()).filter(p=>!q||p.quien===q).reduce((s,p)=>s+planIn(p,ym),0);
const yearOf=list=>Array.from({length:12},(_,i)=>goalOf(addM(CM,i),null,list)).reduce((a,b)=>a+b,0);
// Acciones
const tkN=t=>String(t||'').trim().toUpperCase();
const tickers=()=>[...new Set(lotes.map(l=>tkN(l.ticker)))].sort();
const holdAt=(tk,ym)=>lotes.filter(l=>tkN(l.ticker)===tk&&String(l.mes)<=ym).reduce((a,l)=>a+num(l.cant),0);
const quote=(tk,ym)=>{const m=cot[tk]||{};if(m[ym])return{q:m[ym],exact:true};const ks=Object.keys(m).sort();const k=ks.filter(x=>x<=ym).pop()||ks.find(x=>x>ym);return k?{q:m[k],exact:false}:null};
const qVal=(q,n)=>{const p=num(q.precio),mon=q.mon||cur(),fx=mon===cur()?1:num(q.fx);return p>0&&fx>0?n*p*fx:null};
const stockAt=ym=>{let v=0,miss=0;for(const tk of tickers()){const n=holdAt(tk,ym);if(!n)continue;const r=quote(tk,ym);const x=r?qVal(r.q,n):null;if(x==null)miss++;else v+=x}return{v,miss}};
const cartera=()=>stockAt(CM).v;

function status(msg,err,btn){const s=$('st');s.className=err?'err':'';s.textContent=msg;if(btn){const b=document.createElement('button');b.type='button';b.textContent=btn.t;b.onclick=btn.f;s.append(b)}}
function pstatus(msg,err){const s=$('pst');s.className=err?'err':'';s.textContent=msg}
function hmsg(msg,err){const s=$('hmsg');s.className='msg'+(err?' err':'');s.textContent=msg}
function show(id){for(const s of['s-auth','s-home','s-app'])$(s).classList.toggle('hide',s!==id)}
function meter(title,val,goal,sub){
  const p=goal>0?Math.min(100,val/goal*100):0;
  return `<div class="m"><div class="mh"><span>${esc(title)}</span><b>${esc(fmt(val))}${goal>0?' / '+esc(fmt(goal)):''}</b></div><div class="bar"><i style="width:${p.toFixed(1)}%"></i></div><small>${esc(sub)}</small></div>`;
}

/* ---------- render ---------- */
function render(){
  $('mes').textContent=lab(sel);
  $('hname').textContent=household?.name||'Ahorro en pareja';
  {const qs=$('quien'),v=qs.value||'j';if(document.activeElement!==qs){qs.innerHTML=qOpts(v);if(!qs.value)qs.value='j'}}
  const cash=cashUp('9999-12'),cart=cartera(),nm=net(sel);
  $('total').textContent=loaded?fmt(cash+cart):'—';
  $('totsub').textContent=loaded?`Efectivo ${fmt(cash)} · acciones ${fmt(cart)} · ${nm>=0?'+':'−'}${fmt(Math.abs(nm))} ahorrado en ${lab(sel)}`:'';
  const[y,m]=sel.split('-').map(Number);const q=Math.floor((m-1)/3);
  const qm=[0,1,2].map(i=>y+'-'+pad(q*3+i+1));const qv=qm.reduce((a,k)=>a+net(k),0);
  const gM=goalOf(sel),gT=qm.reduce((a,k)=>a+goalOf(k),0);
  const left=(v,g)=>!g?'Sin meta definida':v>=g?'Meta cumplida':`Faltan ${fmt(g-v)}`;
  const per=[...activos().map(u=>u.id),'j'].map(k=>({k,g:goalOf(sel,k),v:netQ(sel,k)})).filter(o=>o.g||o.v);
  $('meters').innerHTML=meter('Meta de '+MES[m-1],Math.max(nm,0),gM,left(nm,gM))+
    (per.length>1?`<div class="m"><small>${per.map(o=>esc(who(o.k))+': '+esc(fmt(o.v))+(o.g?' de '+esc(fmt(o.g)):'')).join(' · ')}</small></div>`:'')+
    meter(`Meta del trimestre (${MC[q*3]}–${MC[q*3+2]})`,Math.max(qv,0),gT,left(qv,gT));
  $('lh').textContent='Movimientos de '+MES[m-1];
  const list=movs.filter(x=>ymOf(x)===sel).sort((a,b)=>(b.ts||0)-(a.ts||0));
  $('sum').innerHTML=`<span>Aportes <b>${esc(fmt(sumOf(sel,'aporte')))}</b></span><span>Retiros <b>${esc(fmt(sumOf(sel,'retiro')))}</b></span><span>A inversiones <b>${esc(fmt(sumOf(sel,'invertir')))}</b></span>`;
  $('none').hidden=!!list.length;$('tbl').hidden=!list.length;
  $('rows').innerHTML=list.map(x=>{const td=x.ts?new Date(x.ts):null;
    const cls=x.tipo==='invertir'?'gu':x.tipo==='retiro'?'re':'';
    return `<tr><td>${td?esc(pad(td.getDate())+'/'+pad(td.getMonth()+1)):''}</td><td>${esc(who(x.quien))}</td><td>${esc(TIPO[x.tipo]||x.tipo)}</td><td class="n ${cls}">${x.tipo==='retiro'?'−':''}${esc(fmt(num(x.monto)))}</td><td>${esc(x.nota)}</td><td><div class="acts"><button type="button" data-e="${esc(x.id)}">Editar</button><button type="button" data-d="${esc(x.id)}">Borrar</button></div></td></tr>`}).join('');
  renderPos();
  forecast();
  $('icode').textContent=household?.invite_code||'—';
  $('who').textContent=user?`Sesión iniciada como ${user.email}`:'';
}

function forecast(){
  const svg=$('fsvg');if(!svg||$('s-app').classList.contains('hide'))return;
  const cash=cashUp('9999-12'),cart=cartera(),N=6,T=2*N;
  const ms=Array.from({length:T+1},(_,i)=>addM(CM,i-N));
  const past=ms.slice(0,N).map(k=>cashUp(k)+stockAt(k).v);past.push(cash+cart);
  const S=[{p:1,c:'var(--pr)'},{p:.75,c:'var(--pr2)'},{p:.5,c:'var(--cr)'}]
    .map(s=>{let c=cash;const v=[c+cart];for(let i=1;i<=N;i++){c+=goalOf(ms[N+i])*s.p;v.push(c+cart)}return{...s,v}});
  $('sc').innerHTML=`<span><i style="background:var(--ink)"></i>Hoy<b>${esc(fmt(cash+cart))}</b></span>`+S.map(s=>`<span><i style="background:${s.c}"></i>${Math.round(s.p*100)}% a ${esc(MC[+ms[T].slice(5)-1])}<b>${esc(fmt(s.v[N]))}</b></span>`).join('');
  const W=svg.clientWidth||600,H=svg.clientHeight||280,pl=10,pr=8,pt=16,pb=26;
  const all=[...past,...S.flatMap(s=>s.v)],mn=Math.min(...all),mx=Math.max(...all,mn+1);
  const lo=mn-(mx-mn)*.08,hi=mx+(mx-mn)*.08;
  const X=i=>pl+(W-pl-pr)*i/T,Y=v=>pt+(H-pt-pb)*(1-(v-lo)/(hi-lo));
  let g=`<rect x="${X(N)}" y="${pt}" width="${X(T)-X(N)}" height="${H-pt-pb}" fill="var(--panel)" opacity=".6"/>`;
  [0,.5,1].forEach(f=>{const v=lo+(hi-lo)*f,y=Y(v);g+=`<line x1="${pl}" x2="${W-pr}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl}" y="${y-4}">${esc(fmt(v))}</text>`});
  ms.forEach((k,i)=>{if(i%2===0)g+=`<text x="${X(i)}" y="${H-6}" text-anchor="${i===0?'start':i===T?'end':'middle'}">${MC[+k.slice(5)-1]} ${k.slice(2,4)}</text>`});
  g+=`<line x1="${X(N)}" x2="${X(N)}" y1="${pt}" y2="${H-pb}" stroke="var(--mut)" stroke-dasharray="4 4"/><text x="${X(N)+6}" y="${pt+12}">hoy</text><text x="${X(T)-4}" y="${pt+12}" text-anchor="end">pronóstico</text>`;
  S.slice().reverse().forEach(s=>{g+=`<polyline fill="none" stroke="${s.c}" stroke-width="2.5" stroke-dasharray="7 5" points="${s.v.map((v,i)=>X(N+i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')}"/><circle cx="${X(T)}" cy="${Y(s.v[N])}" r="4" fill="${s.c}"/>`});
  g+=`<polyline fill="none" stroke="var(--ink)" stroke-width="3" points="${past.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')}"/>`+past.map((v,i)=>`<circle cx="${X(i)}" cy="${Y(v)}" r="3.5" fill="var(--ink)"/>`).join('');
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.innerHTML=g;
}

function renderPos(){
  const tks=tickers(),nowSt=stockAt(CM);
  $('pnone').hidden=!!tks.length;$('ptbl').hidden=!tks.length;
  $('pv').innerHTML=tks.length?`Valor hoy <b>${esc(fmt(nowSt.v))}</b>`+(nowSt.miss?` · <span class="warn">${nowSt.miss} sin cotización, no suman</span>`:''):'';
  $('prows').innerHTML=tks.map(tk=>{const n=holdAt(tk,CM),r=quote(tk,CM),q=r&&r.q,v=q?qVal(q,n):null,mon=q?(q.mon||cur()):'';
    const src=q?(q.manual?' · a mano':q.fuente?' · '+esc(q.fuente):''):'';
    const px=q&&num(q.precio)>0?`${esc(num(q.precio).toLocaleString('es-ES',{maximumFractionDigits:4}))} ${esc(mon)}<small>${q.fecha?'al '+esc(dm(q.fecha)):''}${src}${mon!==cur()?(num(q.fx)>0?` · 1 ${esc(mon)} = ${esc(num(q.fx).toLocaleString('es-ES',{maximumFractionDigits:4}))} ${esc(cur())}`:' · <span class="warn">falta tipo de cambio</span>'):''}</small>`:'<span class="warn">Sin cotización</span>';
    return `<tr><td><b>${esc(tk)}</b></td><td>${esc(n.toLocaleString('es-ES',{maximumFractionDigits:6}))}</td><td>${px}</td><td class="n">${v!=null?esc(fmt(v)):'—'}</td></tr>`}).join('');
  const ls=lotes.slice().sort((a,b)=>String(b.mes).localeCompare(a.mes));
  $('lsum').textContent=`Compras registradas (${ls.length})`;
  $('lrows').innerHTML=ls.map(l=>`<tr><td>${esc(tkN(l.ticker))}</td><td>${esc(num(l.cant).toLocaleString('es-ES',{maximumFractionDigits:6}))}</td><td>${esc(lab(l.mes))}</td><td><div class="acts"><button type="button" data-ld="${esc(l.id)}">Borrar</button></div></td></tr>`).join('')||'<tr><td colspan="4">—</td></tr>';
  const qs=[];for(const tk of Object.keys(cot).sort())for(const ym of Object.keys(cot[tk]).sort().reverse())qs.push(cot[tk][ym]);
  $('qrows').innerHTML=qs.map(q=>{const mon=q.mon||cur();return `<tr><td>${esc(q.ticker)}</td><td>${esc(lab(q.mes))}</td><td>${esc(num(q.precio).toLocaleString('es-ES',{maximumFractionDigits:4}))} ${esc(mon)}</td><td>${mon===cur()?'—':num(q.fx)>0?esc(num(q.fx).toLocaleString('es-ES',{maximumFractionDigits:4})):'<span class="warn">falta</span>'}</td><td>${esc(dm(q.fecha))}${q.manual?' · a mano':q.fuente?' · '+esc(q.fuente):''}</td></tr>`}).join('')||'<tr><td colspan="5">Todavía no hay cotizaciones.</td></tr>';
  const qt=$('q-tk'),qv=qt.value;qt.innerHTML=tks.map(t=>`<option>${esc(t)}</option>`).join('');if(tks.includes(qv))qt.value=qv;
  $('upd').hidden=!tks.length;
}

/* ---------- metas y usuarios ---------- */
const ANC={trimestral:[[1,'ene, abr, jul y oct'],[2,'feb, may, ago y nov'],[3,'mar, jun, sep y dic']],semestral:[1,2,3,4,5,6].map(i=>[i,MC[i-1]+' y '+MC[i+5]]),anual:MES.map((n,i)=>[i+1,n])};
function anchors(r,f,v){const w=r.querySelector('.pa'),s=r.querySelector('.pan');if(!ANC[f]){w.hidden=true;s.innerHTML='';return}w.hidden=false;s.innerHTML=ANC[f].map(([k,t])=>`<option value="${k}">${esc(t)}</option>`).join('');s.value=String(v||STEP[f])}
function planRow(p){const f=FREQ[p.frec]?p.frec:'mensual';
  return `<div class="pl"><label><span class="lt">Nombre</span><input class="pn" maxlength="40" placeholder="Sueldo, bono…" value="${esc(p.nombre||'')}"></label>
  <label><span class="lt">Quién</span><select class="pq">${qOpts(p.quien||'j')}</select></label>
  <label><span class="lt">Monto</span><input class="pm" inputmode="decimal" placeholder="0" value="${num(p.monto)||''}"></label>
  <label><span class="lt">Frecuencia</span><select class="pf">${Object.entries(FREQ).map(([k,t])=>`<option value="${k}"${f===k?' selected':''}>${t}</option>`).join('')}</select></label>
  <label class="pa"${ANC[f]?'':' hidden'}><span class="lt">En qué meses</span><select class="pan">${(ANC[f]||[]).map(([k,t])=>`<option value="${k}"${String(+p.ancla||STEP[f])===String(k)?' selected':''}>${esc(t)}</option>`).join('')}</select></label>
  <button type="button" class="pdel" aria-label="Quitar meta">×</button></div>`}
function drawPlans(list){$('plans').innerHTML=list.map(planRow).join('');psum()}
function readPlans(){return[...document.querySelectorAll('#plans .pl')].map(r=>{const f=r.querySelector('.pf').value,o={nombre:r.querySelector('.pn').value.trim(),quien:r.querySelector('.pq').value,monto:num(r.querySelector('.pm').value),frec:f};if(STEP[f])o.ancla=+r.querySelector('.pan').value||STEP[f];return o}).filter(o=>o.monto>0)}
function psum(){const l=readPlans(),y=yearOf(l);$('psum').textContent=l.length?`${fmt(y)} en 12 meses · ${fmt(y/12)}/mes en promedio`:'Todavía no hay metas.'}
function userRow(u){return `<div class="us" data-id="${esc(u.id)}"><label><span class="lt">Nombre</span><input maxlength="30" value="${esc(u.nombre||'')}" placeholder="Nombre"></label><button type="button" class="udel pdel" aria-label="Quitar usuario">×</button></div>`}
function drawUsers(){$('users').innerHTML=activos().map(userRow).join('')}
function readUsers(){
  const rows=[...document.querySelectorAll('#users .us')].map(r=>({id:r.dataset.id,nombre:r.querySelector('input').value.trim()||'Sin nombre'}));
  const used=new Set([...movs.map(x=>x.quien),...readPlans().map(p=>p.quien)]);
  const gone=users().filter(u=>!rows.some(r=>r.id===u.id)&&used.has(u.id)).map(u=>({...u,baja:true}));
  return[...rows,...gone]}
function fillCfg(){
  if(!$('plans').contains(document.activeElement))drawPlans(plans());
  if(!$('users').contains(document.activeElement))drawUsers();
  if(document.activeElement!==$('c-saldo'))$('c-saldo').value=cfg.saldo??'';
  if(document.activeElement!==$('c-cur'))$('c-cur').value=cur();
  if(document.activeElement!==$('k-key'))$('k-key').value=cfg.tdKey||'';
}

/* ---------- datos (Supabase) ---------- */
const mapMov=r=>({id:r.id,mes:r.mes,tipo:r.tipo,quien:r.quien,monto:apiNum(r.monto),nota:r.nota||'',ts:Date.parse(r.created_at)||0,created_at:r.created_at});
const mapLote=r=>({id:r.id,ticker:tkN(r.ticker),cant:apiNum(r.cant),mes:r.mes});
const mapCot=r=>({ticker:tkN(r.ticker),mes:r.mes,precio:apiNum(r.precio),mon:r.mon,fx:r.fx==null?'':apiNum(r.fx),fecha:r.fecha||'',fuente:r.fuente||'',manual:!!r.manual});
async function loadTable(t){
  if(t==='households'){const{data,error}=await sb.from('households').select('*').eq('id',HID).single();if(error)throw error;household=data;cfg={...(data.config||{})};fillCfg();return}
  const{data,error}=await sb.from(t).select('*').eq('household_id',HID);if(error)throw error;
  if(t==='movs')movs=data.map(mapMov);
  else if(t==='lotes')lotes=data.map(mapLote);
  else if(t==='cotiz'){const c={};data.map(mapCot).forEach(q=>{(c[q.ticker]=c[q.ticker]||{})[q.mes]=q});cot=c}
}
const pending=new Set();let rt=null;
function reload(t){pending.add(t);clearTimeout(rt);rt=setTimeout(async()=>{const ts=[...pending];pending.clear();try{await Promise.all(ts.map(loadTable));render()}catch(e){status('No se pudieron actualizar los datos: '+(e.message||e),true)}},150)}
async function openHousehold(hid){
  HID=hid;try{localStorage.setItem('hid',hid)}catch(e){}
  show('s-app');status('Cargando…');
  try{await Promise.all(['households','movs','lotes','cotiz'].map(loadTable));loaded=true;status('')}
  catch(e){status('No se pudieron cargar los datos: '+(e.message||e),true);return}
  render();
  if(chan)sb.removeChannel(chan);
  chan=sb.channel('hogar-'+hid);
  for(const t of['movs','lotes','cotiz'])chan.on('postgres_changes',{event:'*',schema:'public',table:t,filter:'household_id=eq.'+hid},()=>reload(t));
  chan.on('postgres_changes',{event:'*',schema:'public',table:'households',filter:'id=eq.'+hid},()=>reload('households'));
  chan.subscribe();
}
async function afterLogin(){
  const{data,error}=await sb.from('members').select('household_id,created_at').eq('user_id',user.id).order('created_at');
  if(error){show('s-home');$('h-msg').textContent='Error: '+error.message;return}
  if(!data.length){show('s-home');return}
  let saved=null;try{saved=localStorage.getItem('hid')}catch(e){}
  const hid=data.some(d=>d.household_id===saved)?saved:data[0].household_id;
  openHousehold(hid);
}
async function saveCfg(patch){const next={...cfg,...patch};const{error}=await sb.from('households').update({config:next}).eq('id',HID);if(error)throw error;cfg=next;household.config=next}

/* ---------- cotizaciones (Twelve Data) ---------- */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function td(path,params){
  const u=new URL('https://api.twelvedata.com/'+path);
  for(const k in params)u.searchParams.set(k,params[k]);
  u.searchParams.set('apikey',cfg.tdKey);
  const r=await fetch(u);const j=await r.json();
  if(j.status==='error'||(j.code&&j.code>=400))throw Object.assign(new Error(j.message||('Error '+j.code)),{code:j.code});
  return j;
}
const monthly=j=>{const o={};for(const v of j.values||[]){const ym=String(v.datetime).slice(0,7),c=apiNum(v.close);if(c>0&&!(ym in o))o[ym]=c}return o};
async function updateQuotes(){
  if(!cfg.tdKey){pstatus('Falta la clave de Twelve Data: cargala en “Hogar y cuenta”, o cargá las cotizaciones a mano.',true);return}
  const base=cur(),past=Array.from({length:6},(_,i)=>addM(CM,-(i+1)));
  const jobs=tickers().filter(tk=>holdAt(tk,CM)||past.some(k=>holdAt(tk,k)));
  if(!jobs.length)return;
  $('upd').disabled=true;
  const fxCache={},rows=[],miss=[];let calls=0;
  const call=async(path,params)=>{if(calls&&calls%7===0){pstatus('Esperando un minuto por el límite del plan gratuito…');await sleep(61000)}calls++;return td(path,params)};
  try{
    for(const[n,tk]of jobs.entries()){
      pstatus(`Buscando ${tk} (${n+1} de ${jobs.length})…`);
      let ts,q;
      try{ts=await call('time_series',{symbol:tk,interval:'1month',outputsize:8});q=await call('quote',{symbol:tk})}
      catch(e){if(e.code===429||e.code===401)throw e;miss.push(`${tk} (${e.message})`);continue}
      const mon=String(ts.meta?.currency||q.currency||'').toUpperCase()||base;
      if(mon!==base&&!fxCache[mon]){
        try{const f=await call('time_series',{symbol:`${mon}/${base}`,interval:'1month',outputsize:8});const r=await call('exchange_rate',{symbol:`${mon}/${base}`});fxCache[mon]={m:monthly(f),now:apiNum(r.rate)}}
        catch(e){if(e.code===429||e.code===401)throw e;fxCache[mon]={m:{},now:0};miss.push(`tipo de cambio ${mon}/${base}`)}
      }
      const fx=ym=>mon===base?1:(ym===CM?fxCache[mon].now:fxCache[mon].m[ym])||null;
      const mm=monthly(ts);
      for(const ym of past){if(!holdAt(tk,ym)||cot[tk]?.[ym]?.manual)continue;if(!(mm[ym]>0)){miss.push(`${tk} ${lab(ym)}`);continue}
        rows.push({household_id:HID,ticker:tk,mes:ym,precio:mm[ym],mon,fx:fx(ym),fecha:ym+'-'+pad(dim(ym)),fuente:'Twelve Data',manual:false,updated_at:new Date().toISOString()})}
      const px=apiNum(q.close);
      if(px>0&&!cot[tk]?.[CM]?.manual)rows.push({household_id:HID,ticker:tk,mes:CM,precio:px,mon,fx:fx(CM),fecha:String(q.datetime||today).slice(0,10),fuente:'Twelve Data',manual:false,updated_at:new Date().toISOString()});
    }
    if(rows.length){const{error}=await sb.from('cotiz').upsert(rows,{onConflict:'household_id,ticker,mes'});if(error)throw error;await loadTable('cotiz');render()}
    pstatus(`Se guardaron ${rows.length} cotizaciones.`+(miss.length?` Sin datos: ${miss.join(', ')}. Se pueden cargar a mano.`:''),!!miss.length);
  }catch(e){
    pstatus(e.code===429?'Se alcanzó el límite del plan gratuito de Twelve Data. Probá de nuevo más tarde.':e.code===401?'La clave de Twelve Data no es válida.':'No se pudieron actualizar las cotizaciones: '+(e.message||e),true);
  }
  $('upd').disabled=false;
}

/* ---------- eventos ---------- */
function resetForm(){editing=null;$('monto').value='';$('nota').value='';$('save').textContent='Agregar';$('cancel').hidden=true;$('fh').textContent='Registrar movimiento'}
const monthOpts=(from,to)=>{const o=[];for(let i=from;i>=to;i--){const k=addM(CM,i);o.push(`<option value="${k}">${lab(k).replace(/^./,c=>c.toUpperCase())}</option>`)}return o.join('')};
$('mesm').innerHTML=monthOpts(3,-24);$('mesm').value=sel;
$('p-mes').innerHTML=monthOpts(0,-180);$('q-mes').innerHTML=monthOpts(0,-24);
$('chips').addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=+b.dataset.a;$('monto').value=a?String(num($('monto').value)+a):''});
const go=k=>{sel=k;if(!editing&&[...$('mesm').options].some(o=>o.value===k))$('mesm').value=k;render()};
$('prev').onclick=()=>go(addM(sel,-1));
$('next').onclick=()=>go(addM(sel,1));
$('cancel').onclick=resetForm;
$('plans').addEventListener('input',psum);
$('plans').addEventListener('change',e=>{if(e.target.classList.contains('pf'))anchors(e.target.closest('.pl'),e.target.value,null);psum()});
$('plans').addEventListener('click',e=>{const b=e.target.closest('.pdel');if(b){b.closest('.pl').remove();psum()}});
$('addp').onclick=()=>{$('plans').insertAdjacentHTML('beforeend',planRow({nombre:'',quien:'j',monto:'',frec:'mensual'}));psum();$('plans').lastElementChild.querySelector('.pn').focus()};
$('addu').onclick=()=>{$('users').insertAdjacentHTML('beforeend',userRow({id:'u'+Date.now().toString(36),nombre:''}));$('users').lastElementChild.querySelector('input').focus()};
$('users').addEventListener('click',e=>{const b=e.target.closest('.udel');if(!b)return;if($('users').children.length<2){status('Tiene que quedar al menos un usuario.',true);return}b.closest('.us').remove()});

$('form').addEventListener('submit',async e=>{
  e.preventDefault();
  const monto=num($('monto').value),mes=$('mesm').value;
  if(!(monto>0)){status('Poné un monto mayor a cero.',true);$('monto').focus();return}
  const row={mes,tipo:document.querySelector('input[name=tipo]:checked').value,quien:$('quien').value,monto,nota:$('nota').value.trim()};
  $('save').disabled=true;
  const{error}=editing?await sb.from('movs').update(row).eq('id',editing):await sb.from('movs').insert({...row,household_id:HID});
  $('save').disabled=false;
  if(error){status('No se pudo guardar: '+error.message,true);return}
  status(editing?'Cambios guardados.':'Movimiento guardado.');sel=mes;resetForm();reload('movs');
});
$('rows').addEventListener('click',async e=>{
  const ed=e.target.closest('[data-e]'),de=e.target.closest('[data-d]');
  if(ed){const x=movs.find(m=>m.id===ed.dataset.e);if(!x)return;editing=x.id;
    $('t-'+(TIPO[x.tipo]?x.tipo:'aporte')).checked=true;$('monto').value=num(x.monto);$('mesm').value=x.mes;if($('mesm').value!==x.mes){$('mesm').add(new Option(lab(x.mes),x.mes));$('mesm').value=x.mes}
    $('quien').innerHTML=qOpts(x.quien||'j');$('quien').value=x.quien||'j';$('nota').value=x.nota||'';
    $('save').textContent='Guardar cambios';$('cancel').hidden=false;$('fh').textContent='Editar movimiento';$('monto').focus();$('form').scrollIntoView({block:'start'});return}
  if(de){
    if(de.dataset.c!=='1'){de.dataset.c='1';de.textContent='¿Seguro?';setTimeout(()=>{if(de.isConnected){de.dataset.c='';de.textContent='Borrar'}},3000);return}
    const x=movs.find(m=>m.id===de.dataset.d);if(!x)return;
    const{error}=await sb.from('movs').delete().eq('id',x.id);
    if(error){status('No se pudo borrar: '+error.message,true);return}
    undo=x;reload('movs');
    status('Movimiento borrado.',false,{t:'Deshacer',f:async()=>{if(!undo)return;const u=undo;undo=null;const{error}=await sb.from('movs').insert({id:u.id,household_id:HID,mes:u.mes,tipo:u.tipo,quien:u.quien,monto:u.monto,nota:u.nota,created_at:u.created_at});if(error)status('No se pudo restaurar: '+error.message,true);else{status('Restaurado.');reload('movs')}}});
  }
});
$('cfg').addEventListener('submit',async e=>{
  e.preventDefault();
  $('csave').disabled=true;
  try{await saveCfg({planes:readPlans(),saldo:num($('c-saldo').value)||'',usuarios:readUsers(),cur:$('c-cur').value});status('Metas guardadas.');fillCfg();render()}
  catch(err){status('No se pudieron guardar las metas: '+(err.message||err),true)}
  $('csave').disabled=false;
});
$('pform').addEventListener('submit',async e=>{
  e.preventDefault();
  const tk=tkN($('p-tk').value),q=num($('p-q').value),mes=$('p-mes').value;
  if(!tk){pstatus('Poné el ticker.',true);$('p-tk').focus();return}
  if(!(q>0)){pstatus('Poné la cantidad de acciones.',true);$('p-q').focus();return}
  $('psave').disabled=true;
  const{error}=await sb.from('lotes').insert({household_id:HID,ticker:tk,cant:q,mes});
  $('psave').disabled=false;
  if(error){pstatus('No se pudo guardar la compra: '+error.message,true);return}
  $('p-tk').value='';$('p-q').value='';pstatus(`Compra registrada: ${q} ${tk} en ${lab(mes)}. Tocá “Actualizar cotizaciones” para traer los precios.`);reload('lotes');
});
$('lrows').addEventListener('click',async e=>{
  const de=e.target.closest('[data-ld]');if(!de)return;
  if(de.dataset.c!=='1'){de.dataset.c='1';de.textContent='¿Seguro?';setTimeout(()=>{if(de.isConnected){de.dataset.c='';de.textContent='Borrar'}},3000);return}
  const{error}=await sb.from('lotes').delete().eq('id',de.dataset.ld);
  if(error)pstatus('No se pudo borrar: '+error.message,true);else{pstatus('Compra borrada.');reload('lotes')}
});
$('qform').addEventListener('submit',async e=>{
  e.preventDefault();
  const tk=$('q-tk').value,ym=$('q-mes').value,px=num($('q-px').value),mon=$('q-mon').value,fx=num($('q-fx').value);
  if(!tk){pstatus('Primero registrá una compra de ese ticker.',true);return}
  if(!(px>0)){pstatus('Poné el precio.',true);return}
  if(mon!==cur()&&!(fx>0)){pstatus(`Poné el tipo de cambio de ${mon} a ${cur()}.`,true);return}
  const{error}=await sb.from('cotiz').upsert({household_id:HID,ticker:tk,mes:ym,precio:px,mon,fx:mon===cur()?1:fx,fecha:ym===CM?today:ym+'-'+pad(dim(ym)),fuente:'',manual:true,updated_at:new Date().toISOString()},{onConflict:'household_id,ticker,mes'});
  if(error){pstatus('No se pudo guardar la cotización: '+error.message,true);return}
  $('q-px').value='';$('q-fx').value='';pstatus(`Cotización de ${tk} para ${lab(ym)} guardada.`);reload('cotiz');
});
$('upd').onclick=updateQuotes;
$('kform').addEventListener('submit',async e=>{e.preventDefault();try{await saveCfg({tdKey:$('k-key').value.trim()});hmsg('Clave guardada.')}catch(err){hmsg('No se pudo guardar la clave: '+(err.message||err),true)}});
$('icopy').onclick=async()=>{try{await navigator.clipboard.writeText(household.invite_code);hmsg('Código copiado.')}catch(e){hmsg('No se pudo copiar; anotalo a mano.',true)}};
$('irot').onclick=async()=>{const{data,error}=await sb.rpc('rotate_invite',{p_household:HID});if(error)hmsg('No se pudo cambiar: '+error.message,true);else{household.invite_code=data;render();hmsg('Código nuevo generado. El anterior ya no sirve.')}};
$('exp').onclick=()=>{
  const{tdKey,...conf}=cfg;
  const data={version:1,exportado:new Date().toISOString(),config:conf,movs:movs.map(({id,mes,tipo,quien,monto,nota,created_at})=>({id,mes,tipo,quien,monto,nota,created_at})),lotes:lotes.map(({ticker,cant,mes})=>({ticker,cant,mes})),cotiz:Object.values(cot).flatMap(m=>Object.values(m))};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=`ahorro-${today}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('imp').addEventListener('change',async e=>{
  const f=e.target.files?.[0];if(!f)return;
  try{
    const d=JSON.parse(await f.text());
    if(movs.length||lotes.length){if(!confirm('Este hogar ya tiene datos. ¿Agregar los del archivo igual? Puede duplicar movimientos.')){e.target.value='';return}}
    const ok=x=>/^\d{4}-\d{2}$/.test(x||'');
    if(d.config&&typeof d.config==='object'){const{tdKey,...c}=d.config;await saveCfg(c)}
    const M=(d.movs||[]).filter(x=>ok(x.mes)&&['aporte','retiro','invertir'].includes(x.tipo)&&num(x.monto)>0).map(x=>({household_id:HID,mes:x.mes,tipo:x.tipo,quien:String(x.quien||'j'),monto:num(x.monto),nota:String(x.nota||''),...(x.created_at?{created_at:x.created_at}:{})}));
    const L=(d.lotes||[]).filter(x=>ok(x.mes)&&num(x.cant)>0&&x.ticker).map(x=>({household_id:HID,ticker:tkN(x.ticker),cant:num(x.cant),mes:x.mes}));
    const C=(d.cotiz||[]).filter(x=>ok(x.mes)&&num(x.precio)>0&&x.ticker&&x.mon).map(x=>({household_id:HID,ticker:tkN(x.ticker),mes:x.mes,precio:num(x.precio),mon:String(x.mon),fx:num(x.fx)||null,fecha:/^\d{4}-\d{2}-\d{2}$/.test(x.fecha||'')?x.fecha:null,fuente:String(x.fuente||''),manual:!!x.manual}));
    for(const[t,rows]of[['movs',M],['lotes',L]])if(rows.length){const{error}=await sb.from(t).insert(rows);if(error)throw error}
    if(C.length){const{error}=await sb.from('cotiz').upsert(C,{onConflict:'household_id,ticker,mes'});if(error)throw error}
    await Promise.all(['households','movs','lotes','cotiz'].map(loadTable));render();
    hmsg(`Importado: ${M.length} movimientos, ${L.length} compras, ${C.length} cotizaciones.`);
  }catch(err){hmsg('No se pudo importar: '+(err.message||err),true)}
  e.target.value='';
});
document.querySelectorAll('.out').forEach(b=>b.onclick=async()=>{await sb.auth.signOut();try{localStorage.removeItem('hid')}catch(e){}location.reload()});
new ResizeObserver(()=>forecast()).observe($('fsvg'));

// Ingreso
async function auth(up){
  const email=$('a-email').value.trim(),password=$('a-pass').value,m=$('a-msg');
  if(!email||password.length<6){m.className='msg err';m.textContent='Poné tu email y una contraseña de al menos 6 caracteres.';return}
  m.className='msg';m.textContent=up?'Creando cuenta…':'Entrando…';
  const{data,error}=up?await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):await sb.auth.signInWithPassword({email,password});
  if(error){m.className='msg err';m.textContent=error.message==='Invalid login credentials'?'Email o contraseña incorrectos.':error.message;return}
  if(up&&!data.session){m.textContent='Listo. Te mandamos un email para confirmar la cuenta; después volvé y entrá.';return}
  m.textContent='';
}
$('auth').addEventListener('submit',e=>{e.preventDefault();auth(false)});
$('a-up').onclick=()=>auth(true);
$('h-new').addEventListener('submit',async e=>{e.preventDefault();const{data,error}=await sb.rpc('create_household',{p_name:$('h-name').value});if(error){$('h-msg').textContent='Error: '+error.message;return}openHousehold(data)});
$('h-join').addEventListener('submit',async e=>{e.preventDefault();const{data,error}=await sb.rpc('join_household',{p_code:$('h-code').value});if(error){$('h-msg').textContent=error.message.includes('inválido')?'Ese código no existe.':'Error: '+error.message;return}openHousehold(data)});

// Arranque
const C=window.APP_CONFIG||{};
if(!window.supabase||!C.supabaseUrl||/TU-PROYECTO/.test(C.supabaseUrl)){
  show('s-auth');$('a-msg').className='msg err';$('a-msg').textContent=!window.supabase?'No se pudo cargar la librería de Supabase. Revisá la conexión.':'Falta configurar Supabase en config.js.';
}else{
  sb=window.supabase.createClient(C.supabaseUrl,C.supabaseAnonKey);
  let started=false;
  sb.auth.onAuthStateChange((ev,session)=>{
    user=session?.user||null;
    if(!user){started=false;show('s-auth');return}
    if(!started){started=true;setTimeout(afterLogin,0)}
  });
}
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
}
