// Actual PDF route and renderer; simulated query/auth, no network.
// node --experimental-vm-modules scripts/audit-fishing-record-pdf.mjs
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import PDFDocument from 'pdfkit';
const records=Array.from({length:130},(_,i)=>({fisherName:'ชาวประมงทดสอบ',catchDate:'2026-09-01T12:00:00+07:00',location:{province:'เลย',waterSource:'ริมฝั่งโขง'},totalWeight:2,totalValue:200,recordedBy:{name:'ผู้ทดสอบ'},verified:true}));
let queryParams;
class Response{constructor(body,options={}){this.body=body;this.status=options.status||200;this.headers=options.headers;}static json(body,options){return new Response(body,options);}}
const deps={
 'next/server':{NextResponse:Response},'fs':{default:fs},'path':{default:path},'pdfkit':{default:PDFDocument},
 '@/lib/api-auth':{requireRole:async()=>({role:'admin'}),ROLES:{ADMIN:'admin',RESEARCHER:'researcher',GOVERNMENT:'government'}},
 '@/lib/fishing-records-query':{queryFishingRecords:async p=>{queryParams=p;return {records,stats:{totalRecords:130,totalWeight:260,totalValue:26000}};}},
 '@/lib/rate-limit':{rateLimit:()=>({limited:false}),tooManyRequests:()=>{},RATE_LIMITS:{EXPENSIVE:{}}}
};
const context=vm.createContext({console,process,Buffer,URL,Date,encodeURIComponent});
const route=new vm.SourceTextModule(fs.readFileSync('src/app/api/fishing-records/export-pdf/route.js','utf8'),{context});
await route.link(async key=>{const exp=deps[key];if(!exp)throw Error(key);return new vm.SyntheticModule(Object.keys(exp),function(){for(const[k,v]of Object.entries(exp))this.setExport(k,v);},{context});});
await route.evaluate();
const res=await route.namespace.GET({url:'http://test.invalid/api/fishing-records/export-pdf?search=test&verifiedStatus=verified'});
assert.equal(res.status,200,JSON.stringify(res.body));assert.equal(queryParams.page,null);assert.equal(queryParams.search,'test');assert.equal(queryParams.verifiedStatus,'verified');assert.equal(res.headers['Content-Type'],'application/pdf');
fs.writeFileSync('/tmp/fishing-records-pdf-audit.pdf',res.body);
console.log(JSON.stringify({status:res.status,fullSet:queryParams.page===null,rows:130,bytes:res.body.length,output:'/tmp/fishing-records-pdf-audit.pdf'}));
