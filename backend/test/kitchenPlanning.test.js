const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const menu={Breakfast:Array.from({length:7},(_,i)=>i===0?['Rice bowl']:[]),
  Lunch:Array.from({length:7},()=>[]),Dinner:Array.from({length:7},()=>[])};
const document={menus:{Week:menu},menuDates:{Week:'2027-01-04'},
  recipes:{'Rice bowl':{yield:10,approved:true,lines:[{item:1,qty:2}]}}};
const item={id:1,name:'Rice',unit:'kg',quantity:1,unit_price:100};
const db={query:async(sql)=>{
  if(sql.includes('FROM kitchen_planning_workspace'))return [[{document:JSON.stringify(document),version:1}]];
  if(sql.replaceAll('`','').includes('FROM kitchen_items'))return [[item]];
  if(sql.includes('FROM needs'))return [[{id:9}]];
  throw Error('Unexpected SQL: '+sql);
}};
const dbPath=require.resolve('../src/db');
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:db};
const authPath=require.resolve('../src/middleware/auth');
require.cache[authPath]={id:authPath,filename:authPath,loaded:true,exports:{
  requireAuth:(req,_res,next)=>{req.user={id:1,role:'admin'};next();},
  requireStaff:(_req,_res,next)=>next()
}};
const app=express();app.use(express.json());app.use('/planning',require('../src/routes/kitchenPlanning'));
const server=app.listen(0,'127.0.0.1');
after(()=>server.close());
async function calculate(changes={}){
  const body={menu:'Week',starts_on:'2027-01-04',ends_on:'2027-01-10',
    guests:Array(7).fill(20),covers:null,rates:{'Breakfast:0:0':100},overrides:{},extras:[],workspace_version:1,...changes};
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/planning/calculate',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
}
test('scales recipes, subtracts stock and includes reviewed requests',async()=>{
  const r=await calculate({requests:[{request_id:9,source_table:'kitchen_items',id:1,qty:2}]});
  assert.equal(r.status,200);assert.equal(r.body.lines[0].need,4);
  assert.equal(r.body.lines[0].buy,5);assert.equal(r.body.total,500);
  assert.equal(r.body.incomplete,false);
});
test('applies final quantity and price overrides after requests',async()=>{
  const r=await calculate({requests:[{request_id:9,source_table:'kitchen_items',id:1,qty:2}],
    overrides:{'kitchen_items:1':{qty:7,price:120}}});
  assert.equal(r.body.lines[0].buy,7);assert.equal(r.body.total,840);
});
test('rejects duplicate requests and mismatched menu dates',async()=>{
  const request={request_id:9,source_table:'kitchen_items',id:1,qty:2};
  assert.equal((await calculate({requests:[request,request]})).status,400);
  assert.equal((await calculate({starts_on:'2027-01-11',ends_on:'2027-01-17'})).status,400);
});
test('requires review for default serving shares',async()=>{
  const r=await calculate({rates:{}});assert.equal(r.body.incomplete,true);
});
test('includes staff meals and preparation buffer',async()=>{
  const r=await calculate({staff_meals:5,buffer_percent:10});
  assert.equal(r.status,200);assert.ok(Math.abs(r.body.lines[0].need-5.5)<0.00001);
  assert.ok(Math.abs(r.body.lines[0].buy-4.5)<0.00001);
});

\n