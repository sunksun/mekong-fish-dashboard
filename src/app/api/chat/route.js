import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, addDoc } from 'firebase/firestore';
import { logger } from '@/lib/logger';
import { rateLimit, rateLimitKey, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { requireAuth } from '@/lib/api-auth';
import { retrieve, DEFAULT_TOP_K } from '@/lib/rag/retriever';
import { getPeopleRedactor } from '@/lib/rag/people-redactor';
import { aggregateFishSpecies, getTotalSpeciesCount } from '@/lib/fishAggregation';
import { getSpeciesAliasMap, extractSpeciesFromText } from '@/lib/fishNameMatch';
import { COUNT_INTENT_RE, SPECIES_COUNT_INTENT_RE, resolveAggregateScope } from '@/lib/chat-query-intent';
import { buildChatCacheKey, getCachedChatAnswer, setCachedChatAnswer } from '@/lib/chat-answer-cache';

export const dynamic = 'force-dynamic';

function getGeminiAI() {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  return new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
}

/**
 * AI Chat endpoint — supports two conditions for the research comparison:
 *   mode: 'rag'    → semantic retrieval (top-k) + Gemini
 *   mode: 'no-rag' → Gemini alone (baseline LLM)
 *
 * The RAG path uses embedding-based cosine similarity, not keyword matching.
 * Retrieved chunks are logged so retrieval quality can be traced offline.
 */
export async function POST(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.EXPENSIVE, key: 'chat' });
  if (rl.limited) return tooManyRequests(rl);

  // Require sign-in (any authenticated user — member and up). Chat is the most
  // expensive endpoint (RAG = 2 Gemini calls/request); gating it to signed-in
  // users removes the anonymous-abuse cost surface. Server-side check because a
  // client-only guard can be bypassed by calling the API directly.
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  // Second quota, keyed on the verified uid rather than the IP. The IP check
  // above reads X-Forwarded-For, which the caller controls: rotating that header
  // hands out a fresh bucket every request, so on its own it cannot cap what one
  // account spends on Gemini. The uid comes out of a verified Firebase ID token,
  // so this is the limit that actually holds.
  const userRl = rateLimitKey(auth.uid, { ...RATE_LIMITS.EXPENSIVE, key: 'chat:uid' });
  if (userRl.limited) return tooManyRequests(userRl);

  try {
    const { message: rawMessage, mode, topK } = await request.json();
    // Privacy: names and phone numbers in the question are replaced by codes
    // before the question is embedded, sent to Gemini, cached or logged.
    const message = typeof rawMessage === 'string' ? (await getPeopleRedactor())(rawMessage) : rawMessage;
    const ragMode = mode === 'no-rag' ? 'no-rag' : 'rag';
    const k = Number.isInteger(topK) && topK > 0 && topK <= 20 ? topK : DEFAULT_TOP_K;

    if (!message || message.trim().length === 0) {
      return NextResponse.json({ success: false, error: 'กรุณาใส่คำถาม' }, { status: 400 });
    }

    // Cache hit → skip both Gemini calls (and, for count questions, the
    // Firestore aggregation) entirely. Rate limits above still apply to
    // cache hits, so this doesn't turn into a free-request bypass — it only
    // saves the expensive downstream work once a question has already been
    // answered recently by anyone.
    const cacheKey = buildChatCacheKey(message, ragMode);
    const cached = getCachedChatAnswer(cacheKey);
    if (cached) {
      logger.info(`🤖 AI Chat (${ragMode}) - cache hit:`, message);
      return NextResponse.json(cached);
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({
        success: false,
        error: 'ระบบ AI ยังไม่พร้อมใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
        answer: 'ขออภัยครับ ระบบ AI ยังไม่ได้ตั้งค่า API Key กรุณาใช้ช่องค้นหาแบบปกติแทน',
      }, { status: 200 });
    }

    logger.info(`🤖 AI Chat (${ragMode}) - Q:`, message);

    // 1. Retrieve (RAG only)
    let retrievedChunks = [];
    let retrievalMs = 0;
    if (ragMode === 'rag') {
      const t0 = Date.now();
      try {
        retrievedChunks = await retrieve(message, { k, researchScope: 'primary' });
      } catch (retrieveErr) {
        logger.warn('Retrieval failed, falling back to no-RAG for this call:', retrieveErr);
        retrievedChunks = [];
      }
      retrievalMs = Date.now() - t0;
    }

    // 1b. Structured aggregate lookup — for count/total questions, bypass
    // similarity-search recall limits and pull the real number straight
    // from fishingRecords via an exact-match Firestore aggregation. This
    // is what fixes the "แค้วัวปีนี้จับได้กี่ตัว" undercount: RAG's top-k
    // window can miss most matching records for species outside the
    // precomputed top-15 stats chunk, but this path scans every record.
    //
    // A question can also name a period that lies entirely OUTSIDE the primary
    // study window (พ.ศ. 2569) — "ปี 2567", "ปีที่แล้ว". Aggregating over it
    // yields 0 by construction, and presenting that 0 as a verified total tells
    // the user there were no fish when really the period is out of scope. In
    // that case we skip the aggregate and pass the scope note instead.
    let structuredAggregate = null;
    let outOfScopePeriod = null;
    let totalSpeciesCount = null;
    // Checked first: "แม่น้ำโขงมีปลากี่ชนิด" has no species name to extract, so
    // it must not fall into the catch-count branch below (which requires one
    // and would silently no-op, leaving the question to bare RAG retrieval —
    // this used to be a ~1-in-6 coin flip against ~300 competing per-species
    // chunks for one of the top-k slots).
    if (ragMode === 'rag' && SPECIES_COUNT_INTENT_RE.test(message)) {
      try {
        totalSpeciesCount = await getTotalSpeciesCount();
      } catch (countErr) {
        logger.warn('Total species count lookup failed, falling back to RAG-only:', countErr);
      }
    } else if (ragMode === 'rag' && COUNT_INTENT_RE.test(message)) {
      try {
        const scope = resolveAggregateScope(message);
        if (!scope.inScope) {
          outOfScopePeriod = scope.requestedLabel || 'ช่วงเวลาที่ถาม';
        } else {
          const aliasMap = await getSpeciesAliasMap();
          const species = extractSpeciesFromText(message, aliasMap);
          if (species) {
            const agg = await aggregateFishSpecies({
              species,
              minDate: scope.range.minDate,
              maxDate: scope.range.maxDate,
            });
            structuredAggregate = { ...agg, yearLabel: scope.periodLabel };
          }
        }
      } catch (aggErr) {
        logger.warn('Structured aggregate lookup failed, falling back to RAG-only:', aggErr);
      }
    }

    // 2. Build prompt
    const prompt = ragMode === 'rag'
      ? buildRagPrompt(message, retrievedChunks, structuredAggregate, outOfScopePeriod, totalSpeciesCount)
      : buildNoRagPrompt(message);

    // 3. Generate answer
    const ai = getGeminiAI();
    const model = ai.getGenerativeModel({ model: 'gemini-2.5-flash' });
    const t1 = Date.now();
    const result = await model.generateContent(prompt);
    const answer = (await result.response).text();
    const generationMs = Date.now() - t1;
    const responseTimeMs = retrievalMs + generationMs;

    logger.info(`✅ AI Answer (${ragMode}) [${responseTimeMs}ms]:`, answer.substring(0, 100) + '…');

    // 4. Research log — persist question + retrieval trace + answer
    try {
      await addDoc(collection(db, 'chatLogs'), {
        question: message,
        mode: ragMode,
        top_k: ragMode === 'rag' ? k : null,
        retrieved_chunks: retrievedChunks.map(c => ({
          id: c.id,
          source: c.source,
          sourceDocId: c.sourceDocId,
          // Firestore rejects NaN — guard for zero-vector edge case
          score: Number.isFinite(c.score) ? c.score : 0,
        })),
        n_retrieved: retrievedChunks.length,
        structured_aggregate: structuredAggregate || null,
        out_of_scope_period: outOfScopePeriod || null,
        response: answer,
        response_time_ms: responseTimeMs,
        retrieval_time_ms: retrievalMs,
        generation_time_ms: generationMs,
        timestamp: new Date(),
      });
    } catch (logErr) {
      logger.warn('chatLogs write failed:', logErr);
    }

    const responsePayload = {
      success: true,
      answer,
      context: {
        mode: ragMode,
        topK: ragMode === 'rag' ? k : null,
        retrieved: retrievedChunks.map(c => ({
          id: c.id,
          source: c.source,
          sourceDocId: c.sourceDocId,
          // Guard against NaN score (edge case: zero-vector chunk) — cosine of any vector with zero-vector is NaN
          score: Number.isFinite(c.score) ? Number(c.score.toFixed(4)) : 0,
          metadata: c.metadata,
          preview: c.text.substring(0, 140),
        })),
        timing: { retrieval_ms: retrievalMs, generation_ms: generationMs, total_ms: responseTimeMs },
        structuredAggregate: structuredAggregate || null,
        outOfScopePeriod: outOfScopePeriod || null,
      },
    };
    setCachedChatAnswer(cacheKey, responsePayload);
    return NextResponse.json(responsePayload);
  } catch (error) {
    logger.error('❌ AI Chat Error:', error);
    if (error.message?.includes('API key')) {
      return NextResponse.json({
        success: false,
        error: 'ระบบ AI ไม่สามารถใช้งานได้ กรุณาตรวจสอบ API Key',
        answer: 'ขออภัยครับ เกิดข้อผิดพลาดกับระบบ AI กรุณาลองใหม่อีกครั้ง',
      });
    }
    return NextResponse.json({
      success: false,
      error: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
      answer: 'ขออภัยครับ ไม่สามารถประมวลผลคำถามของคุณได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    }, { status: 500 });
  }
}

/**
 * Baseline (Condition A): LLM has no external context. Tests parametric knowledge only.
 */
function buildNoRagPrompt(userMessage) {
  return `คุณคือผู้ช่วยตอบคำถามเกี่ยวกับปลาแม่น้ำโขงและระบบนิเวศแม่น้ำโขง
พื้นที่: แม่น้ำโขงตอนบน จ.เลย ประเทศไทย

คำถามจากผู้ใช้: ${userMessage}

คำแนะนำในการตอบ:
1. ตอบเป็นภาษาไทยที่เข้าใจง่าย เป็นกันเอง
2. ตอบสั้น กระชับ ไม่เกิน 200 คำ
3. ใช้ emoji เล็กน้อยเพื่อให้เป็นมิตร 🐟 🌊
4. ถ้าเป็นคำถามนอกเรื่องปลาหรือแม่น้ำโขง ให้บอกว่า "คำถามนี้อยู่นอกขอบเขต"

กรุณาตอบคำถาม:`;
}

/**
 * RAG (Condition B): LLM sees only the top-k retrieved chunks.
 * Each chunk is numbered [1], [2] … so the model can cite them
 * and downstream faithfulness scoring can attribute claims to sources.
 */
function buildRagPrompt(userMessage, chunks, structuredAggregate, outOfScopePeriod, totalSpeciesCount) {
  const header = `คุณคือผู้ช่วยตอบคำถามเกี่ยวกับปลาแม่น้ำโขงและระบบนิเวศแม่น้ำโขง
โปรเจค: Mekong Fish Dashboard
พื้นที่: แม่น้ำโขงตอนบน อ.เชียงคาน - อ.ปากชม จ.เลย
ขอบเขตข้อมูลการจับปลาในผลวิจัยหลัก: พ.ศ. 2569 ตั้งแต่ 1 มกราคมถึงวันปัจจุบันเท่านั้น
แหล่งข้อมูลชนิดพันธุ์ปลา: หนังสือ "คู่มือจำแนกชนิดภาคสนาม พรรณปลาลุ่มน้ำโขงที่พบในประเทศไทย", IUCN Red List`;

  let scopeBlock = '';
  if (outOfScopePeriod) {
    scopeBlock = `\n\nหมายเหตุขอบเขตข้อมูล (สำคัญมาก):
ผู้ใช้ถามถึง "${outOfScopePeriod}" ซึ่งอยู่นอกขอบเขตข้อมูลหลักของงานวิจัย (พ.ศ. 2569 ตั้งแต่ 1 มกราคม ถึงวันปัจจุบัน)
ระบบจึง "ไม่ได้" คำนวณยอดรวมสำหรับช่วงเวลานั้น — ไม่มีตัวเลขยืนยันให้ใช้

ข้อเท็จจริงที่ต้องพูดให้ถูก:
- ฐานข้อมูลมีบันทึกการจับปลาช่วง พ.ศ. 2565–2568 อยู่จริง แต่เก็บไว้เป็น "ข้อมูลย้อนหลัง" เพื่ออ้างอิงเท่านั้น ไม่นับรวมในผลวิจัยหลัก
- ห้ามพูดว่า "ไม่มีข้อมูลในระบบ", "ไม่พบข้อมูล", "ไม่มีการจับปลา" หรือ "0 ตัว" สำหรับช่วงเวลานี้เด็ดขาด — ผิดข้อเท็จจริงและทำให้ผู้ใช้เข้าใจผิด
- ห้ามพูดว่าโครงการ "เริ่มเก็บข้อมูลปี พ.ศ. 2569" — ให้พูดว่า "ขอบเขตของผลวิจัยหลักคือปี พ.ศ. 2569" แทน
- ห้ามพูดว่า "ตั้งแต่ พ.ศ. 2569 เป็นต้นไป" — ขอบเขตคือปี พ.ศ. 2569 ปีเดียว (1 มกราคม ถึงวันปัจจุบัน) ไม่รวมปีถัดไป
- ห้ามนำบันทึกที่ค้นเจอด้านล่าง (ซึ่งเป็นข้อมูลปี พ.ศ. 2569) มาตอบเป็นตัวเลขของช่วงเวลาที่ผู้ใช้ถาม

สิ่งที่ควรตอบ: บอกว่าช่วงเวลาที่ถามอยู่นอกขอบเขตผลวิจัยหลัก ระบบจึงไม่ได้สรุปยอดรวมให้
มีเพียงข้อมูลย้อนหลังไว้อ้างอิง แล้วเสนอว่ายินดีตอบตัวเลขของปี พ.ศ. 2569 แทน\n`;
  }

  let aggregateBlock = '';
  if (structuredAggregate) {
    aggregateBlock = `\n\nข้อมูลยืนยันจากระบบ (คำนวณจริงจากฐานข้อมูลทั้งหมด ไม่ใช่ผลจากการค้นหาแบบ similarity):
ชนิดปลา: ${structuredAggregate.species}
ช่วงเวลา: ${structuredAggregate.yearLabel}
จำนวนรวม: ${structuredAggregate.totalCount} ตัว
น้ำหนักรวม: ${structuredAggregate.totalWeight} กก.
จำนวนครั้งที่บันทึก: ${structuredAggregate.recordCount} ครั้ง\n`;
  }

  let speciesCountBlock = '';
  if (totalSpeciesCount != null) {
    speciesCountBlock = `\n\nข้อมูลยืนยันจากระบบ (คำนวณจริงจากฐานข้อมูลทั้งหมด ไม่ใช่ผลจากการค้นหาแบบ similarity):
จำนวนชนิดปลาทั้งหมดในฐานข้อมูล: ${totalSpeciesCount} ชนิด\n`;
  }

  let contextBlock = '';
  if (chunks.length === 0) {
    contextBlock = '\n(ไม่พบเอกสารที่เกี่ยวข้องในฐานข้อมูล)\n';
  } else {
    contextBlock = '\nเอกสารอ้างอิงที่ค้นเจอ (top-' + chunks.length + '):\n';
    chunks.forEach((c, i) => {
      const src = sourceLabel(c.source);
      contextBlock += `\n[${i + 1}] (${src}, score=${c.score.toFixed(3)})\n${c.text}\n`;
    });
  }

  const instructions = `\nคำถามจากผู้ใช้: ${userMessage}

คำแนะนำในการตอบ:
1. ตอบเป็นภาษาไทยที่เข้าใจง่าย เป็นกันเอง
2. ตอบเฉพาะจากเอกสารอ้างอิงด้านบนเท่านั้น อย่าเดา อย่าเสริมความรู้จากภายนอก
3. อ้างอิงแหล่งด้วยเลขในวงเล็บ เช่น [1] หลังข้อความที่ยกมา
4. ถ้าเอกสารอ้างอิงไม่มีข้อมูลที่ตอบคำถาม ให้ตอบว่า "ไม่พบข้อมูลในระบบ" อย่างชัดเจน
5. ตอบสั้น กระชับ ไม่เกิน 200 คำ
6. ใช้ emoji เล็กน้อยเพื่อให้เป็นมิตร 🐟 🌊
7. สำคัญมาก — คำถามเชิงนับจำนวน/รวมยอด (เช่น "กี่ตัว", "รวมทั้งหมด", "ทั้งปี", "จำนวนรวม", "น้ำหนักรวม", "กี่ชนิด"):
   - ถ้ามี "ข้อมูลยืนยันจากระบบ" อยู่ด้านบน (บล็อกที่ระบุว่า "คำนวณจริงจากฐานข้อมูลทั้งหมด") ให้ใช้ตัวเลขจากบล็อกนั้นตอบโดยตรงและมั่นใจได้เต็มที่ เพราะเป็นยอดรวมที่แม่นยำ ไม่ต้องเตือนว่าเป็นตัวอย่างบางส่วน แต่ให้ระบุช่วงเวลาที่ใช้คำนวณด้วย (ถ้าเป็นคำถาม "จำนวนชนิดปลาทั้งหมด" ตัวเลขนี้นับจากฐานข้อมูลชนิดปลาทั้งหมด ไม่ผูกกับช่วงเวลาที่จับได้)
   - ถ้า "ไม่มี" ข้อมูลยืนยันจากระบบ ให้ถือว่าเอกสารอ้างอิงด้านบนเป็นเพียง "บันทึกตัวอย่าง" ที่ค้นเจอบางส่วนเท่านั้น (ค้นแบบ similarity search ไม่ใช่การสรุปยอดทั้งฐานข้อมูล) ห้ามนำจำนวนจากเอกสารที่เห็นมาบวกกันแล้วสรุปว่าเป็น "ยอดรวมทั้งหมด" เด็ดขาด ให้ตอบเฉพาะสิ่งที่เห็นในเอกสาร พร้อมระบุชัดเจนว่านี่คือ "ตัวอย่างบางส่วน ไม่ใช่ยอดรวมที่แม่นยำ" แล้วแนะนำให้ไปดูหน้า "ฐานข้อมูลปลาที่จับได้" ของชนิดปลานั้นในแดชบอร์ดแทน
8. ข้อมูลการจับปลาปี พ.ศ. 2565–2568 เป็นข้อมูลย้อนหลังเพื่ออ้างอิงและไม่รวมในผลวิจัยหลัก ถ้าผู้ใช้ถามช่วงดังกล่าว ให้แจ้งขอบเขตนี้แทนการนำตัวเลขย้อนหลังมารวม

กรุณาตอบคำถาม:`;

  return header + scopeBlock + aggregateBlock + speciesCountBlock + contextBlock + instructions;
}

function sourceLabel(source) {
  if (source === 'fish_species') return 'ฐานข้อมูลชนิดปลา';
  if (source === 'fishingWisdom') return 'ภูมิปัญญาท้องถิ่น';
  if (source === 'newsArticles') return 'ข่าว';
  if (source === 'fishingRecords') return 'บันทึกการจับปลา';
  if (source === 'stats') return 'สรุปสถิติ';
  if (source === 'waterQuality') return 'คุณภาพน้ำ';
  if (source === 'waterLevels') return 'ระดับน้ำ';
  return source;
}
