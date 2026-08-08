// READ-ONLY investigation script — does NOT write/update/delete any data.
// Usage: node scripts/investigate-fisher-emails.mjs
//
// Answers 4 questions about role=="fisher" users in Firestore, ahead of a
// possible email-migration to a sequential fisherNNN@mekongfish.info format:
//   1. Total count of fisher users
//   2. Sample of email formats over time (oldest -> newest by createdAt)
//   3. Any existing emails already matching the fisherNNN@ pattern (find max N)
//   4. Any duplicate emails across fisher users

import 'dotenv/config';
import admin from 'firebase-admin';

function initAdmin() {
  if (admin.apps.length) return admin.app();

  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
  if (process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY) {
    return admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app',
        clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
  }
  return admin.initializeApp({
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app',
    credential: admin.credential.applicationDefault(),
  });
}

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return email || '(empty)';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || ''}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

async function main() {
  const app = initAdmin();
  const db = admin.firestore(app);

  console.log('Querying users where role == "fisher" ...\n');

  const snapshot = await db.collection('users').where('role', '==', 'fisher').get();
  const fishers = snapshot.docs.map((doc) => {
    const data = doc.data();
    const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt ? new Date(data.createdAt) : null);
    return {
      uid: doc.id,
      name: data.name || '(no name)',
      email: data.email || '',
      createdAt,
    };
  });

  // ---- Q1: total count ----
  console.log('=== 1. จำนวน fisher ทั้งหมด ===');
  console.log(`Total fisher users: ${fishers.length}\n`);

  // ---- Q2: email format over time ----
  console.log('=== 2. รูปแบบ email ตามช่วงเวลา (เก่า -> ใหม่) ===');
  const withDate = fishers.filter((f) => f.createdAt).sort((a, b) => a.createdAt - b.createdAt);
  const withoutDate = fishers.filter((f) => !f.createdAt);
  console.log(`With createdAt: ${withDate.length}, without createdAt: ${withoutDate.length}`);

  // Bucket by rough email "shape" (domain + whether local part looks like a real name vs test/random)
  const shapeCounts = new Map();
  for (const f of fishers) {
    let shape;
    if (!f.email) shape = '(empty)';
    else {
      const domain = f.email.split('@')[1] || '(no-domain)';
      const local = f.email.split('@')[0] || '';
      let localShape = 'other';
      if (/^testfisher\d+$/i.test(local) || /^fisher_test_\d+$/i.test(local)) localShape = 'test-pattern';
      else if (/^fisher\d+$/i.test(local)) localShape = 'fisherNNN-pattern';
      else if (/^[a-z]+\.[a-z]+$/i.test(local)) localShape = 'firstname.lastname';
      shape = `${localShape} @ ${domain}`;
    }
    shapeCounts.set(shape, (shapeCounts.get(shape) || 0) + 1);
  }
  console.log('Email shape distribution:');
  for (const [shape, count] of [...shapeCounts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${shape}: ${count}`);
  }

  // Sample oldest 5, newest 5, and 10-15 evenly spaced through the middle
  const sampleSize = Math.min(25, withDate.length);
  const sample = [];
  if (withDate.length <= sampleSize) {
    sample.push(...withDate);
  } else {
    const step = withDate.length / sampleSize;
    for (let i = 0; i < sampleSize; i++) {
      sample.push(withDate[Math.floor(i * step)]);
    }
  }
  console.log(`\nSample (${sample.length} of ${withDate.length}, masked emails, oldest -> newest):`);
  for (const f of sample) {
    const dateStr = f.createdAt ? f.createdAt.toISOString().split('T')[0] : '(no date)';
    console.log(`  ${dateStr}  uid=${f.uid.slice(0, 8)}...  name=${f.name}  email=${maskEmail(f.email)}`);
  }
  console.log('');

  // ---- Q3: existing fisherNNN@ pattern ----
  console.log('=== 3. Email ที่ตรงกับ pattern fisherNNN@ อยู่แล้ว ===');
  const fisherNNNRegex = /^fisher(\d+)@/i;
  const existingPatternMatches = fishers
    .map((f) => {
      const m = f.email && f.email.match(fisherNNNRegex);
      return m ? { ...f, num: parseInt(m[1], 10) } : null;
    })
    .filter(Boolean);

  console.log(`Found ${existingPatternMatches.length} email(s) matching fisherNNN@... pattern`);
  if (existingPatternMatches.length > 0) {
    const maxNum = Math.max(...existingPatternMatches.map((f) => f.num));
    console.log(`Highest existing N: ${maxNum} (next migration should start at ${maxNum + 1})`);
    console.log('Matches:');
    for (const f of existingPatternMatches.sort((a, b) => a.num - b.num)) {
      console.log(`  fisher${f.num} -> uid=${f.uid.slice(0, 8)}...  name=${f.name}  email=${maskEmail(f.email)}`);
    }
  } else {
    console.log('No prior manual migration detected — safe to start numbering from 001.');
  }
  console.log('');

  // ---- Q4: duplicate emails ----
  console.log('=== 4. Email ซ้ำกันระหว่าง fisher หลายคน ===');
  const byEmail = new Map();
  for (const f of fishers) {
    const key = (f.email || '').trim().toLowerCase();
    if (!key) continue;
    if (!byEmail.has(key)) byEmail.set(key, []);
    byEmail.get(key).push(f);
  }
  const duplicates = [...byEmail.entries()].filter(([, list]) => list.length > 1);
  const emptyEmailCount = fishers.filter((f) => !f.email || !f.email.trim()).length;

  console.log(`Distinct non-empty emails: ${byEmail.size}`);
  console.log(`Fisher docs with empty/missing email: ${emptyEmailCount}`);
  console.log(`Duplicate email groups: ${duplicates.length}`);
  if (duplicates.length > 0) {
    console.log('Details:');
    for (const [email, list] of duplicates) {
      console.log(`  ${maskEmail(email)} used by ${list.length} fisher docs: ${list.map((f) => f.uid.slice(0, 8) + '...').join(', ')}`);
    }
  }

  console.log('\nDone. No data was modified.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Error running investigation script:', err);
  process.exit(1);
});
