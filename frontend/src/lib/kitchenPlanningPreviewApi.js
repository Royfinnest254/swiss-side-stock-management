// Development preview only. All data stays in this browser.
const key='swiss-side-weekly-shopping-demo-v3';
const meals=['Breakfast','Lunch','Dinner'];
const inventory=[
  {id:11,name:'Eggs',unit:'pcs',quantity:40,unit_price:15,department:'Kitchen',source_table:'kitchen_items'},
  {id:1,name:'Basmati rice',unit:'kg',quantity:8,unit_price:240,department:'Kitchen',source_table:'kitchen_items'},
  {id:12,name:'Beef',unit:'kg',quantity:3,unit_price:650,department:'Kitchen',source_table:'kitchen_items'},
  {id:13,name:'Onions',unit:'kg',quantity:2,unit_price:120,department:'Kitchen',source_table:'kitchen_items'},
  {id:8,name:'Laundry detergent',unit:'L',quantity:15,unit_price:110,department:'Laundry',source_table:'laundry_items',auto_reorder_enabled:1,reorder_level:8,reorder_target:18},
];
function initial(){
  return {version:1,document:{menus:{'Sample full board week':{
    Breakfast:Array.from({length:7},()=>['Boiled eggs']),
    Lunch:Array.from({length:7},()=>['Steamed rice']),
    Dinner:Array.from({length:7},()=>['Beef stew'])
  }},recipes:{
    'Boiled eggs':{yield:1,approved:true,lines:[{item:11,qty:1}]},
    'Steamed rice':{yield:10,approved:true,lines:[{item:1,qty:0.8}]},
    'Beef stew':{yield:10,approved:true,lines:[{item:12,qty:2},{item:13,qty:0.5}]}
  }},items:inventory,plans:[],sessions:[],receipts:[]};
}
function read(){try{return JSON.parse(localStorage.getItem(key))||initial();}catch{return initial();}}
function write(d){localStorage.setItem(key,JSON.stringify(d));}
export function readPreviewPlans(){return read().plans.filter(p=>p.shopping_list_id);}
const tables={'Kitchen':'kitchen_items','Spa':'spa_items','Shop':'shop_items','Gym':'gym_inventory','Laundry':'laundry_items','Supplies':'supplies_items','General Supplies':'general_supplies'};
export function syncSystemInventory(items){
  const d=read();
  d.items=items.filter(i=>tables[i.department]).map(i=>({id:i.id,name:i.name,unit:i.unit,quantity:Number(i.quantity),
    unit_price:Number(i.price||0)/Number(i.pack||1),department:i.department,source_table:tables[i.department],
    auto_reorder_enabled:i.minimum>0?1:0,reorder_level:Number(i.minimum||0),reorder_target:Number(i.target||0)}));
  write(d);
}
export function readSystemInventory(seed){
  if(!localStorage.getItem(key)){syncSystemInventory(seed);return seed;}
  const d=read();
  return seed.map(i=>{
    const saved=d.items.find(x=>x.id===i.id&&x.source_table===tables[i.department]);
    return saved?{...i,quantity:saved.quantity,last:'Updated in preview'}:i;
  });
}
function calculate(d,i){
  const menu=d.document.menus[i.menu];
  if(!menu)throw Error('Select a menu.');
  const map=new Map(),missing=new Set(),unreviewed=[];
  meals.forEach((m,mi)=>menu[m].forEach((dishes,day)=>dishes.forEach((dish,index)=>{
    const covers=Number(i.covers?.[day]?.[mi]??i.guests[day])+Number(i.staff_meals||0);if(!covers||!dish.trim())return;
    const rateKey=m+':'+day+':'+index;
    if(!Object.hasOwn(i.rates||{},rateKey))unreviewed.push({dish,day,meal:m});
    const portions=covers*(i.rates?.[rateKey]??100)/100;if(!portions)return;
    const r=d.document.recipes[dish];
    if(!r?.approved||!r.lines.length){missing.add(dish);return;}
    for(const line of r.lines){
      const item=d.items.find(x=>x.source_table==='kitchen_items'&&Number(x.id)===Number(line.item));
      if(!item){missing.add(dish);continue;}
      const qty=line.qty*portions/r.yield*(1+Number(i.buffer_percent||0)/100);
      const e=map.get(item.id)||{item,need:0,sources:[]};e.need+=qty;e.sources.push({day,meal:m,dish,qty});map.set(item.id,e);
    }
  })));
  const lines=[...map.values()].map(({item,need,sources})=>{
    const o=i.overrides?.[item.source_table+':'+item.id]||i.overrides?.[item.id]||{},suggested=Math.max(0,need-item.quantity),buy=o.qty??suggested,price=o.price??item.unit_price;
    return {...item,stock:item.quantity,incoming:0,need,suggested,buy:Number(buy),price:Number(price),cost:buy*price,sources};
  });
  for(const e of i.extras||[]){
    const item=d.items.find(x=>x.source_table===e.source_table&&Number(x.id)===Number(e.id));
    if(!item||lines.some(l=>l.source_table===e.source_table&&l.id===e.id))continue;
    const price=e.price??item.unit_price;lines.push({...item,stock:item.quantity,incoming:0,need:e.qty,suggested:e.qty,buy:e.qty,price,cost:e.qty*price,sources:[]});
  }
  for(const r of i.requests||[]){
    const item=d.items.find(x=>x.source_table===r.source_table&&Number(x.id)===Number(r.id));
    if(!item)continue;
    let line=lines.find(l=>l.source_table===r.source_table&&l.id===Number(r.id));
    if(!line){line={...item,stock:item.quantity,need:0,suggested:0,buy:0,price:item.unit_price,sources:[]};lines.push(line);}
    line.buy+=Number(r.qty);line.cost=line.buy*line.price;
  }
  for(const line of lines){
    const o=i.overrides?.[line.source_table+':'+line.id]||{};
    line.buy=Number(o.qty??line.buy);line.price=Number(o.price??line.price);line.cost=line.buy*line.price;
  }
  return {lines,missing:[...missing],unreviewed,menu_cost:lines.filter(l=>l.source_table==='kitchen_items').reduce((s,l)=>s+l.need*l.price,0),total:lines.reduce((s,l)=>s+l.cost,0),
    incomplete:!lines.length||missing.size>0||unreviewed.length>0||lines.some(l=>l.buy>0&&!l.price),
    workspace_version:d.version,fingerprint:'preview',calculated_at:new Date().toISOString()};
}
function pdf(lines){
  const safe=s=>String(s).replace(/[^\x20-\x7e]/g,' ').replace(/[\\()]/g,'\\$&');
  const content='BT /F1 11 Tf 40 790 Td '+lines.slice(0,48).map((l,i)=>(i?'0 -15 Td ':'')+'('+safe(l)+') Tj').join(' ')+' ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'];
  let out='%PDF-1.4\n';const offsets=[0];
  objects.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
  const x=out.length;out+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF';
  return new Blob([out],{type:'application/pdf'});
}
export const previewApi={
  async delete(path){
    const d=read(),match=path.match(/^\/kitchen-planning\/plans\/(\d+)$/);
    if(!match)throw Error('Preview action unavailable.');
    d.plans=d.plans.filter(p=>p.id!==Number(match[1]));write(d);return {success:true};
  },
  async get(path){
    const d=read();
    if(path==='/kitchen-planning/workspace')return {document:d.document,version:d.version};
    if(path==='/kitchen-planning/inventory')return {items:d.items};
    if(path==='/kitchen-planning/plans')return {plans:d.plans};
    if(path==='/kitchen-planning/counts')return {sessions:d.sessions};
    if(path==='/kitchen-planning/receipts')return {receipts:d.receipts};
    if(path==='/needs')return [];
    const spend=path.match(/^\/kitchen-planning\/plans\/(\d+)\/spend$/);
    if(spend){const p=d.plans.find(x=>x.id===Number(spend[1]));return {name:p.name,planned:p.snapshot.total,actual:0,variance:-p.snapshot.total,receipts:[],incomplete:true};}
    const p=path.match(/^\/kitchen-planning\/plans\/(\d+)\/pdf$/);
    if(p){const plan=d.plans.find(x=>x.id===Number(p[1]));return pdf([plan.name,...plan.snapshot.lines.map(l=>l.name+' '+l.buy+' '+l.unit),'Total KES '+plan.snapshot.total]);}
    if(path.includes('count-pdf'))return pdf(['Sample stock count',...d.items.map(i=>i.name+' '+i.unit+' Actual: ______')]);
    if(path.includes('menu-pdf')){const name=new URLSearchParams(path.split('?')[1]).get('name');return pdf([name,...meals.flatMap(m=>d.document.menus[name][m].map(day=>m+': '+day.join(', ')))]);}
    throw Error('Preview action unavailable.');
  },
  async put(path,body){
    const d=read();if(path==='/kitchen-planning/workspace'){d.document=body.document;d.version++;write(d);return {version:d.version};}
    const draft=path.match(/^\/kitchen-planning\/plans\/(\d+)\/draft$/);
    if(draft){const p=d.plans.find(x=>x.id===Number(draft[1]));if(!p||p.shopping_list_id)throw Error('This weekly folder cannot be changed.');
      const snapshot={lines:[],missing:[],total:0,incomplete:true,draft:true,workspace_version:body.inputs.workspace_version};
      Object.assign(p,{name:body.name,inputs:body.inputs,snapshot});write(d);return {id:p.id,name:p.name,inputs:p.inputs,snapshot};}
    throw Error('Preview action unavailable.');
  },
  async post(path,body){
    const d=read();
    if(path==='/kitchen-planning/calculate')return calculate(d,body);
    if(path==='/kitchen-planning/plans/draft'){
      const start=body.starts_on||new Date().toISOString().slice(0,10),date=new Date(start+'T12:00:00Z');
      date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));const monday=date.toISOString().slice(0,10);
      const inputs={menu:'',starts_on:monday,ends_on:new Date(Date.parse(monday+'T12:00:00Z')+6*86400000).toISOString().slice(0,10),guests:Array(7).fill(0),covers:null,overrides:{},extras:[],requests:[],departments:['Kitchen'],workspace_version:d.version};
      const id=Date.now(),snapshot={lines:[],missing:[],total:0,incomplete:true,draft:true,workspace_version:d.version};
      const p={id,name:body.name,inputs,snapshot,shopping_list_id:null};d.plans=[p,...d.plans];write(d);return p;
    }
    if(path==='/kitchen-planning/plans'){
      const snapshot=calculate(d,body.inputs),id=body.id||Date.now();
      const p={id,name:body.name,inputs:body.inputs,snapshot,shopping_list_id:body.ready?id:null};
      d.plans=[p,...d.plans.filter(x=>x.id!==id)];write(d);return {id,shopping_list_id:p.shopping_list_id,snapshot};
    }
    if(path==='/kitchen-planning/counts'){
      for(const l of body.lines){const i=d.items.find(x=>x.source_table===l.source_table&&x.id===l.id);if(i)i.quantity=l.actual;}
      d.sessions.unshift({id:Date.now(),counted_on:body.date,reference_label:body.label,lines:body.lines});write(d);return {};
    }
    if(path.endsWith('/receipts'))return {success:true};
    throw Error('Preview action unavailable.');
  }
};
