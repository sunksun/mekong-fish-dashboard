import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecordLocation, archiveFishingRecord, restoreFishingRecord } from './fishing-record-lifecycle.js';

const TS = { now: () => 'now' };
const actor = { uid: 'admin-test', role: 'admin' };
const original = () => ({userId:'f', date:'2026-09-01', location:{spotName:'old',address:{province:'เลย',district:'เชียงคาน'},coordinates:{latitude:17.5,longitude:101.5}}, fishList:[{name:'fish',weight:2,photo:'gs://shared/photo',verificationStatus:'verified',verifiedBy:{uid:'r'}}], totalWeight:2,verified:true});
function database(seed = { 'fishingRecords/r': original() }) {
  let store = structuredClone(seed);
  let fail = false;
  let beforeCommit;
  return {
    collection: name => ({ doc: id => ({path:`${name}/${id}`}) }),
    data: () => store,
    failNext: () => { fail=true; },
    changeBeforeCommit: fn => { beforeCommit=fn; },
    runTransaction: async function(fn) {
      // Stage writes; retry against concurrent state changes before committing.
      for(let attempt=0;attempt<3;attempt++) {
        const changes=[];
        await fn({ get: async ref => ({exists:ref.path in store,data:()=>structuredClone(store[ref.path])}), set:(ref,value)=>changes.push(['set',ref.path,value]), delete:ref=>changes.push(['delete',ref.path]) });
        if(beforeCommit) { const hook=beforeCommit;beforeCommit=null;hook(store);continue; }
        if(fail){fail=false;throw Error('commit failed');}
        const next=structuredClone(store);
        for(const [op,key,value] of changes){if(op==='set')next[key]=structuredClone(value);else delete next[key];}
        store=next;return;
      }
      throw Error('retry limit');
    }
  };
}
test('partial location edits preserve coordinates and nested address',()=>{
 const current=original().location;
 const result=mergeRecordLocation(current,{spotName:'new',address:{district:'ปากชม'}});
 assert.deepEqual(result.coordinates,current.coordinates);
 assert.deepEqual(result.address,{province:'เลย',district:'ปากชม'});
 assert.equal(result.spotName,'new');assert.equal(current.spotName,'old');
});
test('empty location patch preserves all fields; malformed or null patches rejected',()=>{
 assert.deepEqual(mergeRecordLocation(original().location,{}),original().location);
 for(const patch of [null,[],{coordinates:null},{address:[]},{coordinates:{latitude:null}}])assert.throws(()=>mergeRecordLocation({},patch),e=>e.statusCode===400);
});
test('archive and restore preserve full record including shared photo and review metadata',async()=>{
 const db=database();await archiveFishingRecord(db,TS,'r',actor);
 assert.equal(db.data()['fishingRecords/r'],undefined);
 assert.deepEqual(db.data()['fishingRecordsTrash/r'].record,original());
 assert.deepEqual(db.data()['fishingRecordsTrash/r'].deletedBy,actor);
 await restoreFishingRecord(db,TS,'r');
 assert.deepEqual(db.data()['fishingRecords/r'],{...original(),updatedAt:'now'});
 assert.equal(db.data()['fishingRecordsTrash/r'],undefined);
});
test('archive transaction failure leaves original intact and no partial archive',async()=>{
 const db=database();db.failNext();await assert.rejects(archiveFishingRecord(db,TS,'r',actor));
 assert.deepEqual(db.data(),{'fishingRecords/r':original()});
});
test('restore transaction failure preserves archive and does not create active record',async()=>{
 const db=database();await archiveFishingRecord(db,TS,'r',actor);const before=structuredClone(db.data());db.failNext();
 await assert.rejects(restoreFishingRecord(db,TS,'r'));assert.deepEqual(db.data(),before);
});
test('repeated archive and restore are idempotent',async()=>{
 const db=database();await archiveFishingRecord(db,TS,'r',actor);await archiveFishingRecord(db,TS,'r',actor);
 await restoreFishingRecord(db,TS,'r');await restoreFishingRecord(db,TS,'r');assert.equal(db.data()['fishingRecords/r'].totalWeight,2);
});
test('missing source and archive return 404',async()=>{
 const db=database({});await assert.rejects(archiveFishingRecord(db,TS,'r',actor),e=>e.statusCode===404);
 await assert.rejects(restoreFishingRecord(db,TS,'r'),e=>e.statusCode===404);
});
test('archive and restore refuse ID conflicts without overwriting',async()=>{
 const db=database({'fishingRecords/r':original(),'fishingRecordsTrash/r':{record:{notes:'backup'}}});const before=structuredClone(db.data());
 await assert.rejects(archiveFishingRecord(db,TS,'r',actor),e=>e.statusCode===409);
 await assert.rejects(restoreFishingRecord(db,TS,'r'),e=>e.statusCode===409);assert.deepEqual(db.data(),before);
});
test('paid or payment-linked records cannot be archived',async()=>{
 for(const payment of [{isPaid:true},{paymentId:'p'}]){
  const db=database({'fishingRecords/r':{...original(),...payment}});
  await assert.rejects(archiveFishingRecord(db,TS,'r',actor),e=>e.statusCode===409);assert.ok(db.data()['fishingRecords/r']);
 }
});
test('concurrent payment detected on transaction retry',async()=>{
 const db=database();db.changeBeforeCommit(store=>{store['fishingRecords/r'].paymentId='payment';});
 await assert.rejects(archiveFishingRecord(db,TS,'r',actor),e=>e.statusCode===409);
 assert.equal(db.data()['fishingRecordsTrash/r'],undefined);
});
test('concurrent edit is preserved in archived snapshot after retry',async()=>{
 const db=database();db.changeBeforeCommit(store=>{store['fishingRecords/r'].notes='latest';});
 await archiveFishingRecord(db,TS,'r',actor);assert.equal(db.data()['fishingRecordsTrash/r'].record.notes,'latest');
});
