// Local emulator only. Never load production env/credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import admin from 'firebase-admin';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';
import { archiveFishingRecord, restoreFishingRecord, mergeRecordLocation } from '../src/lib/fishing-record-lifecycle.js';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8197';
const projectId = 'demo-fishing-lifecycle';
const app = admin.initializeApp({ projectId }, 'lifecycle-emulator');
const db = app.firestore();
const TS = admin.firestore.Timestamp;
const id = `qa-${Date.now()}`;
const ref = db.collection('fishingRecords').doc(id);
const trash = db.collection('fishingRecordsTrash').doc(id);
const actor = { uid:'test-admin', role:'admin' };
const record = {userId:'test-fisher',date:TS.now(),verified:true,location:{spotName:'test',coordinates:{latitude:17,longitude:101},address:{province:'เลย',district:'เชียงคาน'}},fishList:[{name:'test',weight:1,photo:'gs://demo-test/shared-photo',verificationStatus:'verified'}],totalWeight:1};
const checks=[];
let env;
try {
 await ref.set(record);
 // Firestore read-modify-write of a partial location, preserving nested data.
 await db.runTransaction(async tx=>{const s=await tx.get(ref);tx.update(ref,{location:mergeRecordLocation(s.data().location,{spotName:'edited'})});});
 assert.deepEqual((await ref.get()).data().location.coordinates,record.location.coordinates);checks.push('location merge preserves real Firestore map');
 await Promise.all([archiveFishingRecord(db,TS,id,actor),archiveFishingRecord(db,TS,id,actor)]);
 assert.equal((await ref.get()).exists,false);assert.equal((await trash.get()).exists,true);assert.equal((await db.collection('fishingRecords').where('userId','==','test-fisher').get()).size,0);checks.push('concurrent archive idempotent; active queries exclude archived record');
 const backup=(await trash.get()).data().record;
 assert.deepEqual(backup.fishList,record.fishList);checks.push('photo references and verification retained');
 await Promise.all([restoreFishingRecord(db,TS,id),restoreFishingRecord(db,TS,id)]);
 assert.equal((await trash.get()).exists,false);assert.equal((await ref.get()).data().location.spotName,'edited');checks.push('concurrent restore idempotent; original ID and data restored');
 await ref.update({paymentId:'test-payment'});
 await assert.rejects(archiveFishingRecord(db,TS,id,actor),e=>e.statusCode===409);checks.push('linked payment prevents archive');
 await ref.update({paymentId:admin.firestore.FieldValue.delete()});
 await archiveFishingRecord(db,TS,id,actor);
 await ref.set({sentinel:'newer record'});
 await assert.rejects(restoreFishingRecord(db,TS,id),e=>e.statusCode===409);assert.equal((await ref.get()).data().sentinel,'newer record');checks.push('restore conflict never overwrites active data');
 env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8197,rules:await fs.readFile('firestore.rules','utf8')}});
 await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'fishingRecordsTrash',id)));checks.push('existing rules deny public access to trash');
 console.log(JSON.stringify({projectId,host:process.env.FIRESTORE_EMULATOR_HOST,checks,passed:checks.length},null,2));
} finally {
 await ref.delete();await trash.delete();if(env)await env.cleanup();await app.delete();
}
