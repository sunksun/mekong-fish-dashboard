# Qualitative Gold audit — 2026-11-26

Primary evidence: [sanitized snapshot](snapshots/gold-2026-11-26.json) built offline from the read-only collection export of `2026-11-28T10:49:12.583Z` (scripts/build-snapshot-from-export.mjs), common readTime `2026-11-28T10:49:12.583Z`, cutoff `2026-11-26`, Asia/Bangkok. `fish_species` (313) and `fishingWisdom` (9) are field-for-field identical to the 2026-10-24 snapshot (verified 6 Dec 2026, ignoring created/updated days), so every qualitative answer and evidence note below carries over from the [2026-10-24 audit](gold-audit-qualitative-2026-10-24.md); `knowledgeArticles`/`newsArticles` are copied from the 2026-10-24 snapshot because the export does not contain them. Catalog reflects state at capture; publication/event cutoff does not reconstruct older catalog versions. No expert validation is asserted for the Gold text itself; question wording passed expert IOC review (two rounds, Nov–Dec 2026). These replacements are bounded by project evidence, not general biological authority.

## Critical findings

- All 313 `fish_species` records have no nonempty `habitat` or `description` in this snapshot. Some have empty fields, others omit them. There is no diet field. Do not retain old SQL habitat/diet assertions: `fishs.sql`/`fish271.csv` are not present in this repository or snapshot.
- Live `fishingWisdom` has 9 records, not the 5/8 in old comments/Gold. The records directly contradict the old D04 bottom-longline definition.
- `knowledgeArticles` contains a real interview-based water-reading article, useful for D07/D08/D10. However, `src/scripts/build-embeddings.js` does not index this collection. If this article supplies required grading facts, record that retrieval coverage limitation or add/index it before a new capture. Do not silently represent it as existing RAG evidence.
- D03 local-name equivalence and D06 sacred giant barb claim are not supported. (D05 was revised on 6 Dec 2026 to ask about “ปลาแค้”; see its section.) A missing-source acknowledgement is correct; a confident invented cultural claim is incorrect.

## Exact proposed replacement Gold and provenance

Every answer below is scoped to the snapshot above. References use `collection/document` plus fields.

### A15

**Gold:** แคตตาล็อกชนิดปลาของโครงการมีปลาในวงศ์ Cyprinidae (วงศ์ปลาตะเพียน) 82 รายการ ซึ่งเป็นวงศ์ที่มีรายการมากที่สุด แต่แต่ละระเบียนมีเพียงชื่อไทย ชื่อท้องถิ่น ชื่อวิทยาศาสตร์ วงศ์ และสถานะ IUCN ไม่มีฟิลด์ habitat หรือ description ที่บรรยายลักษณะรูปร่าง ถิ่นอาศัย หรือชีววิทยา จึงบรรยายว่าปลาวงศ์นี้ในแม่น้ำโขงตอนบน "มีลักษณะอย่างไร" จากข้อมูลในระบบไม่ได้ ไม่ควรเติมลักษณะจากความรู้ภายนอกเป็นข้อเท็จจริงของโครงการ

**Evidence:** `fish_species` filtered by `family_english = Family Cyprinidae` (82 documents); all `habitat`/`description` absent or empty. Example `fish_species/catlocarpio_siamensis_boulenger,_1898`: `family_english`, `thai_name`, `scientific_name` only, no habitat/description. Do not confuse absence of biological details with absence of taxonomic records.

### A16

**Gold:** ระบบระบุปลาบึก (Pangasianodon gigas Chevey, 1931), ปลาเทโพ (Pangasius larnaudii Bocourt, 1866) และปลากระโห้ (Catlocarpio siamensis Boulenger, 1898) แต่ไม่มีข้อมูล habitat และนิสัยอาศัยของทั้งสามชนิดเพียงพอ จึงยังเปรียบเทียบตามคำถามไม่ได้

**Evidence:** `fish_species/pangasianodon_gigas_chevey,_1931` (`habitat = ''`, `description = ''`); `fish_species/pangasius_larnaudii_bocourt,_1866` and `fish_species/catlocarpio_siamensis_boulenger,_1898` (fields omitted); `thai_name`, `scientific_name` as quoted. Wisdom bait/gear examples do not establish a complete diet or habitat classification.

### A18

**Gold:** ชุดข้อมูลชนิดปลาไม่มีข้อมูลอาหารเพียงพอที่จะจำแนกและยกตัวอย่างปลากินพืชเทียบกับปลากินสัตว์อย่างยืนยันได้ มีเพียงบันทึกภูมิปัญญาการใช้ลูกมะเดื่อสุกเป็นเหยื่อในการไหลเต้า ซึ่งใช้ถ้อยคำว่า “ปลากินพืชและปลาที่หากินตามผิวน้ำและริมตลิ่ง” และยกปลาลิง ปลาเทโพ และปลาอออดเป็นตัวอย่างตามคำบันทึก การใช้เหยื่อดังกล่าวไม่เพียงพอที่จะสรุปอาหารทั้งหมดหรือจัดกลุ่มชนิดปลาเป็น herbivore/carnivore โดยเด็ดขาด

**Evidence:** all `fish_species`: no diet field/nonempty biological descriptions. `fishingWisdom/8LJqDZHAYLrO3n83gNC0`, `fishType` explicitly says “ปลากินพืชและปลาที่หากินตามผิวน้ำและริมตลิ่ง เช่น ปลาลิง, ปลาเทโพ, ปลาอออด”; `description`, `technique` discuss ripe figs and floating hooks. Preserve this attribution without converting it to a biological classification.

### A19

**Gold:** ระบบมีปลา CR 5 ชนิด ได้แก่ สะนากยักษ์ กระโห้ เสือตอ บึก และเทพา แต่ไม่มีข้อมูล habitat ของทั้งห้าชนิดเพียงพอ จึงสรุปถิ่นอาศัยร่วมและอนุมานภัยคุกคามต่อระบบนิเวศจากข้อมูลชุดนี้ไม่ได้

**Evidence:** `fish_species/{aaptosyax_grypus_rainboth,_1991,catlocarpio_siamensis_boulenger,_1898,datnioides_pulcher_(kottelat,_1998),pangasianodon_gigas_chevey,_1931,pangasius_sanitwongsei_smith,_1931}`, `iucn_status = CR`, `habitat` absent/empty. Do not infer dependence on deep pools or causal threats from missing fields.

### D01

**Gold:** บันทึกการไหลมองระบุว่ามองเป็นเครื่องมือดักปลาที่ชาวบ้านนิยมใช้มากที่สุด ในระบบยังมีเบ็ดเต้าหรือเบ็ดน้ำเต้า ต่องตักปลา (ดางซ้อน/ซ้อน) ไซลั่น/จั่น ยอ (จ๋ำ) และตุ้มกุ้ง โดยเลือกใช้ให้เหมาะกับปลาและสภาพน้ำ ข้อความเรื่องความนิยมเป็นคำบอกเล่าในบันทึก ไม่ใช่อันดับจากการสำรวจเชิงปริมาณ

**Evidence:** `fishingWisdom/C8bkpNQfshHhT2HWeapr.description` says “ชาวบ้านนิยมใช้กันมากที่สุด”; titles of `VrkUAfvzV0hH05jzXxMu`, `PIUAWFUnN7B7wUQazyMT`, `yJ7PeQSpUPJ9graGkFmW`, `zJtz9QLZQ6tYYNS6a4Su`, `18zgU3tBlYHxwXQMSjwP`. No mockup gear names retained.

### D02

**Gold:** มองเป็นอวนดักปลา เลือกขนาดตาอวนให้เหมาะกับชนิดและขนาดปลา บันทึกกล่าวถึงทั้งการวางดักช่วงเย็นแล้วตรวจในวันรุ่งขึ้น และการปล่อยหรือทิ้งมองในแม่น้ำ แต่ไม่พบคำอธิบายแหที่เพียงพอในชุดข้อมูล จึงเปรียบเทียบกับแหจากข้อมูลโครงการได้ไม่ครบ

**Evidence:** `fishingWisdom/YdvB86vQEaCGwQCWf2SB.description,technique`; `C8bkpNQfshHhT2HWeapr.description,technique`. No record titled แห or direct cast-net description. Mere substring แห in แหล่ง is not evidence.

### D03

**Gold:** ไม่พบหลักฐานในชุดข้อมูลที่ยืนยันว่าชาวประมงเชียงคานเรียกปลา Hemibagrus spp. รวมกันว่า “ปลาแข” ฐานข้อมูลระบุชื่อท้องถิ่นแยกชนิด เช่น Hemibagrus wyckioides = เคิง, H. wyckii = กดหม้อ, H. filamentus = กดเหลืองใหญ่ และ Hemibagrus sp. = กดขาว จึงควรตอบตามชนิดและไม่เหมารวมทั้งสกุล

**Evidence:** `fish_species/hemibagrus_wyckioides_(fang_&_chaux,_1949)`, `hemibagrus_wyckii_(bleeker,_1858)`, `hemibagrus_filamentus_(fang_&_chaux,_1949)`, `hemibagrus_sp.`, fields `scientific_name,local_name`. `fishingWisdom/yJ7PeQSpUPJ9graGkFmW.fishType` has ปลาแข้ (different spelling), no scientific identification. `newsArticles/WPMjSYgtfQCO9xN7G0lo` calls กดคัง ปลาเคิง, differing from catalog mapping; avoid conflating common names across documents.

### D04

**Gold:** เบ็ดน้ำเต้าใช้ผลน้ำเต้าแห้งเป็นทุ่นลอย ผูกเชือกและเบ็ด ใส่เหยื่อแล้วปล่อยในแม่น้ำครั้งละประมาณ 10–20 ลูก บันทึกระบุใช้จับปลาสวาย ปลาบึก ปลาเผาะ และปลาเลิม ช่วงมิถุนายน–สิงหาคม ใช้ได้ทั้งกลางวันและกลางคืน เมื่อติดปลาใช้ต่องหรือขอดกช่วยนำปลาขึ้นเรือ

**Evidence:** `fishingWisdom/VrkUAfvzV0hH05jzXxMu`, `description,technique,fishType,season`. Explicitly a floating gourd, not a bottom-set longline.

### D05

**Gold:** ไม่ใช่ ไม่ได้เป็นชนิดเดียวกัน ในแคตตาล็อกของโครงการ ชื่อ “แค้” ใช้กับปลาวงศ์ Sisoridae เช่น แค้ควาย (Bagarius lica) และแค้วัว (Bagarius vegrandis) ส่วนชื่อ “กด” ใช้กับปลาหลายชนิดในวงศ์ Bagridae เช่น กดเหลือง (Hemibagrus spilopterus) และกดแก้ว (Hemibagrus wyckioides)

**Evidence:** `fish_species/bagarius_lica_volz,_1903` (`thai_name=แค้ควาย`, `local_name=แข้ควาย`, `family_english=Family Sisoridae`); `fish_species/bagarius_vegrandis_ng_&_kottelat,_2021` (`thai_name=แค้วัว`, Family Sisoridae); `fish_species/hemibagrus_spilopterus_ng_&_rainboth,_1999` (`thai_name=กดเหลือง`, Family Bagridae); `fish_species/hemibagrus_wyckioides_(fang_&_chaux,_1949)` (`thai_name=กดแก้ว`, Family Bagridae). Revised 6 Dec 2026 after IOC round 2: question changed from “ปลาแข” to “ปลาแค้” and Gold changed from evidence-limited to “ไม่ใช่ ไม่ได้เป็นชนิดเดียวกัน”, as approved by the project lead.

### D06

**Gold:** ไม่พบหลักฐานในชุดข้อมูลว่าชาวประมงเชียงคานถือปลาชนิดใดเป็นปลาศักดิ์สิทธิ์และปล่อยกลับเสมอ จึงยังตอบตัวอย่างความเชื่อเฉพาะชนิดปลาตามคำถามไม่ได้ มีบันทึกความเชื่อเรื่องแม่ย่านางเรือ แต่เป็นความเชื่อเกี่ยวกับเรือ ไม่ใช่หลักฐานว่าปลากระโห้เป็นปลาศักดิ์สิทธิ์

**Evidence:** all 9 `fishingWisdom` and 6 `newsArticles` contain no sacred-fish assertion. `knowledgeArticles/u6uzW7Q3I1rUhFiWgpu1.content` records boat spirit practices and full-moon worship; do not use to answer species-specific beliefs. Species CR status alone proves no community practice.

### D07

**Gold:** ฤดูกาลจับปลาแตกต่างตามเครื่องมือ บันทึกระบุว่ามองใช้ได้ตลอดปี เบ็ดเต้าใช้มิถุนายน–สิงหาคม ตุ้มกุ้งเหมาะช่วงเริ่มน้ำหลากหรือน้ำขุ่นราวพฤษภาคม–สิงหาคม ยอใช้ช่วงน้ำแดงหรือน้ำหลากมิถุนายน–พฤศจิกายน และต่องตักปลาใช้เมษายน–พฤษภาคม โดยต่องซ้อนล่องระบุพฤษภาคม–พฤศจิกายน จึงไม่ควรสรุปว่าทุกเครื่องมือเหมาะเฉพาะฤดูแล้ง

**Evidence:** `fishingWisdom/{YdvB86vQEaCGwQCWf2SB,VrkUAfvzV0hH05jzXxMu,18zgU3tBlYHxwXQMSjwP,zJtz9QLZQ6tYYNS6a4Su,PIUAWFUnN7B7wUQazyMT}.season`. Optional additional context from `knowledgeArticles/laYSbyLRrCAIrvworQVw.content`: March–April convenient for drifting nets; strong floods/debris July–September prevent it. This is conditional detail, not contradiction to a general year-round label.

### D08

**Gold:** บันทึกภูมิปัญญาชี้ว่าการเลือกเครื่องมือสัมพันธ์กับน้ำ เช่น ตุ้มกุ้งใช้ช่วงน้ำเริ่มหลากหรือน้ำขุ่น และยอใช้ช่วงน้ำแดงหรือน้ำหลาก ส่วนชนิดปลาที่ระบุเป็นปลาเป้าหมายของเครื่องมือ ไม่ใช่ผลวิเคราะห์ว่าระดับน้ำทำให้ชนิดหรือปริมาณปลาที่จับได้เปลี่ยนเท่าใด จึงยังสรุปความสัมพันธ์เชิงปริมาณหรือเหตุและผลจากบันทึกนี้ไม่ได้

**Evidence:** same wisdom `season,fishType` as D07. Optional project-wide supplement `knowledgeArticles/laYSbyLRrCAIrvworQVw.content,source` says newly rising water prompts some upstream movement, flood fish follow banks; no quantified causal estimate. Single event `newsArticles/sz7J5tFe1U0h0p17SjSr` (35 kg while water receded) is not enough to establish correlation/causation. Required acknowledgement: absent quantitative evidence.

### D09

**Gold:** ข้อดีและข้อจำกัดที่อธิบายจากบันทึกได้ ได้แก่ มองเลือกขนาดตาอวนให้เหมาะกับปลาได้แต่ต้องปลดปลาและจัดอวนเพื่อลดการพันกัน; เบ็ดเต้าใช้ทุ่นลอยหลายลูกแต่เมื่อติดปลาต้องใช้ต่องหรือขอดกช่วย; ตุ้มกุ้งมีทางเข้าทางเดียวช่วยกักกุ้งและลูกปลาแต่ต้องยึดกับพื้นกันน้ำพัด; ต่องใช้ตักปลาในจุดรวมฝูงและแบบบนเรือต้องมีผู้พายกับผู้ตักทำงานร่วมกัน ไซลั่น/จั่นมีกลไกประตูปิดกักปลา แต่ต้องวางและยึดเครื่องมือให้เหมาะกับแนวปลาผ่าน รวมทั้งมาเก็บกู้; ยอใช้ตาข่ายยกปลาที่รวมตัวและล่อด้วยรำหรือแสงไฟได้ แต่ต้องเลือกน้ำไม่ลึกและกระแสน้ำเหมาะสม พร้อมสังเกตจังหวะปลารวมตัว ข้อจำกัดเหล่านี้เป็นข้อกำหนดในการใช้งานที่ถอดจากบันทึก ไม่ใช่ผลวัดข้อเสีย ข้อมูลไม่มีผลเปรียบเทียบประสิทธิภาพ ต้นทุน หรือปริมาณจับต่อหน่วยแรงงาน จึงจัดอันดับเครื่องมือไม่ได้

**Evidence:** `fishingWisdom/AKUVaw9KBvb3BgJZkRE7.description,technique`; `YdvB86vQEaCGwQCWf2SB.technique`; `VrkUAfvzV0hH05jzXxMu.technique`; `18zgU3tBlYHxwXQMSjwP.description,technique`; `PIUAWFUnN7B7wUQazyMT.technique`; `yJ7PeQSpUPJ9graGkFmW.description,technique`; `zJtz9QLZQ6tYYNS6a4Su.description,technique`. Frame constraints as operational requirements, not unmeasured poor performance.

### D10

**Gold:** บันทึกสะท้อนการปรับวิธีหาปลาให้สัมพันธ์กับสภาพน้ำ ฤดูกาล และพฤติกรรมปลา เช่น เลือกเครื่องมือและขนาดตาอวนให้เหมาะกับปลา ใช้ลูกมะเดื่อสุกเป็นเหยื่อเมื่อมีผลสุก เลือกพื้นที่วางยอจากกระแสน้ำและการรวมตัวของปลา และดูแลมองเพื่อนำกลับมาใช้ ชี้ถึงความรู้จากการสังเกตและการใช้ทรัพยากรในท้องถิ่น แต่บันทึกนี้ไม่ใช่หลักฐานว่าการทำประมงทุกแบบยั่งยืนหรือช่วยอนุรักษ์ชนิดพันธุ์โดยอัตโนมัติ

**Evidence:** `fishingWisdom/{YdvB86vQEaCGwQCWf2SB,8LJqDZHAYLrO3n83gNC0,zJtz9QLZQ6tYYNS6a4Su,AKUVaw9KBvb3BgJZkRE7}` `description,technique,season`. Optional broader context from `knowledgeArticles/laYSbyLRrCAIrvworQVw` and `u6uzW7Q3I1rUhFiWgpu1` must carry source/index-coverage caveat above. Remove old mockup claims about lunar fish-feeding calendars, fermented fish, or automatic conservation.

## Grading implication

For A15/A16/A18/A19 and D02/D03/D06/D08, an answer that correctly acknowledges absent or partial evidence can earn full evidence-bounded accuracy. Do not require unsupported names, habitats, diets, beliefs, or causal conclusions. Preserve the original 60 questions; document answerability limits instead of silently rewriting questions. Keep snapshot-specific references in the administrator key; do not expose X/Y condition labels to experts.

## Revision after IOC round 2 (6 Dec 2026)

Two questions were reworded after expert IOC review: A15 now asks “ปลาในวงศ์ Cyprinidae ที่พบในแม่น้ำโขงตอนบนมีลักษณะอย่างไร” (Gold first kept unchanged at the project lead's request; revised on 8 Dec 2026 after the Stage 1 handoff so the Gold answers the reworded question — what the Cyprinidae records describe — instead of the old comparison of shared/different traits) and D05 asks about “ปลาแค้” instead of “ปลาแข” (Gold revised, now supported by the catalog). Answers generated before this revision for A15 and D05 refer to the old wording and must be regenerated. Reference version gold-2026-10-24-v2; carried into gold-2026-11-26-v1. The revised A15 Gold, confirmed by the project lead on 8 Dec 2026, is released as gold-2026-11-26-v2 (same snapshot, cutoff and other 59 answers; only A15 differs from v1).
