import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGisData, coordinates } from './maps-gis.js';
const base={spots:[{id:'a',spotName:'จุด ก',latitude:17,longitude:101}],species:[{id:'s',thai_name:'ปลาบึก',iucn_status:'CR'}],water:[],records:[]};
const record={verified:true,date:'2026-01-31T18:00:00Z',location:{spotId:'a'},fishList:[{speciesId:'s',name:'ปลาบึก',count:0,weight:2}]};
test('Bangkok month, verified filter and zero count are respected',()=>{
 const result=buildGisData({...base,records:[record,{...record,verified:false}],month:'2026-02'});
 assert.equal(result.fish.features[0].properties.records,1);
 assert.equal(result.fish.features[0].properties.count,0);
 assert.equal(result.fish.features[0].properties.weight,2);
 assert.equal(result.fish.features[0].properties.rare.length,1);
 assert.equal(buildGisData({...base,records:[record],month:'2026-01'}).fish.features[0].properties.records,0);
});
test('ambiguous legacy names and stale IDs are not reassigned',()=>{
 const result=buildGisData({...base,spots:[...base.spots,{id:'b',spotName:'จุด ก'}],records:[{...record,location:{spotName:'จุด ก'}},{...record,location:{spotId:'missing',spotName:'จุด ก'}}]});
 assert.equal(result.quality.unmatched,2);
});
test('water missing values stay missing and duplicate rainfall is excluded',()=>{
 const result=buildGisData({...base,water:[{station:'เชียงคาน',date:'2026-02-01',currentLevel:0,rainfall:2},{station:'เชียงคาน',date:'2026-02-01',currentLevel:2,rainfall:2},{station:'เชียงคาน',date:'2026-02-02',rainfall:0}]});
 const p=result.water.features[0].properties;
 assert.equal(p.average,1);assert.equal(p.rainfall,0);assert.equal(p.rainDays,1);assert.equal(p.ambiguousRainDays,1);
});
test('unknown stations do not inherit CKH coordinates and invalid coordinates are rejected',()=>{
 assert.equal(coordinates({latitude:'',longitude:101}),null);
 assert.equal(coordinates({latitude:200,longitude:101}),null);
 assert.deepEqual(coordinates({latitude:0,longitude:0}),[0,0]);
 const result=buildGisData({...base,water:[{date:'2026-02-01',currentLevel:3}]});
 assert.equal(result.water.features[0].geometry,null); assert.equal(result.quality.unlocatedStations,1);
});
test('species filter excludes other fish and unknown counts are not invented',()=>{
 const result=buildGisData({...base,speciesId:'s',records:[{...record,fishList:[{speciesId:'s',name:'ปลาบึก',weight:4},{name:'ปลาอื่น',count:99}]}]});
 const p=result.fish.features[0].properties;
 assert.equal(p.count,0);assert.equal(p.unknownCount,1);assert.equal(p.diversity,1);assert.equal(p.weight,4);
});
test('simulated water is excluded from GIS observations',()=>{
 assert.equal(buildGisData({...base,water:[{date:'2026-02-01',source:'Simulated Data',currentLevel:10}]}).water.features.length,0);
});

test('gillnet records are counted descriptively, with no effort index left behind',()=>{
 const first={...record,fishList:[{speciesId:'s',name:'ปลาบึก',count:25,weight:2.4,minLength:'16',maxLength:'20'}],fishingGear:{name:'มอง',details:{length:'280',quantity:'2',meshSize:'7,18'}}};
 const second={...record,fishList:[{speciesId:'s',name:'ปลาบึก',count:5,weight:3.6,minLength:'21',maxLength:'30'}],fishingGear:{name:'มอง',details:{length:'220'}}};
 const p=buildGisData({...base,records:[first,second]}).fish.features[0].properties;
 assert.equal(p.count,30);
 assert.equal(Math.round(p.weight*10)/10,6);
 assert.equal(p.gillnetRecords,2);
 assert.equal(p.gillnetMissingLengthRecords,0);
 assert.equal(p.minLength,16);
 assert.equal(p.maxLength,30);
 assert.equal(p.sizeRangeEntries,2);
 for(const key of ['countPer100mDay','kgPer100mDay','nominalEffortUnits100m','nominalEligibleRecords']){
  assert.equal(key in p,false,`${key} ต้องไม่มีแล้ว`);
 }
});

test('a gillnet record without a recorded length is counted separately',()=>{
 const noLength={...record,fishList:[{speciesId:'s',name:'ปลาบึก',count:4}],fishingGear:{name:'มอง',details:{meshSize:'14'}}};
 const p=buildGisData({...base,records:[noLength]}).fish.features[0].properties;
 assert.equal(p.gillnetRecords,1);
 assert.equal(p.gillnetMissingLengthRecords,1);
 assert.equal(p.count,4,'ยอดดิบยังนับตามปกติ ไม่ถูกตัดทิ้งเหมือนตอนที่ยังมีดัชนี');
});

test('gear filter keeps comparable gear families separate',()=>{
 const gillnet={...record,fishList:[{speciesId:'s',name:'ปลาบึก',count:2}],fishingGear:{name:'มอง',details:{length:100}}};
 const hook={...record,fishList:[{speciesId:'s',name:'ปลาบึก',count:9}],fishingGear:{name:'เบ็ด'}};
 assert.equal(buildGisData({...base,records:[gillnet,hook],gearFamily:'gillnet'}).fish.features[0].properties.count,2);
 assert.equal(buildGisData({...base,records:[gillnet,hook],gearFamily:'other'}).fish.features[0].properties.count,9);
});
