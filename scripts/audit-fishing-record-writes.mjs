// Run: node --experimental-vm-modules scripts/audit-fishing-record-writes.mjs
// Executes the actual route with an in-memory database and storage. No network.
import vm from 'node:vm';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { computeFishListTotals } from '../src/lib/fish-value.js';
import { archiveFishingRecord, mergeRecordLocation } from '../src/lib/fishing-record-lifecycle.js';
import { mergeExistingVerificationMetadataStrict } from '../src/lib/fish-verification.js';
const source = await fs.readFile(new URL('../src/app/api/fishing-records/[id]/route.js', import.meta.url), 'utf8');
const fixture = () => ({ verified:false, notes:'original', location:{coordinates:{latitude:17,longitude:101},address:{province:'เลย'},spotName:'test'}, fishList:[{name:'test fish',weight:2,price:100,count:1,photo:'gs://test-only/fish.jpg'}],totalWeight:2,totalValue:200 });
let data, trash, role, failImage, failDocument, deletedImages;
class Response {
  constructor(body, options={}) { this.body=body; this.status=options.status || 200; }
  static json(body,options) { return new Response(body,options); }
}
const snapshot=kind=>({exists:!!(kind==='fishingRecords'?data:trash),data:()=>structuredClone(kind==='fishingRecords'?data:trash)});
const adminDb={collection:kind=>({doc:()=>({kind})}),runTransaction:async(fn)=>{
 const changes=[];
 await fn({get:async ref=>snapshot(ref.kind),update:(ref,update)=>changes.push(()=>{data={...data,...update};}),set:(ref,value)=>changes.push(()=>{if(ref.kind==='fishingRecords')data=value;else trash=value;}),delete:ref=>changes.push(()=>{if(ref.kind==='fishingRecords')data=null;else trash=null;})});
 if(failDocument)throw Error('simulated commit failure');
 changes.forEach(commit=>commit());
}};
const auth=async()=>role==='admin'||role==='researcher'?{role,uid:'tester'}:Response.json({error:'denied'},{status:403});
const dependencies={
 'next/server':{NextResponse:Response},
 '@/lib/firebase':{db:{},storage:{}},
 '@/lib/firebase-admin':{adminDb,admin:{firestore:{Timestamp:{now:()=> 'TEST_NOW',fromDate:d=>d.toISOString()}}}},
 '@/lib/api-auth':{requireAuth:auth,requireAdminOrResearcher:auth},
 'firebase/firestore':{doc:()=>({}),getDoc:async()=>({exists:()=>!!data,data:()=>data})},
 'firebase/storage':{ref:(_,path)=>path,deleteObject:async path=>{if(failImage)throw Error('simulated storage failure');deletedImages.push(path);}},
 '@/lib/fishing-record-lifecycle':{archiveFishingRecord,mergeRecordLocation},
 '@/lib/logger':{logger:{debug:()=>{}}},
 '@/lib/rate-limit':{rateLimit:()=>({limited:false}),tooManyRequests:()=>Response.json({},{status:429}),RATE_LIMITS:{AUTHENTICATED:{}}},
 '@/lib/fish-value':{computeFishListTotals},
 '@/lib/fish-verification':{mergeExistingVerificationMetadataStrict}
};
const context=vm.createContext({console:{error:()=>{},warn:()=>{}},URL,Date,decodeURIComponent});
const route=new vm.SourceTextModule(source,{context});
await route.link(async specifier=>{
 const exports=dependencies[specifier];
 if(!exports)throw Error(`Unexpected import: ${specifier}`);
 return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v]of Object.entries(exports))this.setExport(k,v);},{context});
});
await route.evaluate();
const reset=()=>{data=fixture();trash=null;role='admin';failImage=false;failDocument=false;deletedImages=[];};
const call=async(method,body={})=>route.namespace[method]({json:async()=>body},{params:Promise.resolve({id:'test-only'})});
const results=[];
async function check(name,fn){reset();try{await fn();results.push({name,result:'PASS'});}catch(e){results.push({name,result:'FAIL',error:e.message});}}
await check('PATCH saves notes and recomputes totals',async()=>{const r=await call('PATCH',{notes:'edited',fishList:[{...data.fishList[0],weight:3}],totalWeight:999});assert.equal(r.status,200);assert.equal(data.notes,'edited');assert.equal(data.totalWeight,3);assert.equal(data.totalValue,300);});
await check('PUT verifies and unverifies record',async()=>{assert.equal((await call('PUT',{verified:true})).status,200);assert.equal(data.verified,true);await call('PUT',{verified:false});assert.equal(data.verified,false);});
await check('denied auth response blocks PATCH, PUT and DELETE',async()=>{role='government';for(const method of ['PATCH','PUT','DELETE'])assert.equal((await call(method,{verified:true})).status,403);assert.equal(data.verified,false);});
await check('DELETE archives document and retains image',async()=>{const r=await call('DELETE');assert.equal(r.status,200);assert.equal(data,null);assert.equal(trash.record.fishList[0].photo,fixture().fishList[0].photo);assert.equal(deletedImages.length,0);assert.equal(r.body.recoverable,true);});
await check('missing record returns 404',async()=>{data=null;for(const method of ['PATCH','PUT','DELETE'])assert.equal((await call(method)).status,404);});
await check('form location replacement preserves coordinates',async()=>{await call('PATCH',{location:{province:'เลย',spotName:'test',waterSource:'river'}});assert.deepEqual(data.location.coordinates,fixture().location.coordinates);assert.deepEqual(data.location.address,fixture().location.address);});
await check('archive does not call Storage even when Storage unavailable',async()=>{failImage=true;const r=await call('DELETE');assert.equal(r.status,200);assert.equal(data,null);assert.ok(trash.record);assert.equal(deletedImages.length,0);});
await check('database commit failure leaves source and photos intact',async()=>{failDocument=true;const r=await call('DELETE');assert.equal(r.status,500);assert.deepEqual(data,fixture());assert.equal(trash,null);assert.equal(deletedImages.length,0);});
console.log(JSON.stringify({scope:'actual route handlers; simulated database, storage and auth responses; no production writes',results},null,2));
if(results.some(r=>r.result==='FAIL'))process.exitCode=1;
