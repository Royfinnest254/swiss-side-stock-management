import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { csv } from './csv';

const xml = v => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'');
const col = n => { let s=''; for(n++;n;n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s; return s; };
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const cell=(v,ref,style)=> typeof v==='number' && Number.isFinite(v)
  ? '<c r="'+ref+'" s="'+style+'"><v>'+v+'</v></c>'
  : '<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
const row=(values,n,styles,height)=>'<row r="'+n+'" ht="'+height+'" customHeight="1">'+values.map((v,i)=>cell(v,col(i)+n,Array.isArray(styles)?styles[i]:styles)).join('')+'</row>';
const styles=decl+'<styleSheet xmlns="'+ns+'">'+
  '<fonts count="4"><font><sz val="11"/><name val="Calibri"/><color rgb="FF233547"/></font>'+
  '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>'+
  '<font><b/><sz val="18"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>'+
  '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF176B64"/></font></fonts>'+
  '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
  '<fill><patternFill patternType="solid"><fgColor rgb="FF234653"/><bgColor indexed="64"/></patternFill></fill>'+
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE3F3EF"/><bgColor indexed="64"/></patternFill></fill>'+
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F7"/><bgColor indexed="64"/></patternFill></fill></fills>'+
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="7">'+
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'+
  '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>'+
  '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/>'+
  '<xf numFmtId="49" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>'+
  '<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0"/>'+
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0"/>'+
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// The importer removes the branded banner before validating the header row.
export function makeTemplate({title,headers,rows=[],editable=[],widths=[],lists={},instructions=[]}) {
  const edit=new Set(editable);
  const data=[headers.map(h=>h.replace(/_/g,' ')),...rows];
  const last=Math.max(data.length+2,4);
  const cols=headers.map((_,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(widths[i]||22)+'" customWidth="1"/>').join('');
  const body=row(['SWISS SIDE | '+title],1,5,40)+row(['Green cells are editable. See Read me for instructions.'],2,6,25)+
    data.map((r,i)=>row(r,i+3,i===0?1:headers.map((_,j)=>edit.has(j)?2:3),i===0?32:23)).join('');
  const validations=Object.entries(lists).map(([idx,values])=>{
    const c=col(Number(idx));
    return '<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="'+c+'4:'+c+'50003"><formula1>'+xml('"'+values.join(',')+'"')+'</formula1></dataValidation>';
  });
  const entry=decl+'<worksheet xmlns="'+ns+'"><sheetPr><tabColor rgb="FF176B64"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
    '<sheetFormatPr defaultRowHeight="18"/><cols>'+cols+'</cols><sheetData>'+body+'</sheetData>'+
    '<autoFilter ref="A3:'+col(headers.length-1)+last+'"/>'+
    '<mergeCells count="2"><mergeCell ref="A1:'+col(headers.length-1)+'1"/><mergeCell ref="A2:'+col(headers.length-1)+'2"/></mergeCells>'+
    (validations.length?'<dataValidations count="'+validations.length+'">'+validations.join('')+'</dataValidations>':'')+'</worksheet>';
  const guideRows=[row([title],1,5,38),row(['SWISS SIDE  /  TEMPLATE GUIDE'],2,6,24),row([''],3,0,12),
    row(['01  Open the Entry sheet'],4,6,24),row(['Keep the header row and column order unchanged.'],5,0,24),
    ...instructions.map((s,i)=>row([s],i+6,0,24)),
    row(['Green cells are for entry. Grey cells contain reference data.'],instructions.length+6,3,24),
    row(['Save as .xlsx, then upload it in the same screen. Review before saving.'],instructions.length+7,0,24)];
  const guide=decl+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"/></sheetViews><cols><col min="1" max="1" width="95" customWidth="1"/></cols><sheetData>'+guideRows.join('')+'</sheetData></worksheet>';
  const files={
    '[Content_Types].xml':decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      [['/xl/workbook.xml','sheet.main'],['/xl/worksheets/sheet1.xml','worksheet'],['/xl/worksheets/sheet2.xml','worksheet'],['/xl/styles.xml','styles']].map(([p,t])=>'<Override PartName="'+p+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+t+'+xml"/>').join('')+'</Types>',
    '_rels/.rels':decl+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':decl+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Entry" sheetId="1" r:id="rId1"/><sheet name="Read me" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':decl+'<Relationships xmlns="'+pkg+'">'+
      [['rId1','worksheet','worksheets/sheet1.xml'],['rId2','worksheet','worksheets/sheet2.xml'],['rId3','styles','styles.xml']].map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>',
    'xl/styles.xml':styles,'xl/worksheets/sheet1.xml':entry,'xl/worksheets/sheet2.xml':guide
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])));
}

export function downloadTemplate(name,options) {
  const bytes=makeTemplate(options);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download=name+'.xlsx';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function parseXml(s) {
  const doc=new DOMParser().parseFromString(s,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw Error('Invalid Excel workbook.');
  return doc;
}
const nodes=(el,name)=>Array.from(el.getElementsByTagNameNS('*',name));
const textOf=(el,name)=>nodes(el,name).map(n=>n.textContent).join('');
export async function readTemplate(file) {
  if(/\.csv$/i.test(file.name)) return csv(await file.text());
  if(!/\.xlsx$/i.test(file.name)) throw Error('Choose an .xlsx or .csv file.');
  if(file.size>15*1024*1024) throw Error('Workbook exceeds the 15 MB limit.');
  let total=0,count=0;
  const archive=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
    total+=f.originalSize;count++;
    if(total>60*1024*1024||count>3000) throw Error('Workbook is too large.');
    return /^(xl\/.*\.xml|xl\/_rels\/workbook\.xml\.rels)$/.test(f.name);
  }});
  const get=name=>{if(!archive[name])throw Error('Missing workbook sheet.');return parseXml(strFromU8(archive[name]));};
  const book=get('xl/workbook.xml'), sheets=nodes(book,'sheet');
  const sheet=sheets.find(s=>s.getAttribute('name')==='Entry')||sheets[0];
  if(!sheet)throw Error('No worksheet found.');
  const id=sheet.getAttributeNS(rel,'id')||sheet.getAttribute('r:id');
  const link=nodes(get('xl/_rels/workbook.xml.rels'),'Relationship').find(n=>n.getAttribute('Id')===id);
  if(!link||link.getAttribute('TargetMode')==='External')throw Error('Invalid worksheet link.');
  const target=link.getAttribute('Target')||'';
  const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
  const shared=archive['xl/sharedStrings.xml']?nodes(get('xl/sharedStrings.xml'),'si').map(n=>textOf(n,'t')):[];
  const result=[];
  for(const r of nodes(get(path),'row')) {
    if(result.length>50000)throw Error('Too many rows.');
    const values=[];
    for(const c of nodes(r,'c')) {
      const ref=c.getAttribute('r')||'', letters=ref.match(/^[A-Z]+/i)?.[0];
      if(!letters)continue;
      const index=[...letters.toUpperCase()].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1;
      if(index>100)throw Error('Too many columns.');
      if(nodes(c,'f').length)throw Error('Replace formulas with values before uploading.');
      const type=c.getAttribute('t'), v=textOf(c,'v');
      let value=type==='s'?(shared[Number(v)]??''):type==='inlineStr'?textOf(c,'t'):v;
      // Excel can convert ISO dates to serial numbers when users edit them.
      const dateHeader=result[0]?.[0]?.startsWith('SWISS SIDE | ')?result[2]?.[0]:result[0]?.[0];
      if(index===0&&dateHeader?.toLowerCase()==='date'&&type!=='s'&&type!=='inlineStr'&&/^\d+(\.\d+)?$/.test(value)) {
        value=new Date(Date.UTC(1899,11,30)+Math.floor(Number(value))*86400000).toISOString().slice(0,10);
      }
      values[index]=value;
    }
    const filled=Array.from({length:values.length},(_,i)=>values[i]??'');
    if(filled.some(Boolean))result.push(filled);
  }
  if(result[0]?.[0]?.startsWith('SWISS SIDE | ')) result.splice(0,2);
  if(result.length) {
    result[0]=result[0].map(v=>v.trim().replace(/ /g,'_'));
    for(const r of result.slice(1)) while(r.length<result[0].length)r.push('');
  }
  return result;
}
