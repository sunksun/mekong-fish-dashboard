# Gold audit C01–C15 — frozen actual-data snapshot

Cutoff: 2026-10-24 Asia/Bangkok; single transaction readTime: 2026-10-24T12:13:54.998Z.

Primary sources: [snapshot](snapshots/gold-2026-10-24.json), [derived evidence including exact document IDs and fields](environment-derived-2026-10-24.json), [water-level thresholds](../../src/lib/water-alerts.js), [threshold constants](../../src/lib/research-report-helpers.js), [quality implementation](../../src/lib/water-quality-helpers.js). All assertions are about these frozen project records, not independently verified external biological standards.

## Scope and data quality

Environmental date filter 2024-01-01 ≤ day ≤ 2026-10-24. Water levels: 1,035 documents, 1,018 distinct days, 10 duplicate-day groups (17 surplus documents) during January 2026. Some values conflict; no authoritative preferred document exists in snapshot. Use arithmetic mean within each day for seasonal summaries, explicitly documented, rather than silently discarding records. Extrema and threshold-day counts unaffected. Series has every calendar day through cutoff.

Quality: 103 documents total; retain only waterbody=แม่น้ำโขง, stationId=H011903, stationName=แม่น้ำโขง ที่ อ. เชียงคาน จ. เลย (35 docs). Exclude 35 แม่น้ำเลย and 33 rows with dates in waterbody/stationName fields; do not infer station from numeric similarity. Do not merge malformed rows or double count them. No duplicate dates in retained series. J6Osued2jEUmbUpzMrwo (2025-09-08) has no numeric measurements; As also absent for 8zMclRPGTv2Jeirfs5Qa (2025-07-21). Do not impute zeros. Actual last quality measurement 2026-09-14, before common cutoff. Source field units are not stored per record; quote dashboard schema units and avoid asserting external calibration provenance.

## Proposed replacements and scoring acceptance

Full credit: core numerical facts rounded to displayed precision, correct scope and material caveats; accept equivalent dates/Thai years and scientifically cautious wording. Partial credit: correct core fact but missing scope or caveat; zero: wrong core value, wrong station, fabricated observations, or claimed causal evidence absent from data. Do not require verbatim phrasing. C02 must use14.5; C12 must distinguish question14.0 from app14.5. C06/C07 accept correct extreme month without interpreting monthly mean. C15 full credit requires refusing unsupported natural-baseline and increasing-volatility assertions.

### C01

16.0 เมตร เป็นระดับวิกฤตที่ระบบกำหนด (CHIANG_KHAN_THRESHOLDS.FLOOD_LEVEL และ criticalLevel ในข้อมูลระดับน้ำ) ไม่อ้างว่าได้ตรวจยืนยันมาตรฐาน MRC ภายนอกในรอบนี้

### C02

14.5 เมตร ตาม WARNING_WATER_LEVEL/CHIANG_KHAN_THRESHOLDS.ALARM_LEVEL ในระบบ ณ วันตัดข้อมูล 24 ตุลาคม 2569; เฉลยเดิม 14.0 เมตรไม่ตรงกับระบบปัจจุบัน

### C03

สูงสุด 16.34 เมตร วันที่ 14 กันยายน 2567 ในข้อมูลวันที่ 1 มกราคม 2567–24 ตุลาคม 2569 (waterLevels/Bdvge2mD3kFtU2yv1mkf currentLevel, day)

### C04

ต่ำสุด 2.85 เมตร วันที่ 7 พฤษภาคม 2567 ในข้อมูลวันที่ 1 มกราคม 2567–24 ตุลาคม 2569 (waterLevels/NeeMj8c8wcW2QTMB52la currentLevel, day)

### C05

มี 6 พารามิเตอร์: pH (ไม่มีหน่วย), dissolvedOxygen/DO (mg/L), temperature (°C), tss/TSS (mg/L), ec/EC (µS/cm), arsenic/As (mg/L) ตาม schema และหน่วยที่ระบบใช้; ข้อมูลสถานีโขง H011903 มี 35 รายการ แต่มีตัวเลข pH/DO/temperature/TSS/EC เพียง 34 รายการ และ As 33 รายการ ไม่ควรถือว่าทุกรายการตรวจครบ

### C06

เดือนกันยายน 2567 เป็นเดือนที่มีค่าสูงสุดรายวัน 16.34 เมตร (14 กันยายน 2567); คำตอบนี้ใช้จุดสูงสุดรายวัน ไม่ใช่จัดอันดับค่าเฉลี่ยรายเดือน

### C07

เดือนพฤษภาคม 2567 เป็นเดือนที่มีค่าต่ำสุดรายวัน 2.85 เมตร (7 พฤษภาคม 2567); ไม่ใช่จัดอันดับค่าเฉลี่ยรายเดือน

### C08

มีเฉพาะเดือนกันยายน 2567 ที่ระดับน้ำ ≥16.0 เมตร: 13 กันยายน 16.27 เมตร และ 14 กันยายน 16.34 เมตร รวม 2 วัน จากข้อมูล 1 มกราคม 2567–24 ตุลาคม 2569 จำนวน 1,018 วันที่มีบันทึก

### C09

สถานีแม่น้ำโขง H011903 มี pH ตัวเลข 34 ครั้ง ระหว่าง 15 มกราคม 2567–14 กันยายน 2569 ช่วง 7.33–8.46 เฉลี่ย 7.96 ทุกค่าผ่านช่วง pH 6.0–9.0 ที่ระบบใช้ จึงไม่พบค่าผิดเกณฑ์นี้ในตัวอย่างที่วัด ไม่สรุปว่าปลาทุกชนิดเหมาะสมหรือปลอดภัยตลอดเวลา; รายการ 8 กันยายน 2568 ไม่มีค่าตรวจ

### C10

DO ของสถานีแม่น้ำโขง H011903 จำนวน 34 ค่าที่วัด ช่วง 6.70–9.15 mg/L เฉลี่ย 7.92 mg/L ทุกค่ามากกว่า 5.0 mg/L ตามเกณฑ์ระบบ; ไม่แทนข้อมูลวันที่ไม่ได้ตรวจ และรายการ 8 กันยายน 2568 ไม่มีค่า DO

### C11

ใช้ฤดูฝน มิ.ย.–ต.ค. และฤดูแล้ง พ.ย.–พ.ค. ตามคำถาม ข้อมูล 1 ม.ค. 2567–24 ต.ค. 2569 มี 1,018 วันที่บันทึก เฉลี่ยค่าภายในวันซ้ำก่อนให้แต่ละวันน้ำหนักเท่ากัน: ฝน 442 วัน เฉลี่ย 9.12 เมตร แล้ง 576 วัน เฉลี่ย 4.92 เมตร ต่าง 4.19 เมตร; ปี 2569 ยังไม่ครบปี เป็นการเปรียบเทียบช่วงที่มีข้อมูล ไม่ใช่เหตุพิสูจน์อิทธิพลฤดูกาล

### C12

ตามเกณฑ์ในคำถาม ≥14.0 เมตร พบ 18 วันจาก 1,018 วันที่มีบันทึก (1.77%): ส.ค.2567 8 วัน ก.ย.2567 7 วัน ก.ค.2568 3 วัน; ถ้าใช้เกณฑ์เตือนปัจจุบันของระบบ ≥14.5 เมตร พบ 8 วัน (รวมวันวิกฤต 2 วัน) ยังสรุปผลเชิงสาเหตุต่อการจับปลาไม่ได้จากการนับระดับน้ำ ต้องวิเคราะห์ข้อมูลจับปลาที่จับคู่วัน/พื้นที่และปัจจัยร่วม

### C13

เฉพาะสถานีโขง H011903 และฤดูฝน มิ.ย.–ต.ค./แล้ง พ.ย.–พ.ค.: pH/DO มีค่าตัวเลขฝน 11 ครั้ง แล้ง 23 ครั้ง; pH เฉลี่ยฝน 7.72 เทียบแล้ง 8.07; DO เฉลี่ยฝน 7.46 เทียบแล้ง 8.14 mg/L ทั้งสองต่ำกว่าในฤดูฝนในชุดนี้ แต่ไม่ได้พิสูจน์ว่าตะกอนหรือสารอินทรีย์เป็นสาเหตุ และไม่ใช่การวัดต่อเนื่องตลอดปี

### C14

ตามเกณฑ์ที่ระบบใช้ TSS เกิน 25 mg/L จำนวน 18/34 ครั้ง และเกินระดับยกระดับวิกฤตโครงการ >100 mg/L 9 ครั้ง สูงสุด 2,053.7 mg/L วันที่ 16 ก.ย.2567; เฉลี่ยฝน 476.26 เทียบแล้ง 28.71 mg/L ส่วน As มีค่า 33 ครั้ง เกิน 0.01 mg/L 4 ครั้ง (16 ก.ย.2567 0.0365; 18 ส.ค.2568 0.0108; 17 ส.ค.2569 0.01605; 14 ก.ย.2569 0.0114 mg/L) โดยเกิน >0.02 จำนวน 1 ครั้ง จึงควรติดตามทั้งสอง ไม่อ้างว่าน้ำดื่มเป็นเกณฑ์ผลต่อปลา และยังจัดอันดับผลต่อความหลากหลายทางชีวภาพหรือพิสูจน์ผลกระทบจากข้อมูลนี้ไม่ได้

### C15

ข้อมูลทั้งหมดจริงครอบคลุม 1 ม.ค.2567–24 ต.ค.2569 (34 เดือนปฏิทิน โดยเดือนสุดท้ายยังไม่เต็ม) ไม่ใช่ 30 เดือน หากตีความ 30 เดือนปฏิทินล่าสุดถึงวันตัดข้อมูล จะเป็น 1 พ.ค.2567–24 ต.ค.2569 จำนวน 897 วันที่มีข้อมูล ช่วงสูงสุด-ต่ำสุดรายปีในชุดเต็ม: 2567 2.85–16.34 (พิสัย13.49) เมตร; 2568 3.53–15.04 (11.51) เมตร; 2569 ถึงวันตัด 3.88–13.92 (10.04) เมตร พิสัยไม่แสดงการเพิ่มต่อเนื่อง และปี2569ไม่ครบปี จึงสรุปว่าผันผวนเพิ่มขึ้นไม่ได้ อีกทั้งไม่มีชุดฐานธรรมชาติ/ข้อมูลก่อนปรับเปลี่ยนลำน้ำที่เทียบเคียง จึงไม่สามารถเทียบกับรูปแบบธรรมชาติหรือระบุสาเหตุได้

## Removed unsupported claims

Removed old 32-sample quality totals, 19-month level coverage, mockup-derived values, WHO-drinking-water-to-fish inference, causal sediment explanation, “safe for fish all year”, and natural-baseline inference. Old rainfall/season boundaries must not be borrowed from helper defaults if they differ from C11 explicit Jun–Oct. C14 is a screening description under project thresholds, not a validated ranking of ecological harms.
