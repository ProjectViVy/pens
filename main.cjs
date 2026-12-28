const { app, BrowserWindow, dialog, Menu, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { stopStage, STAGE_DIR } = require('./stage-session.cjs')
const { registerStageIpc, setModelsDir } = require('./stage-window.cjs')
const { registerVidolIpc } = require('./vidol-window.cjs')
const { stopVidol, hasVidolAssets } = require('./vidol-session.cjs')
const { createStageBus } = require('./stage-bus.cjs')

/** 舞台显示总线：后台起，面板退出时关。见 stage-bus.cjs。 */
let stageBus = null
let panel
require('./appearance.cjs').registerTheme({ app, ipcMain }, () => panel && !panel.isDestroyed() ? BrowserWindow.fromWebContents(panel) : null)
require('./accounts.cjs').registerAccounts(require('electron'), () => panel)

/** 模型：环境变量优先，其次 stage-app 自己的 models/，都没有就让舞台自己报缺。 */
function modelsDir() {
  if (process.env.PENS_STAGE_MODELS) return process.env.PENS_STAGE_MODELS
  const local = path.join(STAGE_DIR, 'models')
  return fs.existsSync(local) ? local : undefined
}

setModelsDir(modelsDir)
registerStageIpc(ipcMain, () => stageBus)
registerVidolIpc(ipcMain, () => stageBus)

async function openPanelWindow() {
  const window = new BrowserWindow({
    title: 'PENS',
    width: 1280,
    height: 900,
    minWidth: 480,
    minHeight: 420,
    backgroundColor: '#e8f3fa',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: hasVidolAssets() ? ['--pens-vidol'] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  panel = window.webContents
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      if (!input.isAutoRepeat) window.setFullScreen(!window.isFullScreen());
    }
  });

  window.once('ready-to-show', () => window.show());
  await window.loadFile(path.join(__dirname, 'index.html'), process.argv.includes('--accounts') ? { hash: 'accounts' } : {});
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  try {
    stageBus = await createStageBus();
  } catch (error) {
    // 总线起不来时面板照常能用；DivaVidol 会落到「离线」而不是白屏。
    console.error('[pens] stage bus 启动失败：', error);
    stageBus = null;
  }
  return openPanelWindow();
}).catch((error) => {
  dialog.showErrorBox('PENS 启动失败', error.message);
  app.exit(1);
});

app.on('before-quit', () => { stopStage(); stopVidol(); void stageBus?.close() })
app.on('window-all-closed', () => app.quit());
