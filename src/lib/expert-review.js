// Expert confirmation of photographed records of threatened taxa (Paper 1, §3.2).
// Pure helpers shared by scripts/expert-review/*.mjs (unit-tested).

export const TARGET_TAXA = [
  { scientific: 'Probarbus jullieni', iucn: 'CR', guidePage: 26, fallbackNames: ['ยี่สกทอง'] },
  { scientific: 'Urogymnus polylepis', iucn: 'EN', guidePage: 1, fallbackNames: ['ราหูน้ำจืด'] },
  { scientific: 'Datnioides undecimradiatus', iucn: 'VU', guidePage: 113, fallbackNames: ['เสือตอลายเล็ก'] },
  { scientific: 'Tenualosa thibaudeaui', iucn: 'VU', guidePage: 5, fallbackNames: ['หมากผาง'] },
];

// Result codes on the expert form → per-fish verificationStatus in Firestore.
export const RESULTS = {
  confirmed: { status: 'verified', label: 'ยืนยันชนิด' },
  corrected: { status: 'verified', label: 'แก้เป็นชนิดอื่น' },
  rejected: { status: 'uncertain', label: 'ไม่ใช่ชนิดนี้ (ระบุชนิดที่ถูกไม่ได้)' },
  unidentifiable: { status: 'uncertain', label: 'ระบุไม่ได้จากรูป' },
};

const norm = (s) => String(s || '').replace(/^ปลา/, '').replace(/\s+/g, '').trim();

// Build { normalisedThaiName → scientific } from fish_species docs + fallbacks.
export function buildNameIndex(speciesDocs = [], taxa = TARGET_TAXA) {
  const wanted = new Map(taxa.map((t) => [t.scientific.toLowerCase(), t.scientific]));
  const index = new Map();
  for (const t of taxa) for (const n of t.fallbackNames) index.set(norm(n), t.scientific);
  for (const d of speciesDocs) {
    const sci = wanted.get(String(d.scientific_name || '').trim().toLowerCase());
    if (!sci) continue;
    const names = [d.thai_name, d.common_name_thai, ...String(d.local_name || '').split(/[,/、]/)];
    for (const n of names) if (norm(n)) index.set(norm(n), sci);
  }
  return index;
}

export function matchTaxon(fish, index) {
  for (const n of [fish?.name, fish?.commonName, fish?.localName]) {
    const hit = index.get(norm(n));
    if (hit) return hit;
  }
  return null;
}

// One row per photographed fish entry of a target taxon. No fisher identity.
export function collectRows(records, index, fmtDate) {
  const rows = [];
  for (const r of records) {
    const d = r.data;
    (d.fishList || []).forEach((fish, i) => {
      const sci = matchTaxon(fish, index);
      if (!sci || !fish.photo) return;
      rows.push({
        record_id: r.id,
        fish_index: i,
        fish_id: fish.id || '',
        recorded_name: fish.name || fish.commonName || '',
        expected_scientific: sci,
        date: fmtDate(d.date || d.catchDate),
        site: d.location?.spotName || '',
        count: fish.count ?? '',
        weight_kg: fish.weight ?? '',
        photo_url: fish.photo,
        current_status: fish.verificationStatus || 'pending',
      });
    });
  }
  const order = new Map(TARGET_TAXA.map((t, i) => [t.scientific, i]));
  rows.sort((a, b) => order.get(a.expected_scientific) - order.get(b.expected_scientific) || String(a.date).localeCompare(String(b.date)));
  rows.forEach((row, i) => { row.photo_id = `P${String(i + 1).padStart(3, '0')}`; });
  return rows;
}

export const CSV_COLUMNS = [
  'photo_id', 'expected_scientific', 'recorded_name', 'date', 'site', 'count', 'weight_kg',
  'result', 'corrected_name', 'confidence', 'note',
  'photo_file', 'current_status', 'record_id', 'fish_index', 'fish_id',
];

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows, cols = CSV_COLUMNS) {
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

export function parseCsv(text) {
  const s = text.replace(/^﻿/, '');
  const out = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = ''; if (row.some((c) => c !== '')) out.push(row); row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); if (row.some((c) => c !== '')) out.push(row); }
  const [head, ...body] = out;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

// Validate a filled row and turn it into an update plan (or an error).
export function planFromRow(row) {
  const result = String(row.result || '').trim().toLowerCase();
  if (!result) return { skip: true };
  const spec = RESULTS[result];
  if (!spec) return { error: `${row.photo_id}: result "${row.result}" is not one of ${Object.keys(RESULTS).join(', ')}` };
  if (result === 'corrected' && !String(row.corrected_name || '').trim()) {
    return { error: `${row.photo_id}: result "corrected" needs corrected_name` };
  }
  const fishIndex = Number.parseInt(row.fish_index, 10);
  if (!row.record_id || !Number.isInteger(fishIndex)) return { error: `${row.photo_id}: missing record_id/fish_index` };
  return {
    photo_id: row.photo_id,
    record_id: row.record_id,
    fishIndex,
    fishId: row.fish_id || undefined,
    verificationStatus: spec.status,
    name: result === 'corrected' ? row.corrected_name.trim() : undefined,
    expertReview: {
      result,
      correctedName: result === 'corrected' ? row.corrected_name.trim() : null,
      confidence: row.confidence || null,
      note: row.note || null,
      photoId: row.photo_id,
    },
  };
}

export function summarise(plans) {
  const by = {};
  for (const p of plans) {
    const k = p.expertReview.result;
    by[k] = (by[k] || 0) + 1;
  }
  return by;
}
