const scripts=new Map();
function library(url){
 if(!scripts.has(url))scripts.set(url,new Promise((ok,no)=>{
  const script=document.createElement('script');script.src=url;script.onload=ok;
  script.onerror=()=>{scripts.delete(url);no(Error('Falha ao carregar o recurso local.'))};document.head.append(script);
 }));
 return scripts.get(url);
}
let stationInfo=null,afterStation=null;
try{stationInfo=JSON.parse(localStorage.getItem('pec26.posto'))}catch{}
function receptionTools(){
 return '<div class="actions"><button class="primary" id="start-reader">Ler QR Code</button><button id="edit-station">'+esc(stationInfo?.station||'Identificar posto')+'</button></div>';
}
function withStation(callback,edit=false){
 if(stationInfo&&!edit)return callback(stationInfo);
 afterStation=callback;
 const form=$('station-form');
 form.elements.station.value=stationInfo?.station||'';form.elements.operator.value=stationInfo?.operator||'';
 $('station').showModal();
}
document.getElementById('station-form').onsubmit=e=>{
 e.preventDefault();const form=e.target;
 const station=form.elements.station.value.trim(),operator=form.elements.operator.value.trim();
 if(!station||!operator)return;
 const device=stationInfo?.device||Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
 const source={device,station,operator};
 try{localStorage.setItem('pec26.posto',JSON.stringify(source))}catch{alert('Ative o armazenamento do navegador para identificar o aparelho.');return}
 stationInfo=source;$('station').close();render();afterStation?.(source);afterStation=null;
};
function galleryTools(){
 const groupParam=group==='autoridades'?'autoridades':'indicados';
 return '<div class="actions"><button class="primary" id="open-import">Importar autoridades</button><a href="/arquivo/lote?grupo='+groupParam+'">Baixar lote ZIP</a><a href="/arquivo/planilha?grupo='+groupParam+'">Planilha com QR</a><button id="log-toggle">Histórico</button></div><div id="audit"></div>';
}
document.addEventListener('click',e=>{
 const close=e.target.closest('[data-close]');if(close){$(close.dataset.close).close();return}
 if(e.target.id==='start-reader')withStation(startReader);
 if(e.target.id==='edit-station')withStation(null,true);
 if(e.target.id==='open-import'){$('import').showModal();previewImport()}
 if(e.target.id==='log-toggle'){
  const audit=$('audit');if(audit.textContent){audit.replaceChildren();return}
  audit.innerHTML='<h3>Últimas operações</h3>'+(data.history.slice(-50).reverse().map(h=>{
   const p=data.people.find(p=>p.id===h.id);
   return '<p>'+esc([clock(h.time),p?.name,h.type==='reverter'?'Reversão':'Chegada',h.method,h.source.station,h.source.operator,'Dispositivo '+h.source.device].join(' · '))+'</p>';
  }).join('')||'<p>Nenhuma operação registrada.</p>');
 }
});
let stream=null,session=0;
const video=document.getElementById('camera'),canvas=document.createElement('canvas');
const pixels=canvas.getContext('2d',{willReadFrequently:true});
function readImage(source,width,height){
 if(!width||!height)return null;
 const scale=Math.min(1,1000/Math.max(width,height));
 canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
 pixels.drawImage(source,0,0,canvas.width,canvas.height);
 return jsQR(pixels.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,{inversionAttempts:'dontInvert'})?.data;
}
async function registerCode(token){
 if(!online){$('read-status').textContent='Sem conexão com a base. A presença não foi confirmada.';return}
 const r=await operate({type:'chegada',token,source:stationInfo});
 if(r)$('read-status').textContent=r.message;
}
async function startReader(){
 const run=++session;
 $('scanner').showModal();$('read-status').textContent='Abrindo câmera…';
 try{
  await library('/jsqr.js');
  if(run!==session)return;
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Para usar a câmera no celular, abra o endereço HTTPS confiável do evento.');
  const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280}}});
  if(run!==session){media.getTracks().forEach(t=>t.stop());return}
  stream=media;video.srcObject=media;await video.play();
  $('read-status').textContent='Aponte para o QR do convite.';
  let last='',lastSeen=0;
  async function frame(){
   if(run!==session)return;
   if(video.readyState>=2){
    const code=readImage(video,video.videoWidth,video.videoHeight);
    if(code){
     const repeat=code===last&&Date.now()-lastSeen<1100;
     last=code;lastSeen=Date.now();
     if(!repeat){await registerCode(code);lastSeen=Date.now()}
    }
   }
   if(run===session)setTimeout(frame,180);
  }
  frame();
 }catch(e){if(run===session)$('read-status').textContent=e.name==='NotAllowedError'?'Câmera sem permissão. Autorize o acesso ou selecione uma imagem do QR.':e.message}
}
document.getElementById('scanner').onclose=()=>{session++;stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null};
document.getElementById('scan-file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const url=URL.createObjectURL(file);
 try{
  await library('/jsqr.js');const im=new Image();im.src=url;await im.decode();
  const code=readImage(im,im.naturalWidth,im.naturalHeight);
  if(!code)throw Error('QR não encontrado na imagem.');
  await registerCode(code);
 }catch(err){$('read-status').textContent=err.message}
 finally{URL.revokeObjectURL(url);e.target.value=''}
};
let imported=[],sheetError='',fileVersion=0;
const normal=s=>s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLowerCase();
document.getElementById('sheet-file').onchange=async e=>{
 const version=++fileVersion,file=e.target.files[0];imported=[];sheetError='';previewImport();if(!file)return;
 try{
  if(file.size>5*1024*1024)throw Error('Use uma planilha de até 5 MB.');
  await library('/excel.js');const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
  const sheet=book.worksheets.find(s=>normal(s.name)==='autoridades')||book.worksheets[0];
  if(!sheet)throw Error('Planilha vazia.');
  const fields={};sheet.getRow(1).eachCell((cell,col)=>{fields[normal(cell.text)]=col});
  if(!fields.nome||!fields.cargo)throw Error('A primeira linha deve conter Nome e Cargo.');
  const rows=[];
  sheet.eachRow((r,i)=>{if(i===1)return;
   const name=r.getCell(fields.nome).text.trim(),role=r.getCell(fields.cargo).text.trim();
   if(name||role)rows.push({name,role});
  });
  if(!rows.length||rows.length>500)throw Error('Importe entre 1 e 500 autoridades por lote.');
  if(version===fileVersion)imported=rows;
 }catch(err){if(version===fileVersion)sheetError=err.message}
 if(version===fileVersion)previewImport();
};
function previewImport(){
 const target=$('preview'),seen=new Set(data.people.filter(p=>p.category==='Autoridade').map(p=>normal(p.name)+'|'+normal(p.role||'')));
 const names=new Set(data.people.filter(p=>p.category==='Autoridade').map(p=>normal(p.name)));
 let invalid=false;
 target.innerHTML=sheetError?'<p>'+esc(sheetError)+'</p>':(imported.length?'<h3>Conferir '+imported.length+' registro(s)</h3>':'')+imported.map((p,i)=>{
  const key=normal(p.name)+'|'+normal(p.role);
  const error=!p.name||!p.role||p.name.length>120||p.role.length>180?'Confira nome e cargo':seen.has(key)?'Nome e cargo duplicados':'';
  const note=error||(names.has(normal(p.name))?'Confira o nome repetido':'');seen.add(key);names.add(normal(p.name));invalid ||= Boolean(error);
  return '<article><strong>'+esc(p.name)+'</strong> · '+esc(p.role)+(note?' · '+esc(note):'')+(error?'':' <button data-sample="'+i+'">Ver convite</button>')+'</article>';
 }).join('');
 $('save-import').disabled=invalid||!imported.length||!online;
}
document.getElementById('preview').onclick=async e=>{
 const b=e.target.closest('[data-sample]');if(!b)return;
 const tab=window.open('about:blank','_blank');
 try{
  const r=await fetch('/amostra',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...imported[Number(b.dataset.sample)],theme:$('theme').value})});
  if(!r.ok)throw Error('Não foi possível visualizar a amostra.');
  const url=URL.createObjectURL(await r.blob());if(tab)tab.location=url;else location.href=url;
  setTimeout(()=>URL.revokeObjectURL(url),120000);
 }catch(err){tab?.close();alert(err.message)}
};
document.getElementById('save-import').onclick=async()=>{
 $('save-import').disabled=true;
 const result=await operate({type:'importar',rows:imported,theme:$('theme').value});
 if(result){imported=[];$('sheet-file').value='';$('import').close();group='autoridades';render()}
 else{previewImport();$('preview').insertAdjacentHTML('afterbegin','<p>'+esc($('notice').textContent||'Confira a conexão com a base.')+'</p>')}
};
