/**
 * Recompute the environment evidence file for a Gold snapshot and attach the audited C answers.
 *   node scripts/build-environment-derived.mjs <snapshot.json> <proposed-gold.json> <template environment-derived.json>
 * Numbers come from computeEnvironmentReference; proposed answers are the audited text for this cutoff.
 */
import fs from 'node:fs';
import { computeEnvironmentReference } from '../src/lib/evaluation-reference.js';
const [snapFile, goldFile, templateFile] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
const proposedGold = JSON.parse(fs.readFileSync(goldFile, 'utf8'));
const template = JSON.parse(fs.readFileSync(templateFile, 'utf8'));
const e = computeEnvironmentReference(s);
const inRange = x => x.day >= s.environmentalFrom && x.day <= s.cutoff;
const lv = s.collections.waterLevels.documents.filter(x => inRange(x) && x.currentLevel !== '' && Number.isFinite(Number(x.currentLevel)) && Number(x.currentLevel) >= 0 && Number(x.currentLevel) <= 25);
const per = new Map(); for (const d of lv) per.set(d.day, (per.get(d.day) || 0) + 1);
const isMekong = x => x.stationId === 'H011903' && /โขง/.test(x.waterbody || x.stationName || '');
const q = s.collections.waterQuality.documents.filter(x => inRange(x));
const num = v => v == null || (typeof v === 'string' && !v.trim()) ? null : (Number.isFinite(Number(v)) ? Number(v) : null);
const qualityMetrics = Object.fromEntries(Object.entries(e.quality).map(([k, m]) => [k, { n: m.n, min: m.min, max: m.max, mean: m.mean,
  missingIds: q.filter(isMekong).filter(x => num(x[k]) == null).map(x => x.id), rainyMean: m.rainMean, dryMean: m.dryMean, sourceIds: m.sourceIds }]));
const strip = x => { const { id, day, currentLevel, rainfall, province, criticalLevel } = x; return Object.fromEntries(Object.entries({ id, day, currentLevel, rainfall, province, criticalLevel }).filter(([, v]) => v != null)); };
const highDays = min => new Set(e.daily.filter(x => x.level >= min).map(x => x.day));
const crit = highDays(16), w14 = highDays(14);
for (const id of Object.keys(template.proposedGold)) if (!proposedGold[id]) throw new Error('Missing proposed answer ' + id);
const out = {
  cutoff: s.cutoff, readTime: s.collections.waterLevels.readTime,
  scope: { levelsDocs: e.levelDocuments, levelsDays: e.dayCount, duplicateDays: [...per.values()].filter(v => v > 1).length, surplusDocs: e.levelDocuments - e.dayCount, qualityMekongDocs: e.qualityDocuments },
  qualityMetrics,
  levelsDaily: e.daily.map(x => ({ day: x.day, level: x.level, ids: x.sourceIds })),
  proposedGold,
  criticalRecords: lv.filter(x => crit.has(x.day) && Number(x.currentLevel) >= 16).sort((a, b) => a.day.localeCompare(b.day)).map(strip),
  warning14Records: lv.filter(x => w14.has(x.day) && Number(x.currentLevel) >= 14).sort((a, b) => a.day.localeCompare(b.day)).map(strip),
  qualityRecords: q.filter(isMekong),
  qualityExcluded: q.filter(x => !isMekong(x)).map(x => ({ id: x.id, day: x.day, waterbody: x.waterbody, stationId: x.stationId, reason: 'different river or malformed station provenance' })),
  essentialScoring: Object.fromEntries(Object.entries(proposedGold).map(([id, text]) => [id, { ...template.essentialScoring[id], fullCredit: text }])),
};
const target = `docs/evaluation/environment-derived-${s.cutoff}.json`;
fs.writeFileSync(target, JSON.stringify(out, null, 2) + '\n');
console.log(target, JSON.stringify(out.scope), 'critical', out.criticalRecords.length, 'w14', out.warning14Records.length);
