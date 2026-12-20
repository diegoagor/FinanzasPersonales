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
const cap=s=>s.replace(/^./,c=>c.toUpperCase());

let sb=null,user=null,HID=null,household=null,chan=null,recovering=/type=recovery/.test(location.hash);
let cfg={},movs=[],lotes=[],cot={},members=[],loaded=false,editing=null,undo=null,sel=CM,gEdit=null;

/* ---------- dominio ---------- */
const cur=()=>/^[A-Z]{3}$/.test(cfg.cur||'')?cfg.cur:'EUR';
let PRIV=false;try{PRIV=localStorage.getItem('priv')==='1'}catch(e){}
const MASK='••••';
const fmt=v=>{if(PRIV)return MASK+' '+csym(cur());try{return new Intl.NumberFormat('es-ES',{style:'currency',currency:cur(),maximumFractionDigits:0,useGrouping:'always'}).format(v)}catch(e){return Math.round(v)+' '+cur()}};
const fmtS=v=>(v>=0?'+':'−')+fmt(Math.abs(v));
const nf=(v,d=2)=>Number(v).toLocaleString('es-ES',{minimumFractionDigits:0,maximumFractionDigits:d,useGrouping:'always'});
const csym=c=>({EUR:'€',USD:'$',ARS:'$',GBP:'£'}[c]||c);
const addM=(ym,k)=>{let[y,m]=ym.split('-').map(Number);m+=k;while(m>12){m-=12;y++}while(m<1){m+=12;y--}return y+'-'+pad(m)};
const lab=ym=>{const[y,m]=String(ym).split('-').map(Number);return MES[m-1]+' '+y};
const labS=ym=>{const[y,m]=String(ym).split('-').map(Number);return cap(MC[m-1])+' '+y};
const mc=ym=>MC[+String(ym).slice(5)-1];
const dim=ym=>{const[y,m]=ym.split('-').map(Number);return new Date(y,m,0).getDate()};
const dm=d=>{const x=String(d||'').split('-');return x.length===3?x[2]+'/'+x[1]:''};
const ymOf=x=>/^\d{4}-\d{2}$/.test(x.mes||'')?x.mes:'';
const users=()=>Array.isArray(cfg.usuarios)&&cfg.usuarios.length?cfg.usuarios:[{id:'a',nombre:'Persona 1'},{id:'b',nombre:'Persona 2'}];
const activos=()=>users().filter(u=>!u.baja);
const who=q=>q==='j'||!q?'En conjunto':(users().find(u=>u.id===q)?.nombre||'Usuario quitado');
const qOpts=v=>{const l=activos().map(u=>[u.id,u.nombre]);if(v&&v!=='j'&&!l.some(x=>x[0]===v))l.push([v,who(v)]);l.push(['j','En conjunto']);return l.map(([k,t])=>`<option value="${esc(k)}"${v===k?' selected':''}>${esc(t)}</option>`).join('')};
/* Vista: la pareja (todo) o solo yo (lo mío + mi parte de lo cargado en conjunto y del saldo inicial). */
let vista=null;
const W=q=>{if(!vista)return 1;q=q||'j';if(q===vista)return 1;if(q==='j')return 1/Math.max(1,activos().length);return 0};
const visible=q=>!vista||(q||'j')===vista||(q||'j')==='j';
const sumOf=(ym,t)=>movs.filter(x=>x.tipo===t&&(!ym||ymOf(x)===ym)).reduce((a,x)=>a+num(x.monto)*W(x.quien),0);
const net=ym=>sumOf(ym,'aporte')-sumOf(ym,'retiro');
const netQ=(ym,q)=>movs.filter(x=>ymOf(x)===ym&&(x.quien||'j')===q).reduce((a,x)=>a+(x.tipo==='aporte'?num(x.monto):x.tipo==='retiro'?-num(x.monto):0),0);
const cashUp=ym=>num(cfg.saldo)*W('j')+movs.filter(x=>ymOf(x)<=ym).reduce((a,x)=>a+(x.tipo==='aporte'?num(x.monto):x.tipo==='retiro'||x.tipo==='invertir'?-num(x.monto):0)*W(x.quien),0);
const FREQ={diaria:'Diaria',semanal:'Semanal',mensual:'Mensual',trimestral:'Trimestral',semestral:'Semestral',anual:'Anual'};
const STEP={trimestral:3,semestral:6,anual:12};
const ANC={trimestral:[[1,'ene, abr, jul y oct'],[2,'feb, may, ago y nov'],[3,'mar, jun, sep y dic']],semestral:[1,2,3,4,5,6].map(i=>[i,MC[i-1]+' y '+MC[i+5]]),anual:MES.map((n,i)=>[i+1,n])};
const ancText=p=>{const l=ANC[p.frec];if(!l)return'';const a=+p.ancla||STEP[p.frec];return(l.find(x=>x[0]===a)||l[l.length-1])[1]};
const plans=()=>Array.isArray(cfg.planes)?cfg.planes:[];
const planIn=(p,ym)=>{const m=+ym.slice(5),a=num(p.monto);if(p.frec==='diaria')return a*dim(ym);if(p.frec==='semanal')return a*dim(ym)/7;if(p.frec==='mensual')return a;const st=STEP[p.frec];if(!st)return 0;const an=+p.ancla||st;return((m-an)%st+st)%st===0?a:0};
const goalOf=(ym,q,list)=>(list||plans()).filter(p=>!q||p.quien===q).reduce((s,p)=>s+planIn(p,ym)*(q||list?1:W(p.quien)),0);
const next12=()=>Array.from({length:12},(_,i)=>addM(CM,i));
const yearOf=(list,q)=>next12().reduce((a,k)=>a+goalOf(k,q,list),0);
// Acciones
const tkN=t=>String(t||'').trim().toUpperCase();
const tickers=()=>[...new Set(lotes.map(l=>tkN(l.ticker)))].sort();
const holdAt=(tk,ym)=>lotes.filter(l=>tkN(l.ticker)===tk&&String(l.mes)<=ym).reduce((a,l)=>a+num(l.cant)*W(l.quien),0);
const quote=(tk,ym)=>{const m=cot[tk]||{};if(m[ym])return{q:m[ym],exact:true};const ks=Object.keys(m).sort();const k=ks.filter(x=>x<=ym).pop()||ks.find(x=>x>ym);return k?{q:m[k],exact:false}:null};
// Tipo de cambio: el de esa cotización o, si falta, el más cercano en el tiempo de la misma moneda.
const fxOf=q=>{const mon=q.mon||cur();if(mon===cur())return 1;if(num(q.fx)>0)return num(q.fx);let best=0,dist=1e9;for(const m of Object.values(cot))for(const o of Object.values(m))if(o.mon===mon&&num(o.fx)>0){const d=Math.abs(mDiff(o.mes,q.mes));if(d<dist){dist=d;best=num(o.fx)}}return best};
const mDiff=(a,b)=>{const[y1,m1]=a.split('-').map(Number),[y2,m2]=b.split('-').map(Number);return(y1-y2)*12+m1-m2};
const qVal=(q,n)=>{const p=num(q.precio),fx=fxOf(q);return p>0&&fx>0?n*p*fx:null};
const valAt=(tk,ym)=>{const n=holdAt(tk,ym);if(!n)return 0;const r=quote(tk,ym);return r?qVal(r.q,n):null};
const stockAt=ym=>{let v=0,miss=0;for(const tk of tickers()){const x=valAt(tk,ym);if(x==null)miss++;else v+=x}return{v,miss}};
const cartera=()=>stockAt(CM).v;
// Retorno medio de la cartera en los últimos 12 meses (ponderado por tiempo: las compras nuevas no cuentan como ganancia).
const valHold=(hy,py)=>{let v=0;for(const tk of tickers()){const n=holdAt(tk,hy);if(!n)continue;const r=quote(tk,py);const x=r?qVal(r.q,n):null;if(x==null)return null;v+=x}return v};
function retorno(){let f=1,n=0;for(let i=11;i>=0;i--){const m=addM(CM,-i),p=addM(m,-1),a=valHold(p,p),b=valHold(p,m);if(a>0&&b!=null){f*=b/a;n++}}
  if(n<3)return null;const mens=Math.pow(f,1/n)-1;return{mens,anual:Math.pow(1+mens,12)-1,n}}
const useRet=()=>{try{return localStorage.getItem('fc_ret')!=='0'}catch(e){return true}};
// S&P 500 (ETF SPY, cierres mensuales en dólares, sin dividendos). Se guarda para el hogar y se renueva una vez por mes.
function spx(){const D=cfg.tdSPX;if(!D||!D.c||D.c.length<13)return null;const c=D.c,n=c.length,cg=y=>n>y*12?Math.pow(c[n-1]/c[n-1-y*12],1/y)-1:null;return{y1:cg(1),y5:cg(5),y10:cg(10),asof:D.asof}}
const spxStale=()=>!cfg.tdSPX||String(cfg.tdSPX.d||'').slice(0,7)!==today.slice(0,7);
let spxBusy=false;
async function loadSPX(){
  if(spxBusy||!cfg.tdKey||!spxStale()||tdCheck('spx',1))return;spxBusy=true;tdRun=0;
  try{const j=await td('time_series',{symbol:'SPY',interval:'1month',outputsize:125});const v=(j.values||[]).slice().reverse().filter(x=>apiNum(x.close)>0);
    if(v.length)await saveCfg({tdSPX:{d:today,asof:String(v[v.length-1].datetime).slice(0,10),c:v.map(x=>Math.round(apiNum(x.close)*100)/100)}});}
  catch(e){}
  await tdLog('spx',tdRun);spxBusy=false;render();
}
// Rendimiento anual que usa el pronóstico
const FCDEF={modo:'spx',fijo:7,aportes:false};
const fcCfg=()=>({...FCDEF,...(cfg.fc||{})});
function fcRate(){const F=fcCfg(),S=spx(),R=retorno();
  if(F.modo==='cero')return{a:0,l:'0 %: sin suponer subidas'};
  if(F.modo==='cartera'&&R)return{a:R.anual,l:`mi cartera (últimos ${R.n} meses)`};
  if(F.modo==='fijo')return{a:num(F.fijo)/100,l:'tasa fija'};
  if(S&&S.y10!=null)return{a:S.y10,l:'S&P 500, promedio de 10 años'};
  if(S&&S.y5!=null)return{a:S.y5,l:'S&P 500, promedio de 5 años'};
  return{a:0.07,l:'7 % estimado (sin datos del S&P todavía)'};
}
// Proyección mes a mes: liquidez + aportes (invertidos o no) + acciones actuales creciendo a la tasa elegida.
function proj(p,H,cash,cart){const F=fcCfg(),m=Math.pow(1+fcRate().a,1/12)-1;let c=cash,a=0,s_=cart;const v=[cash+cart];
  for(let i=1;i<=H;i++){s_*=1+m;const g=goalOf(addM(CM,i))*p;if(F.aportes){a=a*(1+m)+g}else c+=g;v.push(c+a+s_)}return v}
// Compras de acciones como aporte: cada compra vale cantidad × cotización de ese mes.
// Si en el mes se registró plata "pasada a inversiones", esa parte ya estaba contada y no se suma dos veces.
// Valor de una compra: con el precio que se pagó si está cargado; si no, con el cierre del mes.
const lotVal=l=>{const r=quote(tkN(l.ticker),l.mes);if(!r)return null;const px=num(l.precio);if(px>0){const fx=fxOf(r.q);return fx>0?num(l.cant)*px*fx:null}return qVal(r.q,num(l.cant))};
// Compras pagadas con ahorro: tienen una salida de liquidez vinculada (movs.lote_id). Se compensan exacto y no cuentan como ahorro nuevo.
// "A inversiones" viejo (sin vincular) del mismo mes que una compra: el de la misma persona y monto más parecido.
const legacyFor=l=>{const c=movs.filter(x=>x.tipo==='invertir'&&!x.lote_id&&ymOf(x)===l.mes);if(!c.length)return null;const v=lotVal(l)||0;return c.sort((a,b)=>((a.quien||'j')===(l.quien||'j')?0:1)-((b.quien||'j')===(l.quien||'j')?0:1)||Math.abs(num(a.monto)-v)-Math.abs(num(b.monto)-v))[0]};
const linkOf=id=>movs.find(x=>x.lote_id&&String(x.lote_id)===String(id));
const buys=(ym,q)=>lotes.filter(l=>l.mes===ym&&(!q||(l.quien||'j')===q));
const buyVal=(ym,q)=>buys(ym,q).reduce((a,l)=>a+(lotVal(l)||0)*(q?1:W(l.quien)),0);
const buyNew=(ym,q)=>buys(ym,q).filter(l=>!linkOf(l.id)).reduce((a,l)=>a+(lotVal(l)||0)*(q?1:W(l.quien)),0);
const invQ=(ym,q)=>movs.filter(x=>x.tipo==='invertir'&&!x.lote_id&&ymOf(x)===ym&&(!q||(x.quien||'j')===q)).reduce((a,x)=>a+num(x.monto)*(q?1:W(x.quien)),0);
const stockC=(ym,q)=>Math.max(0,buyNew(ym,q)-invQ(ym,q));
const saved=(ym,q)=>(q?netQ(ym,q):net(ym))+stockC(ym,q);
const PAL=['#5AA9FF','#7B8FB8','#F5A35C','#4CC38A','#C38AE8','#E8C35A','#5AD1D1','#F0726B'];
// Colores por persona (fijos según el orden de alta) y la persona vinculada a cada cuenta.
const PPAL=['#5AA9FF','#F5A35C','#4CC38A','#C38AE8','#E8C35A','#5AD1D1'];
const colorOf=q=>{if(q==='j'||!q)return'#8B95A7';const i=users().findIndex(u=>u.id===q);return PPAL[(i<0?0:i)%PPAL.length]};
const links=()=>cfg.vinculos&&typeof cfg.vinculos==='object'?cfg.vinculos:{};
const defWho=()=>me()||activos()[0]?.id||'j';
const me=()=>{const v=links()[user?.id];return v&&users().some(u=>u.id===v&&!u.baja)?v:null};
const tag=q=>`<span class="tag" style="--c:${colorOf(q)}">${esc(who(q))}</span>`;
function whoChips(id,v,noJ){const h=$(id);h.value=v||'';const box=document.querySelector(`.who[data-for="${id}"]`);if(!box)return;
  const l=activos().map(u=>u.id);if(v&&v!=='j'&&!l.includes(v))l.push(v);if(v==='j'&&!noJ)l.push('j');
  box.innerHTML=l.map(k=>`<button type="button" role="radio" aria-checked="${k===v}" data-v="${esc(k)}" style="--c:${colorOf(k)}"><i></i>${esc(who(k))}${k===me()&&id!=='me-who'?' <small>vos</small>':''}</button>`).join('')}

/* ---------- avisos y pestañas ---------- */
let tt=null;
function toast(msg,err,btn){
  const t=$('toast');clearTimeout(tt);t.className=err?'err':'';t.textContent='';
  const s=document.createElement('span');s.textContent=msg;t.append(s);
  if(btn){const b=document.createElement('button');b.type='button';b.textContent=btn.t;b.onclick=()=>{t.classList.add('hide');btn.f()};t.append(b)}
  tt=setTimeout(()=>t.classList.add('hide'),btn?8000:err?6000:3000);
}
function show(id){for(const s of['s-auth','s-home','s-app','s-reset'])$(s).classList.toggle('hide',s!==id)}
const TABS=['resumen','movimientos','cartera','metas','hogar'];
function route(){
  const t=TABS.includes(location.hash.slice(1))?location.hash.slice(1):'resumen';
  for(const x of TABS)$('t-'+x).classList.toggle('hide',x!==t);
  document.querySelectorAll('.tabs a').forEach(a=>a.dataset.t===t?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  document.querySelector('.mnav').style.visibility=t==='resumen'||t==='movimientos'?'visible':'hidden';
  if(t==='resumen')requestAnimationFrame(forecast);
}
addEventListener('hashchange',()=>{route();scrollTo(0,0)});

/* ---------- render ---------- */
function render(){
  if(!loaded)return;
  $('hname').textContent=household?.name||'2+2';
  $('mes').textContent=labS(sel).replace(/ (\d{4})$/,' $1');
  $('cursym').textContent=csym(cur());
  const mi=me();
  $('av').textContent=mi?who(mi).trim().charAt(0).toUpperCase():'?';document.querySelector('.me').style.setProperty('--c',colorOf(mi));
  $('hme').innerHTML=mi?`Sesión de <b>${esc(who(mi))}</b>`:esc(user?.email||'');
  if(!editing)whoChips('quien',($('quien').value&&$('quien').value!=='j'?$('quien').value:'')||defWho());
  if(!lEdit)whoChips('p-who',($('p-who').value&&$('p-who').value!=='j'?$('p-who').value:'')||defWho());
  renderIam();
  {const mi=me();let w='';try{w=localStorage.getItem('vista_'+HID)||''}catch(e){}vista=mi&&w==='yo'?mi:null;
   $('vseg').classList.toggle('hide',!mi);if(mi){$('vyo').textContent='Míos ('+who(mi)+')';$('vseg').querySelectorAll('button').forEach(b=>b.classList.toggle('on',(b.dataset.v==='yo')===!!vista))}
   $('vnote')&&$('vnote').remove();if(vista)$('vseg').insertAdjacentHTML('afterend','<div class="note" id="vnote" style="margin:-4px 0 8px;font-size:11px">Lo tuyo + la mitad de lo cargado en conjunto y del saldo inicial.</div>'.replace('la mitad',activos().length===2?'la mitad':'tu parte'))}
  renderResumen();renderMov();renderCartera();renderMetas();renderHogar();
}

function renderResumen(){
  const cash=cashUp('9999-12'),cart=cartera(),tot=cash+cart,pv=addM(CM,-1),prevTot=cashUp(pv)+stockAt(pv).v,d=tot-prevTot,nm=saved(sel);
  $('r-total').textContent=fmt(tot);
  $('r-delta').innerHTML=movs.length||lotes.length?`<b class="${d>=0?'pos':'neg'}" style="font-size:11px">${esc(fmtS(d))} vs ${esc(mc(pv))}</b>`:'';
  $('r-cash').textContent=fmt(cash);$('r-stock').textContent=fmt(cart);
  {const t=cash+cart,pc=t>0?Math.round(cash/t*100):0;$('r-cashl').innerHTML='Liquidez · <span class="pctl">'+pc+' %</span>';$('r-stockl').textContent='Acciones · '+(t>0?100-pc:0)+' %';}
  $('r-netl').textContent='Ahorro '+mc(sel);$('r-net').textContent=fmtS(nm);$('r-net').className=nm>0?'pos':nm<0?'neg':'';
  forecast();renderObj();if(spxStale())loadSPX();
  const[y,m]=sel.split('-').map(Number),q=Math.floor((m-1)/3),qm=[0,1,2].map(i=>y+'-'+pad(q*3+i+1));
  const qv=qm.reduce((a,k)=>a+saved(k),0),gM=goalOf(sel),gT=qm.reduce((a,k)=>a+goalOf(k),0);
  $('r-goals').innerHTML=gbar(cap(MES[m-1]),[sel])+gbar(`Trimestre ${MC[q*3]}–${MC[q*3+2]}`,qm)+heat();
  const nx=Array.from({length:6},(_,i)=>addM(CM,i+1)),gv=nx.map(k=>goalOf(k)),mx=Math.max(...gv);
  $('r-next-t').textContent=gv.some(Boolean)?fmt(gv.reduce((a,b)=>a+b,0))+' en 6 meses':'sin metas';
  $('r-next').innerHTML=nx.map((k,i)=>`<div class="${mx>0&&gv[i]===mx&&gv.filter(x=>x===mx).length===1?'hi':''}"><small>${mc(k)}</small><b>${esc(nfP(Math.round(gv[i]),0))}</b></div>`).join('');
}

/* Metas: barra repartida por persona, con una marca donde está la meta y lo que sobra o falta. */
function gbar(t,ks){
  const per=[...activos().map(u=>u.id),'j'].filter(k=>W(k)>0).map(k=>({k,v:Math.max(0,ks.reduce((a,m)=>a+saved(m,k),0))*W(k),g:ks.reduce((a,m)=>a+goalOf(m,k),0)*W(k)})).filter(o=>o.v||o.g);
  const V=Math.max(0,ks.reduce((a,m)=>a+saved(m),0)),G=ks.reduce((a,m)=>a+goalOf(m),0),sc=Math.max(V,G,1),pv=per.reduce((a,o)=>a+o.v,0)||1;
  const st=!G?'<span class="mut">sin meta</span>':V>=G?`<span class="pos">${V-G<1?'meta cumplida':'+'+esc(fmt(V-G))+' sobre la meta'}</span>`:`<span class="neg">faltan ${esc(fmt(G-V))}</span>`;
  return `<div class="gb"><div class="prog"><span>${esc(t)}</span><span><b>${esc(fmt(V))}</b><span class="mut"> / ${G?esc(fmt(G))+' · <b style="color:var(--ink)">'+Math.round(V/G*100)+'%</b>':'—'}</span></span></div>
    <div class="gbar">${per.filter(o=>o.v).map(o=>`<i style="width:${(o.v/pv*V/sc*100).toFixed(2)}%;background:${colorOf(o.k)}"></i>`).join('')}${G?`<span class="gm" style="left:${(G/sc*100).toFixed(2)}%"></span>`:''}</div>
    <div class="gl">${per.map(o=>`<span><i style="background:${colorOf(o.k)}"></i>${esc(who(o.k).replace('En conjunto','Juntos'))} <b class="${o.g&&o.v>=o.g?'pos':''}">${esc(nfP(Math.round(o.v),0))}</b>${o.g?'<span class="mut">/'+esc(nfP(Math.round(o.g),0))+'</span>':''}</span>`).join('')}<span class="st">${st}</span></div></div>`;
}
/* Últimos 12 meses hasta el elegido, coloreados por cumplimiento. */
function heat(){
  const ks=Array.from({length:12},(_,i)=>addM(sel,i-11));let racha=0;
  const first=[...movs.map(ymOf),...lotes.map(l=>String(l.mes))].sort()[0]||CM;
  const cells=ks.map(k=>{const v=saved(k),g=k<first?0:goalOf(k),p=g?v/g:null;const c=p==null?(v>0?'h-ok':'h-0'):p>=1.5?'h-top':p>=1?'h-ok':p>=.5?'h-mid':'h-low';
    return {k,c,p,v,g}});
  for(let i=cells.length-1;i>=0;i--){const x=cells[i];if(x.k>CM)continue;if(x.p!=null&&x.p>=1)racha++;else break}
  return `<div class="gb"><div class="prog"><span style="white-space:nowrap">Últimos 12 meses</span><span class="mut">${racha?`<b class="pos">${racha} ${racha===1?'mes':'meses'}</b> seguidos`:'<span class="hk"><i class="h-low"></i>&lt;50% <i class="h-mid"></i>&lt;100% <i class="h-ok"></i>✓</span>'}</span></span></div>
    <div class="heat">${cells.map(x=>`<button type="button" class="${x.c}${x.k===sel?' on':''}" data-go="${x.k}" title="${esc(mc(x.k))}: ${esc(fmt(x.v))}${x.g?' de '+esc(fmt(x.g)):''}"><b>${x.p==null?'—':x.p>=1?'✓':Math.round(x.p*100)+'%'}</b><small>${mc(x.k)}</small></button>`).join('')}</div></div>`;
}

function renderObj(){
  const O=cfg.objetivo,el=$('o-body');if(!el)return;
  const cash=cashUp('9999-12'),cart=cartera(),tot=cash+cart;
  if(!O||!(num(O.monto)>0)){$('o-title').textContent='Objetivo de ahorro';el.innerHTML=`<div class="note" style="margin:0">Poné un monto objetivo (por ejemplo, lo que necesitan para un terreno) y la app calcula cuándo llegan y cuánto hay que ahorrar por mes.</div>`;$('o-edit').textContent='Definir';return}
  $('o-edit').textContent='Editar';const M=num(O.monto),pct=Math.max(0,tot)/M;
  $('o-title').textContent=O.nombre?`Objetivo · ${O.nombre}`:'Objetivo de ahorro';
  const P=[1,.75,.5],when=P.map(p=>{const v=proj(p,360,cash,cart);const i=v.findIndex((x,k)=>x>=M);return i});
  const lab_=i=>i<0?'más de 30 años':i===0?'¡ya llegaron!':`${mc(addM(CM,i))} ${addM(CM,i).slice(2,4)} <small>${i<12?i+' m':nf(i/12,1)+' a'}</small>`;
  let need='';if(O.fecha&&O.fecha>CM){const n=mDiff(O.fecha,CM),F=fcCfg(),m=Math.pow(1+fcRate().a,1/12)-1,fut=cash+cart*Math.pow(1+m,n),fac=F.aportes&&m>0?(Math.pow(1+m,n)-1)/m:n,pm=Math.max(0,(M-fut)/fac);
    need=`<div class="o-need">Para llegar en <b>${esc(lab(O.fecha))}</b> necesitan ahorrar <b>${esc(fmt(pm))}/mes</b>${pm>0?` · hoy planifican ${esc(fmt(goalOf(addM(CM,1))))}/mes`:''}.</div>`}
  el.innerHTML=`<div class="o-top"><b class="big2">${esc(fmt(tot))}</b><span class="mut"> de ${esc(fmt(M))} · ${Math.round(pct*100)} %</span></div>
    <div class="mbar2"><i class="${pct>=1?'ok':pct>=.5?'mid':'low'}" style="width:${Math.min(100,pct*100).toFixed(1)}%"></i></div>
    <div class="o-when">${P.map((p,k)=>`<div><small>${p*100} % de las metas</small><b>${lab_(when[k])}</b></div>`).join('')}</div>${need}
    <div class="note" style="margin:4px 0 0">Con el rendimiento elegido en el pronóstico (${esc(fcRate().l)}). Faltan ${esc(fmt(Math.max(0,M-tot)))}.</div>`;
}
function forecast(){
  const svg=$('fsvg');if(!svg||!loaded||$('t-resumen').classList.contains('hide'))return;
  const cash=cashUp('9999-12'),cart=cartera(),N=12,T=24;
  const ms=Array.from({length:T+1},(_,i)=>addM(CM,i-N));
  const past=ms.slice(0,N).map(k=>cashUp(k)+stockAt(k).v);past.push(cash+cart);
  const FR=fcRate(),F=fcCfg(),R=retorno(),SP=spx(),pc=x=>x==null?'—':(x>=0?'+':'−')+nf(Math.abs(x*100),1)+' %';
  $('r-ret').innerHTML=`<span class="mut">Las acciones${F.aportes?' y los aportes':''} crecen <b class="${FR.a>=0?'pos':'neg'}">${pc(FR.a)}/año</b> · ${esc(FR.l)}</span>`;
  $('fcm').innerHTML=`<div class="fcb">${[['spx',`S&P 500 ${SP&&SP.y10!=null?pc(SP.y10):''}`],['cartera',`Mi cartera ${R?pc(R.anual):''}`],['fijo',`Fijo ${nf(num(F.fijo),1)} %`],['cero','0 %']].map(([k,l])=>`<button type="button" class="${F.modo===k?'on':''}" data-fcm="${k}" ${k==='cartera'&&!R?'disabled':''}>${l}</button>`).join('')}</div>
    <label class="fca"><input type="checkbox" id="fc-ap" ${F.aportes?'checked':''}> Los aportes futuros también se invierten (si no, quedan como liquidez sin rendimiento)</label>`;
  const S=[{p:1,c:'#5AA9FF'},{p:.75,c:'#7B8FB8'},{p:.5,c:'#F5A35C'}].map(s=>({...s,v:proj(s.p,N,cash,cart)}));
  const stk=null;
  $('r-range').textContent=`${mc(ms[0])} ${ms[0].slice(2,4)} – ${mc(ms[T])} ${ms[T].slice(2,4)}`;
  hitos(cash,cart,stk);
  $('r-leg').innerHTML=`<div><small><i style="background:#E7EBF2"></i>Hoy</small><b>${esc(fmt(cash+cart))}</b></div>`+S.map(s=>`<div><small><i style="background:${s.c}"></i>${s.p*100}%</small><b>${esc(fmt(s.v[N]))}</b></div>`).join('');
    const W=svg.clientWidth||326,H=170,pt=8,pb=22;
  const all=[...past,...S.flatMap(s=>s.v)],mn=Math.min(...all),mx=Math.max(...all,mn+1),pad_=(mx-mn)*.08,lo=mn-pad_,hi=mx+pad_;
  const X=i=>6+(W-12)*i/T,Y=v=>pt+(H-pt-pb)*(1-(v-lo)/(hi-lo));
  const k=v=>PRIV?MASK:Math.abs(v)>=1e6?nf(v/1e6,1)+'M':Math.abs(v)>=1e3?nf(Math.round(v/1e3),0)+'k':nf(Math.round(v),0);
  let g=`<rect x="${X(N)}" y="${pt}" width="${X(T)-X(N)+6}" height="${H-pt-pb}" fill="#161B25"></rect>`;
  [.2,.5,.8].forEach(f=>{const v=lo+(hi-lo)*f,y=Y(v);g+=`<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#1E2531"></line><text x="2" y="${y-3}">${esc(k(v))}</text>`});
  g+=`<line x1="${X(N)}" x2="${X(N)}" y1="${pt}" y2="${H-pb}" stroke="#3A4456" stroke-dasharray="3 3"></line><text x="${X(N)+4}" y="${pt+11}" style="fill:#8B95A7">hoy</text>`;
  ms.forEach((m_,i)=>{if(i%6===0)g+=`<text x="${X(i)}" y="${H-6}" text-anchor="${i===0?'start':i===T?'end':'middle'}">${mc(m_)} ${m_.slice(2,4)}</text>`});
  S.slice().reverse().forEach(s=>{g+=`<polyline fill="none" stroke="${s.c}" stroke-width="2" stroke-dasharray="5 4" points="${s.v.map((v,i)=>X(N+i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')}"></polyline><circle cx="${X(T)}" cy="${Y(s.v[N])}" r="3" fill="${s.c}"></circle>`});
  g+=`<polyline fill="none" stroke="#E7EBF2" stroke-width="2.5" points="${past.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')}"></polyline><circle cx="${X(N)}" cy="${Y(past[N])}" r="3.5" fill="#E7EBF2"></circle>`;
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.innerHTML=g;
}

/* Próximos escalones (10k, 25k, 50k, 100k…): mes en que se llega con cada escenario, cumpliendo las metas al 100/75/50 %.
   Las acciones (y los aportes, si se eligió) crecen a la tasa elegida en el pronóstico. */
const ESC=[10e3,25e3,50e3,75e3,100e3,150e3,200e3,250e3,300e3,400e3,500e3,750e3,1e6,1.5e6,2e6];
function hitos(cash,cart,stk){
  const el=$('r-hitos');if(!el)return;const tot=cash+cart,next=ESC.filter(v=>v>tot).slice(0,3);
  if(!next.length){el.innerHTML='';return}
  const H=360,P=[1,.75,.5];
  const when=P.map(p=>{const pv=proj(p,H,cash,cart),r={};next.forEach(v=>{const i=pv.findIndex((x,k)=>k>0&&x>=v);if(i>0)r[v]=i});return r});
  const k=v=>PRIV?MASK:v>=1e6?nf(v/1e6,v%1e6?1:0)+'M':nf(v/1e3,0)+'k';
  const cell=i=>i==null?'<td class="mut">más de 30 años</td>':`<td><b>${mc(addM(CM,i))} ${addM(CM,i).slice(2,4)}</b> <span class="mut">${i<12?i+' m':nf(i/12,1)+' a'}</span></td>`;
  const f=when[0][next[0]],open=el.querySelector('details')?.open;
  el.innerHTML=`<details${open?' open':''}><summary><span class="lbl">¿Cuándo llego a ${k(next[0])}?</span><span class="mut" style="font-size:11px">${f!=null?`<b style="color:var(--ink)">${mc(addM(CM,f))} ${addM(CM,f).slice(2,4)}</b> al 100% · `:''}faltan ${esc(fmt(next[0]-tot))}</span></summary>
    <table><thead><tr><th>Escalón</th><th>100%</th><th>75%</th><th>50%</th></tr></thead><tbody>${next.map(v=>`<tr><td><b>${k(v)}</b></td>${when.map(r=>cell(r[v])).join('')}</tr>`).join('')}</tbody></table></details>`;
}

const CATS=['Viaje','Casa','Auto','Salud','Regalos','Ocio','Imprevistos','Otros'];
let mFilt='todo';
/* Aportes planificados del mes para la persona de la sesión (y los en conjunto), con los que ya se registraron. */
function pendientes(ym){
  const mi=me(),ps=plans().map((p,i)=>({...p,i,amt:planIn(p,ym)})).filter(p=>p.amt>0&&(!mi||p.quien===mi));
  const used=new Set();
  return ps.map(p=>{const m=movs.find(x=>!used.has(x.id)&&x.tipo==='aporte'&&ymOf(x)===ym&&(x.quien||'j')===(p.quien||'j')&&((p.nombre&&x.nota===p.nombre)||Math.abs(num(x.monto)-p.amt)<0.5));if(m)used.add(m.id);return {...p,done:m||null}});
}
function renderPend(){
  const el=$('pend'),P=pendientes(sel),mi=me();
  // atajo dentro del formulario: completar con un aporte de la meta
  const qq=P.filter(p=>!p.done);
  $('metaq').innerHTML=!editing&&qq.length?`<span class="mq-l">Según la meta:</span>`+qq.map(p=>`<button type="button" data-mq="${p.i}">${esc(p.nombre||'Aporte')} <b>${esc(fmt(p.amt))}</b></button>`).join(''):'';
  if(!P.length){el.classList.remove('hide');el.innerHTML=`<div class="ch" style="margin-bottom:2px"><h2>Registrar rápido</h2></div><div class="note" style="margin:0">${plans().length?`No hay aportes planificados de ${mi?esc(who(mi)):'nadie'} para ${esc(lab(sel).split(' ')[0].toLowerCase())}.`:'Todavía no hay aportes planificados.'} Cargalos en <a href="#metas">Metas</a> (sueldo, bono…) y acá vas a poder registrarlos en un toque.</div>`;return}
  el.classList.remove('hide');
  const left=P.filter(p=>!p.done),tot=left.reduce((a,p)=>a+p.amt,0);
  el.innerHTML=`<div class="ch" style="margin-bottom:2px"><h2>Para registrar en ${esc(lab(sel).split(' ')[0].toLowerCase())}</h2><span class="mut" style="font-size:11px">${left.length?`${left.length} de ${P.length} · ${esc(fmt(tot))}`:'todo registrado ✓'}</span></div>
    ${sel>CM?`<div class="malert" style="margin:4px 0 6px">${esc(cap(lab(sel)))} todavía no empezó: lo que registres acá queda como aporte adelantado de ese mes.</div>`:''}<div class="note" style="margin:0 0 4px">Tus aportes planificados en <a href="#metas">Metas</a>${mi?` (${esc(who(mi))})`:''}. Cada uno registra lo suyo; el total del hogar es la suma.</div>
    ${P.map(p=>`<div class="pd ${p.done?'done':''}"><div class="sp"><b>${esc(p.nombre||FREQ[p.frec]||'Aporte')}</b><span>${tag(p.quien)} · ${esc(FREQ[p.frec]||'')}</span></div><b class="pa">+${esc(fmt(p.amt))}</b>${p.done?'<span class="okc">✓ registrado</span>':`<button type="button" class="btn2 pk" data-pq="${p.i}">✓ Registrar</button><button type="button" class="lk" data-pe="${p.i}">Otro monto</button>`}</div>`).join('')}`;
}
function mAlert(){
  if(sel!==CM)return '';const day=+today.slice(8,10),dm_=dim(CM),ap=sumOf(CM,'aporte'),g=goalOf(CM),nm=saved(CM);
  if(!ap&&day>=10)return `<div class="malert">Van ${day} días de ${esc(lab(CM).split(' ')[0].toLowerCase())} y todavía no hay aportes registrados.</div>`;
  if(g&&day>=15&&nm<g*day/dm_*0.6)return `<div class="malert">Meta en riesgo: a esta altura del mes deberían llevar ~${esc(fmt(g*day/dm_))} y llevan ${esc(fmt(Math.max(0,nm)))}.</div>`;
  return '';
}
function renderCats(){
  const y=sel.slice(0,4),rs=movs.filter(x=>x.tipo==='retiro'&&ymOf(x).slice(0,4)===y&&visible(x.quien));
  $('rcats').classList.toggle('hide',!rs.length);if(!rs.length)return;
  const by={};rs.forEach(x=>{const c=x.categoria||'Sin categoría';by[c]=(by[c]||0)+num(x.monto)*W(x.quien)});
  const tot=Object.values(by).reduce((a,b)=>a+b,0),mx=Math.max(...Object.values(by));
  $('rc-title').textContent='Retiros de '+y;$('rc-tot').textContent=fmt(tot)+' en total';
  $('rc-rows').innerHTML=Object.entries(by).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<div class="rc"><span>${esc(c)}</span><span class="hb"><i style="width:${(v/mx*100).toFixed(0)}%"></i></span><b>${esc(fmt(v))}</b><small>${Math.round(v/tot*100)} %</small></div>`).join('')+(by['Sin categoría']?'<p class="note" style="margin:6px 0 0">Editá los retiros viejos para ponerles categoría.</p>':'');
}
const ICON={aporte:['M12 19V5M5 12l7-7 7 7','var(--pos)'],retiro:['M12 5v14M5 12l7 7 7-7','var(--neg)'],invertir:['M3 17l6-6 4 4 8-8M15 7h6v6','var(--acc)']};
function renderMov(){
  const nm=saved(sel),list=movs.filter(x=>ymOf(x)===sel&&visible(x.quien)).sort((a,b)=>(b.ts||0)-(a.ts||0)),bl=buys(sel).filter(l=>visible(l.quien)),bv=buyVal(sel),sc=stockC(sel);
  $('m-title').textContent=cap(lab(sel));
  $('m-net').textContent='Ahorro '+fmtS(nm);$('m-net').className=nm>0?'pos':nm<0?'neg':'mut';
  const g=goalOf(sel),ap=sumOf(sel,'aporte'),re=sumOf(sel,'retiro'),iv=sumOf(sel,'invertir');
  if(g){const pct=Math.max(0,nm)/g,w=Math.min(100,pct/1.5*100),mk=100/1.5,st=pct>=1?'ok':pct>=.5?'mid':'low';
    $('m-prog').innerHTML=`<div class="mp-row"><span class="mut">Meta del mes ${esc(fmt(g))}</span><b class="${st}">${Math.round(pct*100)} %</b></div><div class="mbar2"><i class="${st}" style="width:${w.toFixed(1)}%"></i><u style="left:${mk.toFixed(1)}%"></u></div><div class="mut" style="font-size:11px;margin-top:3px">${pct>=1?`Meta cumplida${nm>g?` · ${esc(fmt(nm-g))} por encima`:''}`:sel>CM?'Mes futuro':`Faltan ${esc(fmt(g-Math.max(0,nm)))} para la meta`}</div>`;}
  else $('m-prog').innerHTML=`<div class="mut" style="font-size:11px;margin:2px 0 6px">Este mes no tiene meta. Se definen en <a href="#metas">Metas</a>.</div>`;
  $('m-sum').innerHTML=`<div class="mt ap"><small>Aportes</small><b>+${esc(fmt(ap))}</b></div><div class="mt in"><small>Acciones con plata nueva</small><b>+${esc(fmt(sc))}</b>${bv?`<em>${esc(fmt(bv))} comprados${iv?` · ${esc(fmt(Math.min(iv,bv)))} del ahorro`:''}</em>`:''}</div><div class="mt re"><small>Retiros</small><b>−${esc(fmt(re))}</b></div>`;
  $('m-prog').insertAdjacentHTML('beforeend',mAlert());
  renderPend();renderCats();
  const cnt={todo:list.length+bl.length,aporte:list.filter(x=>x.tipo==='aporte').length,retiro:list.filter(x=>x.tipo==='retiro').length,invertir:list.filter(x=>x.tipo==='invertir').length,compra:bl.length};
  $('mfilt').innerHTML=(cnt.todo>2?[['todo','Todo'],['aporte','Aportes'],['retiro','Retiros'],['invertir','A inversiones'],['compra','Compras']].filter(([k])=>k==='todo'||cnt[k]).map(([k,l])=>`<button type="button" class="${mFilt===k?'on':''}" data-mf="${k}">${l} <span>${cnt[k]}</span></button>`).join(''):'');
  if(mFilt!=='todo'&&!cnt[mFilt])mFilt='todo';
  $('m-ltitle').textContent='Movimientos de '+lab(sel).split(' ')[0].toLowerCase();
  $('m-lcount').textContent=(list.length+bl.length)?`${list.length+bl.length} ${list.length+bl.length===1?'registro':'registros'}`:'';
  const brow=bl.map(l=>{const v=lotVal(l);return `<div class="li mv buy"><span class="ic" style="color:var(--acc)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"></path></svg></span><div><div class="t">Compra · ${esc(tkN(l.ticker))} ${esc(nfP(num(l.cant),4))} acc.</div><div class="s">${tag(l.quien)} · ${linkOf(l.id)?'pagada con ahorro':'plata nueva'} · ${num(l.precio)>0?'precio de compra':'precio de cierre del mes'}</div></div><div class="r"><b style="color:var(--acc)">${v==null?'sin precio':'+'+esc(fmt(v))}</b><a class="lk" href="#cartera">Cartera</a></div></div>`}).join('');
  const flist=mFilt==='todo'?list:mFilt==='compra'?[]:list.filter(x=>x.tipo===mFilt),fbrow=mFilt==='todo'||mFilt==='compra'?brow:'';
  $('rows').innerHTML=(list.length||bl.length)?fbrow+flist.map(x=>{const[ic,c]=ICON[x.tipo]||ICON.aporte,d=x.ts?new Date(x.ts):null;
    return `<div class="li mv ${esc(x.tipo)}"><span class="ic" style="color:${c}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ic}"></path></svg></span>
      <div><div class="t">${x.lote_id?'Del ahorro a acciones':esc(TIPO[x.tipo]||x.tipo)}${x.categoria?` <span class="ctag">${esc(x.categoria)}</span>`:''}${x.nota?' · '+esc(x.nota):''}</div><div class="s">${tag(x.quien)}${d?' · cargado '+pad(d.getDate())+'/'+pad(d.getMonth()+1):''}</div></div>
      <div class="r"><b style="color:${c}">${x.tipo==='retiro'?'−':x.tipo==='aporte'?'+':''}${esc(fmt(num(x.monto)))}</b>${x.lote_id?`<a class="lk" href="#cartera" title="Se edita desde la compra">Ver compra</a>`:`${x.tipo!=='invertir'?`<button type="button" class="lk" data-rp="${esc(x.id)}" title="Copiar al mes siguiente">Repetir</button>`:''}<button type="button" class="lk" data-e="${esc(x.id)}">Editar</button><button type="button" class="lk" data-d="${esc(x.id)}">Borrar</button>`}</div></div>`}).join(''):`<div class="empty" style="border-top:1px solid var(--row)">Todavía no hay movimientos en ${esc(lab(sel).split(' ')[0].toLowerCase())}. Empezá por el sueldo o el aporte del mes con el formulario de arriba.</div>`;
  const ms=Array.from({length:6},(_,i)=>addM(sel,-i));
  $('hist').innerHTML=ms.map(k=>{const a=sumOf(k,'aporte'),c=stockC(k),r=sumOf(k,'retiro'),n=a+c-r,g=goalOf(k),on=k===sel,pct=g?Math.max(0,n)/g:null,st=pct==null?'none':pct>=1?'ok':pct>=.5?'mid':'low';
    return `<button type="button" class="hr${on?' on':''}" data-go="${k}"><span class="hm">${mc(k)}${k.slice(0,4)!==CM.slice(0,4)?' '+k.slice(2,4):''}</span><span class="hv ${n>0?'pos':n<0?'neg':'mut'}">${n>0?'+':''}${esc(fmt(n))}</span><span class="hb"><i class="${st}" style="width:${pct==null?0:Math.min(100,pct*100).toFixed(0)}%"></i></span><span class="hp ${st}">${pct==null?'—':Math.round(pct*100)+' %'}</span><small class="hd">${a?'+'+esc(nfP(a)):''}${c?' · acc. '+esc(nfP(Math.round(c))):''}${r?' · −'+esc(nfP(r)):''}${g?` · meta ${esc(nfP(Math.round(g)))}`:''}</small></button>`;
    return `<tr${on?'':' style="color:var(--ink2)"'}><td${on?' style="font-weight:600;color:var(--ink)"':''}>${mc(k)}${k.slice(0,4)!==CM.slice(0,4)?' '+k.slice(2,4):''}</td><td>${esc(nf(a,0))}</td><td>${esc(nf(Math.round(c),0))}</td><td>${esc(nf(r,0))}</td><td class="${n>0?'pos':n<0?'neg':'mut'}"${on?' style="font-weight:600"':''}>${n>0?'+':''}${esc(nf(n,0))}</td><td>${esc(nf(Math.round(g),0))}</td><td class="${g?n>=g?'pos':on?'acc':'mut':'mut'}">${g?Math.round(Math.max(n,0)/g*100)+'%':'—'}</td></tr>`}).join('');
}

// Distribución por acción y por industria
const SIN='Sin asignar';
const SEC_DEF={MSFT:'Tecnología',GOOG:'Tecnología',GOOGL:'Tecnología',AAPL:'Tecnología',NVDA:'Tecnología',META:'Tecnología',AMD:'Tecnología',INTC:'Tecnología',ORCL:'Tecnología',CRM:'Tecnología',ADBE:'Tecnología',AVGO:'Tecnología',TSM:'Tecnología',MELI:'Tecnología',GLOB:'Tecnología',
  YPF:'Petróleo y gas',VIST:'Petróleo y gas',XOM:'Petróleo y gas',CVX:'Petróleo y gas',SHEL:'Petróleo y gas',BP:'Petróleo y gas',TTE:'Petróleo y gas',PBR:'Petróleo y gas',COP:'Petróleo y gas',TGS:'Petróleo y gas',
  GGAL:'Bancos',BMA:'Bancos',SUPV:'Bancos',BBAR:'Bancos',JPM:'Bancos',BAC:'Bancos',C:'Bancos',WFC:'Bancos',
  AMZN:'Consumo',KO:'Consumo',PEP:'Consumo',WMT:'Consumo',MCD:'Consumo',NKE:'Consumo',TSLA:'Automotriz',
  PAM:'Energía eléctrica',CEPU:'Energía eléctrica',EDN:'Energía eléctrica',
  SPY:'Índices / ETF',VOO:'Índices / ETF',QQQ:'Índices / ETF',VT:'Índices / ETF',VTI:'Índices / ETF',IVV:'Índices / ETF'};
const SPAL=['#5AA9FF','#F5A35C','#4CC38A','#C38AE8','#E8C35A','#5AD1D1','#F0726B','#7B8FB8'];
const secOf=tk=>{const m=cfg.sectores||{};return (m[tk]||'').trim()||SEC_DEF[tk]||SIN};
const nfP=(v,d=0)=>PRIV?MASK:nf(v,d);
const kv=v=>PRIV?MASK:Math.abs(v)>=1000?nf(v/1000,1)+'k':nf(v,0);
function donut(parts,tot,center){
  const r=42,C=2*Math.PI*r,gap=parts.length>1?1.6:0;let off=0;
  const segs=parts.map(p=>{const L=p.v/tot*C,d=Math.max(L-gap,0.5);const s=`<circle cx="50" cy="50" r="${r}" fill="none" stroke="${p.c}" stroke-width="12" stroke-dasharray="${d.toFixed(2)} ${(C-d).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"></circle>`;off+=L;return s}).join('');
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"></circle>${segs}</svg><div class="dc">${center}</div>`;
}
const dleg=(parts,tot)=>parts.map(p=>`<div style="--c:${p.c}"><i></i><span>${esc(p.n)}</span><b>${Math.round(p.v/tot*100)}%</b><em>${esc(kv(p.v))}</em></div>`).join('');

// Señales de venta por momentum técnico (RSI, MACD y medias móviles) sobre precios diarios.
// Criterio: avisar cuando el impulso se agota con la acción todavía arriba; si ya cayó, no vender: esperar recuperación.
let DAILY={};try{DAILY=JSON.parse(localStorage.getItem('tdDaily')||'{}')}catch(e){DAILY={}}
const dailyOf=tk=>{const a=cfg.tdDaily?.[tk],b=DAILY[tk];if(a&&(!b||String(a.asof)>=String(b.asof||'')))return a;return b};
const sma=(a,n)=>a.map((_,i)=>i<n-1?null:a.slice(i-n+1,i+1).reduce((x,y)=>x+y,0)/n);
const ema=(a,n)=>{const k=2/(n+1),o=[];let e=null;a.forEach((v,i)=>{if(v==null){o.push(null);return}e=e==null?v:v*k+e*(1-k);o.push(e)});return o};
function rsi(a,n=14){if(a.length<=n)return null;let g=0,l=0;for(let i=1;i<=n;i++){const d=a[i]-a[i-1];d>0?g+=d:l-=d}g/=n;l/=n;for(let i=n+1;i<a.length;i++){const d=a[i]-a[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n}return l===0?100:100-100/(1+g/l)}
function techOf(tk){
  const D=dailyOf(tk);if(!D||!D.c||D.c.length<60)return null;
  const c=D.c,n=c.length,p=c[n-1],e12=ema(c,12),e26=ema(c,26),m=c.map((_,i)=>e12[i]-e26[i]),sg=ema(m,9),h=m.map((v,i)=>v-sg[i]);
  const s50=sma(c,50),s200=n>=200?sma(c,200):null,cross=(dir,k=5)=>{for(let i=n-k;i<n;i++)if(i>0&&(dir<0?h[i-1]>0&&h[i]<=0:h[i-1]<0&&h[i]>=0))return n-1-i;return -1};
  const r=rsi(c),bear=cross(-1),bull=cross(1),falling=h[n-1]<h[n-2]&&h[n-2]<h[n-3];
  const a50=s50[n-1],a200=s200?s200[n-1]:null,x50=p/a50-1,x200=a200?p/a200-1:null;
  const peak=Math.max(...c.slice(-20)),r10=Math.max(...c.slice(-10).map((_,i,arr)=>rsi(c.slice(0,n-9+i))||0));
  let lvl='ok',t='Sin señal',d='El momentum no da motivos para vender.';
  if(r>=70&&(bear>=0||falling)){lvl='on';t='Venta: el impulso gira desde arriba';d=`RSI ${nf(r,0)} en sobrecompra y el MACD ${bear>=0?`cruzó a la baja hace ${bear===0?'hoy':bear+' '+(bear===1?'día':'días')}`:'viene perdiendo fuerza 3 días seguidos'}, con la acción ${nf(x50*100,0)} % arriba de su media de 50 días.`}
  else if(bear>=0&&x50>0.03&&r10>=65){lvl='on';t='Venta: el MACD giró cerca del máximo';d=`El MACD cruzó a la baja hace ${bear===0?'hoy':bear+' '+(bear===1?'día':'días')} después de un RSI de ${nf(r10,0)}, y la acción sigue ${nf(x50*100,0)} % arriba de su media de 50 días.`}
  else if(r>=70){lvl='near';t='Sobrecompra: atento';d=`RSI ${nf(r,0)}. Suele anticipar una corrección; la señal de venta llega cuando el MACD gire a la baja.`}
  else if(bear>=0&&p>a50){lvl='near';t='El MACD giró a la baja';d=`Todavía está ${nf(x50*100,0)} % arriba de su media de 50 días. Si además pierde la media, ya sería tarde para vender.`}
  else if(p<a50&&(r<45||h[n-1]<0)){lvl='wait';t='Tarde para vender: esperar recuperación';d=`Está ${nf(-x50*100,0)} % debajo de su media de 50 días (RSI ${nf(r,0)}).`+(bull>=0?' El MACD ya cruzó al alza: empieza a recuperarse.':' La recuperación se confirma cuando el MACD cruce al alza o vuelva a superar la media de 50.')}
  // Compra: rebote confirmado (no comprar mientras sigue cayendo)
  const rmin10=Math.min(...c.slice(-10).map((_,i)=>rsi(c.slice(0,n-9+i))??100));
  let up50=-1;for(let i=n-5;i<n;i++)if(i>0&&s50[i-1]!=null&&c[i-1]<s50[i-1]&&c[i]>=s50[i]){up50=n-1-i}
  let blvl='',bt='',bd='';const dd=k=>k===0?'hoy':k+' '+(k===1?'día':'días');
  if(rmin10<=30&&bull>=0){blvl='on';bt='Compra: rebote confirmado';bd=`Estuvo en sobreventa (RSI ${nf(rmin10,0)}) y el MACD cruzó al alza hace ${dd(bull)}. RSI ahora ${nf(r,0)}.`}
  else if(up50>=0&&a200&&p>a200&&h[n-1]>0){blvl='on';bt='Compra: recupera la media de 50';bd=`Volvió a superar su media de 50 días hace ${dd(up50)} con el MACD alcista, dentro de una tendencia de fondo alcista (${nf(x200*100,0)} % sobre la media de 200).`}
  else if(r<=30){blvl='near';bt='Sobreventa: atento a compra';bd=h[n-1]>0?`RSI ${nf(r,0)}. El MACD ya mejora, pero el precio sigue débil: la compra se confirma cuando el RSI salga de la sobreventa o recupere la media de 50.`:`RSI ${nf(r,0)}. Todavía no hay giro: la señal de compra llega cuando el MACD cruce al alza.`}
  else if(a200&&x200>=0&&x200<=0.02&&r<45){blvl='near';bt='Toca la media de 200';bd=`Está apenas ${nf(x200*100,1)} % sobre su media de 200 días con RSI ${nf(r,0)}: zona de soporte. Esperá que el MACD gire al alza.`}
  return {p,r,mac:h[n-1],bear,bull,x50,x200,a50,a200,golden:s200&&s50[n-1]>a200,lvl,t,d,blvl,bt,bd,asof:D.asof||D.dates?.[n-1]||D.d};
}
const dailyStale=()=>tickers().filter(tk=>holdAt(tk,CM)>0).filter(tk=>{const D=dailyOf(tk);return !D||String(D.asof||'')<lastTrading()});
async function loadDaily(force){
  if(!cfg.tdKey)return {err:'key'};
  const need=force?tickers().filter(tk=>holdAt(tk,CM)>0):dailyStale();
  if(!need.length)return {n:0,fresh:true};
  const ck=tdCheck('daily',need.length);if(ck&&!force)return {err:'lim',msg:ck};
  tdRun=0;const shared={...(cfg.tdDaily||{})};let n=0,err=null;
  for(const tk of need){
    if(n&&n%7===0){toast('Esperando un minuto por el límite del plan gratuito…');await sleep(61000)}n++;
    try{const j=await td('time_series',{symbol:tk,interval:'1day',outputsize:260});const v=(j.values||[]).slice().reverse().filter(x=>apiNum(x.close)>0);
      const rec={d:today,asof:String(v[v.length-1]?.datetime||today).slice(0,10),c:v.map(x=>Math.round(apiNum(x.close)*100)/100)};DAILY[tk]=rec;shared[tk]=rec}
    catch(e){if(e.code===429||e.code===401){err=e.code;break}}
  }
  try{localStorage.setItem('tdDaily',JSON.stringify(DAILY))}catch(e){}
  try{await saveCfg({tdDaily:shared})}catch(e){}
  await tdLog('daily',tdRun);
  return err?{err}:{n:need.length};
}
function senales(){return tickers().filter(tk=>holdAt(tk,CM)>0).map(tk=>({tk,...(techOf(tk)||{lvl:'nodata'})}))}
function renderSenales(){
  const S_=senales(),tks=tickers(),sv=S_.filter(x=>x.lvl==='on'||x.lvl==='near'),cp=S_.filter(x=>x.blvl),on=S_.filter(x=>x.lvl==='on').length,bon=S_.filter(x=>x.blvl==='on').length;
  $('c-scard').classList.toggle('hide',!tks.length);
  const parts=[];if(on)parts.push(`<span class="neg">${on} de venta</span>`);if(bon)parts.push(`<span class="pos">${bon} de compra</span>`);const nr=S_.filter(x=>x.lvl==='near').length+S_.filter(x=>x.blvl==='near').length;if(nr)parts.push(`${nr} atento`);
  $('s-cnt').innerHTML=parts.join(' · ')||(S_.some(x=>x.lvl!=='nodata')?'sin señales':'');
  const chip=(l,v,cls)=>`<span class="ti ${cls||''}"><small>${l}</small>${v}</span>`;
  const chips=x=>`<div class="tis">${chip('RSI',nf(x.r,0),x.r>=70?'hot':x.r<=30?'cold':'')}${chip('MACD',x.mac>=0?'↑ alcista':'↓ bajista',x.mac>=0?'up':'dn')}${chip('vs media 50',(x.x50>=0?'+':'−')+nf(Math.abs(x.x50*100),0)+' %',x.x50>=0?'up':'dn')}${x.x200!=null?chip('vs media 200',(x.x200>=0?'+':'−')+nf(Math.abs(x.x200*100),0)+' %',x.x200>=0?'up':'dn'):''}</div>`;
  const row=(x,cls,t,d)=>`<div class="sig ${cls}"><i></i><div><b>${esc(x.tk)} · ${esc(t)}</b><span>${esc(d)}</span>${chips(x)}</div></div>`;
  const sec=(title,cls,list)=>list.length?`<div class="ssec ${cls}">${title}</div>${list}`:'';
  const rest=S_.filter(x=>!sv.includes(x)&&!cp.includes(x));
  $('srows').innerHTML=
    sec('Venta','v',sv.sort((a,b)=>(a.lvl==='on'?0:1)-(b.lvl==='on'?0:1)).map(x=>row(x,x.lvl,x.t,x.d)).join(''))+
    sec('Compra','c',cp.sort((a,b)=>(a.blvl==='on'?0:1)-(b.blvl==='on'?0:1)).map(x=>row(x,'b'+x.blvl,x.bt,x.bd)).join(''))+
    sec('Sin señales','o',rest.map(x=>x.lvl==='nodata'?`<div class="sig nodata"><i></i><div><b>${esc(x.tk)}</b><span>Sin precios diarios todavía. Tocá “Actualizar indicadores”.</span></div></div>`:row(x,x.lvl,x.t,x.d)).join(''));
  const last=S_.map(x=>x.asof).filter(Boolean).sort().pop();
  const stl=dailyStale();$('s-asof').textContent=last?`Precios diarios al ${dm(last)}${stl.length?'':' · al día'}`:'';
  $('s-upd').textContent=stl.length?`Actualizar indicadores (${stl.length} ${stl.length===1?'crédito':'créditos'})`:'Al día ✓';$('s-upd').classList.toggle('done',!stl.length);
  return S_;
}
function renderPerf(){
  const R=retorno(),S=spx(),pc=x=>x==null?'—':(x>=0?'+':'−')+nf(Math.abs(x*100),1)+' %',cls=x=>x==null?'mut':x>=0?'pos':'neg';
  $('c-perf').classList.toggle('hide',!tickers().length);
  $('pf-asof').textContent=S?`S&P al ${dm(S.asof)}`:(cfg.tdKey?'buscando datos del S&P…':'sin clave de Twelve Data');
  const d=R&&S&&S.y1!=null?R.anual-S.y1:null;
  $('pf-rows').innerHTML=`<div class="pf"><span></span><b>12 meses</b><b>5 años</b><b>10 años</b></div>
    <div class="pf"><span>Tu cartera</span><b class="${cls(R?.anual)}">${R?pc(R.anual):'—'}</b><b class="mut">—</b><b class="mut">—</b></div>
    <div class="pf"><span>S&amp;P 500</span><b class="${cls(S?.y1)}">${pc(S?.y1)}</b><b class="${cls(S?.y5)}">${pc(S?.y5)}/año</b><b class="${cls(S?.y10)}">${pc(S?.y10)}/año</b></div>
    ${d!=null?`<div class="note" style="margin:6px 0 0">En los últimos ${R.n} meses tu cartera rindió <b class="${cls(d)}">${pc(d)}</b> ${d>=0?'más':'menos'} que el S&amp;P 500${R.n<12?' (con menos de 12 meses de datos)':''}.</div>`:''}`;
}
function renderCartera(){renderPerf();
  const tks=tickers(),pv=addM(CM,-1),now_=stockAt(CM),prev=stockAt(pv).v,d=now_.v-prev;
  $('c-total').textContent=fmt(now_.v);
  $('c-delta').innerHTML=tks.length?(prev?`<span class="${d>=0?'pos':'neg'}">${esc(fmtS(d))} · ${d>=0?'+':'−'}${nf(Math.abs(d/prev*100),1)}% vs cierre de ${mc(pv)}</span>`:'')+(now_.miss?` <span class="neg">· ${now_.miss} sin cotización</span>`:''):'<span class="mut">Todavía no hay acciones.</span>';
  const vals=tks.map(tk=>({tk,v:valAt(tk,CM)||0})).sort((a,b)=>b.v-a.v),tot=vals.reduce((a,x)=>a+x.v,0);
  const col={};vals.forEach((x,i)=>col[x.tk]=PAL[i%PAL.length]);
  const last=tks.map(tk=>cot[tk]?.[CM]?.fecha).filter(Boolean).sort().pop();
  $('c-dcard').classList.toggle('hide',!tot);
  $('c-asof').textContent=last?'al '+dm(last):'';
  if(tot){
    const pt=vals.filter(x=>x.v>0).map(x=>({n:x.tk,v:x.v,c:col[x.tk]}));
    const bs={};pt.forEach(x=>{const s=secOf(x.n);bs[s]=(bs[s]||0)+x.v});
    const ps=Object.entries(bs).sort((a,b)=>b[1]-a[1]).map(([n,v],i)=>({n,v,c:n===SIN?'#4A5568':SPAL[i%SPAL.length]}));
    $('d-tk').innerHTML=donut(pt,tot,`<b>${esc(kv(tot))}</b><small>${pt.length} ${pt.length===1?'acción':'acciones'}</small>`);
    $('d-sec').innerHTML=donut(ps,tot,`<b>${Math.round(ps[0].v/tot*100)}%</b><small>${esc(ps[0].n)}</small>`);
    $('l-tk').innerHTML=dleg(pt,tot);$('l-sec').innerHTML=dleg(ps,tot);
  }
  const sd=$('sec-det');if(!sd.open||!$('secrows').children.length||$('secrows').dataset.k!==tks.join()){
    $('secrows').dataset.k=tks.join();
    $('secrows').innerHTML=tks.map(tk=>`<label class="fl">${esc(tk)}<input data-sec="${esc(tk)}" list="sec-list" maxlength="30" autocomplete="off" placeholder="${SIN}" value="${esc(secOf(tk)===SIN?'':secOf(tk))}"></label>`).join('');
    $('sec-list').innerHTML=[...new Set([...Object.values(SEC_DEF),...tks.map(secOf)])].filter(x=>x!==SIN).sort().map(x=>`<option value="${esc(x)}">`).join('');
  }
  $('c-tcard').classList.toggle('hide',!tks.length);$('c-vcard').classList.toggle('hide',!tks.length);$('upd').classList.toggle('hide',!tks.length);
  const sg=renderSenales(),sgOf=tk=>{const x=sg.find(y=>y.tk===tk)||{};return x.lvl==='on'?'on':x.blvl==='on'?'buy':x.lvl==='near'?'near':x.blvl==='near'?'bnear':''};
  $('prows').innerHTML=vals.map(({tk})=>{const n=holdAt(tk,CM),r=quote(tk,CM),q=r&&r.q,v=q?qVal(q,n):null,rp=quote(tk,pv),pp=rp&&rp.exact&&rp.q.mon===q?.mon?num(rp.q.precio):0,ch=q&&pp?(num(q.precio)/pp-1)*100:null;
    return `<tr><td style="font-weight:600">${esc(tk)}${sgOf(tk)?`<i class="sdot ${sgOf(tk)}" title="Tiene señales"></i>`:''}</td><td class="mut">${PRIV?MASK:esc(nf(n,4))}</td><td style="color:var(--ink2)">${q?esc(nf(num(q.precio)))+' '+esc(csym(q.mon||cur())):'<span class="neg">falta</span>'}</td><td style="font-weight:600">${v!=null?esc(fmt(v)):'—'}</td><td class="${ch==null?'mut':ch>=0?'pos':'neg'}">${ch==null?'—':(ch>=0?'+':'−')+nf(Math.abs(ch),1)+'%'}</td></tr>`}).join('');
  const fxm={};tks.forEach(tk=>{const q=quote(tk,CM)?.q;if(q&&q.mon&&q.mon!==cur()&&!fxm[q.mon]&&fxOf(q)>0)fxm[q.mon]=fxOf(q)});const fx=Object.entries(fxm).map(([m,v])=>`1 ${m} = ${nf(v,4)} ${csym(cur())}`);
  $('c-fx').textContent=(fx.length?fx.join(' · ')+' · ':'')+`“Mes” compara con el cierre de ${MES[+pv.slice(5)-1]}`;
  const bm=Array.from({length:6},(_,i)=>addM(CM,i-5)),bv=bm.map(k=>stockAt(k).v),bmx=Math.max(...bv,1),bmn=Math.min(...bv.filter(Boolean),bmx)*.9;
  $('c-bars').innerHTML=bm.map((k,i)=>`<div><em>${bv[i]?(PRIV?MASK:esc(nf(bv[i]/1000,1))+'k'):''}</em><i class="${k===CM?'on':''}" style="height:${bv[i]?Math.max(4,Math.round((bv[i]-bmn)/(bmx-bmn||1)*46)):0}px"></i><small>${mc(k)}</small></div>`).join('');
  const ls=lotes.filter(l=>visible(l.quien)).sort((a,b)=>String(b.mes).localeCompare(a.mes));
  $('lsum').textContent=`Compras · ${ls.length}`;
  $('lrows').innerHTML=ls.length?ls.map(l=>`<div class="row"><span><b style="font-weight:600">${esc(tkN(l.ticker))}</b>${(()=>{const lk=linkOf(l.id);return lk?`<span class="srcb ah">del ahorro ${esc(fmt(num(lk.monto)))}</span>`:legacyFor(l)?`<button type="button" class="srcb old" data-lk="${esc(l.id)}" title="Une el “A inversiones” cargado a mano ese mes con esta compra">pase manual · Vincular</button>`:`<span class="srcb nu">plata nueva</span>`})()}<span class="mut"> · ${PRIV?MASK:esc(nf(num(l.cant),4))} acc.${num(l.precio)>0?' a '+esc(nf(num(l.precio)))+' '+esc(csym(cot[tkN(l.ticker)]?.[CM]?.mon||'USD')):''} · </span>${tag(l.quien)}</span><span>${esc(mc(l.mes))} ${esc(String(l.mes).slice(0,4))}<button type="button" class="lk" data-le="${esc(l.id)}">Editar</button><button type="button" class="lk" data-ld="${esc(l.id)}">Borrar</button></span></div>`).join(''):'<div class="empty" style="border-top:1px solid var(--row)">Registrá cada compra con su ticker, cantidad y mes.</div>';
  const qs=[];for(const tk of Object.keys(cot).sort())for(const ym of Object.keys(cot[tk]).sort().reverse())qs.push(cot[tk][ym]);
  $('qrows').innerHTML=qs.map(q=>{const mon=q.mon||cur();return `<tr><td style="font-weight:600">${esc(q.ticker)}</td><td>${esc(mc(q.mes))} ${esc(q.mes.slice(2,4))}</td><td>${esc(nf(num(q.precio)))} ${esc(csym(mon))}</td><td class="mut">${mon===cur()?'—':num(q.fx)>0?esc(nf(num(q.fx),4)):'<span class="neg">falta</span>'}</td><td class="mut">${q.manual?'a mano':esc(q.fuente||'—')}</td></tr>`}).join('')||'<tr><td colspan="5" class="mut">Todavía no hay cotizaciones.</td></tr>';
  const qt=$('q-tk'),qv=qt.value;qt.innerHTML=tks.map(t=>`<option>${esc(t)}</option>`).join('');if(tks.includes(qv))qt.value=qv;
}

function renderMetas(){
  const y=yearOf(),ks=next12(),gv=ks.map(k=>goalOf(k)),mx=Math.max(...gv,1),avg=y/12;
  $('g-year').textContent=fmt(y);
  $('g-avg').innerHTML=`${esc(fmt(avg))}/mes<br><span class="mut">en promedio</span>`;
  $('g-bars').innerHTML=ks.map((k,i)=>`<div><i class="${gv[i]>=avg*1.5?'on':''}" style="height:${gv[i]?Math.max(3,Math.round(gv[i]/mx*48)):0}px"></i><small>${mc(k)[0]}</small></div>`).join('');
  const per=[...activos().map(u=>u.id),'j'].map(k=>({k,v:yearOf(null,k),c:colorOf(k)})).filter(o=>o.v>0);
  $('g-split').innerHTML=y?per.map(o=>`<i style="width:${(o.v/y*100).toFixed(1)}%;background:${o.c}"></i>`).join(''):'';
  $('g-leg').innerHTML=per.map(o=>`<span style="--c:${o.c}">${esc(who(o.k))} ${esc(fmt(o.v))}/año</span>`).join('');
  const P=plans();
  $('g-count').textContent=`Aportes periódicos · ${P.length}`;
  $('plans').innerHTML=P.length?P.map((p,i)=>{const yr=yearOf([p]);return `<button type="button" class="rowb" data-g="${i}"><span><span class="t">${esc(p.nombre||FREQ[p.frec]||'Meta')}</span><br><span class="s">${tag(p.quien)}${(p.quien||'j')==='j'?' <span class="neg">· asignalo a una persona</span>':''} · ${esc(FREQ[p.frec]||p.frec)}${ancText(p)?' · '+esc(ancText(p)):''}</span></span><span class="r"><b>${esc(fmt(num(p.monto)))}</b><small>${esc(fmt(yr))}/año</small></span><i>›</i></button>`}).join(''):'<div class="empty" style="border-top:1px solid var(--row)">Agregá los aportes que piensan hacer: sueldo, bonos, aguinaldo…</div>';
  if(document.activeElement!==$('c-saldo'))$('c-saldo').value=cfg.saldo?nf(num(cfg.saldo),2):'';
  if(document.activeElement!==$('c-cur'))$('c-cur').value=cur();
}

let uDirty=false;
function renderHogar(){
  $('icode').textContent=household?.invite_code||'—';
  $('h-acc').textContent=`Cuentas con acceso · ${members.length}`;
  $('h-members').innerHTML=members.map(m=>{const l=links()[m.user_id];return `<div class="row"><span>${m.user_id===user?.id?'Vos':'Otra cuenta'} · ${l?tag(l):'<span class="mut">sin persona elegida</span>'}</span><span>desde ${esc(dm(String(m.created_at).slice(0,10)))}</span></div>`}).join('');
  if(!uDirty&&!$('users').contains(document.activeElement)){
    $('users').innerHTML=activos().map(u=>{const nm_=plans().filter(p=>p.quien===u.id).length,nv=movs.filter(x=>x.quien===u.id).length;
      return `<div class="row" data-id="${esc(u.id)}"><input class="inp" value="${esc(u.nombre)}" maxlength="30" aria-label="Nombre" style="height:32px;font-size:14px;max-width:170px;padding:0 8px"><span style="display:flex;align-items:center;gap:6px">${nm_} metas · ${nv} mov.<button type="button" class="btn2 sq udel" aria-label="Quitar">×</button></span></div>`}).join('');
  }
  {const u=tdUso(),L=tdLim(),cap=Math.min(L.max,TD_FREE);
   $('td-use').classList.toggle('hide',!cfg.tdKey);
   $('td-n').innerHTML=`<b>${u.n}</b> de ${cap} créditos hoy`;$('td-bar').style.width=Math.min(100,u.n/cap*100).toFixed(1)+'%';$('td-bar').className=u.n/cap>.8?'low':u.n/cap>.5?'mid':'ok';
   $('td-last').innerHTML=`Cotizaciones: ${esc(ago(u.last?.quotes))}${u.last?.quotesBy?` (${esc(u.last.quotesBy)})`:''} · Indicadores: ${esc(ago(u.last?.daily))}`;
   $('td-log').innerHTML=(u.log||[]).slice(0,6).map(x=>`<div class="row"><span>${x.what==='quotes'?'Cotizaciones':'Indicadores'}${x.by?` · ${esc(x.by)}`:''}</span><span>${x.n} ${x.n===1?'crédito':'créditos'} · ${esc(String(x.ts).slice(5,10).split('-').reverse().join('/'))} ${esc(String(new Date(x.ts).toTimeString()).slice(0,5))}</span></div>`).join('')||'<div class="note" style="margin:4px 0 0">Todavía no hubo actualizaciones.</div>';
   if(!$('td-use').contains(document.activeElement)){$('td-max').value=L.max;$('td-min').value=String(L.min)}
   const ck=u.last?.quotes?(Date.now()-Date.parse(u.last.quotes))/60000:1e9;$('c-updst').textContent=cfg.tdKey&&u.last?.quotes?`Actualizado ${ago(u.last.quotes)}${ck<L.min?` · próxima en ${Math.ceil(L.min-ck)} min`:''}`:'';}
  $('k-st').innerHTML=cfg.tdKey?'<span class="pos">● Twelve Data conectado</span>':'<span class="mut">Sin clave: precios a mano</span>';
  $('who').textContent=user?.email||'—';
  whoChips('me-who',me()||'',true);document.querySelector('.acct').style.setProperty('--c',colorOf(me()));
}

/* ---------- datos (Supabase) ---------- */
const mapMov=r=>({id:r.id,mes:r.mes,tipo:r.tipo,quien:r.quien,monto:apiNum(r.monto),nota:r.nota||'',categoria:r.categoria||'',lote_id:r.lote_id||null,ts:Date.parse(r.created_at)||0,created_at:r.created_at});
const mapLote=r=>({id:r.id,ticker:tkN(r.ticker),cant:apiNum(r.cant),mes:r.mes,quien:r.quien||'j',precio:r.precio==null?'':apiNum(r.precio)});
const mapCot=r=>({ticker:tkN(r.ticker),mes:r.mes,precio:apiNum(r.precio),mon:r.mon,fx:r.fx==null?'':apiNum(r.fx),fecha:r.fecha||'',fuente:r.fuente||'',manual:!!r.manual});
async function loadTable(t){
  if(t==='households'){const{data,error}=await sb.from('households').select('*').eq('id',HID).single();if(error)throw error;household=data;cfg={...(data.config||{})};return}
  const{data,error}=await sb.from(t).select('*').eq('household_id',HID);if(error)throw error;
  if(t==='movs')movs=data.map(mapMov);
  else if(t==='lotes')lotes=data.map(mapLote);
  else if(t==='members')members=data.sort((a,b)=>String(a.created_at).localeCompare(b.created_at));
  else if(t==='cotiz'){const c={};data.map(mapCot).forEach(q=>{(c[q.ticker]=c[q.ticker]||{})[q.mes]=q});cot=c}
}
const pending=new Set();let rt=null;
function reload(t){pending.add(t);clearTimeout(rt);rt=setTimeout(async()=>{const ts=[...pending];pending.clear();try{await Promise.all(ts.map(loadTable));render()}catch(e){toast('No se pudieron actualizar los datos: '+(e.message||e),true)}},150)}
async function openHousehold(hid){
  HID=hid;try{localStorage.setItem('hid',hid)}catch(e){}
  show('s-app');route();
  try{await Promise.all(['households','movs','lotes','cotiz','members'].map(loadTable));loaded=true}
  catch(e){toast('No se pudieron cargar los datos: '+(e.message||e),true);return}
  render();route();pkStatus();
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
  openHousehold(data.some(d=>d.household_id===saved)?saved:data[0].household_id);
}
async function saveCfg(patch){const next={...cfg,...patch};const{error}=await sb.from('households').update({config:next}).eq('id',HID);if(error)throw error;cfg=next;household.config=next}

/* ---------- cotizaciones (Twelve Data) ---------- */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
/* ---------- control de uso de Twelve Data (compartido por el hogar, en config) ---------- */
const TD_FREE=800,TD_DEF={max:200,min:240};
const tdLim=()=>({...TD_DEF,...(cfg.tdLim||{})});
const tdUso=()=>{const u=cfg.tdUso||{};return u.d===today?u:{d:today,n:0,log:u.log||[],last:u.last||{}}};
let tdRun=0; // créditos usados en la operación en curso
const ago=iso=>{if(!iso)return 'nunca';const m=Math.round((Date.now()-Date.parse(iso))/60000);return m<1?'recién':m<60?`hace ${m} min`:m<1440?`hace ${Math.round(m/60)} h`:`hace ${Math.round(m/1440)} d`};
async function tdLog(what,n){ // guarda el uso de la operación
  if(!n)return;const u=tdUso(),last={...(u.last||{}),[what]:new Date().toISOString(),[what+'By']:me()?who(me()):''};
  const log=[{ts:new Date().toISOString(),what,n,by:me()?who(me()):''},...(u.log||[])].slice(0,15);
  try{await saveCfg({tdUso:{d:today,n:u.n+n,log,last}})}catch(e){}
}
function tdCheck(what,est){ // devuelve un texto si no conviene actualizar ahora
  const u=tdUso(),L=tdLim();
  if(u.n+est>Math.min(L.max,TD_FREE))return `Llegarían a ${u.n+est} créditos hoy y el tope del hogar es ${L.max}. Podés subirlo en Hogar.`;
  if(what==='quotes'&&u.last?.quotes){const m=(Date.now()-Date.parse(u.last.quotes))/60000;if(m<L.min)return `Las cotizaciones se actualizaron ${ago(u.last.quotes)}${u.last.quotesBy?` (${u.last.quotesBy})`:''}. La próxima, en ${Math.ceil(L.min-m)} min.`}
  return '';
}
// Último día con mercado abierto (EE. UU.): el diario no cambia los fines de semana.
const lastTrading=()=>{const d=new Date(now);const wd=d.getDay();if(wd===0)d.setDate(d.getDate()-2);else if(wd===6)d.setDate(d.getDate()-1);else if(d.getHours()<22)d.setDate(d.getDate()-(wd===1?3:1));return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
async function td(path,params){tdRun++;
  const u=new URL('https://api.twelvedata.com/'+path);
  for(const k in params)u.searchParams.set(k,params[k]);
  u.searchParams.set('apikey',cfg.tdKey);
  const r=await fetch(u);const j=await r.json();
  if(j.status==='error'||(j.code&&j.code>=400))throw Object.assign(new Error(j.message||('Error '+j.code)),{code:j.code});
  return j;
}
const monthly=j=>{const o={};for(const v of j.values||[]){const ym=String(v.datetime).slice(0,7),c=apiNum(v.close);if(c>0&&!(ym in o))o[ym]=c}return o};
async function updateQuotes(){
  if(!cfg.tdKey){toast('Falta la clave de Twelve Data: cargala en Hogar, o cargá las cotizaciones a mano.',true);return}
  const base=cur(),past=Array.from({length:6},(_,i)=>addM(CM,-(i+1)));
  const jobs=tickers().filter(tk=>holdAt(tk,CM)||past.some(k=>holdAt(tk,k)));
  if(!jobs.length)return;
  const needM=tk=>past.some(ym=>holdAt(tk,ym)&&!cot[tk]?.[ym]); // solo se piden cierres mensuales si falta alguno
  const mons=[...new Set(jobs.map(tk=>quote(tk,CM)?.q?.mon).filter(m=>m&&m!==base))];
  const est=jobs.reduce((a,tk)=>a+1+(needM(tk)?1:0),0)+Math.max(1,mons.length);
  const ck=tdCheck('quotes',est);
  if(ck&&!confirm(ck+`\n\n¿Actualizar igual? Usa ~${est} créditos.`))return;
  tdRun=0;
  $('upd').disabled=true;
  const fxCache={},rows=[],miss=[];let calls=0;
  const call=async(path,params)=>{if(calls&&calls%7===0){toast('Esperando un minuto por el límite del plan gratuito…');await sleep(61000)}calls++;return td(path,params)};
  try{
    for(const[n,tk]of jobs.entries()){
      toast(`Buscando ${tk} (${n+1} de ${jobs.length})…`);
      let ts,q;
      try{ts=needM(tk)?await call('time_series',{symbol:tk,interval:'1month',outputsize:8}):{values:[]};q=await call('quote',{symbol:tk})}
      catch(e){if(e.code===429||e.code===401)throw e;miss.push(`${tk} (${e.message})`);continue}
      const mon=String(ts.meta?.currency||q.currency||quote(tk,CM)?.q?.mon||'').toUpperCase()||base;
      if(mon!==base&&!fxCache[mon]){
        try{const f=needM(tk)?await call('time_series',{symbol:`${mon}/${base}`,interval:'1month',outputsize:8}):{values:[]};const r=await call('exchange_rate',{symbol:`${mon}/${base}`});fxCache[mon]={m:monthly(f),now:apiNum(r.rate)}}
        catch(e){if(e.code===429||e.code===401)throw e;fxCache[mon]={m:{},now:0};miss.push(`tipo de cambio ${mon}/${base}`)}
      }
      const fx=ym=>mon===base?1:(ym===CM?fxCache[mon].now:fxCache[mon].m[ym])||null;
      const mm=monthly(ts);
      for(const ym of past){if(!holdAt(tk,ym)||cot[tk]?.[ym]?.manual)continue;if(!(mm[ym]>0)){if(!cot[tk]?.[ym])miss.push(`${tk} ${lab(ym)}`);continue}
        rows.push({household_id:HID,ticker:tk,mes:ym,precio:mm[ym],mon,fx:fx(ym),fecha:ym+'-'+pad(dim(ym)),fuente:'Twelve Data',manual:false,updated_at:new Date().toISOString()})}
      const px=apiNum(q.close);
      if(px>0&&!cot[tk]?.[CM]?.manual)rows.push({household_id:HID,ticker:tk,mes:CM,precio:px,mon,fx:fx(CM),fecha:String(q.datetime||today).slice(0,10),fuente:'Twelve Data',manual:false,updated_at:new Date().toISOString()});
    }
    if(rows.length){const{error}=await sb.from('cotiz').upsert(rows,{onConflict:'household_id,ticker,mes'});if(error)throw error;await loadTable('cotiz');render()}
    await tdLog('quotes',tdRun);
    if(dailyStale().length){toast('Buscando precios diarios para los indicadores…');await loadDaily(false);render()}
    toast(`Se guardaron ${rows.length} cotizaciones · ${tdUso().n} créditos usados hoy.`+(miss.length?` Sin datos: ${miss.join(', ')}.`:''),!!miss.length);
  }catch(e){
    await tdLog('quotes',tdRun);
    toast(e.code===429?'Se alcanzó el límite del plan gratuito de Twelve Data. Probá más tarde.':e.code===401?'La clave de Twelve Data no es válida.':'No se pudieron actualizar las cotizaciones: '+(e.message||e),true);
  }
  $('upd').disabled=false;
}

async function linkMe(id,extraUsers){
  const v={...links(),[user.id]:id},patch={vinculos:v};if(extraUsers)patch.usuarios=extraUsers;
  try{await saveCfg(patch);toast(`Listo: tu cuenta quedó como ${who(id)}.`);$('quien').value='';$('p-who').value='';render()}catch(e){toast('No se pudo guardar: '+(e.message||e),true)}
}
function renderIam(){
  const show_=loaded&&!me();$('iam').classList.toggle('hide',!show_);if(!show_)return;
  const taken=new Set(Object.entries(links()).filter(([u])=>u!==user?.id).map(([,p])=>p));
  $('iam-list').innerHTML=activos().filter(u=>!taken.has(u.id)).map(u=>`<button type="button" data-iam="${esc(u.id)}" style="--c:${colorOf(u.id)}"><i></i>${esc(u.nombre)}</button>`).join('')||'<span class="note" style="margin:0">Todas las personas ya tienen cuenta: escribí tu nombre.</span>';
}
$('iam-list').addEventListener('click',e=>{const b=e.target.closest('[data-iam]');if(b)linkMe(b.dataset.iam)});
$('iam-add').onclick=()=>{const n=$('iam-new').value.trim();if(!n){toast('Escribí tu nombre.',true);$('iam-new').focus();return}
  const id='u'+Date.now().toString(36);linkMe(id,[...users(),{id,nombre:n}])};
document.addEventListener('click',e=>{const b=e.target.closest('.who[data-for] button');if(!b)return;const f=b.closest('.who').dataset.for;
  if(f==='me-who'){if(b.dataset.v!==me())linkMe(b.dataset.v);return}
  whoChips(f,b.dataset.v,false)});

/* ---------- eventos: movimientos ---------- */
const monthOpts=(from,to)=>{const o=[];for(let i=from;i>=to;i--){const k=addM(CM,i);o.push(`<option value="${k}">${labS(k)}</option>`)}return o.join('')};
$('mesm').innerHTML=monthOpts(3,-24);$('mesm').value=sel;
$('p-mes').innerHTML=monthOpts(0,-180);$('q-mes').innerHTML=monthOpts(0,-24);
function mPrev(){
  const t=document.querySelector('input[name=tipo]:checked').value,m=num($('monto').value),mes=$('mesm').value,q=$('quien').value||'j',nm_=who(q);
  $('form').dataset.tipo=t;$('catw').classList.toggle('hide',t!=='retiro');$('sgn').textContent=t==='retiro'?'−':t==='aporte'?'+':'↗';
  const amt=m>0?`<b>${esc(fmt(m))}</b>`:'el monto';
  $('mprev').innerHTML={aporte:`Vas a <b class="pos">sumar</b> ${amt} al ahorro de <b>${esc(lab(mes))}</b>${q==='j'?' en conjunto':` a nombre de <b>${esc(nm_)}</b>`}.`,
    retiro:`Vas a <b class="neg">restar</b> ${amt} del ahorro de <b>${esc(lab(mes))}</b>${q==='j'?' en conjunto':` (lo sacó <b>${esc(nm_)}</b>)`}.`,
    invertir:`${amt} del ahorro <b class="acc">pasa a acciones</b> en <b>${esc(lab(mes))}</b>. El total no cambia; acordate de anotar la compra en <a href="#cartera">Cartera</a>.`}[t];
}
const saveLabel=()=>{if(!editing)$('save').textContent='Guardar '+({aporte:'aporte',retiro:'retiro',invertir:'pase a inversiones'}[document.querySelector('input[name=tipo]:checked').value]);mPrev()};
$('form').addEventListener('input',mPrev);$('form').addEventListener('change',mPrev);$('form').addEventListener('click',e=>{if(e.target.closest('.who'))setTimeout(mPrev,0)});
{const h=$('mhelp');let seen=null;try{seen=localStorage.getItem('mhelp')}catch(e){}h.open=seen!=='0';h.addEventListener('toggle',()=>{try{localStorage.setItem('mhelp',h.open?'1':'0')}catch(e){}})}
document.querySelectorAll('input[name=tipo]').forEach(r=>r.addEventListener('change',saveLabel));
const drawCats=v=>{$('cat').value=v||'';$('cats').innerHTML=CATS.map(c=>`<button type="button" class="${c===v?'on':''}" data-cat="${c}">${c}</button>`).join('')};
drawCats('');$('cats').addEventListener('click',e=>{const b=e.target.closest('[data-cat]');if(b)drawCats($('cat').value===b.dataset.cat?'':b.dataset.cat)});
function resetForm(){editing=null;$('ty-inv').classList.add('hide');if($('t-invertir').checked)$('t-aporte').checked=true;$('monto').value='';$('nota').value='';drawCats('');whoChips('quien',defWho());$('cancel').classList.add('hide');$('fh').textContent='Registrar un movimiento';saveLabel()}
const fillQuien=v=>whoChips('quien',v);
$('chips').addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b){$('monto').value=nf(num($('monto').value)+ +b.dataset.a,2);mPrev()}});
$('mclr').onclick=()=>{$('monto').value='';$('monto').focus()};
const go=k=>{sel=k;if(!editing&&[...$('mesm').options].some(o=>o.value===k))$('mesm').value=k;render()};
$('prev').onclick=()=>go(addM(sel,-1));
/* Selector rápido: año y cuadrícula de meses, con lo ahorrado y si se cumplió la meta. */
let pickY=null;
function drawPick(){
  const first=[...movs.map(ymOf),...lotes.map(l=>String(l.mes))].sort()[0]||CM;
  const cl=k=>{const v=saved(k),g=goalOf(k);if(k>CM||k<first)return 'fut';if(!g)return v>0?'h-ok':'h-0';const p=v/g;return p>=1.5?'h-top':p>=1?'h-ok':p>=.5?'h-mid':'h-low'};
  $('mpick').innerHTML=`<div class="mp-h"><button type="button" data-py="-1" aria-label="Año anterior">‹</button><b>${pickY}</b><button type="button" data-py="1" aria-label="Año siguiente">›</button></div>
    <div class="mp-g">${MC.map((n,i)=>{const k=pickY+'-'+pad(i+1),v=saved(k);return `<button type="button" data-go="${k}" class="${k===sel?'on ':''}${k===CM?'now ':''}"><span class="dot ${cl(k)}"></span><b>${n}</b><small>${k<=CM&&v?(PRIV?MASK:esc(nf(v/1000,Math.abs(v)<1e4?1:0))+'k'):''}</small></button>`}).join('')}</div>
    <button type="button" class="mp-today" data-go="${CM}">Ir al mes actual</button>`;
}
$('mes').onclick=e=>{e.stopPropagation();const p=$('mpick');if(!p.classList.contains('hide')){p.classList.add('hide');return}pickY=+sel.slice(0,4);drawPick();p.classList.remove('hide')};
document.addEventListener('click',e=>{
  const py=e.target.closest('[data-py]');if(py){e.stopPropagation();pickY+=+py.dataset.py;drawPick();return}
  const g=e.target.closest('[data-go]');if(g){$('mpick').classList.add('hide');go(g.dataset.go);return}
  if(!e.target.closest('#mpick'))$('mpick').classList.add('hide');
});
$('next').onclick=()=>go(addM(sel,1));
$('cancel').onclick=resetForm;
$('metaq').addEventListener('click',e=>{const b=e.target.closest('[data-mq]');if(!b)return;const pl=plans()[+b.dataset.mq];if(!pl)return;
  $('t-aporte').checked=true;$('monto').value=nf(planIn(pl,sel),2);$('nota').value=pl.nombre||'';fillQuien(pl.quien||'j');$('mesm').value=sel;saveLabel();toast('Completado con la meta. Revisá y guardá.')});
$('mfilt').addEventListener('click',e=>{const b=e.target.closest('[data-mf]');if(b){mFilt=b.dataset.mf;renderMov()}});
$('pend').addEventListener('click',async e=>{
  const q=e.target.closest('[data-pq]'),pe=e.target.closest('[data-pe]');
  if(pe){const pl=plans()[+pe.dataset.pe];if(!pl)return;resetForm();$('t-aporte').checked=true;$('monto').value=nf(planIn(pl,sel),2);$('nota').value=pl.nombre||'';fillQuien(pl.quien||'j');$('mesm').value=sel;saveLabel();$('form').scrollIntoView({block:'start',behavior:'smooth'});$('monto').focus();$('monto').select();return}
  if(q){const pl=plans()[+q.dataset.pq];if(!pl)return;q.disabled=true;
    const{error}=await sb.from('movs').insert({household_id:HID,mes:sel,tipo:'aporte',quien:pl.quien||'j',monto:planIn(pl,sel),nota:pl.nombre||''});
    if(error){q.disabled=false;toast('No se pudo guardar: '+error.message,true);return}toast(`Registrado: ${pl.nombre||'aporte'} ${fmt(planIn(pl,sel))}.`);reload('movs')}
});
$('form').addEventListener('submit',async e=>{
  e.preventDefault();
  const monto=num($('monto').value),mes=$('mesm').value;
  if(!(monto>0)){toast('Poné un monto mayor a cero.',true);$('monto').focus();return}
  const row={mes,tipo:document.querySelector('input[name=tipo]:checked').value,quien:$('quien').value||'j',monto,nota:$('nota').value.trim()};
  if(row.tipo==='retiro'&&$('cat').value)row.categoria=$('cat').value;else if(editing)row.categoria=null;
  $('save').disabled=true;
  let{error}=editing?await sb.from('movs').update(row).eq('id',editing):await sb.from('movs').insert({...row,household_id:HID});
  if(error&&/categoria/.test(error.message||'')){delete row.categoria;({error}=editing?await sb.from('movs').update(row).eq('id',editing):await sb.from('movs').insert({...row,household_id:HID}));if(!error)toast('Se guardó sin categoría: falta correr supabase/migrations/004_movs_categoria.sql.',true)}
  $('save').disabled=false;
  if(error){toast('No se pudo guardar: '+error.message,true);return}
  toast(editing?'Cambios guardados.':'Movimiento guardado.');sel=mes;resetForm();reload('movs');
});
$('rows').addEventListener('click',async e=>{
  const rp=e.target.closest('[data-rp]');
  if(rp){const x=movs.find(m=>m.id===rp.dataset.rp);if(!x)return;const nx=addM(x.mes,1),r={household_id:HID,mes:nx,tipo:x.tipo,quien:x.quien,monto:x.monto,nota:x.nota};if(x.categoria)r.categoria=x.categoria;
    let{error}=await sb.from('movs').insert(r);if(error&&/categoria/.test(error.message||'')){delete r.categoria;({error}=await sb.from('movs').insert(r))}
    if(error){toast('No se pudo copiar: '+error.message,true);return}toast(`Copiado a ${lab(nx)}.`,false,{t:'Ver',f:()=>go(nx)});reload('movs');return}
  const ed=e.target.closest('[data-e]'),de=e.target.closest('[data-d]');
  if(ed){const x=movs.find(m=>m.id===ed.dataset.e);if(!x)return;editing=x.id;
    $('ty-inv').classList.toggle('hide',x.tipo!=='invertir');$('t-'+(TIPO[x.tipo]?x.tipo:'aporte')).checked=true;$('monto').value=nf(num(x.monto),2);
    if(![...$('mesm').options].some(o=>o.value===x.mes))$('mesm').add(new Option(labS(x.mes),x.mes));$('mesm').value=x.mes;
    fillQuien(x.quien||'j');$('nota').value=x.nota||'';drawCats(x.categoria||'');mPrev();
    $('save').textContent='Guardar cambios';$('cancel').classList.remove('hide');$('fh').textContent='Editar movimiento';scrollTo({top:0});$('monto').focus();return}
  if(de){
    if(de.dataset.c!=='1'){de.dataset.c='1';de.textContent='¿Seguro?';de.style.color='var(--neg)';setTimeout(()=>{if(de.isConnected){de.dataset.c='';de.textContent='Borrar';de.style.color=''}},3000);return}
    const x=movs.find(m=>m.id===de.dataset.d);if(!x)return;
    const{error}=await sb.from('movs').delete().eq('id',x.id);
    if(error){toast('No se pudo borrar: '+error.message,true);return}
    undo=x;reload('movs');
    toast('Movimiento borrado.',false,{t:'Deshacer',f:async()=>{if(!undo)return;const u=undo;undo=null;const{error}=await sb.from('movs').insert({id:u.id,household_id:HID,mes:u.mes,tipo:u.tipo,quien:u.quien,monto:u.monto,nota:u.nota,created_at:u.created_at});if(error)toast('No se pudo restaurar: '+error.message,true);else{toast('Restaurado.');reload('movs')}}});
  }
});

/* ---------- eventos: cartera ---------- */
const pSrc=()=>document.querySelector('input[name=p-src]:checked')?.value||'ahorro';
function pEst(){ // estima el total en la moneda del hogar: cantidad × precio (o cierre del mes) × tipo de cambio
  const tk=tkN($('p-tk').value),q=num($('p-q').value),mes=$('p-mes').value,px=num($('p-px').value),r=tk&&quote(tk,mes);
  $('p-cur').textContent=csym(cur());$('p-totl').classList.toggle('hide',pSrc()!=='ahorro');
  if(!(q>0)||!r){$('p-est').textContent=tk&&q>0&&!r?'Sin cotización de '+tk+' todavía: escribí el total que pagaste.':'';return null}
  const p_=px>0?px:num(r.q.precio),fx=fxOf(r.q),v=p_>0&&fx>0?q*p_*fx:null;
  $('p-est').textContent=v?`Estimado: ${nf(q,4)} × ${nf(p_)} ${csym(r.q.mon||cur())}${fx!==1?` × ${nf(fx,4)}`:''} ≈ ${fmt(v)}${px>0?'':' (con el cierre del mes)'}. Ponelo exacto si lo sabés.`:'';
  return v;
}
let pTotTouched=false;
['p-tk','p-q','p-px','p-mes'].forEach(id=>$(id).addEventListener('input',()=>{const v=pEst();if(!pTotTouched&&v)$('p-tot').value=nf(v,2)}));
$('p-mes').addEventListener('change',()=>{const v=pEst();if(!pTotTouched&&v)$('p-tot').value=nf(v,2)});
$('p-tot').addEventListener('input',()=>{pTotTouched=true});
document.querySelectorAll('input[name=p-src]').forEach(r=>r.addEventListener('change',pEst));
let lEdit=null;
const pReset=()=>{lEdit=null;whoChips('p-who',defWho());$('p-tk').value='';$('p-q').value='';$('p-px').value='';$('p-tot').value='';pTotTouched=false;document.querySelector('input[name=p-src][value=ahorro]').checked=true;pEst();$('psave').textContent='Guardar compra';$('pform').classList.add('hide');$('padd').textContent='+ Registrar compra'};
$('padd').onclick=()=>{if(lEdit||!$('pform').classList.contains('hide')){pReset();return}$('pform').classList.remove('hide');$('padd').textContent='Cancelar';$('p-tk').focus()};
$('pcancel').onclick=pReset;
$('pform').addEventListener('submit',async e=>{
  e.preventDefault();
  const tk=tkN($('p-tk').value),q=num($('p-q').value),mes=$('p-mes').value,pxv=$('p-px').value.trim(),px=pxv?num(pxv):null;
  if(pxv&&!(px>0)){toast('El precio de compra tiene que ser un número mayor a 0.',true);$('p-px').focus();return}
  if(!tk){toast('Poné el ticker.',true);$('p-tk').focus();return}
  if(!(q>0)){toast('Poné la cantidad de acciones.',true);$('p-q').focus();return}
  $('psave').disabled=true;
  const pxRow=px>0?{precio:px}:(lEdit?{precio:null}:{});
  const src=pSrc(),tot=num($('p-tot').value),who_=$('p-who').value||'j';
  if(src==='ahorro'&&!(tot>0)){toast('Poné el total que pagaron: es lo que sale de la liquidez.',true);$('p-tot').focus();return}
  const syncLink=async lid=>{ // deja la salida de liquidez vinculada igual a la compra
    const ex=linkOf(lid);
    if(src==='nueva'){if(ex){const{error}=await sb.from('movs').delete().eq('id',ex.id);if(error)return error}return null}
    const row={mes,tipo:'invertir',quien:who_,monto:tot,nota:`Compra ${tk}`};
    if(ex){const{error}=await sb.from('movs').update(row).eq('id',ex.id);return error}
    let{error}=await sb.from('movs').insert({...row,household_id:HID,lote_id:lid});
    if(error&&/lote_id/.test(error.message||'')){({error}=await sb.from('movs').insert({...row,household_id:HID}));if(!error)toast('La salida de liquidez se guardó sin vincular: falta correr supabase/migrations/005_movs_lote.sql.',true)}
    return error};
  if(lEdit){let{error}=await sb.from('lotes').update({ticker:tk,cant:q,mes,quien:$('p-who').value||'j',...pxRow}).eq('id',lEdit);
    if(error&&/precio/.test(error.message||'')){({error}=await sb.from('lotes').update({ticker:tk,cant:q,mes,quien:$('p-who').value||'j'}).eq('id',lEdit));if(!error)toast('Se guardó sin el precio: falta correr supabase/migrations/003_lotes_precio.sql.',true)}
    if(!error)error=await syncLink(lEdit);
    $('psave').disabled=false;
    if(error){toast('No se pudo guardar: '+error.message,true);return}pReset();toast(`Compra actualizada: ${nf(q,4)} ${tk} en ${lab(mes)}.`);reload('lotes');reload('movs');return}
  let{data:nl,error}=await sb.from('lotes').insert({household_id:HID,ticker:tk,cant:q,mes,quien:$('p-who').value||'j',...pxRow}).select().single();
  if(error&&/precio/.test(error.message||'')){({data:nl,error}=await sb.from('lotes').insert({household_id:HID,ticker:tk,cant:q,mes,quien:$('p-who').value||'j'}).select().single());if(!error)toast('Compra guardada sin el precio: falta correr supabase/migrations/003_lotes_precio.sql.',true)}
  if(!error&&nl)error=await syncLink(nl.id);
  if(error&&/quien/.test(error.message||'')){({error}=await sb.from('lotes').insert({household_id:HID,ticker:tk,cant:q,mes}));if(!error)toast('Compra guardada sin “quién”: falta correr la actualización de la base (supabase/migrations/002_lotes_quien.sql).',true)}
  $('psave').disabled=false;
  if(error){toast('No se pudo guardar la compra: '+error.message,true);return}
  pReset();
  toast(`Compra registrada: ${nf(q,4)} ${tk} en ${lab(mes)}${src==='ahorro'?` · salieron ${fmt(tot)} de la liquidez`:' · cuenta como ahorro nuevo'}.`+(cfg.tdKey?' Tocá “Actualizar” para traer los precios.':''));reload('lotes');reload('movs');
});
$('lrows').addEventListener('click',async e=>{
  const lkb=e.target.closest('[data-lk]');
  if(lkb){const l=lotes.find(x=>String(x.id)===lkb.dataset.lk),m=l&&legacyFor(l);if(!m)return;
    if(!confirm(`Vincular el “A inversiones” de ${fmt(num(m.monto))} (${lab(m.mes)}${m.nota?' · '+m.nota:''}) con la compra de ${tkN(l.ticker)}? Desde ahí se edita junto con la compra.`))return;
    const{error}=await sb.from('movs').update({lote_id:l.id}).eq('id',m.id);
    if(error){toast(/lote_id/.test(error.message||'')?'Falta correr supabase/migrations/005_movs_lote.sql.':'No se pudo vincular: '+error.message,true);return}
    toast('Vinculado: ahora se edita desde la compra.');reload('movs');return}
  const le=e.target.closest('[data-le]');
  if(le){const l=lotes.find(x=>String(x.id)===le.dataset.le);if(!l)return;lEdit=l.id;
    $('p-tk').value=tkN(l.ticker);$('p-q').value=nf(num(l.cant),4);$('p-px').value=num(l.precio)>0?nf(num(l.precio),2):'';
    {const lk=linkOf(l.id);document.querySelector(`input[name=p-src][value=${lk?'ahorro':'nueva'}]`).checked=true;$('p-tot').value=lk?nf(num(lk.monto),2):'';pTotTouched=!!lk;}
    if(![...$('p-mes').options].some(o=>o.value===l.mes))$('p-mes').insertAdjacentHTML('afterbegin',`<option value="${esc(l.mes)}">${esc(lab(l.mes))}</option>`);
    $('p-mes').value=l.mes;whoChips('p-who',l.quien||'j');
    pEst();$('psave').textContent='Guardar cambios';$('padd').textContent='Cancelar';$('pform').classList.remove('hide');$('pform').scrollIntoView({block:'center',behavior:'smooth'});return}
  const de=e.target.closest('[data-ld]');if(!de)return;
  if(de.dataset.c!=='1'){de.dataset.c='1';de.textContent='¿Seguro?';de.style.color='var(--neg)';setTimeout(()=>{if(de.isConnected){de.dataset.c='';de.textContent='Borrar';de.style.color=''}},3000);return}
  const lk=linkOf(de.dataset.ld);if(lk)await sb.from('movs').delete().eq('id',lk.id);
  const{error}=await sb.from('lotes').delete().eq('id',de.dataset.ld);
  if(error)toast('No se pudo borrar: '+error.message,true);else{toast(lk?`Compra borrada y ${fmt(num(lk.monto))} devueltos a la liquidez.`:'Compra borrada.');reload('lotes');reload('movs')}
});
const fxl=()=>$('q-fxl').classList.toggle('hide',$('q-mon').value===cur());
$('q-mon').addEventListener('change',fxl);
$('qform').addEventListener('submit',async e=>{
  e.preventDefault();
  const tk=$('q-tk').value,ym=$('q-mes').value,px=num($('q-px').value),mon=$('q-mon').value,fx=num($('q-fx').value);
  if(!tk){toast('Primero registrá una compra de ese ticker.',true);return}
  if(!(px>0)){toast('Poné el precio.',true);return}
  if(mon!==cur()&&!(fx>0)){toast(`Poné el tipo de cambio de ${mon} a ${cur()}.`,true);return}
  const{error}=await sb.from('cotiz').upsert({household_id:HID,ticker:tk,mes:ym,precio:px,mon,fx:mon===cur()?1:fx,fecha:ym===CM?today:ym+'-'+pad(dim(ym)),fuente:'',manual:true,updated_at:new Date().toISOString()},{onConflict:'household_id,ticker,mes'});
  if(error){toast('No se pudo guardar la cotización: '+error.message,true);return}
  $('q-px').value='';$('q-fx').value='';toast(`Cotización de ${tk} para ${lab(ym)} guardada.`);reload('cotiz');
});
$('upd').onclick=updateQuotes;
const privUI=()=>{document.body.classList.toggle('priv',PRIV);const b=$('privb');b.setAttribute('aria-pressed',PRIV);b.setAttribute('aria-label',PRIV?'Mostrar montos':'Ocultar montos');b.title=PRIV?'Mostrar montos':'Ocultar montos';b.innerHTML=PRIV?'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.9 9.9 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.3M6.6 6.6C4.4 8.1 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>':'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="3"/></svg>'};
$('privb').onclick=()=>{PRIV=!PRIV;try{localStorage.setItem('priv',PRIV?'1':'0')}catch(e){}privUI();render();toast(PRIV?'Montos ocultos en este dispositivo.':'Montos visibles.')};
privUI();
$('s-upd').onclick=async()=>{const st=dailyStale();
  if(!st.length&&!confirm('Los indicadores ya están al día con el último cierre del mercado. ¿Volver a pedirlos igual? Gasta 1 crédito por acción.'))return;
  const b=$('s-upd');b.disabled=true;toast('Buscando precios diarios…');const r=await loadDaily(!st.length);b.disabled=false;
  if(r.err==='key')toast('Falta la clave de Twelve Data: cargala en Hogar.',true);else if(r.err==='lim')toast(r.msg,true);else if(r.err===429)toast('Se alcanzó el límite del plan gratuito de Twelve Data. Probá más tarde.',true);else if(r.err===401)toast('La clave de Twelve Data no es válida.',true);else toast(`Indicadores actualizados (${r.n} ${r.n===1?'crédito':'créditos'}).`);render()};
$('secform').addEventListener('submit',async e=>{
  e.preventDefault();
  const m={...(cfg.sectores||{})};
  document.querySelectorAll('#secrows [data-sec]').forEach(i=>{const tk=i.dataset.sec,v=i.value.trim().replace(/\s+/g,' ');if(v&&v!==SEC_DEF[tk])m[tk]=v;else delete m[tk]});
  try{await saveCfg({sectores:m});$('secrows').dataset.k='';toast('Industrias guardadas.');render()}catch(err){toast('No se pudieron guardar: '+err.message,true)}
});

/* ---------- eventos: metas ---------- */
function ancOpts(f,v){const l=ANC[f];$('g-ancl').classList.toggle('hide',!l);$('g-anc').innerHTML=(l||[]).map(([k,t])=>`<option value="${k}">${esc(t)}</option>`).join('');if(l)$('g-anc').value=String(v||STEP[f])}
function openGoal(i){
  gEdit=i;const p=i==null?{nombre:'',quien:'j',monto:'',frec:'mensual'}:plans()[i];
  $('g-name').value=p.nombre||'';whoChips('g-who',i==null?defWho():(p.quien||'j'));
  $('g-amt').value=num(p.monto)?nf(num(p.monto),2):'';$('g-frec').value=FREQ[p.frec]?p.frec:'mensual';ancOpts($('g-frec').value,p.ancla);
  $('g-del').classList.toggle('hide',i==null);$('gform').classList.remove('hide');$('g-name').focus();
}
$('addp').onclick=()=>openGoal(null);
$('plans').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(b)openGoal(+b.dataset.g)});
$('g-frec').addEventListener('change',()=>ancOpts($('g-frec').value,null));
$('g-cancel').onclick=()=>{$('gform').classList.add('hide');gEdit=null};
$('gform').addEventListener('submit',async e=>{
  e.preventDefault();
  const f=$('g-frec').value,o={nombre:$('g-name').value.trim(),quien:$('g-who').value,monto:num($('g-amt').value),frec:f};
  if(STEP[f])o.ancla=+$('g-anc').value||STEP[f];
  if(!(o.monto>0)){toast('Poné el monto de la meta.',true);$('g-amt').focus();return}
  const P=plans().slice();if(gEdit==null)P.push(o);else P[gEdit]=o;
  try{await saveCfg({planes:P});$('gform').classList.add('hide');gEdit=null;toast('Meta guardada.');render()}catch(err){toast('No se pudo guardar: '+(err.message||err),true)}
});
$('g-del').onclick=async()=>{
  const b=$('g-del');if(b.dataset.c!=='1'){b.dataset.c='1';b.textContent='¿Seguro?';setTimeout(()=>{b.dataset.c='';b.textContent='Borrar'},3000);return}
  const P=plans().slice();P.splice(gEdit,1);
  try{await saveCfg({planes:P});$('gform').classList.add('hide');gEdit=null;toast('Meta borrada.');render()}catch(err){toast('No se pudo borrar: '+(err.message||err),true)}
};
$('c-saldo').addEventListener('change',async()=>{try{await saveCfg({saldo:num($('c-saldo').value)||''});toast('Ahorro inicial guardado.');render()}catch(e){toast('No se pudo guardar: '+(e.message||e),true)}});
$('c-cur').addEventListener('change',async()=>{try{await saveCfg({cur:$('c-cur').value});toast('Moneda guardada.');render()}catch(e){toast('No se pudo guardar: '+(e.message||e),true)}});
$('cfg').addEventListener('submit',e=>e.preventDefault());

/* ---------- eventos: hogar ---------- */
$('users').addEventListener('input',()=>{uDirty=true;$('usave').classList.remove('hide')});
$('users').addEventListener('click',e=>{const b=e.target.closest('.udel');if(!b)return;if($('users').children.length<2){toast('Tiene que quedar al menos una persona.',true);return}b.closest('.row').remove();uDirty=true;$('usave').classList.remove('hide')});
$('addu').onclick=()=>{$('users').insertAdjacentHTML('beforeend',`<div class="row" data-id="u${Date.now().toString(36)}"><input class="inp" maxlength="30" placeholder="Nombre" aria-label="Nombre" style="height:32px;font-size:14px;max-width:170px;padding:0 8px"><span style="display:flex;align-items:center;gap:6px">nueva<button type="button" class="btn2 sq udel" aria-label="Quitar">×</button></span></div>`);uDirty=true;$('usave').classList.remove('hide');$('users').lastElementChild.querySelector('input').focus()};
$('usave').onclick=async()=>{
  const rows=[...document.querySelectorAll('#users .row')].map(r=>({id:r.dataset.id,nombre:r.querySelector('input').value.trim()||'Sin nombre'}));
  const used=new Set([...movs.map(x=>x.quien),...plans().map(p=>p.quien)]);
  const gone=users().filter(u=>!rows.some(r=>r.id===u.id)&&(u.baja||used.has(u.id))).map(u=>({...u,baja:true}));
  try{await saveCfg({usuarios:[...rows,...gone]});uDirty=false;$('usave').classList.add('hide');toast('Personas guardadas.');render()}catch(e){toast('No se pudo guardar: '+(e.message||e),true)}
};
$('td-save').onclick=async()=>{const mx=Math.round(num($('td-max').value)),mn=+$('td-min').value;if(!(mx>0&&mx<=TD_FREE)){toast(`El tope tiene que estar entre 1 y ${TD_FREE}.`,true);return}try{await saveCfg({tdLim:{max:mx,min:mn}});toast('Límites guardados.');render()}catch(e){toast('No se pudo guardar: '+e.message,true)}};
$('kform').addEventListener('submit',async e=>{e.preventDefault();try{await saveCfg({tdKey:$('k-key').value.trim()});$('k-key').value='';toast('Clave guardada.');render()}catch(err){toast('No se pudo guardar la clave: '+(err.message||err),true)}});
$('icopy').onclick=async()=>{try{await navigator.clipboard.writeText(household.invite_code);toast('Código copiado.')}catch(e){toast('No se pudo copiar; anotalo a mano.',true)}};
const inviteUrl=()=>location.origin+location.pathname+'?unirme='+encodeURIComponent(household.invite_code);
$('ishare').onclick=async()=>{
  if(!household?.invite_code)return;
  const url=inviteUrl(),text=`Sumate a nuestro ahorro en 2+2. Abrí el enlace, creá tu cuenta y tocá “Unirme” (código ${household.invite_code}).`;
  if(navigator.share){try{await navigator.share({title:'2+2',text,url});return}catch(e){if(e.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(text+' '+url);toast('Invitación copiada: pegala en WhatsApp o donde quieras.')}catch(e){toast('No se pudo compartir; copiá el código a mano.',true)}
};
$('irot').onclick=async()=>{const{data,error}=await sb.rpc('rotate_invite',{p_household:HID});if(error)toast('No se pudo cambiar: '+error.message,true);else{household.invite_code=data;render();toast('Código nuevo. El anterior ya no sirve.')}};
$('exp').onclick=()=>{
  const{tdKey,...conf}=cfg;
  const data={version:1,exportado:new Date().toISOString(),config:conf,movs:movs.map(({id,mes,tipo,quien,monto,nota,created_at})=>({id,mes,tipo,quien,monto,nota,created_at})),lotes:lotes.map(({ticker,cant,mes,quien})=>({ticker,cant,mes,quien})),cotiz:Object.values(cot).flatMap(m=>Object.values(m))};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=`ahorro-${today}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('imp').addEventListener('change',async e=>{
  const f=e.target.files?.[0];if(!f)return;
  try{
    const d=JSON.parse(await f.text());
    if((movs.length||lotes.length)&&!confirm('Este hogar ya tiene datos. ¿Agregar los del archivo igual? Puede duplicar movimientos.')){e.target.value='';return}
    const ok=x=>/^\d{4}-\d{2}$/.test(x||'');
    if(d.config&&typeof d.config==='object'){const{tdKey,...c}=d.config;await saveCfg(c)}
    const M=(d.movs||[]).filter(x=>ok(x.mes)&&['aporte','retiro','invertir'].includes(x.tipo)&&num(x.monto)>0).map(x=>({household_id:HID,mes:x.mes,tipo:x.tipo,quien:String(x.quien||'j'),monto:num(x.monto),nota:String(x.nota||''),...(x.created_at?{created_at:x.created_at}:{})}));
    const L=(d.lotes||[]).filter(x=>ok(x.mes)&&num(x.cant)>0&&x.ticker).map(x=>({household_id:HID,ticker:tkN(x.ticker),cant:num(x.cant),mes:x.mes,quien:String(x.quien||'j')}));
    const C=(d.cotiz||[]).filter(x=>ok(x.mes)&&num(x.precio)>0&&x.ticker&&x.mon).map(x=>({household_id:HID,ticker:tkN(x.ticker),mes:x.mes,precio:num(x.precio),mon:String(x.mon),fx:num(x.fx)||null,fecha:/^\d{4}-\d{2}-\d{2}$/.test(x.fecha||'')?x.fecha:null,fuente:String(x.fuente||''),manual:!!x.manual}));
    for(const[t,rows]of[['movs',M],['lotes',L]])if(rows.length){const{error}=await sb.from(t).insert(rows);if(error)throw error}
    if(C.length){const{error}=await sb.from('cotiz').upsert(C,{onConflict:'household_id,ticker,mes'});if(error)throw error}
    await Promise.all(['households','movs','lotes','cotiz'].map(loadTable));render();
    toast(`Importado: ${M.length} movimientos, ${L.length} compras, ${C.length} cotizaciones.`);
  }catch(err){toast('No se pudo importar: '+(err.message||err),true)}
  e.target.value='';
});
document.querySelectorAll('.out').forEach(b=>b.onclick=async()=>{await sb.auth.signOut();try{localStorage.removeItem('hid')}catch(e){}location.hash='';location.reload()});
new ResizeObserver(()=>forecast()).observe($('fsvg'));
$('vseg').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;try{localStorage.setItem('vista_'+HID,b.dataset.v)}catch(x){}render()});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-fcm]');if(!b)return;const F=fcCfg();let fijo=F.fijo;
  if(b.dataset.fcm==='fijo'){const v=prompt('Rendimiento anual esperado (%)',nf(num(F.fijo),1));if(v==null)return;fijo=num(v);if(!(fijo>-50&&fijo<50)){toast('Poné un porcentaje entre −50 y 50.',true);return}}
  try{await saveCfg({fc:{...F,modo:b.dataset.fcm,fijo}});render()}catch(x){toast('No se pudo guardar: '+x.message,true)}});
document.addEventListener('change',async e=>{if(e.target.id!=='fc-ap')return;try{await saveCfg({fc:{...fcCfg(),aportes:e.target.checked}});render()}catch(x){toast('No se pudo guardar: '+x.message,true)}});
$('o-date').innerHTML='<option value="">Sin fecha</option>'+Array.from({length:72},(_,i)=>addM(CM,i+1)).map(k=>`<option value="${k}">${labS(k)}</option>`).join('');
$('o-edit').onclick=()=>{const O=cfg.objetivo||{},f=$('o-form');f.classList.toggle('hide');$('o-amt').value=O.monto?nf(num(O.monto),0):'';$('o-date').value=O.fecha||'';$('o-name').value=O.nombre||'';if(!f.classList.contains('hide'))$('o-amt').focus()};
$('o-cancel').onclick=()=>$('o-form').classList.add('hide');
$('o-form').addEventListener('submit',async e=>{e.preventDefault();const m=num($('o-amt').value);
  try{await saveCfg({objetivo:m>0?{monto:m,fecha:$('o-date').value||'',nombre:$('o-name').value.trim()}:null});$('o-form').classList.add('hide');toast(m>0?'Objetivo guardado.':'Objetivo quitado.');render()}catch(x){toast('No se pudo guardar: '+x.message,true)}});

/* ---------- ingreso ---------- */
const authErr=e=>{const c=e?.code||'',m=e?.message||String(e);
  if(c==='over_email_send_rate_limit'||/rate limit/i.test(m))return 'Se alcanzó el límite de emails del servicio gratuito de Supabase (2 por hora). Probá de nuevo en una hora.';
  if(c==='email_address_not_authorized'||/not authorized/i.test(m))return 'Supabase todavía no puede mandar emails a esa dirección. Hay que configurar el envío de emails del proyecto.';
  if(c==='email_not_confirmed'||/not confirmed/i.test(m))return 'Falta confirmar el email: revisá tu bandeja de entrada (y spam).';
  if(c==='user_already_exists'||/already registered/i.test(m))return 'Ya existe una cuenta con ese email. Tocá “Entrar”.';
  if(m==='Invalid login credentials')return 'Email o contraseña incorrectos.';
  return m};
async function auth(up){
  const email=$('a-email').value.trim(),password=$('a-pass').value,m=$('a-msg');
  if(!email||password.length<6){m.className='msg err';m.textContent='Poné tu email y una contraseña de al menos 6 caracteres.';return}
  m.className='msg';m.textContent=up?'Creando cuenta…':'Entrando…';
  const{data,error}=up?await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):await sb.auth.signInWithPassword({email,password});
  if(error){m.className='msg err';m.textContent=authErr(error);return}
  if(up&&!data.session){m.textContent='Listo. Te mandamos un email para confirmar la cuenta; después volvé y entrá.';return}
  m.textContent='';
}
$('auth').addEventListener('submit',e=>{e.preventDefault();auth(false)});
const hasPK=!!(window.PublicKeyCredential&&navigator.credentials);
const pkErr=e=>{const c=e?.code||e?.name||'',m=e?.message||String(e);
  if(c==='NotAllowedError'||/cancel|not allowed|abort/i.test(m))return 'Se canceló la verificación.';
  if(c==='passkey_disabled'||/passkey.*disabled/i.test(m))return 'El ingreso con Face ID todavía no está activado en el servidor.';
  if(c==='webauthn_credential_exists'||/credential.*exists|already registered/i.test(m))return 'Este dispositivo ya tiene Face ID activado.';
  if(c==='webauthn_credential_not_found')return 'Este dispositivo no tiene Face ID activado para esta app. Entrá con email o Google y activalo en Hogar.';
  if(c==='too_many_passkeys')return 'Llegaste al máximo de dispositivos con Face ID. Borrá alguno.';
  return authErr(e)};
$('a-pk').classList.toggle('hide',!hasPK);
$('a-pk').onclick=async()=>{const m=$('a-msg');m.className='msg';m.textContent='Esperando Face ID…';
  try{const{error}=await sb.auth.signInWithPasskey();if(error)throw error;m.textContent=''}catch(e){m.className='msg err';m.textContent=pkErr(e)}};
$('a-google').onclick=async()=>{const m=$('a-msg');m.className='msg';m.textContent='Abriendo Google…';
  const{error}=await sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});
  if(error){m.className='msg err';m.textContent=/not enabled|unsupported provider/i.test(error.message)?'El ingreso con Google todavía no está activado en el servidor.':authErr(error)}};
async function pkStatus(){
  if(!hasPK){$('pk-add').classList.add('hide');$('pk-st').textContent='(este navegador no lo permite)';return}
  try{const{data,error}=await sb.auth.passkey.list();if(error)throw error;const n=(data||[]).length;$('pk-st').textContent=n?`(${n} ${n===1?'dispositivo':'dispositivos'})`:'(no activado)'}catch(e){$('pk-st').textContent=''}
}
$('pk-add').onclick=async()=>{toast('Esperando Face ID…');
  try{const{error}=await sb.auth.registerPasskey();if(error)throw error;toast('Listo: la próxima vez podés entrar con Face ID o huella.');pkStatus()}catch(e){toast(pkErr(e),true)}};
$('a-forgot').onclick=async()=>{
  const email=$('a-email').value.trim(),m=$('a-msg');
  if(!email){m.className='msg err';m.textContent='Escribí tu email arriba y volvé a tocar “¿Olvidaste tu contraseña?”.';$('a-email').focus();return}
  m.className='msg';m.textContent='Enviando…';
  const{error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
  if(error){m.className='msg err';m.textContent=authErr(error);return}
  m.textContent='Si ese email tiene cuenta, te llegó un enlace para elegir una contraseña nueva. Abrilo desde este mismo dispositivo.';
};
const pwCheck=(a,b)=>a.length<6?'La contraseña tiene que tener al menos 6 caracteres.':a!==b?'Las dos contraseñas no coinciden.':'';
$('reset').addEventListener('submit',async e=>{
  e.preventDefault();const a=$('r-pass').value,b=$('r-pass2').value,m=$('r-msg'),bad=pwCheck(a,b);
  if(bad){m.className='msg err';m.textContent=bad;return}
  m.className='msg';m.textContent='Guardando…';
  const{error}=await sb.auth.updateUser({password:a});
  if(error){m.className='msg err';m.textContent=error.message;return}
  recovering=false;$('r-pass').value='';$('r-pass2').value='';m.textContent='';
  history.replaceState(null,'',location.pathname);afterLogin();setTimeout(()=>toast('Contraseña actualizada.'),300);
});
$('pw-open').onclick=()=>{$('pwform').classList.toggle('hide');if(!$('pwform').classList.contains('hide'))$('pw1').focus()};
$('pw-cancel').onclick=()=>{$('pwform').classList.add('hide');$('pw1').value='';$('pw2').value=''};
$('pwform').addEventListener('submit',async e=>{
  e.preventDefault();const a=$('pw1').value,b=$('pw2').value,bad=pwCheck(a,b);
  if(bad){toast(bad,true);return}
  const{error}=await sb.auth.updateUser({password:a});
  if(error){toast(/reauth|recent/i.test(error.message)?'Por seguridad, cerrá sesión, volvé a entrar y probá de nuevo.':'No se pudo cambiar: '+error.message,true);return}
  $('pw1').value='';$('pw2').value='';$('pwform').classList.add('hide');toast('Contraseña actualizada.');
});
$('a-up').onclick=()=>auth(true);
$('h-new').addEventListener('submit',async e=>{e.preventDefault();const{data,error}=await sb.rpc('create_household',{p_name:$('h-name').value});if(error){$('h-msg').textContent='Error: '+error.message;return}openHousehold(data)});
$('h-join').addEventListener('submit',async e=>{e.preventDefault();const{data,error}=await sb.rpc('join_household',{p_code:$('h-code').value});if(error){$('h-msg').textContent=error.message.includes('inválido')?'Ese código no existe.':'Error: '+error.message;return}try{localStorage.removeItem('unirme')}catch(e){}openHousehold(data)});

/* ---------- arranque ---------- */
{const c=new URLSearchParams(location.search).get('unirme');if(c){try{localStorage.setItem('unirme',c.toUpperCase().slice(0,12))}catch(e){}history.replaceState(null,'',location.pathname+location.hash)}
 let pc=null;try{pc=localStorage.getItem('unirme')}catch(e){}
 if(pc){$('h-code').value=pc;$('a-msg').textContent='Te invitaron a un hogar: creá tu cuenta o entrá, y después tocá “Unirme”.'}}
saveLabel();fxl();
const C=window.APP_CONFIG||{};
if(!window.supabase||!C.supabaseUrl||/TU-PROYECTO/.test(C.supabaseUrl)){
  show('s-auth');$('a-msg').className='msg err';$('a-msg').textContent=!window.supabase?'No se pudo cargar la librería de Supabase. Revisá la conexión.':'Falta configurar Supabase en config.js.';
}else{
  sb=window.supabase.createClient(C.supabaseUrl,C.supabaseAnonKey,{auth:{experimental:{passkey:true}}});
  let started=false;
  sb.auth.onAuthStateChange((ev,session)=>{
    user=session?.user||null;
    if(ev==='PASSWORD_RECOVERY'){recovering=true;show('s-reset');return}
    if(recovering){if(user)show('s-reset');else{recovering=false;show('s-auth');$('a-msg').className='msg err';$('a-msg').textContent='El enlace para recuperar la contraseña venció o ya se usó. Pedí uno nuevo.'}return}
    if(!user){started=false;show('s-auth');return}
    if(!started){started=true;setTimeout(afterLogin,0)}
  });
}
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
}
