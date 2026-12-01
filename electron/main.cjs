const { app, BrowserWindow, ipcMain, Notification, Tray, Menu, nativeImage, dialog, shell } = require('electron')
const path = require('path')
const fs = require('fs')
let autoUpdater = null
try { autoUpdater = require('electron-updater').autoUpdater } catch {}

const APP_ID = 'ge.isync.dailytasks'
let win = null
let tray = null
let quitting = false

const dataFile = () => path.join(app.getPath('userData'), 'tasks.json')
const iconPath = () => path.join(__dirname, 'icon.png')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
}

function showWindow() {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 820,
    minHeight: 560,
    title: 'Daily Tasks',
    backgroundColor: '#ffffff',
    icon: iconPath(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.setMenuBarVisibility(false)
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show()
  })
  if (process.env.VITE_DEV_URL) win.loadURL(process.env.VITE_DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  // External links open in the default browser
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })

  // Closing the window keeps the app in the tray so reminders still fire
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
      if (!global.__trayHintShown && Notification.isSupported()) {
        global.__trayHintShown = true
        new Notification({ title: 'Daily Tasks მუშაობს ფონურ რეჟიმში', body: 'შეხსენებები გაგრძელდება. გასახსნელად დააჭირე ხატულას ტასკბარში.', icon: iconPath() }).show()
      }
    }
  })
  win.on('closed', () => { win = null })
}

function createTray() {
  const img = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 })
  tray = new Tray(img)
  tray.setToolTip('Daily Tasks')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'გახსნა', click: showWindow },
    { type: 'separator' },
    { label: 'გასვლა', click: () => { quitting = true; app.quit() } },
  ]))
  tray.on('click', showWindow)
}

// ---------- IPC ----------
ipcMain.handle('data:load', () => {
  try {
    if (fs.existsSync(dataFile())) return JSON.parse(fs.readFileSync(dataFile(), 'utf8'))
  } catch (e) {
    // Keep the broken file for recovery and start clean
    try { fs.copyFileSync(dataFile(), dataFile() + '.broken-' + Date.now()) } catch {}
  }
  return null
})

ipcMain.handle('data:save', (_e, data) => {
  const file = dataFile()
  const tmp = file + '.tmp'
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  // keep a single rolling backup
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak')
  fs.renameSync(tmp, file)
  return true
})

ipcMain.handle('data:path', () => dataFile())
ipcMain.handle('data:openFolder', () => shell.openPath(app.getPath('userData')))

ipcMain.handle('file:export', async (_e, { content, defaultName, filters }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters })
  if (canceled || !filePath) return false
  // BOM so Excel / Google Sheets read Georgian correctly in CSV
  const body = filePath.endsWith('.csv') ? '﻿' + content : content
  fs.writeFileSync(filePath, body, 'utf8')
  return true
})

ipcMain.handle('file:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })
  if (canceled || !filePaths[0]) return null
  return fs.readFileSync(filePaths[0], 'utf8')
})

ipcMain.handle('notify', (_e, { title, body }) => {
  if (!Notification.isSupported()) return false
  const n = new Notification({ title, body, icon: iconPath(), urgency: 'critical', timeoutType: 'never' })
  n.on('click', showWindow)
  n.show()
  if (win && !win.isFocused()) win.flashFrame(true)
  return true
})

ipcMain.handle('autostart:get', () => app.getLoginItemSettings().openAtLogin)
ipcMain.handle('autostart:set', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] })
  return app.getLoginItemSettings().openAtLogin
})

// ---------- auto update (GitHub Releases) ----------
let updateState = { status: 'idle', version: null }
function sendUpdate(patch) {
  updateState = { ...updateState, ...patch }
  win?.webContents.send('update:state', updateState)
}
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking' }))
  autoUpdater.on('update-available', (i) => sendUpdate({ status: 'downloading', version: i.version }))
  autoUpdater.on('update-not-available', () => sendUpdate({ status: 'latest' }))
  autoUpdater.on('download-progress', (p) => sendUpdate({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (i) => {
    sendUpdate({ status: 'ready', version: i.version })
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Daily Tasks — განახლება მზადაა', body: `ვერსია ${i.version}. გადატვირთვისთვის გახსენი აპი.`, icon: iconPath() })
      n.on('click', showWindow); n.show()
    }
  })
  autoUpdater.on('error', (e) => sendUpdate({ status: 'error', error: String(e?.message || e).slice(0, 200) }))
  const check = () => autoUpdater.checkForUpdates().catch(() => {})
  setTimeout(check, 4000)
  setInterval(check, 3 * 60 * 60 * 1000)
}
ipcMain.handle('update:get', () => ({ ...updateState, current: app.getVersion() }))
ipcMain.handle('update:check', () => (autoUpdater && app.isPackaged ? autoUpdater.checkForUpdates().then(() => true).catch(() => false) : false))
ipcMain.handle('update:install', () => { quitting = true; autoUpdater?.quitAndInstall(false, true) })

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  createWindow()
  createTray()
  setupUpdater()
  app.on('activate', showWindow)
})

app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { /* stay in tray */ })
