const $=id=>document.getElementById(id);
const categories=['Atleta masculino','Atleta feminino','Atleta masculino PcD','Atleta feminino PcD','Técnico'];
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const norm=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const title=p=>p.name||'Federação de '+p.team;
const categoryLabel=value=>({'Atleta feminino PcD':'Atleta feminina com deficiência (PcD)','Atleta masculino PcD':'Atleta masculino com deficiência (PcD)'})[value]||value;
const detail=p=>p.category==='Autoridade'?(p.role||p.team):p.team+' · '+categoryLabel(p.category);
const clock=time=>new Date(time).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Fortaleza'});
const view=()=>location.hash.slice(1)||'recepcao';
let data,online=false,selected=null,timer,busy=false;
let team='',category='',limit=4;
function choice(key,value,label,active,disabled=false){
 return '<button type="button" '+(disabled?'disabled ':'')+'data-'+key+'="'+esc(value)+'" aria-pressed="'+active+'">'+label+'</button>';
}
function notify(msg){clearTimeout(timer);$('notice').textContent=msg;timer=setTimeout(()=>$('notice').textContent='',5000)}
let group='indicados';
let alertsEnabled=true;
const alertKey='esporte-ceara.avisos-chegada';
try{alertsEnabled=localStorage.getItem(alertKey)!=='off'}catch{}
function setAlerts(enabled){
 alertsEnabled=enabled;
 try{localStorage.setItem(alertKey,enabled?'on':'off')}catch{}
 if(!enabled && $('arrival').open)$('arrival').close();
 render();
}
$('dismiss').onclick=()=>$('arrival').close();
$('mute').onclick=()=>setAlerts(false);
$('arrival').onclose=()=>{$('arrival-names').replaceChildren()};
function showArrivals(people){
 if(!alertsEnabled||view()!=='cerimonial')return;
 if(!$('arrival').open)$('arrival-names').replaceChildren();
 for(const p of people){
 const row=document.createElement('li');
 row.innerHTML='<strong>'+esc(title(p))+'</strong><span>'+esc([detail(p),clock(p.time)].join(' · '))+'</span>';
 $('arrival-names').append(row);
 }
 if(!$('arrival').open)$('arrival').showModal();
}
function connection(value){
 online=value;$('connection').textContent=value?'Rede local conectada':'Sem conexão com a base';$('connection').className=value?'ok':'';
}
function update(next){
 if(data && next.revision<data.revision)return;
 const arrivals=data?(next.history||[]).filter(h=>h.revision>data.revision && h.type==='chegada').map(h=>{const p=next.people.find(p=>p.id===h.id);return p?.category==='Autoridade' && p.time?{...p,time:h.time}:null}).filter(Boolean):[];
 const changed=!data||next.revision!==data.revision||!online;
 data=next;connection(true);if(changed)render();
 if(arrivals.length)showArrivals(arrivals);
}
async function refresh(){
 const page=view();try{const r=await fetch(page==='tv'?'/tv-estado':'/estado',{cache:'no-store',signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error();const next=await r.json();if(view()===page)update({...next,people:next.people||[]})}
 catch{connection(false);render()}
}
async function operate(action){
 if(busy)return null;
 if(!online){notify('Sem conexão com a base. Presença não confirmada.');return null}
 busy=true;
 try{
  const r=await fetch('/operar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action),signal:AbortSignal.timeout(7000)});
  const result=await r.json();if(!r.ok)throw Error(result.error||'Falha ao salvar.');
  update(result);notify(result.message);return result;
 }catch(e){const message=e.name==='TypeError'||e.name==='TimeoutError'?'Sem confirmação da base. Confira a presença ao reconectar.':e.message;notify(message);if($('scanner').open)$('read-status').textContent=message;await refresh();return null}finally{busy=false}

}
function render(){
 const mode=view(),tv=mode==='tv';
 document.body.classList.toggle('tv',tv);
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+mode));
 if(!data){$('heading').textContent=online?'Carregando…':'Aguardando a base local…';$('tv').textContent='Aguardando a base local…';return}
 const people=data.people,present=people.filter(p=>p.time),current=data.call.team?data.call:null;
 const signal=online?data.call.stage:'Sinal interrompido';
 if(tv){
 $('tv').innerHTML='<div class="stage">'+esc(signal.toUpperCase())+'</div>'+(current&&online?'<h2>Federação de '+esc(current.team)+'</h2><h1>'+esc(categoryLabel(current.category))+'</h1><p>'+(signal==='Preparação'?'Dirija-se à área de preparação.':'Dirija-se ao palco.')+'</p>':'<h1>Prêmio<br>Esporte Ceará.</h1><p>'+(online?'Aguarde a chamada da sua federação.':'Aguarde a reconexão com o cerimonial.')+'</p>')+'<button id="full">Tela cheia</button>';
 $('full').onclick=()=>document.documentElement.requestFullscreen().catch(()=>notify('Use a opção de tela cheia do navegador.'));return}
 $('stats').innerHTML=[['Na lista',people.length],['Presentes',present.length],['Aguardando chegada',people.length-present.length]].map(([l,n])=>'<div class="metric"><span class="label">'+l.toUpperCase()+'</span><b>'+n+'</b></div>').join('');
 const control=mode==='controle',ceremony=mode==='cerimonial',gallery=mode==='credenciais';
 $('tools').innerHTML=control||ceremony?'':gallery?galleryTools():receptionTools();
 $('heading').innerHTML='<h2>'+(control?'Controle de chamada':ceremony?'Chegadas ao evento':gallery?'Galeria de credenciais':'Credenciamento')+'</h2>';
 $('filters').style.display=control?'none':'flex';
 if(control){
 const eligible=people.filter(p=>p.category!=='Autoridade').sort((a,b)=>a.team.localeCompare(b.team));
 const teams=[...new Set(eligible.map(p=>p.team))];
 const options=categories.filter(c=>{const entries=eligible.filter(p=>p.team===team&&p.category===c);return entries.length&&entries.every(p=>p.time)});
 const signalButtons=[['Preparação','Preparar'],['Chamada','Chamar ao palco'],['Espera','Voltar à espera']];
 $('list').innerHTML='<p class="signal"><strong>Na TV · '+esc(signal)+'</strong>'+(current?' · '+esc(current.team)+' · '+esc(categoryLabel(current.category)):'')+'</p>'+
 '<h3>Federação</h3><div class="picks">'+teams.map(t=>choice('team',t,esc(t),team===t)).join('')+'</div>'+
 (!teams.length?'<p>Aguardando o credenciamento de uma federação.</p>':'')+
 (team?'<h3>Categoria</h3><div class="picks">'+categories.map(c=>{
 const arrived=options.includes(c);
 const members=eligible.filter(p=>p.team===team && p.category===c);
 const names=members.map(p=>esc(p.name)).join(', ');
 const count=members.filter(p=>p.time).length+' de '+members.length+' presentes';
 return choice('callcategory',c,esc(categoryLabel(c))+(names?'<small>'+names+'</small>':'')+'<small>'+count+'</small>',selected===c,!arrived);
 }).join('')+'</div>':'')+
 '<h3>Comandos da TV</h3><div class="actions">'+signalButtons.map(([stage,label])=>'<button data-stage="'+stage+'" class="'+(stage==='Chamada'?'primary':'')+'" '+(!online||(!options.includes(selected)&&stage!=='Espera')?'disabled':'')+'>'+label+'</button>').join('')+'</div>';
 return}
 const pool=ceremony?present:people;
 const authorities=pool.filter(p=>p.category==='Autoridade').length;
 if(ceremony)$('heading').insertAdjacentHTML('beforeend','<label class="alert-pref"><input type="checkbox" id="alerts" '+(alertsEnabled?'checked':'')+'> Avisar chegada de autoridades em tela inteira</label>');
 if(ceremony)$('alerts').onchange=e=>setAlerts(e.target.checked);
 $('heading').insertAdjacentHTML('beforeend','<div class="groups" role="group" aria-label="Grupo de participantes">'+[['indicados','Indicados',pool.length-authorities],['autoridades','Autoridades',authorities]].map(([id,label,count])=>'<button data-group="'+id+'" aria-pressed="'+(group===id)+'">'+label+' <b>'+count+'</b></button>').join('')+'</div>');
 $('search').placeholder=group==='autoridades'?'Buscar autoridade':'Buscar nome, federação ou categoria';
 $('search').setAttribute('aria-label',$('search').placeholder);
 $('category').hidden=group==='autoridades';
 $('category').innerHTML=['',...categories].map(c=>choice('category',c,esc(categoryLabel(c)||'Todas'),category===c)).join('');
 const q=norm($('search').value);
 const rows=(ceremony?[...present].sort((a,b)=>b.time-a.time):people).filter(p=>(p.category==='Autoridade')===(group==='autoridades')&&(!category||p.category===category)&&norm(title(p)+' '+detail(p)).includes(q));
 $('list').innerHTML=rows.length?'<div class="people-grid">'+rows.slice(0,limit).map(p=>{
 const identity='<strong>'+esc(title(p))+'</strong><span>'+esc(detail(p))+'</span>';
 if(gallery)return '<article class="person-card">'+identity+'<div class="downloads"><a href="/arquivo/pdf/'+p.id+'?ver" target="_blank">Ver convite</a><a href="/arquivo/pdf/'+p.id+'">PDF</a><a href="/arquivo/qr/'+p.id+'">QR PNG</a></div></article>';
 if(p.time)return '<article class="person-card">'+identity+'<b>✓ Presente · '+clock(p.time)+'</b><span>'+esc(p.origin?[p.origin.station,p.origin.operator].join(' · '):'Origem não registrada')+'</span>'+(!ceremony&&data.demo?'<button data-undo="'+p.id+'">Voltar para não presente</button>':'')+'</article>';
 return '<button class="person-card" data-person="'+p.id+'" '+(!online?'disabled':'')+'>'+identity+'<b>＋ Credenciar</b></button>';
 }).join('')+'</div>'+(rows.length>limit?'<button data-more class="more">Mostrar mais ('+(rows.length-limit)+')</button>':''):'<p class="empty">Nenhuma pessoa encontrada.</p>';

}
$('list').onclick=e=>{const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-more')){limit+=4;render();return}
 if(b.dataset.team!==undefined){team=b.dataset.team;selected=null;render();return}
 if(b.dataset.callcategory!==undefined){selected=b.dataset.callcategory;render();return}
 if(b.dataset.undo!==undefined){
  const p=data.people.find(p=>p.id===Number(b.dataset.undo));
  if(confirm('Voltar '+p.name+' para não presente?'))withStation(source=>operate({type:'reverter',id:p.id,arrival:p.arrival,source}));return
 }
 if(b.dataset.person!==undefined)withStation(source=>operate({type:'chegada',id:Number(b.dataset.person),source}));if(b.dataset.stage)operate({type:'chamada',team,category:selected,stage:b.dataset.stage,revision:data.revision})};
$('search').oninput=()=>{limit=4;render()};
$('category').onclick=e=>{const btn=e.target.closest('[data-category]');if(btn){category=btn.dataset.category;limit=4;render()}};
$('heading').onclick=e=>{
 const button=e.target.closest('[data-group]');
 if(!button)return;
 group=button.dataset.group;category='';limit=4;render();
 $('heading').querySelector('[aria-pressed="true"]').focus();
};
window.onhashchange=()=>{if(view()==='credenciais')group='autoridades';if($('scanner').open)$('scanner').close();data=null;refresh();if($('arrival').open)$('arrival').close();$('search').value='';category='';limit=4;render()};
async function poll(){await refresh();setTimeout(poll,1000)}
if(view()==='credenciais')group='autoridades';
poll();
