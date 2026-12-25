const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
let commits=0,rollbacks=0,queries=[],failAliasInsert=false,registrationLine=null;
const conn={
  beginTransaction:async()=>{},commit:async()=>{commits++;},rollback:async()=>{rollbacks++;},release:()=>{},
  query:async(sql,args=[])=>{
    queries.push([sql,args]);
    if(sql.includes('SELECT l.*,r.supplier_id FROM inventory_receipt_lines'))return [[registrationLine]];
    if(sql.startsWith('SELECT id,name FROM `kitchen_items`'))return [[]];
    if(sql.startsWith('INSERT INTO kitchen_items'))return [{insertId:9}];
    if(sql.startsWith('INSERT INTO item_supplier_aliases')&&failAliasInsert)throw Error('simulated alias write failure');
    if(sql.includes('SELECT id FROM inventory_receipts'))return [[]];
    if(sql.includes('SELECT id,name,unit,base_unit,default_purchase_unit,conversion_factor,unit_price,item_type'))return [[{id:1,name:'Rice',unit:'kg',base_unit:'kg',default_purchase_unit:'kg',conversion_factor:1,unit_price:100,item_type:'stocked'}]];
    if(sql.includes('SELECT l.unit_price'))return [[{unit_price:100}]];
    if(sql.includes('INSERT INTO inventory_receipts'))return [{insertId:8}];
    return [{affectedRows:1,insertId:1}];
  }
};
const dbPath=require.resolve('../src/db');
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{getConnection:async()=>conn}};
const authPath=require.resolve('../src/middleware/auth');
require.cache[authPath]={id:authPath,filename:authPath,loaded:true,exports:{
  requireAuth:(req,_res,next)=>{req.user={id:1,role:'admin',email:'test@example.com'};next();},
  requireAdmin:(_req,_res,next)=>next(),
  requireStaff:(_req,_res,next)=>next()
}};
const app=express();app.use(express.json());app.use('/entry',require('../src/routes/dailyEntry'));
const server=app.listen(0,'127.0.0.1');after(()=>server.close());
async function post(body){
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/entry/purchases',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:r.status,body:await r.json()};
}
async function register(body){
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/entry/unlisted/7/register',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:r.status,body:await r.json()};
}
const purchase={supplier:'Test',reference:'A1',date:'2027-01-05',printedTotal:100,
  lines:[{source_table:'kitchen_items',id:1,packs:2,size:0.5,total:100}]};
test('checks printed totals before changing stock',async()=>{
  const r=await post({...purchase,printedTotal:300});assert.equal(r.status,400);assert.equal(commits,0);
});
test('unusual price requires confirmation and rolls back',async()=>{
  const r=await post({...purchase,lines:[{...purchase.lines[0],total:300}],printedTotal:300});
  assert.equal(r.status,409);assert.equal(r.body.spikes.length,1);assert.equal(commits,0);assert.equal(rollbacks,1);
});
test('posts reviewed purchase and movement in one transaction',async()=>{
  const r=await post(purchase);assert.equal(r.status,201);assert.equal(r.body.id,8);assert.equal(commits,1);
  assert.ok(queries.some(([sql,args])=>sql.includes('quantity=quantity+?')&&args[0]===1));
  assert.ok(queries.some(([sql])=>sql.includes('kitchen_transactions')));
});
test('new item and receipt posting roll back together if alias saving fails',async()=>{
  const beforeCommit=commits,beforeRollback=rollbacks;
  registrationLine={id:7,receipt_id:8,supplier_id:2,match_status:'UNLISTED',is_posted:0,raw_receipt_name:'Tomato sack',extracted_name:'Tomato sack',extracted_quantity:2,extracted_unit:'sack',line_total:100};
  failAliasInsert=true;
  const r=await register({department:'Kitchen',name:'Tomato',category:'Produce',base_unit:'kg',purchase_unit:'sack',conversion_factor:25});
  failAliasInsert=false;
  assert.equal(r.status,503);
  assert.equal(commits,beforeCommit);
  assert.equal(rollbacks,beforeRollback+1);
  assert.ok(queries.some(([sql])=>sql.startsWith('INSERT INTO kitchen_items')));
  assert.ok(!queries.some(([sql])=>sql.includes('quantity=? WHERE id=?')));
});
