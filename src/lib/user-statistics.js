// Calendar months are interpreted in Thailand, independently of browser timezone.
export function toStatisticsDate(value) {
  if (value == null || value === '') return null;
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
export function monthKey(value) {
  const date = toStatisticsDate(value);
  return date ? new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 7) : null;
}
export function summarizeUsers(users, now = new Date()) {
  const current = monthKey(now);
  const previous = monthKey(new Date(`${current}-01T00:00:00+07:00`).getTime() - 1);
  const cutoff = now.getTime() - 30 * 86400000;
  const activeUsers = users.filter(user => [user.lastActivity, user.lastLogin].some(value => {
    const date = toStatisticsDate(value);
    return date && date.getTime() >= cutoff && date <= now;
  })).length;
  const newUsersThisMonth = users.filter(u => monthKey(u.createdAt) === current && toStatisticsDate(u.createdAt) <= now).length;
  const lastMonth = users.filter(u => monthKey(u.createdAt) === previous).length;
  const usersByRole = {};
  users.forEach(u => { const role = u.role?.trim(); usersByRole[role] = (usersByRole[role] || 0) + 1; });
  return { totalUsers: users.length, activeUsers, newUsersThisMonth, usersByRole,
    growthRate: lastMonth ? Number(((newUsersThisMonth - lastMonth) / lastMonth * 100).toFixed(1)) : null };
}
export function summarizeCatches(users, records, period) {
  const fishers = users.filter(u => u.role?.trim() === 'fisher');
  const fisherIds = new Set(fishers.map(u => u.id));
  const userIds = new Set(users.map(u => u.id));
  const counts = new Map();
  const audit = { all: records.length, unverified: 0, missingUser: 0, otherRole: 0, invalidDate: 0, included: 0 };
  records.forEach(record => {
    if (record.verified !== true) { audit.unverified++; return; }
    if (!fisherIds.has(record.userId)) {
      if (userIds.has(record.userId)) audit.otherRole++;
      else audit.missingUser++;
      return;
    }
    audit.included++;
    const key = monthKey(toStatisticsDate(record.catchDate) || toStatisticsDate(record.date));
    if (!key) audit.invalidDate++;
    const count = counts.get(record.userId) || { month: 0, total: 0 };
    count.total++;
    if (key === period) count.month++;
    counts.set(record.userId, count);
  });
  const fishersData = fishers.map(f => ({ userId: f.id, name: f.name || f.email || 'ไม่ระบุชื่อ',
    profilePhoto: f.fisherProfile?.profilePhoto, recordCountMonth: counts.get(f.id)?.month || 0,
    recordCountTotal: counts.get(f.id)?.total || 0
  })).sort((a,b) => b.recordCountMonth - a.recordCountMonth || a.name.localeCompare(b.name, 'th'));
  return { fishersData, audit };
}
