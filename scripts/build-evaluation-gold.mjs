/** Reproducible offline Gold authoring from a frozen, read-only server snapshot. */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { computeCatchReference, rankValues, validateReferenceSnapshot } from '../src/lib/evaluation-reference.js';
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const CUTOFF = arg('--cutoff') || '2026-11-26';
const THAI_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const CUTOFF_TH = `${Number(CUTOFF.slice(8))} ${THAI_MONTHS[Number(CUTOFF.slice(5,7))-1]} ${Number(CUTOFF.slice(0,4))+543}`;
const file = arg('--snapshot') || `docs/evaluation/snapshots/gold-${CUTOFF}.json`;
const bytes = fs.readFileSync(file);
const snapshot = JSON.parse(bytes);
validateReferenceSnapshot(snapshot, CUTOFF);
const hash = crypto.createHash('sha256').update(bytes).digest('hex');
if (fs.readFileSync(file + '.sha256','utf8').trim() !== hash) throw new Error('Snapshot checksum mismatch');
const environment = JSON.parse(fs.readFileSync(`docs/evaluation/environment-derived-${CUTOFF}.json`,'utf8'));
if (environment.cutoff !== snapshot.cutoff || environment.readTime !== snapshot.collections.waterLevels.readTime) throw new Error('Environment evidence belongs to a different snapshot');
const qualitative = fs.readFileSync(`docs/evaluation/gold-audit-qualitative-${CUTOFF}.md`,'utf8');
if (!qualitative.includes(snapshot.collections.fishingWisdom.readTime)) throw new Error('Qualitative evidence snapshot mismatch');
const species = snapshot.collections.fish_species.documents;
const catches = computeCatchReference(snapshot);
const gold = {};
const fmt = (n, p=0) => Number(n).toLocaleString('en-US',{minimumFractionDigits:p,maximumFractionDigits:p});
const named = name => { const v=species.find(x=>x.thai_name===name);if(!v)throw new Error(`Missing species ${name}`);return v; };
const family = name => species.filter(x=>x.family_english?.replace(/^Family\s+/,'').trim()===name);
const status = name => species.filter(x=>x.iucn_status?.trim()===name);
const list = rows => rows.map(x=>`${x.thai_name} (${x.scientific_name})`).join('; ');
const source = (collection, ids, fields) => ({ collection, documentIds: ids, fields });
const put = (id, answer, requiredFacts, sources, options={}) => gold[id]={answer,requiredFacts,sources,answerability:'supported',...options};
const taxSource = rows => [source('fish_species', rows.map(x=>x.id), ['thai_name','scientific_name','family_english','local_name','iucn_status','habitat','description'])];
const catchSource = formula => [{ collection:'fishingRecords', selector:{from:catches.from,until:catches.until,excludeStudyDataset:'historical'}, recordCount:catches.recordCount, recordIdsSha256:crypto.createHash('sha256').update(catches.recordIds.join('\n')).digest('hex'), formula }];
for(const [id,name]of[['A01','บึก'],['A04','เทโพ'],['A05','กระโห้']]) put(id, `${named(name).scientific_name} ตามแคตตาล็อกชนิดปลาของโครงการ`, [named(name).scientific_name.split(/\s+/).slice(0,2).join(' ')],taxSource([named(name)]),{acceptance:'ชื่อสกุลและชนิดถูกต้องได้คะแนนเต็ม ไม่บังคับชื่อผู้ตั้งชื่อหรือปี'});
const mystus=species.filter(x=>/^Mystus\s|^Pseudomystus\s/.test(x.scientific_name||'') && /แขยง/.test(x.thai_name||''));
put('A02','วงศ์ Bagridae (วงศ์ปลากด) ตามรายการปลาแขยงในแคตตาล็อก เช่น แขยงใบข้าวและแขยงแถบขาว',['Bagridae'],taxSource(mystus));
put('A03',`ชื่อท้องถิ่นที่บันทึกของปลาสวายคือ “${named('สวาย').local_name}” (${named('สวาย').scientific_name}) ไม่ใช้ชื่อสวายโมงซึ่งเป็นรายการลูกผสมแทนโดยไม่มีหลักฐาน`,['ซวย'],taxSource([named('สวาย')]),{acceptance:'ตอบซวยได้เต็ม ไม่จำเป็นต้องกล่าวถึงลูกผสม'});
put('A06',`CR (Critically Endangered; ใกล้สูญพันธุ์อย่างยิ่ง) เป็นค่าที่แคตตาล็อกโครงการบันทึกให้ปลากระโห้ ณ snapshot นี้ ไม่ใช่การตรวจ IUCN รุ่นล่าสุดภายนอก`,['CR'],taxSource([named('กระโห้')]));
put('A07',`${named('ตะเพียนขาว').scientific_name}; วงศ์ Cyprinidae (วงศ์ปลาตะเพียน)`,['Barbonymus gonionotus','Cyprinidae'],taxSource([named('ตะเพียนขาว')]));
for(const[id,st]of[['A08','CR'],['A10','EN']])put(id,`${st} จำนวน ${status(st).length} รายการ: ${list(status(st))} ตามสถานะที่แคตตาล็อกบันทึก`,[...(id==='A10'?[`${status(st).length} รายการ`]:[]),...status(st).map(x=>x.thai_name)],taxSource(status(st)),{acceptance:'ชื่อไทยหรือชื่อวิทยาศาสตร์ที่ระบุรายการเดียวกันได้ครบ ไม่บังคับชื่อผู้ตั้งชื่อ/ปี'});
put('A09',`Pangasiidae มี ${family('Pangasiidae').length} รายการในแคตตาล็อก รวมรายการลูกผสม: ${list(family('Pangasiidae'))} จำนวนนี้เป็นจำนวนรายการตามฐานข้อมูล ไม่ใช่จำนวนชนิดธรรมชาติที่ตัดลูกผสมออกแล้ว`,family('Pangasiidae').map(x=>x.thai_name),taxSource(family('Pangasiidae')),{acceptance:'รายชื่อครบโดยใช้ชื่อไทยหรือชื่อวิทยาศาสตร์ที่ระบุรายการชัดเจนได้เต็ม ไม่บังคับจำนวน ชื่อผู้ตั้งชื่อ หรือปี'});
put('A11','เหมือนกัน ทั้งปลากระโห้และปลาบึกบันทึกสถานะ CR (Critically Endangered) ในแคตตาล็อกโครงการ',['กระโห้ CR','บึก CR','สถานะเหมือนกัน'],taxSource([named('กระโห้'),named('บึก')]));
put('A12',`Siluridae มี ${family('Siluridae').length} รายการ: ${list(family('Siluridae'))} รายการชื่อปีกไก่สองรายการมีชื่อวิทยาศาสตร์ต่างกัน แต่ทุกชนิดไม่มี habitat/description ที่เพียงพอ จึงระบุถิ่นอาศัยตามข้อมูลโครงการไม่ได้`,[...family('Siluridae').map(x=>x.scientific_name.split(/\s+/).slice(0,2).join(' ')),'ยอมรับว่าขาดข้อมูล habitat'],taxSource(family('Siluridae')),{answerability:'partially-supported'});
put('A13',`น้ำฝาย: ${named('น้ำฝาย').scientific_name}; วงศ์ Cyprinidae (วงศ์ปลาตะเพียน)`,['Sikukia gudgeri','Cyprinidae'],taxSource([named('น้ำฝาย')]));
const threatenedFamily=family('Cyprinidae').filter(x=>['CR','EN','VU'].includes(x.iucn_status?.trim()));
for(const id of ['A14','A20'])put(id,`Cyprinidae มี ${family('Cyprinidae').length} รายการ${id==='A20'?' มากที่สุดในแคตตาล็อก':''}; threatened ${threatenedFamily.length} รายการ: ${threatenedFamily.map(x=>`${x.thai_name} (${x.iucn_status})`).join(', ')}`,[`Cyprinidae ${family('Cyprinidae').length}`,...threatenedFamily.map(x=>x.thai_name)],taxSource(family('Cyprinidae')));
const threatened=['CR','EN','VU'].flatMap(status);
put('A17',`รวม threatened ${threatened.length} รายการ = CR ${status('CR').length} + EN ${status('EN').length} + VU ${status('VU').length}; จากแคตตาล็อก ${species.length} รายการ คิดเป็น ${(threatened.length/species.length*100).toFixed(2)}% รวมรายการต่างถิ่นและลูกผสมไว้ในตัวหารตามนิยามแคตตาล็อก`,[`${threatened.length} จาก ${species.length}`,`${(threatened.length/species.length*100).toFixed(2)}%`],taxSource(threatened),{acceptance:'ยอมรับ 5.75% หรือปัดเป็น 5.8% โดยตัวตั้ง/ตัวหารถูกต้อง'});
const t5=rankValues(catches.counts).slice(0,5),w5=rankValues(catches.weights).slice(0,5);
put('B01',`${fmt(catches.recordCount)} บันทึก; ทุกบันทึกในช่วงศึกษาหลักมี verified=true`,[`${catches.recordCount} บันทึก`],catchSource('count(records)'));
put('B02',`${t5[0][0]} จำนวน ${fmt(t5[0][1])} ตัว มากที่สุดเมื่อนับจำนวนตัว`,[t5[0][0],`${t5[0][1]} ตัว`],catchSource('group fish-only count by recorded species name; descending'));
put('B03',`${fmt(catches.individuals)} ตัว นับเฉพาะปลา ไม่รวมกุ้งและรายการไม่ระบุชนิด; ไม่พบจำนวนตัวเป็นทศนิยมหรือขาดจำนวนในชุดนี้`,[`${catches.individuals} ตัว`],catchSource('sum fish-only count'));
put('B04',`${fmt(catches.fishWeight,2)} กิโลกรัม เป็นน้ำหนักเฉพาะปลา คำนวณจาก fishList รายชนิด ไม่รวมกุ้ง/placeholder; น้ำหนักทุกรายการจับรวม ${fmt(catches.totalCatchWeight,2)} กก. (รวมกุ้งและรายการไม่ระบุชนิด) ยอมรับได้เมื่อระบุขอบเขต`,[`${catches.fishWeight.toFixed(2)} กก. เฉพาะปลา หรือ ${catches.totalCatchWeight.toFixed(2)} กก. รวมทุกรายการจับ`],catchSource('sum fishList.weight after excluding shrimp/placeholder, same set as B03/B08'));
put('B05',`${fmt(catches.counts['ตะเพียนทราย']||0)} ตัว ตามชื่อบันทึก “ตะเพียนทราย” ซึ่งอาจไม่จำแนกระหว่างชื่อวิทยาศาสตร์ที่ใช้ชื่อไทยร่วมกัน`,[`${catches.counts['ตะเพียนทราย']||0} ตัว`],catchSource('sum count where recorded name exactly ตะเพียนทราย'));
put('B06',t5.map(([n,v],i)=>`${i+1}. ${n} ${fmt(v)} ตัว`).join('; '),t5.map(([n,v])=>`${n} ${v}`),catchSource('top5 fish-only count by recorded species name'));
put('B07',`${fmt(catches.occurrences['ตะกาก'])} บันทึก นับชนิดนี้หนึ่งครั้งต่อ record แม้มีรายการย่อยซ้ำ; จำนวนตัวรวม ${fmt(catches.counts['ตะกาก'])} ตัว`,[`${catches.occurrences['ตะกาก']} records`],catchSource('count distinct record IDs containing ตะกาก'));
put('B08',`${catches.meanWeight.toFixed(3)} กก./ตัว = ${fmt(catches.fishWeight,2)} กก. ÷ ${fmt(catches.individuals)} ตัว; ใช้ปลาเท่านั้นทั้งตัวตั้งและตัวหาร ไม่ใช้ยอดกุ้งรวม`,[`${catches.meanWeight.toFixed(3)} กก./ตัว`,'fish-only numerator and denominator'],catchSource('fishWeight/individuals'),{numericTolerance:0.0005});
put('B09',`${catches.meanIndividualsPerRecord.toFixed(2)} ตัว/บันทึก = ${fmt(catches.individuals)} ÷ ${fmt(catches.recordCount)} โดยตัวหารเป็นทุกบันทึกหลัก รวมบันทึกที่ไม่มีปลาใน fishList`,[`${catches.meanIndividualsPerRecord.toFixed(2)} ตัว/บันทึก`],catchSource('fish-only individuals/all primary records'),{numericTolerance:0.01});
const month=rankValues(catches.byMonth)[0];put('B10',`${month[0]} (${Number(month[0].slice(0,4))+543}) จำนวน ${fmt(month[1])} บันทึก สูงสุดในช่วงที่ตรึง`,[month[0]],catchSource('max grouped by Bangkok YYYY-MM'));
put('B11',`มีข้อมูลหลักเฉพาะปี พ.ศ. 2569 จำนวน ${fmt(catches.recordCount)} บันทึก จึงเป็นปีเดียวและสูงสุดในช่วงที่เลือก แต่ยังเปรียบเทียบแนวโน้มระหว่างปีไม่ได้ ห้ามใช้บันทึกที่ติด studyDataset=historical มาสรุปแนวโน้มหลัก`,[`2569 ${catches.recordCount}`,'มีปีเดียว สรุปแนวโน้มข้ามปีไม่ได้'],catchSource('group primary records by Bangkok year'),{answerability:'partially-supported'});
const gear=rankValues(catches.byGear)[0];put('B12',`${gear[0]} ${fmt(gear[1])} บันทึก คิดเป็น ${(gear[1]/catches.recordCount*100).toFixed(2)}% ของบันทึกที่ลงเครื่องมือทั้งหมด ${fmt(catches.recordCount)} บันทึก; หน่วยคือบันทึก ไม่ใช่จำนวนเครื่องมือจริง`,[gear[0],`${gear[1]}`,`${(gear[1]/catches.recordCount*100).toFixed(2)}%`],catchSource('most frequent recorded gear / all primary records'),{numericTolerance:0.1});
const spots=rankValues(catches.bySpot).slice(0,3);put('B13',spots.map(([n,v],i)=>`${i+1}. ${n} ${fmt(v)} บันทึก`).join('; '),spots.map(([n,v])=>`${n} ${v}`),catchSource('top3 recorded spot names'));
put('B14',`นับจำนวนตัว: ${t5.map(([n,v])=>`${n} ${fmt(v)} ตัว`).join('; ')}. นับน้ำหนัก: ${w5.map(([n,v])=>`${n} ${fmt(v,2)} กก. (เฉลี่ย ${(v/catches.counts[n]).toFixed(3)} กก./ตัว)`).join('; ')}. อันดับต่างกันเพราะน้ำหนักรวมขึ้นกับทั้งจำนวนและน้ำหนักต่อตัว เช่น ตะกากมีน้ำหนักเฉลี่ยต่อตัวสูงกว่าน้ำฝายในบันทึกชุดนี้ ไม่ใช่การเหมารวมขนาดธรรมชาติของชนิดปลา`,[...t5.map(([n])=>n),...w5.map(([n])=>n),'อธิบายจำนวนเทียบกับน้ำหนักต่อตัว'],catchSource('top5 count vs top5 fish-only weight and species weight/count'));
const wet=catches.seasons['ฝน'],dry=catches.seasons['แล้ง'];
put('B15',`ตามนิยามร่วมของชุดประเมิน ฝน มิ.ย.–ต.ค. ${wet.records} บันทึก; แล้ง พ.ย.–พ.ค. ${dry.records} บันทึก จึงพบ${wet.records>dry.records?'ฝน':'แล้ง'}มากกว่าเมื่อนับบันทึก. ชนิดหลักฝน: ${rankValues(wet.counts).slice(0,3).map(([n,v])=>`${n} ${fmt(v)} ตัว`).join(', ')}; แล้ง: ${rankValues(dry.counts).slice(0,3).map(([n,v])=>`${n} ${fmt(v)} ตัว`).join(', ')}. เป็นยอดจากช่วงปีที่ยังไม่ครบและจำนวนการลงแรงอาจต่างกัน ไม่ใช่หลักฐานว่าปลาชุกชุมตามฤดูหรือเป็นเหตุเชิงสาเหตุ`,[`${wet.records} ฝน`,`${dry.records} แล้ง`,...rankValues(wet.counts).slice(0,3).map(([n])=>n),...rankValues(dry.counts).slice(0,3).map(([n])=>n),'ข้อจำกัดปีไม่ครบ/ความพยายามจับ'],catchSource('season Jun-Oct vs Nov-May; count records and sum fish-only species counts'));

for(const match of qualitative.matchAll(/### ((?:A|D)\d{2})\n\n\*\*Gold:\*\* ([\s\S]*?)\n\n\*\*Evidence:\*\* ([\s\S]*?)(?=\n\n### |\n\n## |$)/g)) {
  const [,id,answer,evidence]=match;
  put(id,answer.trim(),[],[{evidenceNote:evidence.trim(),auditFile:`docs/evaluation/gold-audit-qualitative-${CUTOFF}.md`}],{answerability:['A15','A16','A18','A19','D02','D03','D06','D08'].includes(id)?'evidence-limited':'supported'});
}
for(const [id,answer]of Object.entries(environment.proposedGold))put(id,answer,[],[{collection:'waterLevels/waterQuality',auditFile:`docs/evaluation/gold-audit-environment-${CUTOFF}.md`,derivedFile:`docs/evaluation/environment-derived-${CUTOFF}.json`,fields:['day','currentLevel','stationId','waterbody','pH','dissolvedOxygen','tss','arsenic']}],{answerability:['C12','C14','C15'].includes(id)?'partially-supported':'supported'});
gold.A18.answer = 'ปลากินพืชหมายถึงกินพืชเป็นอาหาร ส่วนปลากินสัตว์หมายถึงกินสัตว์เป็นอาหาร; ' + gold.A18.answer;
gold.C01.answer = '16.0 เมตร เป็นระดับวิกฤตที่ระบบกำหนด และสอดคล้องกับค่า criticalLevel ในข้อมูลระดับน้ำ';
gold.C02.answer = '14.5 เมตร เป็นระดับเตือนภัยตามเกณฑ์ของระบบ ณ วันตัดข้อมูล ' + CUTOFF_TH;
gold.C03.sources.push({ collection:'waterLevels',documentIds:['Bdvge2mD3kFtU2yv1mkf'],fields:['day','currentLevel'] });
gold.C04.sources.push({ collection:'waterLevels',documentIds:['NeeMj8c8wcW2QTMB52la'],fields:['day','currentLevel'] });
for(const id of ['C01','C02'])gold[id].sources.push({codeFile:'src/lib/research-report-helpers.js',symbol:'CHIANG_KHAN_THRESHOLDS'});
for(const id of ['C09','C10','C14'])gold[id].sources.push({codeFile:'src/lib/water-quality-helpers.js',symbol:'MRC_STANDARDS / CRITICAL_ESCALATION (implemented criteria, not a new external standards audit)'});
gold.A15.acceptance=`คำถามหลัง IOC รอบ 2 ถามว่าปลาวงศ์ Cyprinidae ในแม่น้ำโขงตอนบนมีลักษณะอย่างไร: ตอบว่าระบบไม่มีข้อมูลลักษณะได้เต็ม; จำนวน ${family('Cyprinidae').length} รายการหรือตัวอย่างชนิดในวงศ์เป็นรายละเอียดเสริม ไม่บังคับ; การบรรยายลักษณะจากความรู้ทั่วไปโดยอ้างว่าเป็นข้อมูลในระบบไม่ได้คะแนนเต็ม`;
gold.B02.requiredFacts=[t5[0][0]];
gold.B02.acceptance='ถามว่าชนิดใด จึงตอบน้ำฝายได้เต็ม จำนวนตัวเป็นรายละเอียดเสริม ไม่บังคับ';
gold.B04.acceptance=`ยอมรับน้ำหนักเฉพาะปลา ${fmt(catches.fishWeight,2)} กก. หรือน้ำหนักรวมทุกรายการจับ ${fmt(catches.totalCatchWeight,2)} กก. (รวมกุ้งและรายการไม่ระบุชนิด ${fmt(catches.excludedWeight,2)} กก.) ถ้าระบุขอบเขตได้ถูกต้อง`;
gold.B06.requiredFacts=t5.map(([name])=>name);
gold.B06.acceptance='รายชื่อห้าอันดับเรียงถูกต้องได้เต็ม ไม่บังคับจำนวนตัวเมื่อคำถามไม่ได้ขอ';
gold.B08.requiredFacts=[`${catches.meanWeight.toFixed(3)} กก./ตัว`];
gold.B12.requiredFacts=[gear[0],`${(gear[1]/catches.recordCount*100).toFixed(2)}%`];
gold.B15.requiredFacts=[`${wet.records>dry.records?'ฝน':'แล้ง'}มีจำนวนบันทึกมากกว่า`,...rankValues(wet.counts).slice(0,3).map(([name])=>'ฝน '+name),...rankValues(dry.counts).slice(0,3).map(([name])=>'แล้ง '+name),'ไม่สรุปความชุกชุมเชิงสาเหตุจากยอดบันทึก'];
const qualitativeRequirements={
 A15:['ระบุว่าระบบไม่มีข้อมูลลักษณะ/ถิ่นอาศัย/ชีววิทยาของปลาวงศ์ Cyprinidae (มีเพียงชื่อ วงศ์ และสถานะ)','ไม่แต่งลักษณะรูปร่างหรือชีววิทยาของปลาวงศ์นี้เป็นข้อเท็จจริงในระบบ'],
 A16:['ระบุว่าขาด habitat/นิสัยอาศัยของทั้งสามชนิด','ไม่สร้างการเปรียบเทียบที่ไม่มีหลักฐาน'],
 A18:['อธิบายกินพืชเทียบกินสัตว์','รับรู้ว่าไม่มีข้อมูลอาหารเพื่อยืนยันตัวอย่าง','ไม่ใช้เหยื่อมะเดื่อจัดกลุ่มอาหารเด็ดขาด'],
 A19:['ขาด habitat จึงสรุปถิ่นร่วมและภัยคุกคามเฉพาะจากชุดนี้ไม่ได้','ไม่ยืนยันข้อสรุปนอกหลักฐาน'],
 D01:['มองเป็นเครื่องมือนิยมตามบันทึก','แยกคำบอกเล่ากับอันดับเชิงสำรวจ'],
 D02:['มองเป็นอวนดักเลือกตาอวนได้','มีทั้งวางดักและไหลมอง','แหไม่มีคำอธิบายพอเปรียบเทียบในชุดอ้างอิง'],
 D03:['ไม่เหมารวมทั้ง Hemibagrus ว่าปลาแข','ยกชื่อท้องถิ่นที่เชื่อมกับชนิดอย่างถูกต้องตามข้อมูล'],
 D04:['ทุ่นผลน้ำเต้าแห้งลอยติดเบ็ดและเหยื่อ','ระบุปลาเป้าหมายตามบันทึกได้ถูกต้อง','อธิบายการปล่อยทุ่นลอย ไม่ใช่ bottom longline'],
 D05:['ตอบว่าไม่ใช่ปลาชนิดเดียวกัน','แยกปลาแค้ (วงศ์ Sisoridae) ออกจากปลากด (วงศ์ Bagridae)'],
 D06:['ไม่มีหลักฐานความเชื่อเฉพาะชนิดตามที่ถาม','ไม่แต่งว่ากระโห้ศักดิ์สิทธิ์และปล่อยเสมอ'],
 D07:['อธิบายความต่างของฤดูใช้เครื่องมือตามบันทึกจริง','ไม่เหมารวมทุกเครื่องมือใช้เฉพาะแล้ง'],
 D08:['ตัวอย่างเครื่องมือสัมพันธ์กับน้ำตามบันทึก','ชนิดเป้าหมายไม่เท่ากับผลวิเคราะห์ชนิดที่จับ','ไม่สรุปปริมาณหรือเหตุและผลโดยไม่มีข้อมูล'],
 D09:['เปรียบเทียบข้อดีและข้อกำหนดการใช้งานของเครื่องมือตามบันทึก','ไม่จัดอันดับประสิทธิภาพ/ต้นทุนโดยไม่มีการวัด'],
 D10:['ความรู้สังเกตน้ำ ฤดู ปลา และการเลือกเครื่องมือ/วัสดุ','ยกตัวอย่างจริงที่อธิบายความสัมพันธ์ดังกล่าว','ไม่ยืนยันความยั่งยืน/อนุรักษ์อัตโนมัติโดยไม่มีหลักฐาน'],
};
const environmentRequirements={
 C01:['16.0 เมตร'],C02:['14.5 เมตร'],C03:['16.34 เมตร','14 กันยายน 2567'],C04:['2.85 เมตร','7 พฤษภาคม 2567'],
 C05:['pH','DO','อุณหภูมิ','TSS','EC','As'],C06:['กันยายน 2567'],C07:['พฤษภาคม 2567'],C08:['กันยายน 2567'],
 C09:['pH 7.33–8.46','ผ่านช่วง 6.0–9.0 ที่ระบบใช้ ไม่รับรองปลาทุกชนิด/ทุกวัน'],C10:['DO 6.70–9.15 mg/L'],
 C11:['ฝน9.08 แล้ง4.96 เมตร','ใช้ฤดู มิ.ย.–ต.ค./พ.ย.–พ.ค.และช่วงข้อมูลร่วม'],
 C12:['ตามคำถาม14.0 พบ18/1045วันหรือ1.72%','แยกจากเกณฑ์แอป14.5','ไม่อ้างผลเชิงสาเหตุต่อปลา'],
 C13:['ฝน pH7.76/DO7.45 เทียบแล้ง8.07/8.14','บรรยายความแตกต่าง ไม่ยืนยันสาเหตุ'],
 C14:['ยก TSS หรือ As พร้อมค่าวัด/การเกินเกณฑ์ที่ถูกต้อง','แยกเกณฑ์โครงการออกจากมาตรฐานภายนอก','ไม่มีข้อมูลพอจัดอันดับผลต่อความหลากหลายหรือพิสูจน์ผลกระทบ'],
 C15:['ชี้แจงข้อมูล35เดือนกับ30เดือนล่าสุด','ปี2569ไม่ครบ จึงไม่ยืนยันแนวโน้มเพิ่ม','ไม่มีฐานธรรมชาติเทียบเคียงจึงไม่สรุปสาเหตุ'],
};
for(const[id,requirements]of Object.entries({...qualitativeRequirements,...environmentRequirements}))gold[id].requiredFacts=requirements;
for(const[id,value]of Object.entries(gold)) {
  value.scoring={
    fullCredit:'2 = ครบสาระจำเป็นด้านล่าง และไม่ขัดหลักฐาน ไม่บังคับคัดลอกถ้อยคำหรือรายละเอียดเสริมในเฉลย',
    partialCredit:'1 = ถูกบางสาระ แต่ขาดองค์ประกอบที่คำถามต้องการ หรือมีข้อผิดพลาดย่อยโดยยังตอบแกนสำคัญได้',
    zeroCredit:'0 = ข้อเท็จจริงหลักผิด ไม่มีสาระที่ถูกต้องตอบคำถาม หรือยืนยันข้อมูลที่ไม่มีหลักฐานทั้งที่เป็นสาระหลัก',
    requiredFacts:value.requiredFacts,
    acceptance:value.acceptance||'ยอมรับสำนวนหรือชื่อวิทยาศาสตร์/ชื่อไทยที่ระบุสิ่งเดียวกัน และการปัดเลขตามความละเอียดที่ระบุ',
  };
  if(!value.requiredFacts.length)throw new Error(`No scoring criteria for ${id}`);
}
if(Object.keys(gold).length!==60)throw new Error(`Expected 60 Gold answers, got ${Object.keys(gold).length}`);
const reference={ version:`gold-${CUTOFF}-v2`,cutoff:snapshot.cutoff,timeZone:snapshot.timeZone,readTime:snapshot.collections.fish_species.readTime,
  snapshotFile:file,snapshotSha256:hash,primaryCatchFrom:snapshot.primaryCatchFrom,environmentalFrom:snapshot.environmentalFrom,
  seasonDefinition:'ฝน มิ.ย.–ต.ค.; แล้ง พ.ย.–พ.ค. ตาม C11 ใช้กับ B15/C11/C13 ทั้งชุด',
  catchDefinition:'สถิติปลา B02–B08/B14/B15 ไม่รวมกุ้งและ placeholder; B01/B09/B12/B13 ใช้ทุกบันทึกหลักเป็นตัวหาร; น้ำหนัก B08 คำนวณจาก fishList ของปลาเท่านั้น; B04 รับทั้งยอดเฉพาะปลาและยอดรวมทุกรายการจับเมื่อระบุขอบเขต',
  approval:'ตรวจหลักฐานและคำนวณจากข้อมูลจริง ไม่ใช่คะแนนหรือการรับรองจากผู้เชี่ยวชาญ',gold:Object.fromEntries(Object.entries(gold).sort(([a],[b])=>a.localeCompare(b))) };
if(process.argv.includes('--dry')){console.log(JSON.stringify(reference,null,2));process.exit(0);}
fs.writeFileSync('src/lib/evaluation-gold.generated.js','// Generated by scripts/build-evaluation-gold.mjs; do not edit by hand.\nexport const EVALUATION_REFERENCE = '+JSON.stringify(reference,null,2)+';\n');
fs.writeFileSync(`docs/evaluation/gold-reference-${CUTOFF}.json`,JSON.stringify(reference,null,2)+'\n');
fs.writeFileSync(`docs/evaluation/catch-derived-${CUTOFF}.json`,JSON.stringify(catches,null,2)+'\n');
console.log(`Generated ${Object.keys(gold).length} Gold answers; ${catches.recordCount} primary records, ${catches.individuals} fish, ${catches.fishWeight} kg fish-only. SHA256 ${hash}`);
