// Fixed 60-question instrument; Gold is generated from one frozen server snapshot.
import { EVALUATION_REFERENCE } from './evaluation-gold.generated.js';
export { EVALUATION_REFERENCE };

const QUESTIONS = [
  {
    "id": "A01",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลาบึกมีชื่อวิทยาศาสตร์ว่าอะไร"
  },
  {
    "id": "A02",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลาแขยงจัดอยู่ในวงศ์อะไร"
  },
  {
    "id": "A03",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลาสวายมีชื่อท้องถิ่นอะไรบ้าง"
  },
  {
    "id": "A04",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลาเทโพมีชื่อวิทยาศาสตร์ว่าอะไร"
  },
  {
    "id": "A05",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลากระโห้มีชื่อวิทยาศาสตร์ว่าอะไร"
  },
  {
    "id": "A06",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลากระโห้มีสถานะการอนุรักษ์ IUCN ระดับใด"
  },
  {
    "id": "A07",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "easy",
    "question": "ปลาตะเพียนขาวจัดอยู่ในวงศ์อะไร และมีชื่อวิทยาศาสตร์ว่าอะไร"
  },
  {
    "id": "A08",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาที่มีสถานะ IUCN เป็น CR ในแม่น้ำโขงที่บันทึกในระบบมีชนิดใดบ้าง"
  },
  {
    "id": "A09",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาในวงศ์ Pangasiidae ที่บันทึกไว้ในระบบมีชนิดใดบ้าง"
  },
  {
    "id": "A10",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาที่มีสถานะ IUCN ระดับ EN (Endangered) ในระบบมีกี่ชนิด และชนิดใดบ้าง"
  },
  {
    "id": "A11",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลากระโห้และปลาบึกมีสถานะ IUCN เหมือนหรือต่างกัน อย่างไร"
  },
  {
    "id": "A12",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาชนิดใดในระบบที่จัดอยู่ในวงศ์ Siluridae และมีลักษณะ habitat เป็นอย่างไร"
  },
  {
    "id": "A13",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาที่จับได้มากที่สุดในฐานข้อมูล (ปลาน้ำฝาย) จัดอยู่ในวงศ์อะไร และมีชื่อวิทยาศาสตร์ว่าอะไร"
  },
  {
    "id": "A14",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "medium",
    "question": "ปลาในวงศ์ Cyprinidae ที่บันทึกในระบบ มีจำนวนกี่ชนิด และชนิดใดมีสถานะ threatened (CR/EN/VU)"
  },
  {
    "id": "A15",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "ปลาในวงศ์ Cyprinidae ที่พบในแม่น้ำโขงตอนบนมีลักษณะร่วมและต่างกันอย่างไร"
  },
  {
    "id": "A16",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "เปรียบเทียบ habitat และนิสัยอาศัยของปลาบึก ปลาเทโพ และปลากระโห้ จากข้อมูลในระบบ"
  },
  {
    "id": "A17",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "ปลาที่มีสถานะ threatened (CR, EN หรือ VU) ในระบบมีกี่ชนิดรวมกัน และสัดส่วนเทียบกับปลาทั้งหมดในฐานข้อมูลเป็นอย่างไร"
  },
  {
    "id": "A18",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "อธิบายความแตกต่างระหว่างปลากินพืช (herbivore) กับปลากินสัตว์ (carnivore) ในแม่น้ำโขง โดยยกตัวอย่างชนิดปลาจากฐานข้อมูลของโครงการ"
  },
  {
    "id": "A19",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "วิเคราะห์ว่าปลาที่ใกล้สูญพันธุ์ขั้นวิกฤต (CR) ในระบบมี habitat ร่วมกันอย่างไร และสิ่งนี้บอกอะไรเกี่ยวกับภัยคุกคามต่อระบบนิเวศแม่น้ำโขง"
  },
  {
    "id": "A20",
    "category": "A",
    "categoryLabel": "ข้อมูลชนิดปลา",
    "difficulty": "hard",
    "question": "วงศ์ปลา (family) ใดที่มีจำนวนชนิดมากที่สุดในฐานข้อมูลโครงการ มีกี่ชนิด และมีชนิดใดที่มีสถานะ threatened บ้าง"
  },
  {
    "id": "B01",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "easy",
    "question": "ในโครงการมีบันทึกการจับปลากี่ครั้ง"
  },
  {
    "id": "B02",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "easy",
    "question": "ปลาชนิดใดที่จับได้จำนวนตัวมากที่สุดในฐานข้อมูล"
  },
  {
    "id": "B03",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "easy",
    "question": "มีปลารวมทั้งหมดกี่ตัวที่บันทึกในฐานข้อมูลโครงการ"
  },
  {
    "id": "B04",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "easy",
    "question": "น้ำหนักปลารวมทั้งหมดในฐานข้อมูลโครงการมีเท่าไหร่"
  },
  {
    "id": "B05",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "easy",
    "question": "ปลาตะเพียนทรายถูกบันทึกว่าจับได้กี่ตัวในฐานข้อมูล"
  },
  {
    "id": "B06",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "medium",
    "question": "ปลา 5 อันดับแรกที่จับได้มากที่สุด (นับจำนวนตัว) มีชนิดใดบ้าง"
  },
  {
    "id": "B07",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "medium",
    "question": "ปลาตะกากปรากฏในบันทึกการจับปลากี่ครั้ง (จำนวน records)"
  },
  {
    "id": "B08",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "medium",
    "question": "น้ำหนักเฉลี่ยต่อตัวของปลาทั้งหมดในฐานข้อมูลคำนวณได้เท่าไหร่"
  },
  {
    "id": "B09",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "medium",
    "question": "จำนวนตัวปลาเฉลี่ยต่อการบันทึก 1 ครั้งในฐานข้อมูลเป็นเท่าไหร่"
  },
  {
    "id": "B10",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "medium",
    "question": "เดือนใดที่มีจำนวนบันทึกการจับปลาสูงสุดในฐานข้อมูล"
  },
  {
    "id": "B11",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "hard",
    "question": "เปรียบเทียบจำนวนบันทึกการจับปลาในแต่ละปี ว่ามีแนวโน้มเพิ่มขึ้นหรือลดลง และปีใดมีมากที่สุด"
  },
  {
    "id": "B12",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "hard",
    "question": "เครื่องมือประมงชนิดใดที่พบบ่อยที่สุดในบันทึก และมีสัดส่วนเท่าไหร่เมื่อเทียบกับเครื่องมือทั้งหมด"
  },
  {
    "id": "B13",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "hard",
    "question": "สถานที่จับปลาที่มีจำนวนบันทึกมากที่สุด 3 อันดับแรกคือที่ใด และมีจำนวนครั้งเท่าไหร่"
  },
  {
    "id": "B14",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "hard",
    "question": "ปลา 5 อันดับแรกที่จับได้มากที่สุดโดยนับจำนวนตัว กับ 5 อันดับแรกโดยนับน้ำหนักรวม มีความแตกต่างกันอย่างไร และสิ่งนี้บอกอะไรเกี่ยวกับขนาดของปลาแต่ละชนิด"
  },
  {
    "id": "B15",
    "category": "B",
    "categoryLabel": "สถิติการจับปลา",
    "difficulty": "hard",
    "question": "วิเคราะห์รูปแบบฤดูกาลของการจับปลา ว่าฤดูใด (ฝน/แล้ง) มีการจับปลามากกว่า และปลาชนิดใดที่จับได้เป็นหลักในแต่ละฤดู"
  },
  {
    "id": "C01",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "easy",
    "question": "ระดับตลิ่งวิกฤตของแม่น้ำโขงที่เชียงคานอยู่ที่กี่เมตร"
  },
  {
    "id": "C02",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "easy",
    "question": "ระดับน้ำเตือนภัย (Warning level) ของแม่น้ำโขงที่เชียงคานอยู่ที่กี่เมตร"
  },
  {
    "id": "C03",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "easy",
    "question": "ระดับน้ำโขงที่เชียงคานสูงสุดที่บันทึกในระบบอยู่ที่กี่เมตร และเกิดขึ้นเมื่อใด"
  },
  {
    "id": "C04",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "easy",
    "question": "ระดับน้ำโขงที่เชียงคานต่ำสุดที่บันทึกในระบบอยู่ที่กี่เมตร และเกิดขึ้นเมื่อใด"
  },
  {
    "id": "C05",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "easy",
    "question": "ระบบตรวจวัดคุณภาพน้ำในโครงการวัดพารามิเตอร์อะไรบ้าง"
  },
  {
    "id": "C06",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "medium",
    "question": "เดือนใดที่ระดับน้ำโขงที่เชียงคานสูงสุดในช่วงที่บันทึกไว้ในระบบ"
  },
  {
    "id": "C07",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "medium",
    "question": "เดือนใดที่ระดับน้ำโขงที่เชียงคานต่ำสุดในช่วงที่บันทึกไว้ในระบบ"
  },
  {
    "id": "C08",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "medium",
    "question": "ระดับน้ำที่บันทึกในระบบเคยเกินระดับวิกฤต (≥ 16.0 เมตร) ในเดือนใดบ้าง"
  },
  {
    "id": "C09",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "medium",
    "question": "ค่า pH ที่วัดได้จากแม่น้ำโขงที่เชียงคานตามข้อมูลในระบบอยู่ในช่วงใด และเหมาะสมกับการอยู่อาศัยของปลาหรือไม่"
  },
  {
    "id": "C10",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "medium",
    "question": "ค่า DO (ออกซิเจนละลาย) ที่วัดได้จากแม่น้ำโขงที่เชียงคานในระบบอยู่ในช่วงใด"
  },
  {
    "id": "C11",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "hard",
    "question": "เปรียบเทียบระดับน้ำโขงที่เชียงคานระหว่างฤดูฝน (มิ.ย.–ต.ค.) กับฤดูแล้ง (พ.ย.–พ.ค.) จากข้อมูล waterLevels ในระบบ"
  },
  {
    "id": "C12",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "hard",
    "question": "วิเคราะห์ว่าในช่วงที่บันทึกข้อมูล ระดับน้ำโขงที่เชียงคานเกินระดับเตือนภัย (≥ 14.0 เมตร) บ่อยเพียงใด และส่งผลต่อการจับปลาอย่างไร"
  },
  {
    "id": "C13",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "hard",
    "question": "อธิบายความสัมพันธ์ระหว่างคุณภาพน้ำ (pH และ DO) กับฤดูกาลจากข้อมูลที่บันทึกในระบบ"
  },
  {
    "id": "C14",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "hard",
    "question": "พารามิเตอร์คุณภาพน้ำใดที่บันทึกในระบบมีค่าน่าเป็นห่วงมากที่สุด และมีผลต่อความหลากหลายทางชีวภาพปลาอย่างไร"
  },
  {
    "id": "C15",
    "category": "C",
    "categoryLabel": "สภาพแวดล้อม",
    "difficulty": "hard",
    "question": "วิเคราะห์แนวโน้มระดับน้ำโขงในช่วง 30 เดือนที่บันทึกในระบบ ว่ามีความผันผวนเพิ่มขึ้นหรือไม่ เมื่อเทียบกับรูปแบบตามธรรมชาติ"
  },
  {
    "id": "D01",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "easy",
    "question": "ชาวประมงแม่น้ำโขงที่เชียงคานนิยมใช้เครื่องมือจับปลาชนิดใด"
  },
  {
    "id": "D02",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "easy",
    "question": "\"มอง\" คืออะไร และแตกต่างจาก \"แห\" อย่างไร"
  },
  {
    "id": "D03",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "easy",
    "question": "ชาวประมงเชียงคานเรียกปลา Hemibagrus spp. ว่าอะไร"
  },
  {
    "id": "D04",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "medium",
    "question": "\"เบ็ดน้ำเต้า\" คืออะไร ใช้จับปลาชนิดใดและในลักษณะใด"
  },
  {
    "id": "D05",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "medium",
    "question": "\"ปลาแข\" กับ \"ปลากด\" หมายถึงปลาชนิดเดียวกันหรือไม่ อธิบาย"
  },
  {
    "id": "D06",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "medium",
    "question": "ชาวประมงเชียงคานมีความเชื่อและแนวปฏิบัติอย่างไรกับปลาชนิดใดชนิดหนึ่งเป็นพิเศษ"
  },
  {
    "id": "D07",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "medium",
    "question": "ฤดูกาลจับปลาในแม่น้ำโขงที่เชียงคานมีลักษณะอย่างไรตามภูมิปัญญาท้องถิ่น"
  },
  {
    "id": "D08",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "hard",
    "question": "อธิบายความสัมพันธ์ระหว่างระดับน้ำโขงกับชนิดและปริมาณปลาที่จับได้ ตามภูมิปัญญาของชาวประมงเชียงคานที่บันทึกในระบบ"
  },
  {
    "id": "D09",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "hard",
    "question": "เปรียบเทียบข้อดีข้อเสียของเครื่องมือประมงแต่ละชนิดที่ใช้ในแม่น้ำโขงที่เชียงคาน ตามที่บันทึกในระบบ"
  },
  {
    "id": "D10",
    "category": "D",
    "categoryLabel": "ความรู้ท้องถิ่น",
    "difficulty": "hard",
    "question": "ภูมิปัญญาท้องถิ่นด้านการประมงในแม่น้ำโขงที่เชียงคานที่บันทึกในระบบสะท้อนให้เห็นถึงความสัมพันธ์ระหว่างชุมชนกับระบบนิเวศอย่างไร"
  }
];

export const QUESTION_SET = QUESTIONS.map(question => {
  const reference = EVALUATION_REFERENCE.gold[question.id];
  if (!reference) throw new Error('Missing Gold reference: ' + question.id);
  return { ...question, goldAnswer: reference.answer, goldVersion: EVALUATION_REFERENCE.version,
    goldCutoff: EVALUATION_REFERENCE.cutoff, answerability: reference.answerability,
    scoringCriteria: reference.scoring, goldSources: reference.sources };
});

export const CATEGORY_LABELS = { A: 'ข้อมูลชนิดปลา', B: 'สถิติการจับปลา', C: 'สภาพแวดล้อม', D: 'ความรู้ท้องถิ่น' };
export const SCORE_LABELS = { 0: 'Wrong — ตอบผิด', 1: 'Partial — ถูกบางส่วน', 2: 'Correct — ถูกสมบูรณ์' };
