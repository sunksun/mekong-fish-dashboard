import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { computeCatchReference, computeEnvironmentReference, evaluationSeason, validateReferenceSnapshot } from './evaluation-reference.js';
import { QUESTION_SET, EVALUATION_REFERENCE } from './evaluationQuestions.js';
const bytes=fs.readFileSync(new URL('../../docs/evaluation/snapshots/gold-2026-11-26.json',import.meta.url));
const snapshot=JSON.parse(bytes);
test('all 60 references share frozen server snapshot and have operational scoring',()=>{
 assert.equal(validateReferenceSnapshot(snapshot),true);
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),EVALUATION_REFERENCE.snapshotSha256);
 assert.equal(new Set(QUESTION_SET.map(q=>q.id)).size,60);
 assert.deepEqual(QUESTION_SET.reduce((m,q)=>(m[q.category]=(m[q.category]||0)+1,m),{}),{A:20,B:15,C:15,D:10});
 for(const q of QUESTION_SET){
  assert.equal(q.goldCutoff,'2026-11-26');assert.ok(q.goldAnswer.length>10);assert.ok(q.goldSources.length);assert.ok(q.scoringCriteria.requiredFacts.length);
  assert.doesNotMatch(q.goldAnswer,/mockup|\[REGEN|\[ตรวจสอบ|fishs\.sql|fish271\.csv/i);
 }
});
test('catch statistics use same fish-only set for weight and denominator',()=>{
 const x=computeCatchReference(snapshot);
 assert.equal(x.recordCount,1877);assert.equal(x.individuals,20612);assert.equal(x.fishWeight,6983.92);assert.equal(x.totalCatchWeight,7221.37);
 assert.ok(Math.abs(x.meanWeight-6983.92/20612)<1e-10);
 assert.equal(Object.values(x.byMonth).reduce((a,b)=>a+b,0),x.recordCount);
 assert.equal(x.seasons['ฝน'].records+x.seasons['แล้ง'].records,x.recordCount);
 assert.equal(Object.values(x.counts).reduce((a,b)=>a+b,0),x.individuals);
});
test('specimen scope, Bangkok day boundary, shrimp weight and duplicate occurrence',()=>{
 const records=[
  {id:'before',day:'2025-12-31',fishList:[]},
  {id:'historical',day:'2026-01-01',studyDataset:'historical',fishList:[]},
  {id:'in',day:'2026-10-24',gear:'มอง',spot:'ดอนไข่',fishList:[{name:'ตะกาก',count:2,rawCount:2,weight:4},{name:'ตะกาก',count:1,rawCount:1,weight:2},{name:'กุ้งฝอย',count:100,rawCount:100,weight:5}]},
  {id:'after',day:'2026-10-25',fishList:[]},
 ];
 const x=computeCatchReference({...snapshot,cutoff:'2026-10-24',collections:{...snapshot.collections,fishingRecords:{documents:records}}});
 assert.equal(x.recordCount,1);assert.equal(x.individuals,3);assert.equal(x.fishWeight,6);assert.equal(x.totalCatchWeight,11);assert.equal(x.occurrences['ตะกาก'],1);
});
test('one seasonal convention across B15/C11/C13',()=>{
 assert.equal(evaluationSeason('2026-05-31'),'แล้ง');assert.equal(evaluationSeason('2026-06-01'),'ฝน');assert.equal(evaluationSeason('2026-11-01'),'แล้ง');
});
test('do not invent biology or local-name equivalence when fields are absent',()=>{
 for(const q of QUESTION_SET.filter(q=>['A15','A16','A18','A19','D03','D06'].includes(q.id)))assert.equal(q.answerability,'evidence-limited');
 const d05=QUESTION_SET.find(q=>q.id==='D05');assert.match(d05.question,/ปลาแค้/);assert.match(d05.goldAnswer,/^ไม่ใช่ ไม่ได้เป็นชนิดเดียวกัน/);assert.equal(d05.answerability,'supported');
 assert.match(QUESTION_SET.find(q=>q.id==='A03').goldAnswer,/ซวย/);
 assert.doesNotMatch(QUESTION_SET.find(q=>q.id==='D04').goldAnswer,/longline|สายยาวที่วางดักพื้น/);
 assert.match(QUESTION_SET.find(q=>q.id==='C02').goldAnswer,/14\.5/);
});
test('environment reference excludes wrong stations and reports missingness/duplicate days',()=>{
 const env=JSON.parse(fs.readFileSync(new URL('../../docs/evaluation/environment-derived-2026-11-26.json',import.meta.url)));
 assert.equal(env.readTime,EVALUATION_REFERENCE.readTime);assert.equal(env.scope.levelsDocs,1062);assert.equal(env.scope.levelsDays,1045);assert.equal(env.scope.qualityMekongDocs,36);
 assert.equal(env.qualityRecords.length,36);
 assert.match(QUESTION_SET.find(q=>q.id==='C09').goldAnswer,/35/);
 assert.match(QUESTION_SET.find(q=>q.id==='C12').goldAnswer,/18 วัน/);
});

test('recompute environmental numbers from actual document values, not curated output',()=>{
 const x=computeEnvironmentReference(snapshot);
 assert.equal(x.levelDocuments,1062);assert.equal(x.dayCount,1045);assert.equal(x.qualityDocuments,36);
 assert.equal(x.quality.pH.n,35);assert.equal(x.quality.arsenic.n,34);
 assert.equal(x.quality.pH.min,7.33);assert.equal(x.quality.pH.max,8.46);
 assert.equal(x.quality.dissolvedOxygen.min,6.7);assert.equal(x.quality.dissolvedOxygen.max,9.15);
 assert.equal(x.rainy.mean.toFixed(2),'9.08');assert.equal(x.dry.mean.toFixed(2),'4.96');
 assert.equal(x.warning14.length,18);assert.equal(x.warning14_5.length,8);assert.equal(x.critical.length,2);
 assert.equal(x.quality.pH.rainMean.toFixed(2),'7.76');assert.equal(x.quality.dissolvedOxygen.mean.toFixed(2),'7.91');
 assert.equal(x.maxDocuments[0].day,'2024-09-14');assert.equal(x.minDocuments[0].day,'2024-05-07');
});
