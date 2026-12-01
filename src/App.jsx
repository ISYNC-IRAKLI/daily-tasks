import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  Plus, ChevronLeft, ChevronRight, Clock, MessageSquare, CornerDownRight, Trash2, X, Check, Circle,
  Loader, Ban, Settings, History, CalendarDays, Bell, BellRing, Download, Upload, FolderOpen, Send, ArrowRight, RefreshCw, AlertTriangle, Search,
} from 'lucide-react'
import {
  STATUSES, STATUS_ORDER, CATEGORIES, OPEN, uid, todayKey, addDays, fmtDay, fmtDayFull, weekday, relDay, fmtStamp, nowHM,
  isOverdue, deadlineDate, rollover, sortTasks, toCSV, sampleData, migrate, SEED_ID, OLD_SAMPLE_TITLES, fromKey, MONTHS,
} from './lib.js'
import { loadData, saveData, flush, notify, exportFile, importFile, isDesktop, desktop } from './storage.js'

const DEFAULT_SETTINGS = { remindBefore: 15, repeatEvery: 30, carryBlocked: false, sound: true }

// ======================================================================
export default function App() {
  const [ready, setReady] = useState(false)
  const [tasks, setTasks] = useState([])
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [today, setToday] = useState(todayKey())
  const [view, setView] = useState('day') // day | history
  const [day, setDay] = useState(todayKey())
  const [selectedId, setSelectedId] = useState(null)
  const [filter, setFilter] = useState('all')
  const [showSettings, setShowSettings] = useState(false)
  const [toasts, setToasts] = useState([])
  const [now, setNow] = useState(new Date())
  const [query, setQuery] = useState('')
  const [upd, setUpd] = useState(null)
  useEffect(() => {
    if (!desktop?.getUpdate) return
    desktop.getUpdate().then(setUpd)
    return desktop.onUpdate((st) => setUpd((u) => ({ ...u, ...st })))
  }, [])

  const toast = useCallback((text, kind = 'info') => {
    const id = uid()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'alert' ? 9000 : 3800)
  }, [])

  // ---------- load + first-run samples + carry over ----------
  useEffect(() => {
    loadData().then((data) => {
      const s = { ...DEFAULT_SETTINGS, ...(data?.settings || {}) }
      let list = data?.tasks ?? sampleData()
      // Installs that still hold the old demo tasks get the real starting list instead (user-added tasks are kept)
      if (data && data.seed !== SEED_ID) list = [...sampleData(), ...list.filter((t) => !OLD_SAMPLE_TITLES.includes(t.title))]
      const { tasks: rolled, moved } = rollover(migrate(list), todayKey(), s.carryBlocked)
      setTasks(rolled)
      setSettings(s)
      setReady(true)
      if (moved) setTimeout(() => toast(`${moved} შეუსრულებელი ტასკი გადმოვიდა დღევანდელ დღეზე`), 600)
    })
  }, [toast])

  useEffect(() => { if (ready) saveData({ version: 1, seed: SEED_ID, tasks, settings }) }, [tasks, settings, ready])

  // ---------- clock: midnight rollover + reminders ----------
  const stateRef = useRef({ tasks, settings })
  stateRef.current = { tasks, settings }
  useEffect(() => {
    if (!ready) return
    const tick = () => {
      const n = new Date(); setNow(n)
      const tk = todayKey()
      const { tasks: cur, settings: st } = stateRef.current
      // new day → carry unfinished tasks
      if (tk !== today) {
        const { tasks: rolled, moved } = rollover(cur, tk, st.carryBlocked)
        setTasks(rolled); setToday(tk)
        setDay((d) => (d === today ? tk : d))
        if (moved) { toast(`${moved} შეუსრულებელი ტასკი გადმოვიდა დღევანდელ დღეზე`); notify('ახალი დღე', `${moved} შეუსრულებელი ტასკი გადმოვიდა დღეს.`) }
        return
      }
      checkReminders(cur, st, n)
    }
    tick()
    const iv = setInterval(tick, 20000)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, today])

  function checkReminders(cur, st, n) {
    const before = Number(st.remindBefore) || 0
    const repeat = Number(st.repeatEvery) || 0
    const pre = [], due = [], changes = {}
    for (const t of cur) {
      if (t.date !== todayKey() || !OPEN(t.status) || !t.deadline) continue
      const dl = deadlineDate(t)
      const mins = (dl - n) / 60000
      if (mins <= 0) {
        const last = t.lastNotified ? new Date(t.lastNotified) : null
        if (!t.notifiedDue || (repeat && last && (n - last) / 60000 >= repeat)) {
          due.push(t); changes[t.id] = { notifiedDue: true, notifiedPre: true, lastNotified: n.toISOString() }
        }
      } else if (before && mins <= before && !t.notifiedPre) {
        pre.push(t); changes[t.id] = { notifiedPre: true }
      }
    }
    if (pre.length) {
      const body = pre.map((t) => `• ${t.title} — ${t.deadline}`).join('\n')
      notify(pre.length === 1 ? `${before} წუთი დარჩა: ${pre[0].title}` : `${pre.length} ტასკს ვადა უახლოვდება`, body)
      toast(`ვადა უახლოვდება: ${pre.map((t) => t.title).join(', ')}`, 'alert')
    }
    if (due.length) {
      const body = due.map((t) => `• ${t.title} (ვადა ${t.deadline})`).join('\n')
      notify(due.length === 1 ? `ვადა გავიდა: ${due[0].title}` : `${due.length} ტასკს ვადა გაუვიდა`, body + '\nჯერ არ არის შესრულებული.')
      toast(`ვადა გავიდა: ${due.map((t) => t.title).join(', ')}`, 'alert')
    }
    if (pre.length || due.length) {
      if (st.sound) beep()
      setTasks((ts) => ts.map((t) => (changes[t.id] ? { ...t, ...changes[t.id] } : t)))
    }
  }

  // ---------- mutations ----------
  const update = (id, patch) => setTasks((ts) => ts.map((t) => {
    if (t.id !== id) return t
    const next = { ...t, ...patch, updatedAt: new Date().toISOString() }
    if (patch.status) next.completedAt = patch.status === 'done' ? new Date().toISOString() : null
    if ('deadline' in patch || 'date' in patch) { next.notifiedPre = false; next.notifiedDue = false; next.lastNotified = null }
    return next
  }))
  const addTask = ({ title, deadline, category, urgent }) => {
    const iso = new Date().toISOString()
    const t = { id: uid(), title: title.trim(), status: urgent ? 'urgent' : 'todo', date: day, originDate: day, deadline: deadline || null, category: category || null,
      comments: [], carried: 0, days: [], createdAt: iso, updatedAt: iso }
    setTasks((ts) => [...ts, t])
    return t
  }
  const removeTask = (id) => {
    const t = tasks.find((x) => x.id === id)
    setTasks((ts) => ts.filter((x) => x.id !== id))
    if (selectedId === id) setSelectedId(null)
    if (t) toast(`წაიშალა: ${t.title}`)
  }
  const addComment = (id, text) => update(id, { comments: [...(tasks.find((t) => t.id === id)?.comments || []), { id: uid(), text, at: new Date().toISOString() }] })
  const removeComment = (id, cid) => update(id, { comments: (tasks.find((t) => t.id === id)?.comments || []).filter((c) => c.id !== cid) })

  // ---------- derived ----------
  const dayTasks = useMemo(() => tasks.filter((t) => t.date === day), [tasks, day])
  const movedOut = useMemo(() => (day < today ? tasks.filter((t) => t.date !== day && (t.days || []).includes(day)) : []), [tasks, day, today])
  const counts = useMemo(() => {
    const c = { all: dayTasks.length, todo: 0, urgent: 0, progress: 0, done: 0, blocked: 0 }
    dayTasks.forEach((t) => c[t.status]++)
    return c
  }, [dayTasks])
  const visible = useMemo(() => {
    let l = filter === 'all' ? dayTasks : dayTasks.filter((t) => t.status === filter)
    if (query.trim()) l = l.filter((t) => (t.title + ' ' + (t.comments || []).map((c) => c.text).join(' ')).toLowerCase().includes(query.toLowerCase()))
    return sortTasks(l, now)
  }, [dayTasks, filter, now, query])
  const selected = tasks.find((t) => t.id === selectedId) || null
  const overdueCount = tasks.filter((t) => t.date === today && isOverdue(t, now)).length

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      if (e.key === 'Escape') { setSelectedId(null); setShowSettings(false) }
      if (!typing && (e.key === 'n' || e.key === 'N' || (e.ctrlKey && e.key.toLowerCase() === 'n'))) {
        e.preventDefault(); setView('day'); setTimeout(() => document.getElementById('quick-add')?.focus(), 30)
      }
      if (!typing && view === 'day' && e.key === 'ArrowLeft' && !e.ctrlKey) setDay((d) => addDays(d, -1))
      if (!typing && view === 'day' && e.key === 'ArrowRight' && !e.ctrlKey) setDay((d) => addDays(d, 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view])

  if (!ready) return <div className="grid h-full place-items-center text-mute">იტვირთება…</div>

  return (
    <div className="flex h-full flex-col">
      <Header view={view} setView={(v) => { setView(v); if (v === 'day') setDay(today) }} onSettings={() => setShowSettings(true)} overdue={overdueCount} now={now} />

      {upd?.status === 'ready' && (
        <div className="flex animate-fadeUp items-center justify-center gap-4 bg-ink px-6 py-2.5 text-[13px] text-white">
          <RefreshCw size={14} />
          <span>ახალი ვერსია {upd.version} მზადაა. შენი ტასკები შენარჩუნდება.</span>
          <button onClick={() => desktop.installUpdate()} className="rounded-full bg-white px-3.5 py-1 text-ink transition hover:bg-white/85">გადატვირთვა და განახლება</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto">
          {view === 'day' ? (
            <DayView
              day={day} setDay={setDay} today={today} now={now}
              counts={counts} filter={filter} setFilter={setFilter}
              tasks={visible} allDay={dayTasks} movedOut={movedOut}
              selectedId={selectedId} onSelect={(id) => setSelectedId((s) => (s === id ? null : id))}
              onAdd={addTask} onUpdate={update} onRemove={removeTask}
              query={query} setQuery={setQuery}
            />
          ) : (
            <HistoryView tasks={tasks} today={today} onOpen={(d) => { setDay(d); setView('day') }} />
          )}
        </main>

        {selected && view === 'day' && (
          <DetailPanel
            key={selected.id} task={selected} today={today} now={now}
            onClose={() => setSelectedId(null)} onUpdate={update} onRemove={removeTask}
            onComment={addComment} onRemoveComment={removeComment}
          />
        )}
      </div>

      {showSettings && (
        <SettingsModal
          settings={settings} setSettings={setSettings} onClose={() => setShowSettings(false)}
          tasks={tasks} setTasks={setTasks} toast={toast} upd={upd}
        />
      )}

      <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex max-w-[560px] animate-fadeUp items-center gap-2.5 rounded-full px-5 py-2.5 text-[13px] shadow-[0_8px_30px_rgba(0,0,0,.12)] ${t.kind === 'alert' ? 'bg-[#e5484d] text-white' : 'bg-ink text-white'}`}>
            {t.kind === 'alert' ? <BellRing size={15} /> : <Check size={15} />}
            <span className="truncate">{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ======================================================================
function Header({ view, setView, onSettings, overdue, now }) {
  const nav = [
    { id: 'day', label: 'დღეს', icon: CalendarDays },
    { id: 'history', label: 'ისტორია', icon: History },
  ]
  return (
    <header className="flex h-[72px] shrink-0 items-center gap-10 border-b border-line px-8">
      <button onClick={() => setView('day')} className="select-none text-[26px] font-bold tracking-[-0.04em]">
        Tasks<span>.</span>
      </button>
      <nav className="flex items-center gap-6">
        {nav.map((n) => (
          <button key={n.id} onClick={() => setView(n.id)}
            className={`relative py-1 text-[15px] transition-colors ${view === n.id ? 'text-ink' : 'text-mute hover:text-ink'}`}>
            {n.label}
            <span className={`absolute -bottom-0.5 left-0 h-px bg-ink transition-all duration-300 ${view === n.id ? 'w-full' : 'w-0'}`} />
          </button>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-4">
        {overdue > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fdeeee] px-3 py-1 text-[12px] text-[#c4262b]">
            <AlertTriangle size={13} /> ვადაგასული: {overdue}
          </span>
        )}
        <span className="tabular-nums text-[13px] text-mute">{nowHM()}</span>
        <button onClick={onSettings} className="pill"><Settings size={14} /> პარამეტრები</button>
      </div>
    </header>
  )
}

// ======================================================================
function DayView({ day, setDay, today, now, counts, filter, setFilter, tasks, allDay, movedOut, selectedId, onSelect, onAdd, onUpdate, onRemove, query, setQuery }) {
  const isPast = day < today
  const done = counts.done
  const total = counts.all + movedOut.length
  const pct = total ? Math.round((done / total) * 100) : 0
  const filters = [{ id: 'all', label: 'ყველა' }, ...STATUS_ORDER.map((s) => ({ id: s, label: STATUSES[s].label }))]

  return (
    <div className="mx-auto max-w-[920px] px-8 pb-24 pt-10">
      {/* date heading */}
      <div className="flex items-end justify-between gap-6">
        <div>
          <div className="label flex items-center gap-2">
            <span className="text-ink">{relDay(day)}</span>
            {relDay(day) !== weekday(day) && <span>{weekday(day)}</span>}
            <span>{fromKey(day).getFullYear()}</span>
          </div>
          <h1 className="mt-1 text-[44px] font-medium leading-[1.05] tracking-[-0.03em]">{fmtDay(day)}</h1>
        </div>
        <div className="flex items-center gap-2 pb-1">
          {day !== today && <button className="pill" onClick={() => setDay(today)}>დღეს</button>}
          <button className="grid h-9 w-9 place-items-center rounded-full border border-line transition hover:border-ink" title="წინა დღე (←)" onClick={() => setDay(addDays(day, -1))}><ChevronLeft size={16} /></button>
          <label className="relative grid h-9 w-9 cursor-pointer place-items-center rounded-full border border-line transition hover:border-ink" title="თარიღის არჩევა">
            <CalendarDays size={15} />
            <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
          </label>
          <button className="grid h-9 w-9 place-items-center rounded-full border border-line transition hover:border-ink" title="შემდეგი დღე (→)" onClick={() => setDay(addDays(day, 1))}><ChevronRight size={16} /></button>
        </div>
      </div>

      {/* progress */}
      <div className="mt-8">
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="text-mute">დღის პროგრესი</span>
          <span className="tabular-nums"><span className="font-medium">{done}</span><span className="text-mute"> / {total} შესრულებული · {pct}%</span></span>
        </div>
        <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-ink transition-all duration-700 ease-out" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* quick add */}
      {!isPast ? <QuickAdd onAdd={onAdd} day={day} today={today} /> : (
        <div className="mt-8 rounded-2xl bg-soft px-5 py-4 text-[13px] text-mute">ეს წარსული დღეა — აქ ჩანს ის, რაც ამ დღეს იყო. შეუსრულებელი ტასკები ავტომატურად გადავიდა შემდეგ დღეზე.</div>
      )}

      {/* filters */}
      <div className="mt-10 flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors ${filter === f.id ? 'border-ink bg-ink text-white' : 'border-line text-[#444] hover:border-ink'}`}>
            {f.id !== 'all' && <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUSES[f.id].dot }} />}
            {f.label}
            <span className={`tabular-nums ${filter === f.id ? 'text-white/60' : 'text-mute'}`}>{counts[f.id]}</span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 border-b border-line py-1 focus-within:border-ink">
          <Search size={14} className="text-mute" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ძებნა" className="w-36 bg-transparent text-[13px] placeholder:text-mute" />
        </div>
      </div>

      {/* list */}
      <ul className="mt-4 border-t border-line">
        {tasks.map((t, i) => (
          <TaskRow key={t.id} t={t} i={i} now={now} today={today} selected={selectedId === t.id}
            onSelect={() => onSelect(t.id)} onUpdate={onUpdate} onRemove={onRemove} />
        ))}
        {filter === 'all' && !query && movedOut.map((t) => (
          <li key={t.id + '-moved'} className="flex items-center gap-4 border-b border-line py-4 text-mute">
            <ArrowRight size={16} className="ml-1 shrink-0" />
            <span className="flex-1 truncate">{t.title}</span>
            <span className="text-[12px]">გადავიდა შემდეგ დღეზე · ახლა: {STATUSES[t.status].label}</span>
          </li>
        ))}
      </ul>
      {tasks.length === 0 && movedOut.length === 0 && <Empty filter={filter} isPast={isPast} hasAny={allDay.length > 0} />}

      {!isPast && <p className="mt-10 text-[12px] text-mute">მინიშნება: <Kbd>N</Kbd> ახალი ტასკი · <Kbd>←</Kbd> <Kbd>→</Kbd> დღეებს შორის გადასვლა · <Kbd>Esc</Kbd> პანელის დახურვა</p>}
    </div>
  )
}

const Kbd = ({ children }) => <kbd className="rounded border border-line px-1.5 py-0.5 font-sans text-[11px] text-[#555]">{children}</kbd>

function Empty({ filter, isPast, hasAny }) {
  return (
    <div className="animate-fadeUp py-16 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-line"><Check size={18} className="text-mute" /></div>
      <p className="mt-4 text-[15px]">{hasAny ? 'ამ ფილტრში ტასკი არ არის' : isPast ? 'ამ დღეს ტასკები არ ყოფილა' : 'ჯერ ტასკი არ გაქვს'}</p>
      {!hasAny && !isPast && <p className="mt-1 text-[13px] text-mute">ჩაწერე ზემოთ და დააჭირე Enter.</p>}
    </div>
  )
}

// ----------------------------------------------------------------------
function QuickAdd({ onAdd, day, today }) {
  const [title, setTitle] = useState('')
  const [deadline, setDeadline] = useState('')
  const [category, setCategory] = useState('')
  const [urgent, setUrgent] = useState(false)
  const submit = (e) => {
    e?.preventDefault()
    if (!title.trim()) return
    onAdd({ title, deadline, category, urgent })
    setTitle(''); setDeadline(''); setUrgent(false)
  }
  return (
    <form onSubmit={submit} className="mt-10">
      <div className="flex items-center gap-3 border-b border-ink pb-3">
        <Plus size={20} className="shrink-0" />
        <input id="quick-add" autoFocus value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder={day === today ? 'რა უნდა გააკეთო დღეს?' : `ახალი ტასკი — ${fmtDay(day)}`}
          className="min-w-0 flex-1 bg-transparent text-[19px] placeholder:text-[#b5b5b5]" />
        <button type="submit" disabled={!title.trim()} className="pill-solid disabled:opacity-30">დამატება <span className="text-white/50">↵</span></button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-5 text-[13px]">
        <label className="flex items-center gap-2 text-mute">
          <Clock size={14} /> დასრულდეს
          <input type="time" value={deadline} onChange={(e) => setDeadline(e.target.value)}
            className="rounded-full border border-line px-2.5 py-1 text-ink transition hover:border-ink focus:border-ink" />
          {deadline && <button type="button" onClick={() => setDeadline('')} className="text-mute hover:text-ink"><X size={13} /></button>}
        </label>
        <button type="button" onClick={() => setUrgent((u) => !u)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors ${urgent ? 'border-[#e5484d] bg-[#e5484d] text-white' : 'border-line text-[#c4262b] hover:border-[#e5484d]'}`}>
          <AlertTriangle size={13} /> სასწრაფო
        </button>
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-mute">კატეგორია</span>
          {Object.entries(CATEGORIES).map(([k, c]) => (
            <button type="button" key={k} onClick={() => setCategory(category === k ? '' : k)}
              className={`rounded-full border px-3 py-1 transition-colors ${category === k ? 'border-ink bg-ink text-white' : 'border-line text-[#555] hover:border-ink'}`}>{c.label}</button>
          ))}
        </div>
      </div>
    </form>
  )
}

// ----------------------------------------------------------------------
function StatusIcon({ status, size = 20 }) {
  const c = STATUSES[status].dot
  if (status === 'done') return <span className="grid place-items-center rounded-full" style={{ width: size, height: size, background: c }}><Check size={size * 0.6} color="#fff" strokeWidth={3} /></span>
  if (status === 'progress') return <span className="grid place-items-center rounded-full border-2" style={{ width: size, height: size, borderColor: c }}><span className="rounded-full" style={{ width: size * 0.4, height: size * 0.4, background: c }} /></span>
  if (status === 'urgent') return <span className="grid place-items-center rounded-full font-bold leading-none text-white" style={{ width: size, height: size, background: c, fontSize: size * 0.62 }}>!</span>
  if (status === 'blocked') return <span className="grid place-items-center rounded-full" style={{ width: size, height: size, background: c }}><X size={size * 0.6} color="#fff" strokeWidth={3} /></span>
  return <span className="block rounded-full border-2 border-[#c9c9c9] transition-colors group-hover/st:border-ink" style={{ width: size, height: size }} />
}

// The menu is rendered into <body> with fixed positioning, so no row or panel can ever cover it.
// It opens below the badge, or above it when there is not enough room underneath.
function StatusMenu({ value, onChange }) {
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const menuRef = useRef(null)
  const MENU_H = STATUS_ORDER.length * 40 + 14
  const toggle = () => {
    if (pos) return setPos(null)
    const r = btnRef.current.getBoundingClientRect()
    const below = window.innerHeight - r.bottom
    const up = below < MENU_H + 16 && r.top > MENU_H + 16
    setPos({ right: Math.max(8, window.innerWidth - r.right), top: up ? r.top - MENU_H - 8 : r.bottom + 8, up })
  }
  useEffect(() => {
    if (!pos) return
    const close = (e) => { if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setPos(null) }
    const shut = () => setPos(null)
    const esc = (e) => { if (e.key === 'Escape') setPos(null) }
    document.addEventListener('mousedown', close)
    window.addEventListener('resize', shut)
    window.addEventListener('scroll', shut, true)
    window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('resize', shut); window.removeEventListener('scroll', shut, true); window.removeEventListener('keydown', esc) }
  }, [pos])
  const s = STATUSES[value]
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <button ref={btnRef} onClick={toggle} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[12px] transition ${s.tone} hover:brightness-95`}>
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} />{s.label}
      </button>
      {pos && createPortal(
        <div ref={menuRef} onClick={(e) => e.stopPropagation()} style={{ top: pos.top, right: pos.right }}
          className="fixed z-[100] w-56 animate-fadeUp rounded-2xl border border-line bg-white p-1.5 shadow-[0_16px_50px_rgba(0,0,0,.16)]">
          {STATUS_ORDER.map((k) => (
            <button key={k} onClick={() => { onChange(k); setPos(null) }}
              className={`flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] transition hover:bg-soft ${k === value ? 'bg-soft font-medium' : ''}`}>
              <StatusIcon status={k} size={16} />
              <span className="flex-1">{STATUSES[k].label}</span>
              {k === value && <Check size={14} />}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}

const NEXT = { todo: 'progress', urgent: 'progress', progress: 'done', done: 'todo', blocked: 'todo' }

function TaskRow({ t, i, now, today, selected, onSelect, onUpdate, onRemove }) {
  const overdue = t.date === today && isOverdue(t, now)
  const closed = t.status === 'done' || t.status === 'blocked'
  const mins = t.deadline && OPEN(t.status) && t.date === today ? Math.round((deadlineDate(t) - now) / 60000) : null
  const soon = mins !== null && mins > 0 && mins <= 60
  return (
    <li onClick={onSelect} style={{ animationDelay: `${Math.min(i, 10) * 25}ms` }}
      className={`group relative flex animate-fadeUp cursor-pointer focus-within:z-20 items-center gap-4 border-b border-line py-4 pl-1 pr-2 transition-colors ${selected ? 'bg-soft' : 'hover:bg-[#fafafa]'}`}>
      {(overdue || t.status === 'urgent') && <span className="absolute left-[-14px] top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-full bg-[#e5484d]" />}
      <button title={`შემდეგი სტატუსი: ${STATUSES[NEXT[t.status]].label}`} onClick={(e) => { e.stopPropagation(); onUpdate(t.id, { status: NEXT[t.status] }) }}
        className="group/st shrink-0 transition-transform active:scale-90">
        <StatusIcon status={t.status} />
      </button>
      <div className="min-w-0 flex-1">
        <div className={`line-clamp-2 text-[16px] transition-colors ${closed ? 'text-mute' : ''} ${t.status === 'done' ? 'line-through decoration-[#bbb]' : ''} ${t.status === 'urgent' ? 'font-medium text-[#c4262b]' : ''}`}>{t.title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-mute">
          {t.deadline && (
            <span className={`inline-flex items-center gap-1 ${overdue ? 'font-medium text-[#e5484d]' : soon ? 'text-[#c27c0e]' : ''}`}>
              <Clock size={12} />{overdue ? `ვადა გავიდა · ${t.deadline}` : soon ? `${t.deadline} · დარჩა ${mins} წთ` : `${t.deadline}-მდე`}
            </span>
          )}
          {t.carried > 0 && <span className="inline-flex items-center gap-1"><CornerDownRight size={12} />გადმოტანილი · {t.carried} დღე</span>}
          {t.comments?.length > 0 && <span className="inline-flex items-center gap-1"><MessageSquare size={12} />{t.comments.length}</span>}
          {CATEGORIES[t.category] && <span>{CATEGORIES[t.category].label}</span>}
          {t.comments?.length > 0 && <span className="max-w-[320px] truncate italic">„{t.comments[t.comments.length - 1].text}“</span>}
        </div>
      </div>
      <StatusMenu value={t.status} onChange={(s) => onUpdate(t.id, { status: s })} />
      <button title="წაშლა" onClick={(e) => { e.stopPropagation(); onRemove(t.id) }}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-mute opacity-0 transition hover:bg-white hover:text-[#e5484d] group-hover:opacity-100">
        <Trash2 size={15} />
      </button>
    </li>
  )
}

// ======================================================================
function DetailPanel({ task: t, today, now, onClose, onUpdate, onRemove, onComment, onRemoveComment }) {
  const [title, setTitle] = useState(t.title)
  const [comment, setComment] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const listRef = useRef(null)
  useEffect(() => { listRef.current?.scrollTo({ top: 1e6, behavior: 'smooth' }) }, [t.comments?.length])
  const saveTitle = () => { const v = title.trim(); if (v && v !== t.title) onUpdate(t.id, { title: v }); else setTitle(t.title) }
  const send = () => { const v = comment.trim(); if (!v) return; onComment(t.id, v); setComment('') }
  const overdue = t.date === today && isOverdue(t, now)

  return (
    <aside className="flex w-[420px] shrink-0 animate-slideIn flex-col border-l border-line bg-white">
      <div className="flex items-center justify-between px-7 pt-6">
        <span className="label">ტასკის დეტალები</span>
        <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mute transition hover:bg-soft hover:text-ink" title="დახურვა (Esc)"><X size={16} /></button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-6">
        <textarea value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
          rows={2} className="mt-3 w-full resize-none bg-transparent text-[22px] font-medium leading-snug tracking-[-0.01em]" />

        {overdue && (
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-[#fdeeee] px-3.5 py-2.5 text-[13px] text-[#c4262b]"><AlertTriangle size={14} />ვადა ({t.deadline}) გავიდა და ტასკი ჯერ არ არის შესრულებული</div>
        )}

        {/* status */}
        <Section label="სტატუსი">
          <div className="grid grid-cols-2 gap-2">
            {STATUS_ORDER.map((k) => (
              <button key={k} onClick={() => onUpdate(t.id, { status: k })}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] transition ${t.status === k ? 'border-ink' : 'border-line text-[#555] hover:border-[#bbb]'}`}>
                <StatusIcon status={k} size={15} />{STATUSES[k].label}
              </button>
            ))}
          </div>
        </Section>

        {/* deadline + date */}
        <Section label="ვადა და დღე">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 transition focus-within:border-ink">
              <Bell size={14} className="text-mute" />
              <input type="time" value={t.deadline || ''} onChange={(e) => onUpdate(t.id, { deadline: e.target.value || null })} className="w-full bg-transparent text-[13px]" />
              {t.deadline && <button onClick={() => onUpdate(t.id, { deadline: null })} className="text-mute hover:text-ink"><X size={13} /></button>}
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 transition focus-within:border-ink">
              <CalendarDays size={14} className="text-mute" />
              <input type="date" value={t.date} onChange={(e) => e.target.value && onUpdate(t.id, { date: e.target.value })} className="w-full bg-transparent text-[13px]" />
            </label>
          </div>
          <div className="mt-2 flex gap-2">
            {t.date !== addDays(today, 1) && OPEN(t.status) && <button className="pill-ghost border border-line" onClick={() => onUpdate(t.id, { date: addDays(today, 1) })}>ხვალისთვის გადადება</button>}
            {t.date !== today && <button className="pill-ghost border border-line" onClick={() => onUpdate(t.id, { date: today })}>დღეზე გადმოტანა</button>}
          </div>
          {!t.deadline && <p className="mt-2 text-[12px] text-mute">დააყენე დრო და აპი შეგახსენებს, თუ ტასკი ამ დრომდე არ შესრულდება.</p>}
        </Section>

        {/* category */}
        <Section label="კატეგორია">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(CATEGORIES).map(([k, c]) => (
              <button key={k} onClick={() => onUpdate(t.id, { category: t.category === k ? null : k })}
                className={`rounded-full border px-3 py-1 text-[13px] transition-colors ${t.category === k ? 'border-ink bg-ink text-white' : 'border-line text-[#555] hover:border-ink'}`}>{c.label}</button>
            ))}
          </div>
        </Section>

        {/* comments */}
        <Section label={`კომენტარები${t.comments?.length ? ` · ${t.comments.length}` : ''}`}>
          <div ref={listRef} className="space-y-2">
            {(t.comments || []).map((c) => (
              <div key={c.id} className="group animate-fadeUp rounded-2xl bg-soft px-4 py-3">
                <div className="flex items-center justify-between text-[11px] text-mute">
                  <span>{fmtStamp(c.at)}</span>
                  <button onClick={() => onRemoveComment(t.id, c.id)} className="opacity-0 transition hover:text-[#e5484d] group-hover:opacity-100"><Trash2 size={12} /></button>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed">{c.text}</p>
              </div>
            ))}
            {!t.comments?.length && <p className="text-[13px] text-mute">კომენტარი ჯერ არ არის.</p>}
          </div>
          <div className="mt-3 flex items-end gap-2 rounded-2xl border border-line p-2 pl-4 transition focus-within:border-ink">
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
              placeholder="დაწერე კომენტარი… (Enter — გაგზავნა)" className="min-h-[44px] flex-1 resize-none bg-transparent py-1.5 text-[14px] placeholder:text-[#b5b5b5]" />
            <button onClick={send} disabled={!comment.trim()} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-white transition disabled:opacity-25"><Send size={14} /></button>
          </div>
        </Section>

        {/* meta */}
        <div className="mt-8 space-y-1 border-t border-line pt-4 text-[12px] text-mute">
          {t.createdAt && <div>შექმნილია: {fmtStamp(t.createdAt)}</div>}
          {t.carried > 0 && <div>პირველად დაემატა {fmtDayFull(t.originDate || t.days?.[0] || t.date)} · გადმოტანილია {t.carried} დღით</div>}
          {t.completedAt && t.status === 'done' && <div>შესრულდა: {fmtStamp(t.completedAt)}</div>}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-line px-7 py-4">
        {confirmDel ? (
          <div className="flex items-center gap-2 text-[13px]">
            <span>წავშალო?</span>
            <button onClick={() => onRemove(t.id)} className="rounded-full bg-[#e5484d] px-3.5 py-1.5 text-white">დიახ, წაშალე</button>
            <button onClick={() => setConfirmDel(false)} className="pill-ghost">გაუქმება</button>
          </div>
        ) : (
          <button onClick={() => setConfirmDel(true)} className="pill-ghost hover:!text-[#e5484d]"><Trash2 size={14} /> წაშლა</button>
        )}
        {!confirmDel && t.status !== 'done' && (
          <button onClick={() => onUpdate(t.id, { status: 'done' })} className="pill-solid"><Check size={14} /> შესრულებულია</button>
        )}
      </div>
    </aside>
  )
}

const Section = ({ label, children }) => (
  <section className="mt-7">
    <div className="label mb-2.5">{label}</div>
    {children}
  </section>
)

// ======================================================================
function HistoryView({ tasks, today, onOpen }) {
  const days = useMemo(() => {
    const map = new Map()
    const touch = (d) => { if (!map.has(d)) map.set(d, { day: d, todo: 0, urgent: 0, progress: 0, done: 0, blocked: 0, moved: 0, total: 0 }); return map.get(d) }
    tasks.forEach((t) => {
      const r = touch(t.date); r[t.status]++; r.total++
      ;(t.days || []).forEach((d) => { if (d !== t.date) { const x = touch(d); x.moved++; x.total++ } })
    })
    return [...map.values()].sort((a, b) => (a.day < b.day ? 1 : -1))
  }, [tasks])
  const totals = useMemo(() => {
    const c = { all: tasks.length, done: tasks.filter((t) => t.status === 'done').length, carried: tasks.filter((t) => t.carried > 0).length, blocked: tasks.filter((t) => t.status === 'blocked').length }
    return c
  }, [tasks])

  let lastMonth = null
  return (
    <div className="mx-auto max-w-[920px] px-8 pb-24 pt-10">
      <div className="label">ყველა დღე</div>
      <h1 className="mt-1 text-[44px] font-medium leading-[1.05] tracking-[-0.03em]">ისტორია</h1>

      <div className="mt-8 grid grid-cols-4 border-y border-line">
        {[['სულ ტასკი', totals.all], ['შესრულებული', totals.done], ['ოდესმე გადატანილი', totals.carried], ['ვერ სრულდება', totals.blocked]].map(([l, v], i) => (
          <div key={l} className={`py-5 ${i ? 'border-l border-line pl-6' : ''}`}>
            <div className="text-[30px] font-medium tabular-nums tracking-tight">{v}</div>
            <div className="label mt-0.5">{l}</div>
          </div>
        ))}
      </div>

      <ul className="mt-8">
        {days.map((d) => {
          const m = d.day.slice(0, 7)
          const header = m !== lastMonth ? (lastMonth = m, <li key={m} className="label pb-2 pt-6">{MONTHS[fromKey(d.day).getMonth()]} {d.day.slice(0, 4)}</li>) : null
          const pct = d.total ? Math.round((d.done / d.total) * 100) : 0
          return (
            <React.Fragment key={d.day}>
              {header}
              <li onClick={() => onOpen(d.day)} className="group flex cursor-pointer items-center gap-6 border-t border-line py-4 transition-colors hover:bg-[#fafafa]">
                <div className="w-40 shrink-0">
                  <div className="text-[16px]">{fmtDay(d.day)}</div>
                  <div className="text-[12px] text-mute">{d.day === today ? 'დღეს' : weekday(d.day)}</div>
                </div>
                <div className="flex-1">
                  <div className="flex h-[6px] w-full overflow-hidden rounded-full bg-line">
                    {['done', 'urgent', 'progress', 'todo', 'blocked'].map((s) => d[s] > 0 && <div key={s} style={{ width: `${(d[s] / d.total) * 100}%`, background: STATUSES[s].dot }} />)}
                    {d.moved > 0 && <div style={{ width: `${(d.moved / d.total) * 100}%`, background: '#d6d6d6' }} />}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 text-[12px] text-mute">
                    {STATUS_ORDER.map((s) => d[s] > 0 && <span key={s}><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: STATUSES[s].dot }} />{STATUSES[s].label} {d[s]}</span>)}
                    {d.moved > 0 && <span>გადავიდა შემდეგ დღეზე {d.moved}</span>}
                  </div>
                </div>
                <div className="w-14 text-right text-[15px] tabular-nums">{pct}%</div>
                <ChevronRight size={16} className="text-mute transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </li>
            </React.Fragment>
          )
        })}
      </ul>
    </div>
  )
}

// ======================================================================
function SettingsModal({ settings, setSettings, onClose, tasks, setTasks, toast, upd }) {
  const [autostart, setAutostart] = useState(false)
  const [path, setPath] = useState('')
  useEffect(() => {
    desktop?.getAutostart().then(setAutostart)
    desktop?.dataPath().then(setPath)
  }, [])
  const set = (k, v) => setSettings((s) => ({ ...s, [k]: v }))

  const exportCSV = async () => { if (await exportFile(toCSV(tasks), `tasks-${todayKey()}.csv`, 'csv')) toast('CSV ფაილი შეინახა — გაიხსნება Excel-ში ან Google Sheets-ში') }
  const exportJSON = async () => { flush(); if (await exportFile(JSON.stringify({ version: 1, tasks, settings }, null, 2), `tasks-backup-${todayKey()}.json`, 'json')) toast('სარეზერვო ასლი შეინახა') }
  const doImport = async () => {
    const raw = await importFile(); if (!raw) return
    try {
      const data = JSON.parse(raw)
      if (!Array.isArray(data.tasks)) throw new Error()
      setTasks(rollover(data.tasks, todayKey(), settings.carryBlocked).tasks)
      if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings })
      toast(`აღდგა ${data.tasks.length} ტასკი`)
    } catch { toast('ფაილი ვერ წავიკითხე — ეს Daily Tasks-ის სარეზერვო ფაილი არ არის', 'alert') }
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/20 p-6 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()} className="max-h-full w-full max-w-[560px] animate-fadeUp overflow-y-auto rounded-3xl bg-white p-8 shadow-[0_30px_80px_rgba(0,0,0,.18)]">
        <div className="flex items-center justify-between">
          <h2 className="text-[26px] font-medium tracking-[-0.02em]">პარამეტრები</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-mute hover:bg-soft hover:text-ink"><X size={16} /></button>
        </div>

        <Group title="შეხსენებები">
          <Row label="წინასწარ შეხსენება" hint="ვადის დადგომამდე">
            <Select value={settings.remindBefore} onChange={(v) => set('remindBefore', +v)} options={[[0, 'გამორთული'], [5, '5 წუთით ადრე'], [10, '10 წუთით ადრე'], [15, '15 წუთით ადრე'], [30, '30 წუთით ადრე'], [60, '1 საათით ადრე']]} />
          </Row>
          <Row label="განმეორება ვადის გასვლის შემდეგ" hint="სანამ ტასკს არ შეასრულებ">
            <Select value={settings.repeatEvery} onChange={(v) => set('repeatEvery', +v)} options={[[0, 'არ გაიმეორო'], [15, 'ყოველ 15 წუთში'], [30, 'ყოველ 30 წუთში'], [60, 'ყოველ საათში']]} />
          </Row>
          <Row label="ხმოვანი სიგნალი"><Toggle on={settings.sound} onChange={(v) => set('sound', v)} /></Row>
          <div className="pt-1"><button className="pill" onClick={() => { notify('სატესტო შეხსენება', 'ასე გამოჩნდება შეხსენება, როცა ტასკის ვადა მოახლოვდება.'); if (settings.sound) beep() }}><Bell size={14} /> შეხსენების ტესტი</button></div>
        </Group>

        <Group title="დღეზე გადატანა">
          <Row label="შეუსრულებელი ტასკები" hint="შესასრულებელი და მიმდინარე ტასკები ყოველთვის გადადის შემდეგ დღეზე"><span className="text-[13px] text-mute">ავტომატურად</span></Row>
          <Row label="„ვერ სრულდება“ ტასკებიც გადავიდეს"><Toggle on={settings.carryBlocked} onChange={(v) => set('carryBlocked', v)} /></Row>
        </Group>

        {isDesktop && (
          <Group title="სისტემა">
            <Row label="კომპიუტერის ჩართვისას გაეშვას" hint="ფონურ რეჟიმში, რომ შეხსენებები არ გამოგრჩეს">
              <Toggle on={autostart} onChange={async (v) => setAutostart(await desktop.setAutostart(v))} />
            </Row>
          </Group>
        )}

        <Group title="მონაცემები">
          <p className="text-[13px] text-mute">ყველაფერი ინახება მხოლოდ შენს კომპიუტერში{path ? ':' : '.'}</p>
          {path && <p className="mt-1 break-all rounded-xl bg-soft px-3 py-2 font-mono text-[11px] text-[#555]">{path}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="pill" onClick={exportCSV}><Download size={14} /> ექსპორტი CSV (Excel / Sheets)</button>
            <button className="pill" onClick={exportJSON}><Download size={14} /> სარეზერვო ასლი</button>
            <button className="pill" onClick={doImport}><Upload size={14} /> აღდგენა ასლიდან</button>
            {isDesktop && <button className="pill" onClick={() => desktop.openDataFolder()}><FolderOpen size={14} /> საქაღალდის გახსნა</button>}
          </div>
        </Group>

        {isDesktop && (
          <Group title="ვერსია">
            <Row label={`Daily Tasks ${upd?.current || ''}`} hint={{
              checking: 'განახლებას ვამოწმებ…', downloading: `იტვირთება ვერსია ${upd?.version || ''}${upd?.percent != null ? ` · ${upd.percent}%` : ''}`,
              ready: `ვერსია ${upd?.version} მზადაა დასაყენებლად`, latest: 'უახლესი ვერსია გაქვს', error: 'განახლება ვერ შემოწმდა (ინტერნეტი?)',
            }[upd?.status] || 'განახლება ავტომატურად მოწმდება გახსნისას'}>
              {upd?.status === 'ready'
                ? <button className="pill-solid" onClick={() => desktop.installUpdate()}><RefreshCw size={14} /> განახლება</button>
                : <button className="pill" onClick={() => desktop.checkUpdate()}><RefreshCw size={14} /> შემოწმება</button>}
            </Row>
          </Group>
        )}
      </div>
    </div>
  )
}

const Group = ({ title, children }) => (
  <section className="mt-7 border-t border-line pt-5">
    <div className="label mb-3">{title}</div>
    <div className="space-y-3">{children}</div>
  </section>
)
const Row = ({ label, hint, children }) => (
  <div className="flex items-center justify-between gap-6">
    <div><div className="text-[14px]">{label}</div>{hint && <div className="text-[12px] text-mute">{hint}</div>}</div>
    <div className="shrink-0">{children}</div>
  </div>
)
const Toggle = ({ on, onChange }) => (
  <button onClick={() => onChange(!on)} className={`relative h-6 w-11 rounded-full transition-colors ${on ? 'bg-ink' : 'bg-[#dcdcdc]'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
)
const Select = ({ value, onChange, options }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className="cursor-pointer rounded-full border border-line bg-white px-3 py-1.5 text-[13px] transition hover:border-ink">
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
)

// ----------------------------------------------------------------------
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    ;[0, 0.18].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = i ? 1046 : 784
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35)
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.4)
    })
    setTimeout(() => ctx.close(), 1200)
  } catch {}
}
