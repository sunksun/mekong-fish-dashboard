'use client';
import { useEffect, useState, useMemo } from 'react';
import { Box, Typography, FormControlLabel, Checkbox, Select, MenuItem, Alert, Paper, Button } from '@mui/material';
import { WaterDrop } from '@mui/icons-material';
import { APIProvider, Map, AdvancedMarker, useMap } from '@vis.gl/react-google-maps';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend } from 'recharts';
const fmt=v=>v==null?'ไม่มีข้อมูล':Number(v).toLocaleString('th-TH',{maximumFractionDigits:2});
function Fit({features}) {
  const map=useMap();
  useEffect(()=>{
    if(!map || !features.length) return;
    const bounds=new window.google.maps.LatLngBounds();
    features.forEach(f=>bounds.extend({lng:f.geometry.coordinates[0],lat:f.geometry.coordinates[1]}));
    map.fitBounds(bounds,64);
  },[map,features]);
  return null;
}
export default function MonthlyGisMap({data,error,loading,onRetry}) {
  const [layers,setLayers]=useState({fish:true,water:true,rain:true,diversity:false,rare:false});
  const [metric,setMetric]=useState('count');
  const [selected,setSelected]=useState(null);
  useEffect(()=>setSelected(null),[data]);
  const apiKey=process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const fitFeatures=useMemo(()=>[...(data?.fish.features || []),...(data?.water.features || [])].filter(f=>f.geometry),[data]);
  if(error) return <Alert severity="error" action={<Button onClick={onRetry}>ลองใหม่</Button>}>{error}</Alert>;
  if(loading || !data) return <Typography>กำลังโหลดข้อมูล GIS...</Typography>;
  const fish=data.fish.features, water=data.water.features;
  const visible=[...fish.filter(f=>f.geometry && f.properties.records && (layers.fish || layers.diversity || (layers.rare && f.properties.rare.length))),...water.filter(f=>f.geometry && (layers.water || layers.rain))];
  const labels={count:'จำนวนปลา (ตัว)',weight:'น้ำหนัก (กก.)',records:'รายการบันทึก (ครั้ง)',averageWeightKg:'น้ำหนักเฉลี่ย (กก./ตัว)',countPer100mDay:'ดัชนีจำนวนต่อมอง 100 ม./วันบันทึก',kgPer100mDay:'ดัชนีน้ำหนักต่อมอง 100 ม./วันบันทึก'};
  const isNominalMetric=['countPer100mDay','kgPer100mDay'].includes(metric);
  const maximum=Math.max(1,...fish.map(f=>Number(f.properties[metric]) || 0));
  const maxDiversity=Math.max(1,...fish.map(f=>f.properties.diversity));
  return <Box>
    <Box display="flex" flexWrap="wrap" alignItems="center" gap={1} mb={1}>
      {Object.entries({fish:'การจับปลา',water:'ระดับน้ำ',rain:'ปริมาณน้ำฝน',diversity:'จำนวนชนิดปลา',rare:'CR/EN/VU/NT'}).map(([key,label])=><FormControlLabel key={key} label={label} control={<Checkbox checked={layers[key]} onChange={e=>setLayers({...layers,[key]:e.target.checked})}/>} />)}
      <Select size="small" value={metric} onChange={e=>setMetric(e.target.value)} inputProps={{'aria-label':'ตัวชี้วัดปลา'}}>{Object.entries(labels).map(([key,label])=><MenuItem key={key} value={key}>{label}</MenuItem>)}</Select>
    </Box>
    <Typography variant="body2" color="text.secondary" mb={1}>วงกลมเขียว: {labels[metric]} (ขนาดเทียบค่าสูงสุด {fmt(maximum)}) · สีม่วง: จำนวนชนิดปลา · ขอบส้ม: พบ CR/EN/VU/NT · การ์ดขอบฟ้า: ระดับน้ำ · ไอคอนหยดน้ำ: มีข้อมูลฝน</Typography>
    {isNominalMetric && <Alert severity="info" sx={{mb:1}}>คำนวณเฉพาะบันทึกเครื่องมือมองที่มีความยาวรวมซึ่งวางจริง: คำนวณได้ {data.quality.nominalIndexEligibleRecords} บันทึก · ขาดความยาว {data.quality.missingNetLengthRecords} บันทึก · เครื่องมืออื่น {data.quality.nonGillnetRecords} บันทึก จำนวนเที่ยวต่อวันไม่ได้เก็บ จึงไม่ใช่ CPUE ต่อเที่ยว</Alert>}
    {!apiKey ? <Alert severity="warning">ไม่สามารถเปิดแผนที่ได้ในขณะนี้</Alert> : <APIProvider apiKey={apiKey}><Map style={{height:520,width:'100%'}} defaultCenter={{lat:17.9,lng:101.7}} defaultZoom={10} mapId="mekong-monthly-gis" gestureHandling="cooperative">
      <Fit features={fitFeatures}/>
      {visible.map(f=>{
        const p=f.properties, isFish=p.kind==='fish';
        const size=isFish ? 28+Math.sqrt((Number(p[metric]) || 0)/maximum)*38 : undefined;
        return <AdvancedMarker key={`${p.kind}-${f.id}`} position={{lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0]}} onClick={()=>setSelected(f)} title={p.name}>
          {isFish ? <Box sx={{width:size,height:size,borderRadius:'50%',bgcolor:layers.diversity?`hsl(280 55% ${75-40*p.diversity/maxDiversity}%)`:'#087f5b',border:layers.rare&&p.rare.length?'4px solid #ef6c00':'2px solid white',color:'white',display:'grid',placeItems:'center',boxShadow:2,fontSize:12}}>{layers.diversity?p.diversity:fmt(p[metric])}</Box> : <Box sx={{display:'flex',alignItems:'center',gap:0.75}}>{layers.rain && p.rainfall !== null && <Box title={`ปริมาณฝน ${fmt(p.rainfall)} มม.`} sx={{width:28,height:28,flex:'0 0 28px',borderRadius:'50%',bgcolor:'#e1f5fe',border:'2px solid #0288d1',display:'grid',placeItems:'center',boxShadow:1}}><WaterDrop sx={{fontSize:17,color:'#0288d1'}}/></Box>}<Paper sx={{p:1,border:'2px solid #0288d1',maxWidth:190}}><Typography variant="caption" fontWeight="bold">{p.name}</Typography>{layers.water&&<Typography variant="caption" display="block">น้ำเฉลี่ย {fmt(p.average)} ม.</Typography>}{layers.rain&&<Typography variant="caption" display="block">ฝน {fmt(p.rainfall)} มม. ({p.rainDays} วัน)</Typography>}</Paper></Box>}
        </AdvancedMarker>;
      })}
    </Map></APIProvider>}
    {!visible.length && <Alert severity="info">ไม่มีจุดที่แสดงได้ตามตัวกรองและเลเยอร์ที่เลือก</Alert>}
    <Typography variant="caption" display="block" mt={1}>แหล่งข้อมูล: fishingRecords / fishingSpots / waterLevels / fish_species · ประมวลผล {new Date(data.generatedAt).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})} (เวลาไทย)</Typography>
    <Typography variant="caption" display="block">ข้อมูลสถานีเป็นค่าที่วัด ณ สถานี ไม่ใช่ระดับน้ำหรือฝนของทุกจุดจับปลา ขนาดวงกลมแสดงปริมาณที่บันทึก ไม่ใช่ความหนาแน่นประชากรปลา</Typography>
    {(data.quality.unmatched>0 || data.quality.invalidDate>0 || data.quality.missingCoordinates>0 || data.quality.unlocatedStations>0) && <Alert severity="warning" sx={{mt:1}}>จับคู่จุดไม่ได้ {data.quality.unmatched} รายการ · วันที่ไม่สมบูรณ์ {data.quality.invalidDate} รายการ · จุดไม่มีพิกัด {data.quality.missingCoordinates} จุด · สถานีไม่มีพิกัด {data.quality.unlocatedStations} สถานี</Alert>}
    {water.filter(f=>!f.geometry).map(f=><Button key={f.id} onClick={()=>setSelected(f)}>ดูข้อมูลสถานีที่ยังไม่มีพิกัด: {f.properties.name}</Button>)}
    {selected && <Paper variant="outlined" sx={{p:2,mt:2}}><Button onClick={()=>setSelected(null)} sx={{float:'right'}}>ปิดรายละเอียด</Button><Typography fontWeight="bold">{selected.properties.name}</Typography>{selected.properties.kind==='fish' ? <>
      <Typography>จำนวน {fmt(selected.properties.count)} ตัว · น้ำหนัก {fmt(selected.properties.weight)} กก. · {selected.properties.records} รายการ · {selected.properties.diversity} ชนิด</Typography>
      <Typography>น้ำหนักเฉลี่ย {fmt(selected.properties.averageWeightKg)} กก./ตัว · ช่วงขนาด {selected.properties.minLength == null ? 'ไม่มีข้อมูล' : `${fmt(selected.properties.minLength)}–${fmt(selected.properties.maxLength)} ซม.`} ({selected.properties.sizeRangeEntries} รายการปลา)</Typography>
      <Typography>ดัชนีมอง {fmt(selected.properties.countPer100mDay)} ตัว และ {fmt(selected.properties.kgPer100mDay)} กก. ต่อมอง 100 ม./วันบันทึก</Typography>
      <Typography variant="caption" color="text.secondary">คำนวณได้ {selected.properties.nominalEligibleRecords} บันทึก · มองขาดความยาว {selected.properties.missingNetLengthRecords} · เครื่องมืออื่น {selected.properties.nonGillnetRecords} · ไม่ได้เก็บจำนวนเที่ยวต่อวัน</Typography>
      {selected.properties.topFish.map(f=><Typography key={f.name} variant="body2">{f.name}: {fmt(f.count)} ตัว {f.status&&`[${f.status}]`}</Typography>)}
      {selected.properties.unknownCount>0&&<Typography color="text.secondary">มี {selected.properties.unknownCount} รายการปลาที่ไม่ระบุจำนวน จึงไม่รวมในยอดตัว</Typography>}
    </> : <>
      <Typography>ระดับน้ำเฉลี่ย {fmt(selected.properties.average)} ม. · ต่ำสุด {fmt(selected.properties.min)} ม. · สูงสุด {fmt(selected.properties.max)} ม.</Typography>
      <Typography>ฝนรวมเฉพาะวันที่มีข้อมูล {fmt(selected.properties.rainfall)} มม. จาก {selected.properties.rainDays} วัน</Typography>
      {selected.properties.ambiguousRainDays>0&&<Alert severity="warning">ไม่รวมฝน {selected.properties.ambiguousRainDays} วันที่มีหลายค่าซึ่งยังไม่ทราบช่วงเวลาสะสม</Alert>}
      <ResponsiveContainer width="100%" height={240}><LineChart data={selected.properties.daily}><XAxis dataKey="date"/><YAxis yAxisId="level"/><YAxis yAxisId="rain" orientation="right"/><Tooltip/><Legend/><Line yAxisId="level" dataKey="level" name="ระดับน้ำ (ม.)" stroke="#0288d1" dot={false}/><Line yAxisId="rain" dataKey="rainfall" name="ฝน (มม.)" stroke="#7b1fa2" dot={false}/></LineChart></ResponsiveContainer>
    </>}</Paper>}
  </Box>;
}
