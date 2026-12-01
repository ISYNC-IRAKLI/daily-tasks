// Desktop (Electron) saves to a JSON file in the user's AppData folder.
// In a plain browser (dev / preview) it falls back to localStorage.
const KEY = 'daily-tasks-v1'
const d = typeof window !== 'undefined' ? window.desktop : undefined
export const isDesktop = !!d

export async function loadData() {
  if (d) return await d.load()
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null } catch { return null }
}

let timer = null, pending = null
export function saveData(data) {
  pending = data
  clearTimeout(timer)
  timer = setTimeout(flush, 250)
}
export function flush() {
  if (!pending) return
  const data = pending; pending = null
  if (d) d.save(data).catch(() => {})
  else try { localStorage.setItem(KEY, JSON.stringify(data)) } catch {}
}
if (typeof window !== 'undefined') window.addEventListener('beforeunload', flush)

export async function notify(title, body) {
  if (d) return d.notify(title, body)
  if (!('Notification' in window)) return
  if (Notification.permission === 'default') await Notification.requestPermission()
  if (Notification.permission === 'granted') new Notification(title, { body })
}

export async function exportFile(content, defaultName, ext) {
  if (d) return d.exportFile({ content, defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
  const blob = new Blob([ext === 'csv' ? '﻿' + content : content], { type: 'text/plain;charset=utf-8' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = defaultName; a.click()
  return true
}

export async function importFile() {
  if (d) return d.importFile()
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'
    i.onchange = () => { const f = i.files[0]; if (!f) return res(null); f.text().then(res) }
    i.click()
  })
}

export const desktop = d
