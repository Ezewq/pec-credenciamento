const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const port = Number(process.env.PORT || 8765);
const file = path.resolve(__dirname, process.env.DEMO_STORE || 'presencas-demo.json');
const categories = ['Atleta masculino','Atleta feminino','Atleta masculino PcD','Atleta feminino PcD','Técnico'];
const teams = ['Atletismo','Natação','Judô','Ciclismo'];
const names = ['Caio Nogueira','Lívia Abreu','Davi Sales','Bianca Lira','André Braga','Pedro Matos','Clara Vieira','Lucas Paiva','Alice Duarte','Rafael Moura','Ícaro Alves','Sara Castro','Breno Lima','Helena Luz','Mauro Freitas','Vítor Leal','Cecília Maia','Artur Dias','Nina Lopes','Júlio Rocha'];
const people = teams.flatMap((team,t)=>categories.map((category,c)=>{
 const id=t*categories.length+c;
 return {id,name:names[id],team,category,time:[0,1,5,10].includes(id)?Date.now()-(30-id)*60000:0};
}));
for(const name of ['Rosa Tavares','Daniel Melo'])people.push({id:people.length,name,team:'Cerimonial',category:'Autoridade',time:0});
let state = fs.existsSync(file)?JSON.parse(fs.readFileSync(file)): {people,call:{stage:'Espera'},revision:0};
if(Object.hasOwn(state.call,'id')){
 const previous=state.people.find(p=>p.id===state.call.id);
 state.call=previous?{stage:state.call.stage,team:previous.team,category:previous.category}:{stage:'Espera'};
}
for(const entry of state.people){
 if(entry.name || entry.category==='Autoridade')continue;
 const original=people.find(p=>p.id===entry.id && p.team===entry.team && p.category===entry.category);
 if(original)entry.name=original.name;
}
const {randomUUID,randomBytes}=require('node:crypto');
const {pdfFor,spreadsheet,zipFor,qrPng}=require('./credenciais.cjs');
const newToken=()=>'PEC26-'+randomBytes(16).toString('hex');
state.history ||= [];
for(const p of state.people){
 p.token ||= newToken();
 if(p.time)p.arrival ||= randomUUID();
}
const demo=process.env.DEMO_MODE!=='0';
function save(next){
 fs.writeFileSync(file+'.tmp',JSON.stringify(next));
 fs.renameSync(file+'.tmp',file);
 state=next;
}
save(state);
const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/vip.js':'vip.js','/jsqr.js':require.resolve('jsqr'),'/excel.js':require.resolve('exceljs/dist/exceljs.min.js'),'/anton.ttf':'assets/anton.ttf','/premio.png':'assets/premio.png','/cigesp.png':'assets/cigesp.png'};
function reply(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store'});
 res.end(JSON.stringify(data));
}
function snapshot(){
 return {revision:state.revision,call:state.call,demo,history:state.history,people:state.people.map(({token,...p})=>p)};
}
function bad(message,status=400){throw Object.assign(new Error(message),{status})}
const clean=(s,max)=>typeof s==='string' && s.trim().length>0 && s.length<=max;
const folded=s=>s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const key=p=>folded(p.name)+'|'+folded(p.role||'');
function validateRow(p){
 if(!p || !clean(p.name,120)||!clean(p.role,180))bad('Confira nome (até 120 caracteres) e cargo (até 180).');
 return {name:p.name.trim(),role:p.role.trim()};
}
function operate(action){
 const next=structuredClone(state);
 let message='';
 if(action.type==='importar'){
  if(!Array.isArray(action.rows)||!action.rows.length||action.rows.length>500||!['prata','dourado'].includes(action.theme))bad('Lote inválido (máximo de 500).');
  const keys=new Set(next.people.filter(p=>p.category==='Autoridade').map(key));
  let id=Math.max(-1,...next.people.map(p=>p.id))+1;
  for(const raw of action.rows){
   const p=validateRow(raw);
   if(keys.has(key(p)))bad('Nome e cargo já cadastrados: '+p.name,409);
   keys.add(key(p));next.people.push({...p,id:id++,category:'Autoridade',team:'Cerimonial',time:0,theme:action.theme,token:newToken()});
  }
  message=action.rows.length+' credenciais cadastradas.';
 }else if(action.type==='chamada'){
  if(action.revision!==state.revision)bad('Outra estação atualizou o painel. Confira e tente novamente.',409);
  const entries=next.people.filter(p=>p.team===action.team&&p.category===action.category&&p.category!=='Autoridade');
  if(!['Espera','Preparação','Chamada'].includes(action.stage)||(action.stage!=='Espera'&&(!entries.length||!entries.every(p=>p.time))))bad('Aguarde a presença de todos da categoria.');
  next.call=action.stage==='Espera'?{stage:'Espera'}:{stage:action.stage,team:action.team,category:action.category};
  message='Tela da TV atualizada.';
 }else if(['chegada','reverter'].includes(action.type)){
  const s=action.source;
  if(!s || !['device','station','operator'].every(k=>clean(s[k],80)))bad('Identifique o posto e o operador.');
  const source={device:s.device.trim(),station:s.station.trim(),operator:s.operator.trim()};
  const qr=Object.hasOwn(action,'token');
  const p=next.people.find(p=>qr?p.token===action.token:p.id===action.id);
  if(!p)bad(qr?'QR inválido para este evento.':'Cadastro não localizado.');
  if(action.type==='chegada' && p.time){
   return {...snapshot(),duplicate:true,message:'Já credenciado · '+p.name+' · '+new Date(p.time).toLocaleTimeString('pt-BR',{timeZone:'America/Fortaleza'})+' · '+(p.origin?.station||'Origem não registrada')};
  }
  if(action.type==='reverter'){
   if(!demo)bad('Reversão disponível apenas na demonstração.',403);
   if(!p.time||p.arrival!==action.arrival)bad('A presença mudou. Confira o cadastro.',409);
   p.time=0;delete p.origin;delete p.arrival;
  }else{
   p.time=Date.now();p.origin=source;p.arrival=randomUUID();
  }
  next.history.push({revision:next.revision+1,id:p.id,type:action.type,time:Date.now(),source,method:qr?'QR':'Manual'});
  message=(p.time?'Presença confirmada · ':'Não presente · ')+p.name;
 }else bad('Operação desconhecida.');
 next.revision++;save(next);return {...snapshot(),message};
}
async function fileDownload(res,url){
 const [, ,kind,rawId]=url.pathname.split('/');
 const group=url.searchParams.get('grupo')||'autoridades';
 const people=rawId!==undefined?state.people.filter(p=>String(p.id)===rawId):state.people.filter(p=>group==='todos'||(group==='autoridades')===(p.category==='Autoridade'));
 if(!people.length)bad('Nenhuma credencial disponível.',404);
 const types={qr:['image/png','png'],pdf:['application/pdf','pdf'],planilha:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],lote:['application/zip','zip']};
 if(!Object.hasOwn(types,kind))bad('Arquivo desconhecido.',404);
 const [mime,ext]=types[kind];
 let buffer;
 switch(kind){
 case 'qr': if(!rawId)bad('Selecione uma pessoa.');buffer=await qrPng(people[0]);break;
 case 'pdf':buffer=await pdfFor(people);break;
 case 'planilha':buffer=await spreadsheet(people,url.origin);break;
 case 'lote':buffer=await zipFor(people);break;
 }
 const disposition=url.searchParams.has('ver')?'inline':'attachment';
 res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','Content-Disposition':disposition+'; filename="credencial-'+(rawId!==undefined?String(people[0].id+1).padStart(3,'0'):group)+'.'+ext+'"'});res.end(buffer);
}
async function handler(req,res){
 try{
  const origin=(req.socket.encrypted?'https://':'http://')+req.headers.host;
  const url=new URL(req.url,origin);
  if(req.method==='GET'){
   if(url.pathname==='/estado')return reply(res,200,snapshot());
   if(url.pathname==='/tv-estado')return reply(res,200,{call:state.call,revision:state.revision});
   if(url.pathname.startsWith('/arquivo/'))return await fileDownload(res,url);
   if(Object.hasOwn(files,url.pathname)){
    const f=path.resolve(__dirname,files[url.pathname]);
    res.writeHead(200,{'Content-Type':({'.ttf':'font/ttf','.png':'image/png','.js':'text/javascript','.css':'text/css','.html':'text/html'})[path.extname(f)],'Cache-Control':'no-cache'});return res.end(fs.readFileSync(f));
   }
  }
  if(req.method!=='POST'||!['/operar','/amostra'].includes(url.pathname))bad('Não encontrado.',404);
  if(req.headers['content-type']!=='application/json'||(req.headers.origin&&req.headers.origin!==origin))bad('Origem inválida.',403);
  let n=0;const chunks=[];
  for await(const chunk of req){n+=chunk.length;if(n>600000)bad('Lote muito grande.',413);chunks.push(chunk)}
  const action=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(url.pathname==='/amostra'){
   const p=validateRow(action);
   const bytes=await pdfFor([{...p,theme:action.theme,id:0,token:'AMOSTRA-SEM-VALIDADE'}]);
   res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store'});return res.end(bytes);
  }
  reply(res,200,operate(action));
 }catch(e){reply(res,e.status||(e instanceof SyntaxError?400:500),{error:e.status?e.message:'Não foi possível concluir a operação.'})}
}
const cert=process.env.TLS_CERT,keyFile=process.env.TLS_KEY;
if(Boolean(cert)!==Boolean(keyFile))throw Error('Informe TLS_CERT e TLS_KEY juntos.');
const server=cert?require('node:https').createServer({cert:fs.readFileSync(cert),key:fs.readFileSync(keyFile)},handler):http.createServer(handler);
server.listen(port,'0.0.0.0',()=>{
 const protocol=cert?'https':'http',actualPort=server.address().port;
 console.log('Neste computador: '+protocol+'://localhost:'+actualPort);
 for(const list of Object.values(os.networkInterfaces()))for(const net of list||[])if(net.family==='IPv4'&&!net.internal)console.log('Na mesma rede: '+protocol+'://'+net.address+':'+actualPort);
});
