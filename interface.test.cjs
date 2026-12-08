const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const Excel=require('exceljs');

test('importa planilha e lê o QR renderizado do convite em dois postos', {timeout:150000},async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pec-interface-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const server=spawn(process.execPath,['servidor.cjs'],{cwd:__dirname,env:{...process.env,PORT:'0',DEMO_STORE:path.join(tmp,'base.json')}});
 t.after(async()=>{if(server.exitCode===null&&!server.signalCode){const end=new Promise(r=>server.once('exit',r));server.kill();await end}});
 const base=await new Promise((ok,no)=>{server.stdout.once('data',d=>ok(String(d).match(/https?:\/\/localhost:\d+/)[0]));server.once('exit',()=>no(Error('Base não iniciou')))});
 const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'msedge',headless:true});
 t.after(()=>browser.close());
 const pages=[];
 for(const width of [360,390,1024]){
  const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:800}});
  pages.push(await ctx.newPage());
 }
 const [a,b,cer]=pages;
 const errors=[];pages.forEach(p=>p.on('pageerror',e=>errors.push(e.message)));
 for(const page of pages)page.on('requestfailed',r=>console.warn(r.method(),new URL(r.url()).pathname,r.failure()?.errorText));
 await a.goto(base+'/#credenciais');
 assert.equal(await a.locator('#heading').count(),1,await a.title());
 assert.equal((await a.request.get(base+'/estado')).status(),200);
 await a.getByRole('button',{name:'Importar autoridades'}).click();
 const book=new Excel.Workbook(),sheet=book.addWorksheet('Autoridades');
 sheet.addRows([['Nome','Cargo'],['Ana de Oliveira','Secretária de Esporte']]);
 await a.locator('#sheet-file').setInputFiles({name:'cadastro.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
 await a.locator('#theme').selectOption('prata');
 await a.getByRole('button',{name:'Confirmar lote'}).click();
 const card=a.locator('article').filter({hasText:'Ana de Oliveira'});
 const pdf=await card.getByRole('link',{name:'PDF',exact:true}).getAttribute('href');
 const file=path.join(tmp,'convite.pdf'),prefix=path.join(tmp,'convite');
 fs.writeFileSync(file,await(await a.request.get(base+pdf)).body());
 execFileSync('pdftoppm',['-scale-to','960','-singlefile','-png',file,prefix],{stdio:'pipe'});
 const image=fs.readFileSync(prefix+'.png');
 const scanner=async(page,station)=>{
  await page.goto(base+'/#recepcao');
  await page.getByRole('button',{name:'Ler QR Code',exact:true}).click();
  await page.locator('[name=station]').fill(station);await page.locator('[name=operator]').fill(station+' operador');
  await page.getByRole('button',{name:'Salvar posto'}).click();await page.locator('#scanner[open]').waitFor();
 };
 await cer.goto(base+'/#cerimonial');await cer.locator('#alerts').waitFor();
 // Feed the actual rendered invitation to the camera pipeline as video frames.
 await a.evaluate((src)=>{
  navigator.mediaDevices.getUserMedia=async()=>{
   const image=new Image();image.src=src;await image.decode();
   const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
   const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
   const stream=canvas.captureStream(10);const timer=setInterval(()=>ctx.drawImage(image,0,0),100);
   stream.getVideoTracks()[0].addEventListener('ended',()=>clearInterval(timer));
   return stream;
  };
 },'data:image/png;base64,'+image.toString('base64'));
 await scanner(a,'Recepção 1');await a.locator('#read-status').filter({hasText:'Presença confirmada'}).waitFor();
 await cer.locator('#arrival[open]').waitFor();assert.match(await cer.locator('#arrival-names').innerText(),/Ana de Oliveira[\s\S]*Secretária/);
 await cer.locator('#dismiss').click();
 await scanner(b,'Recepção 2');await b.locator('#scan-file').setInputFiles(prefix+'.png');
 await b.locator('#read-status').filter({hasText:'Já credenciado'}).waitFor();
 await a.locator('[data-close=scanner]').click();await a.locator('[data-group=autoridades]').click();
 a.once('dialog',d=>d.accept());await a.locator('article').filter({hasText:'Ana de Oliveira'}).getByRole('button',{name:'Voltar para não presente'}).click();
 await a.getByRole('button',{name:/Ana de Oliveira.*Credenciar/}).waitFor();
 await b.locator('#scan-file').setInputFiles(prefix+'.png');await b.locator('#read-status').filter({hasText:'Presença confirmada'}).waitFor();
 await cer.locator('#arrival[open]').waitFor();
 const state=await(await a.request.get(base+'/estado')).json();
 assert.deepEqual(state.history.map(h=>h.type),['chegada','reverter','chegada']);
 assert.deepEqual(state.history.map(h=>h.source.station),['Recepção 1','Recepção 1','Recepção 2']);
 assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await cer.locator('#dismiss').click();await a.locator('[data-group=indicados]').click();
 await a.getByRole('button',{name:/Davi Sales.*Credenciar/}).click();
 await cer.waitForFunction(()=>typeof data!=='undefined'&&data.people.find(p=>p.name==='Davi Sales')?.time);
 assert.equal(await cer.locator('#arrival').evaluate(e=>e.open),false);
 assert.deepEqual(errors,[]);
});
