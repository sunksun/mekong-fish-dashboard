// Replace fishers' and researchers' names and phone numbers with pseudonymous
// codes before text leaves the server for the Gemini API (embeddings, retrieved
// context, user questions, chat logs). Privacy remediation, Paper 1 §2.6/§4.4.
//
// people: [{ name, phone, fisherCode?, role? }]
// Replacements:
//   full name                         → "ชาวประมง F07" (or "ผู้วิจัย" / "ผู้ใช้")
//   honorific + first name (ลุงสมชาย)  → same label
//   any Thai mobile/landline number   → "[เบอร์โทร]"
// First names alone are NOT replaced: many Thai given names are also ordinary
// words (ทอง, ดี, ใจ), and replacing them would corrupt species and place names.

const HONORIFICS = ['นางสาว', 'นาย', 'นาง', 'น.ส.', 'ลุง', 'ป้า', 'พี่', 'น้า', 'อา', 'ตา', 'ยาย', 'คุณ', 'พ่อ', 'แม่', 'พ่อใหญ่', 'แม่ใหญ่'];
const PHONE_RE = /(?:\+66|0)(?:[\s-]?\d){8,9}(?!\d)/g;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function labelFor(person) {
  if (person.fisherCode) return `ชาวประมง ${person.fisherCode}`;
  if (person.role === 'researcher') return 'ผู้วิจัย';
  if (person.role === 'fisher') return 'ชาวประมง';
  return 'ผู้ใช้';
}

export function buildRedactor(people = []) {
  const rules = [];
  for (const p of people) {
    const full = (p?.name || '').replace(/\s+/g, ' ').trim();
    if (full.length < 2) continue;
    const label = labelFor(p);
    // full name, tolerant to repeated spaces, optionally with an honorific
    const fullPattern = full.split(' ').map(escapeRe).join('\\s+');
    rules.push({ re: new RegExp(`(?:(?:${HONORIFICS.map(escapeRe).join('|')})\\s*)?${fullPattern}`, 'g'), label, len: full.length + 100 });
    const first = full.split(' ')[0];
    if (first && first.length >= 2 && first !== full) {
      rules.push({ re: new RegExp(`(?:${HONORIFICS.map(escapeRe).join('|')})\\s*${escapeRe(first)}(?![\\u0E00-\\u0E7F])`, 'g'), label, len: first.length });
    }
  }
  rules.sort((a, b) => b.len - a.len);   // longest first: full names before first names
  return function redact(text) {
    if (typeof text !== 'string' || !text) return text;
    let out = text;
    for (const r of rules) out = out.replace(r.re, r.label);
    return out.replace(PHONE_RE, '[เบอร์โทร]');
  };
}
