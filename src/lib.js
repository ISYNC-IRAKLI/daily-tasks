// ---------- dates ----------
export const MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი']
export const MONTHS_GEN = ['იანვრის', 'თებერვლის', 'მარტის', 'აპრილის', 'მაისის', 'ივნისის', 'ივლისის', 'აგვისტოს', 'სექტემბრის', 'ოქტომბრის', 'ნოემბრის', 'დეკემბრის']
export const WEEKDAYS = ['კვირა', 'ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი']

const pad = (n) => String(n).padStart(2, '0')
export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
export const todayKey = () => toKey(new Date())
export const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d) }
export const diffDays = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000)
export const fmtDay = (k) => { const d = fromKey(k); return `${d.getDate()} ${MONTHS[d.getMonth()]}` }
export const fmtDayFull = (k) => { const d = fromKey(k); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }
export const weekday = (k) => WEEKDAYS[fromKey(k).getDay()]
export const fmtTime = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const fmtStamp = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}, ${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const relDay = (k) => {
  const t = todayKey()
  if (k === t) return 'დღეს'
  if (k === addDays(t, -1)) return 'გუშინ'
  if (k === addDays(t, 1)) return 'ხვალ'
  return weekday(k)
}

// ---------- statuses ----------
export const STATUSES = {
  todo: { label: 'შესასრულებელი', dot: '#9a9a9a', tone: 'text-[#555] bg-[#f1f1f1]' },
  urgent: { label: 'სასწრაფო', dot: '#e5484d', tone: 'text-white bg-[#e5484d]' },
  progress: { label: 'მიმდინარე', dot: '#2f6bff', tone: 'text-[#1f4fd1] bg-[#eef3ff]' },
  done: { label: 'შესრულებული', dot: '#17a34a', tone: 'text-[#13803b] bg-[#ecf8f0]' },
  blocked: { label: 'ვერ სრულდება', dot: '#d97706', tone: 'text-[#a35a00] bg-[#fff4e5]' },
}
export const STATUS_ORDER = ['todo', 'urgent', 'progress', 'done', 'blocked']
export const OPEN = (s) => s === 'todo' || s === 'progress' || s === 'urgent'

export const CATEGORIES = {
  work: { label: 'სამსახური' },
  personal: { label: 'პირადი' },
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// ---------- deadline helpers ----------
export const deadlineDate = (t) => {
  if (!t.deadline) return null
  const [h, m] = t.deadline.split(':').map(Number)
  const d = fromKey(t.date); d.setHours(h, m, 0, 0)
  return d
}
export const isOverdue = (t, now = new Date()) => {
  if (!OPEN(t.status) || !t.deadline) return false
  return deadlineDate(t) <= now
}

// ---------- carry over ----------
// Moves every unfinished task from a past day to today and records the days it lived on.
export function rollover(tasks, today, carryBlocked) {
  let moved = 0
  const next = tasks.map((t) => {
    const carry = OPEN(t.status) || (carryBlocked && t.status === 'blocked')
    if (t.date < today && carry) {
      moved++
      const days = Array.from(new Set([...(t.days || []), ...rangeKeys(t.date, addDays(today, -1))]))
      return { ...t, originDate: t.originDate || t.date, date: today, days, carried: (t.carried || 0) + diffDays(t.date, today), notifiedPre: false, notifiedDue: false, lastNotified: null }
    }
    return t
  })
  return { tasks: next, moved }
}
function rangeKeys(from, to) {
  const out = []; let k = from
  while (k <= to && out.length < 400) { out.push(k); k = addDays(k, 1) }
  return out
}

// ---------- sort ----------
const rank = { urgent: 0, progress: 1, todo: 2, done: 3, blocked: 4 }
export function sortTasks(list, now = new Date()) {
  return [...list].sort((a, b) => {
    const oa = isOverdue(a, now) ? 0 : 1, ob = isOverdue(b, now) ? 0 : 1
    if (oa !== ob) return oa - ob
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status]
    const da = a.deadline || '99:99', db = b.deadline || '99:99'
    if (da !== db) return da < db ? -1 : 1
    return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1
  })
}

// ---------- CSV ----------
// v1.2: "urgent" moved from a category to a status
export function migrate(tasks) {
  return tasks.map((t) => (t.category === 'urgent' ? { ...t, category: null, status: t.status === 'todo' ? 'urgent' : t.status } : t))
}

export function toCSV(tasks) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['თარიღი', 'ტასკი', 'სტატუსი', 'ვადა', 'კატეგორია', 'გადმოტანილი (დღე)', 'კომენტარები', 'შექმნილია', 'შესრულდა']
  const rows = [...tasks].sort((a, b) => (a.date < b.date ? -1 : 1)).map((t) => [
    t.date, t.title, STATUSES[t.status]?.label, t.deadline || '', CATEGORIES[t.category]?.label || '', t.carried || 0,
    (t.comments || []).map((c) => `[${fmtStamp(c.at)}] ${c.text}`).join(' | '),
    t.createdAt ? fmtStamp(t.createdAt) : '', t.completedAt ? fmtStamp(t.completedAt) : '',
  ])
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
}

// ---------- starting data (from Irakli's Google Sheet, 1 Dec 2026) ----------
export const SEED_ID = 'sheet-2026-12-01'
export const OLD_SAMPLE_TITLES = ['კლიენტისთვის პრეზენტაციის მომზადება', 'ინვოისების გადამოწმება და გაგზავნა', 'პროვაიდერთან დარეკვა ინტერნეტის თაობაზე', 'დილის მეილების გადახედვა']
const SEED_DATE = '2026-12-01'
// Personal starting rows live in src/seed.local.js, which is git-ignored so they never reach GitHub.
const seedMods = import.meta.glob('./seed.local.js', { eager: true })
const SEED_ROWS = Object.values(seedMods)[0]?.SEED_ROWS || []
export function sampleData() {
  const at = new Date(2026, 11, 1, 15, 0).toISOString()
  return SEED_ROWS.map(([title, status, comment, category]) => ({
    id: uid(), title, status, date: SEED_DATE, originDate: SEED_DATE, deadline: null, category: category || null,
    createdAt: at, updatedAt: at, completedAt: status === 'done' ? at : null,
    comments: comment ? [{ id: uid(), text: comment, at }] : [], carried: 0, days: [],
  }))
}
