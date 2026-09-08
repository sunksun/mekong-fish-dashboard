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
