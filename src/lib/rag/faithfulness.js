/**
 * Faithfulness / Groundedness scoring — RAGAS-inspired.
 *
 * Given (answer, retrieved_context), we ask Gemini to:
 *   1. Decide whether the answer is an abstention ("ไม่พบข้อมูล…") — if so, flag
 *      it and do NOT score it (abstained: true, groundedness: null)
 *   2. Otherwise decompose the answer into atomic claims
 *   3. Label each claim as SUPPORTED or UNSUPPORTED by the context
 *   4. Score = supported / (supported + unsupported); null when there are no claims
 *
 * Abstentions used to be scored as one synthetic supported claim, which gave
 * every "ไม่พบข้อมูล" answer groundedness 1.0 (9 questions in the Stage 1 run)
 * and inflated the mean. They are now reported separately and excluded from
 * the mean (results page filters non-numeric groundedness).
 *
 * temperature is set to 0 to reduce judge variance. Even so, LLM-as-judge
 * is imperfect — cite this as a limitation in the paper (see RAGAS §4).
 */

export const JUDGE_PROMPT = `คุณเป็นผู้ประเมินความน่าเชื่อถือของคำตอบระบบ AI

ให้ทำ 3 ขั้นตอน:
1. ตรวจว่าคำตอบเป็น "การปฏิเสธ/งดตอบ" หรือไม่ คือคำตอบที่บอกเพียงว่าไม่พบข้อมูล ไม่มีข้อมูลในระบบ หรือตอบไม่ได้ โดยไม่ได้ให้ข้อเท็จจริงเชิงเนื้อหาอื่น
   - ถ้าใช่ ให้ตอบ {"abstained": true, "claims": []} ห้ามสร้าง claim ขึ้นมาเอง
   - ถ้าคำตอบปฏิเสธบางส่วนแต่ให้ข้อเท็จจริงอื่นด้วย ให้ abstained เป็น false และประเมินเฉพาะข้อเท็จจริงนั้น
2. แยกคำตอบเป็นข้อความย่อย (atomic claims) — 1 ประโยค = 1 claim แล้วตรวจแต่ละ claim ว่ายืนยันได้จากบริบทที่ให้มาหรือไม่
3. ตอบผลลัพธ์เป็น JSON เท่านั้น ไม่มีข้อความอื่นก่อน/หลัง

รูปแบบ JSON:
{
  "abstained": false,
  "claims": [
    { "text": "...", "supported": true, "citation": "1" },
    { "text": "...", "supported": false, "citation": null }
  ]
}

หมายเหตุ:
- claim ที่เป็นคำทักทาย/emoji/บทสนทนา ไม่ต้องนำมาประเมิน
- ประโยคว่า "ไม่พบข้อมูล" ไม่ใช่ claim ที่ต้องประเมิน
- citation คือหมายเลข [1], [2] ในบริบทที่รองรับ claim นั้น (ใส่ "1" หรือ null)

--- บริบทที่ retrieve มา ---
{{CONTEXT}}

--- คำตอบที่ต้องประเมิน ---
{{ANSWER}}

JSON:`;

export function buildContextBlock(chunks) {
  return !chunks || chunks.length === 0
    ? '(ไม่มีบริบท)'
    : chunks.map((c, i) => `[${i + 1}] ${c.text || c.preview || ''}`).join('\n\n');
}

export function buildJudgePrompt(answer, chunks) {
  // function replacers: answer/context text may contain "$&" etc.
  return JUDGE_PROMPT
    .replace('{{CONTEXT}}', () => buildContextBlock(chunks))
    .replace('{{ANSWER}}', () => answer);
}

export function parseJudgeOutput(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return { claims: [] };
    try { return JSON.parse(m[0]); } catch { return { claims: [] }; }
  }
}

/**
 * Turn the judge's JSON into scores.
 *  - abstained → { abstained: true, groundedness: null } (never counted as supported)
 *  - no claims → groundedness: null (no division by zero; not a 0 or a 1)
 */
export function computeFaithfulnessScore(parsed) {
  const abstained = parsed?.abstained === true;
  const claims = abstained ? [] : (Array.isArray(parsed?.claims) ? parsed.claims : []);
  const n_claims = claims.length;
  const n_supported = claims.filter(c => c?.supported === true).length;
  const groundedness = n_claims === 0 ? null : n_supported / n_claims;
  return { groundedness, n_claims, n_supported, abstained, claims };
}

async function defaultModel() {
  const { GoogleGenerativeAI } = await import('@google/generative-ai');
  return new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '').getGenerativeModel({
    model: 'gemini-2.5-flash',
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  });
}

/**
 * @param {string} answer
 * @param {Array<{text:string}>} chunks
 * @param {{ model?: { generateContent(prompt:string): Promise<any> } }} [opts] model is injectable for tests
 * @returns {Promise<{ groundedness:number|null, n_claims:number, n_supported:number, abstained:boolean, claims:Array, raw:string }>}
 */
export async function scoreFaithfulness(answer, chunks, opts = {}) {
  if (!answer || answer.trim().length === 0) {
    return { groundedness: null, n_claims: 0, n_supported: 0, abstained: false, claims: [], raw: '' };
  }
  const model = opts.model || await defaultModel();
  const result = await model.generateContent(buildJudgePrompt(answer, chunks || []));
  const raw = (await result.response).text();
  return { ...computeFaithfulnessScore(parseJudgeOutput(raw)), raw };
}
