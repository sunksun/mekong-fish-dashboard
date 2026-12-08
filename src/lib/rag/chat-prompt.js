/**
 * Pure pieces of /api/chat (no Next/Firebase imports) so they can be unit-tested.
 */

export function sourceLabel(source) {
  if (source === 'fish_species') return 'ฐานข้อมูลชนิดปลา';
  if (source === 'fishingWisdom') return 'ภูมิปัญญาท้องถิ่น';
  if (source === 'newsArticles') return 'ข่าว';
  if (source === 'fishingRecords') return 'บันทึกการจับปลา';
  if (source === 'stats') return 'สรุปสถิติ';
  if (source === 'waterQuality') return 'คุณภาพน้ำ';
  if (source === 'waterLevels') return 'ระดับน้ำ';
  return source;
}

/**
 * Context block for Condition B. Similarity scores are deliberately NOT shown to
 * the generator: they are a retrieval artefact, and exposing them adds a cue
 * Condition A never sees (prompt confounding).
 */
export function buildRagContextBlock(chunks) {
  if (!chunks || chunks.length === 0) return '\n(ไม่พบเอกสารที่เกี่ยวข้องในฐานข้อมูล)\n';
  let block = '\nเอกสารอ้างอิงที่ค้นเจอ (top-' + chunks.length + '):\n';
  chunks.forEach((c, i) => {
    block += `\n[${i + 1}] (${sourceLabel(c.source)})\n${c.text}\n`;
  });
  return block;
}

/**
 * `retrieved` payload of the chat response. `text` carries the full chunk so the
 * faithfulness judge sees exactly what the generator saw; `preview` stays for the UI.
 */
export function toRetrievedPayload(chunks) {
  return (chunks || []).map(c => ({
    id: c.id,
    source: c.source,
    sourceDocId: c.sourceDocId,
    // Guard against NaN score (zero-vector chunk): cosine with a zero vector is NaN
    score: Number.isFinite(c.score) ? Number(c.score.toFixed(4)) : 0,
    metadata: c.metadata,
    text: c.text || '',
    preview: (c.text || '').substring(0, 140),
  }));
}
