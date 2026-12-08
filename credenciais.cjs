const fs = require('node:fs');
const path = require('node:path');
const QR = require('qrcode');
const Excel = require('exceljs');
const JSZip = require('jszip');
const {PDFDocument, StandardFonts, rgb} = require('pdf-lib');

const qrOptions = {width:480,margin:4,errorCorrectionLevel:'M'};
const asset = name => fs.readFileSync(path.join(__dirname,'assets',name));
const labelId = p => String(p.id+1).padStart(3,'0');
const qrPng = p => QR.toBuffer(p.token,qrOptions);

function linesFor(text,font,width,size){
 const lines=[''];
 for(const word of text.split(/\s+/)){
  const last=lines.length-1;
  const candidate=[lines[last],word].filter(Boolean).join(' ');
  if(lines[last] && font.widthOfTextAtSize(candidate,size)>width)lines.push(word);
  else lines[last]=candidate;
 }
 return lines;
}
function centered(page,text,font,centerY,maxSize,width,maxLines){
 // Standard PDF fonts cover Portuguese. Replace unsupported glyphs individually.
 const safe=Array.from(text,c=>{try{font.encodeText(c);return c}catch{return '?'}}).join('');
 let size=maxSize,lines;
 while(size>=3){
  lines=linesFor(safe,font,width,size);
  if(lines.length<=maxLines && lines.every(l=>font.widthOfTextAtSize(l,size)<=width))break;
  size-=0.5;
 }
 lines.forEach((line,i)=>page.drawText(line,{font,size,x:(327-font.widthOfTextAtSize(line,size))/2,y:580-centerY+(lines.length-1)*size*.54-i*size*1.08-size*.34}));
}
async function pdfFor(people){
 const pdf=await PDFDocument.create();
 const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const regular=await pdf.embedFont(StandardFonts.Helvetica);
 const backgrounds={};
 for(const p of people){
  const theme=p.theme==='prata'?'prata':'dourado';
  backgrounds[theme] ||= await pdf.embedJpg(asset(theme+'.jpg'));
  const page=pdf.addPage([327,580]);
  page.drawImage(backgrounds[theme],{x:0,y:0,width:327,height:580});
  centered(page,p.role||p.category,regular,282,12,282,2);
  centered(page,p.name,bold,315,21,286,2);
  centered(page,'ID '+labelId(p),bold,553,9,57,1);
  const matrix=QR.create(p.token,{errorCorrectionLevel:'M'}).modules;
  const size=88,step=size/(matrix.size+8),left=(327-size)/2,bottom=580-519;
  page.drawRectangle({x:left,y:bottom,width:size,height:size,color:rgb(1,1,1)});
  for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++)if(matrix.get(y,x))
   page.drawRectangle({x:left+(4+x)*step,y:bottom+(matrix.size+3-y)*step,width:step+.025,height:step+.025,color:rgb(0,0,0)});
 }
 return Buffer.from(await pdf.save());
}
async function spreadsheet(people,origin){
 const workbook=new Excel.Workbook();
 const sheet=workbook.addWorksheet('Credenciais');
 sheet.columns=[{header:'Nome',width:34},{header:'Cargo ou categoria',width:40},{header:'ID',width:12},{header:'QR Code',width:25},{header:'Convite na rede local',width:27}];
 sheet.getRow(1).font={bold:true};
 for(const p of people){
  const row=sheet.addRow([p.name,p.role||p.category,labelId(p)]);
  row.height=108;
  if(origin)row.getCell(5).value={text:'Abrir convite',hyperlink:origin+'/arquivo/pdf/'+p.id+'?ver'};
  const imageId=workbook.addImage({buffer:await qrPng(p),extension:'png'});
  sheet.addImage(imageId,{tl:{col:3,row:row.number-1},ext:{width:140,height:140},editAs:'oneCell'});
 }
 return Buffer.from(await workbook.xlsx.writeBuffer());
}
async function zipFor(people){
 const zip=new JSZip();
 for(const p of people){
  const name=p.name.replace(/[^\p{L}\p{N} -]/gu,'').slice(0,70);
  zip.file(labelId(p)+' - '+name+'.pdf',await pdfFor([p]));
 }
 return zip.generateAsync({type:'nodebuffer'});
}
module.exports={pdfFor,spreadsheet,zipFor,qrPng};
