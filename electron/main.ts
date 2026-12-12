import { app, BrowserWindow, dialog, Menu, MenuItem, shell, utilityProcess, type UtilityProcess } from "electron";
import { autoUpdater } from "electron-updater";
import path from "node:path";
import fs from "node:fs";
import net from "node:net";
import http from "node:http";

/**
 * Electron main process for the MERAGLYM desktop app.
 *
 * It runs the Next.js standalone server as a Node utility process (Electron
 * bundles its own Node runtime, so nothing extra is required on the user's PC),
 * waits for it to become ready on a local port, then displays it in a window.
 * The app uses the embedded SQLite database (MERAGLYM_DB_MODE=local); the
 * database file lives in the user's writable app-data directory and is seeded
 * on first launch from the read-only copy shipped in the installer.
 */

const isDev = !app.isPackaged;

// Root that contains `.next/standalone` and (in dev) `resources/`.
function appRoot(): string {
  return isDev ? process.cwd() : app.getAppPath();
}

function standaloneServerPath(): string {
  return path.join(appRoot(), ".next", "standalone", "server.js");
}

// Forked in place of server.js: checks the Host header, then loads server.js
// (see electron/hostGuard.ts). Built next to main.js by `npm run build:electron`.
function hostGuardPath(): string {
  return path.join(__dirname, "hostGuard.js");
}

function seedDbPath(): string {
  // Packaged: shipped via electron-builder extraResources → resourcesPath/app.db
  // Dev: the file produced by `npm run build:seeddb`.
  return isDev
    ? path.join(process.cwd(), "resources", "app.db")
    : path.join(process.resourcesPath, "app.db");
}

function userDbPath(): string {
  return path.join(app.getPath("userData"), "meraglym.db");
}

/** Copy the bundled seed database into the writable user directory on first run. */
function ensureUserDatabase(): string {
  const target = userDbPath();
  if (!fs.existsSync(target)) {
    const seed = seedDbPath();
    if (fs.existsSync(seed)) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(seed, target);
    }
    // If no seed ships, better-sqlite3 will create an empty file; the app's
    // "refresh sources" action can then populate it from the bundled arf.json.
  }
  return target;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      if (address && typeof address === "object") {
        const { port } = address;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error("Could not determine a free port")));
      }
    });
  });
}

function waitForServer(port: number, timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  const url = `http://127.0.0.1:${port}/`;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error("Timed out waiting for the local server to start"));
        } else {
          setTimeout(attempt, 300);
        }
      });
    };
    attempt();
  });
}

let serverProcess: UtilityProcess | null = null;
let mainWindow: BrowserWindow | null = null;

async function startServer(): Promise<number> {
  const port = await findFreePort();
  const serverJs = standaloneServerPath();
  const dbPath = ensureUserDatabase();

  serverProcess = utilityProcess.fork(hostGuardPath(), [], {
    cwd: path.dirname(serverJs),
    stdio: "pipe",
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      MERAGLYM_DB_MODE: "local",
      MERAGLYM_SQLITE_PATH: dbPath,
      // After an update the server process brings dbPath to this version's
      // schema from the seed before opening it (electron/dbSchema.ts).
      MERAGLYM_SEED_DB: seedDbPath(),
      MERAGLYM_SERVER_JS: serverJs,
    },
  });

  serverProcess.stdout?.on("data", (d) => process.stdout.write(`[next] ${d}`));
  serverProcess.stderr?.on("data", (d) => process.stderr.write(`[next] ${d}`));

  await waitForServer(port);
  return port;
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function openExternalWebUrl(url: string): void {
  try {
    const { protocol } = new URL(url);
    if (protocol === "http:" || protocol === "https:") {
      void shell.openExternal(url);
    }
  } catch {
    // Not a valid URL: ignore.
  }
}

function createWindow(baseUrl: string): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0a0e14",
    title: "MERAGLYM",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const origin = new URL(baseUrl).origin;
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.loadURL(baseUrl);

  // Open external links (target=_blank / http links) in the system browser.
  // Compare whole origins (a prefix check would let :3000 match :30001), and
  // hand only http(s) URLs to the OS: other schemes (file:, ms-msdt:, ...)
  // can launch local programs.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (originOf(url) === origin) return { action: "allow" };
    openExternalWebUrl(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (originOf(url) !== origin) {
      event.preventDefault();
      openExternalWebUrl(url);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function stopServer(): void {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
}

/*
 * Updates. The installed app checks GitHub Releases (the `publish` block in
 * electron-builder.yml) on start and every few hours, downloads a newer
 * version in the background and then offers one button that installs it and
 * restarts the app. "Later" installs it the next time the app quits. The
 * database is carried over on the next start (electron/dbSchema.ts).
 */
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const ru = (): boolean => app.getLocale().toLowerCase().startsWith("ru");
let updateCheckIsManual = false;
let updateReady = false;
let latestDownloaded: string | null = null;

function showMessage(options: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  return mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options);
}

function checkForUpdates(manual: boolean): void {
  if (manual && updateReady) {
    void offerRestart();
    return;
  }
  updateCheckIsManual = manual;
  autoUpdater.checkForUpdates().catch((err: unknown) => {
    console.error("Update check failed:", err);
    if (manual) {
      void showMessage({
        type: "warning",
        message: ru() ? "Не удалось проверить обновления" : "Could not check for updates",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

async function offerRestart(): Promise<void> {
  const version = latestDownloaded ?? "";
  const { response } = await showMessage({
    type: "info",
    buttons: ru() ? ["Обновить и перезапустить", "Позже"] : ["Update and restart", "Later"],
    defaultId: 0,
    cancelId: 1,
    message: ru() ? `Загружена новая версия MERAGLYM ${version}` : `MERAGLYM ${version} is ready to install`,
    detail: ru()
      ? "Приложение закроется, установит обновление и откроется снова. Ваши данные сохранятся. «Позже» — обновление установится при следующем закрытии."
      : "The app will close, install the update and open again. Your data is kept. With Later, it installs the next time you quit.",
  });
  if (response === 0) {
    stopServer();
    // Silent install, then start the new version.
    autoUpdater.quitAndInstall(true, true);
  }
}

function setUpAutoUpdate(): void {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("update-not-available", () => {
    if (!updateCheckIsManual) return;
    void showMessage({
      type: "info",
      message: ru() ? "Установлена последняя версия" : "You have the latest version",
      detail: `MERAGLYM ${app.getVersion()}`,
    });
  });
  autoUpdater.on("update-available", (info) => {
    if (!updateCheckIsManual) return;
    void showMessage({
      type: "info",
      message: ru() ? `Найдена версия ${info.version}` : `Version ${info.version} is available`,
      detail: ru()
        ? "Она загружается в фоне; когда будет готова, появится кнопка обновления."
        : "It is downloading in the background; you will be asked to restart when it is ready.",
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    latestDownloaded = info.version;
    updateReady = true;
    void offerRestart();
  });
  autoUpdater.on("error", (err) => console.error("Auto-update error:", err));

  const menu = Menu.getApplicationMenu();
  if (menu) {
    menu.append(
      new MenuItem({
        label: ru() ? "Обновления" : "Updates",
        submenu: [
          {
            label: ru() ? "Проверить обновления…" : "Check for updates…",
            click: () => checkForUpdates(true),
          },
        ],
      }),
    );
    Menu.setApplicationMenu(menu);
  }

  checkForUpdates(false);
  setInterval(() => checkForUpdates(false), UPDATE_CHECK_INTERVAL_MS).unref();
}

// Ensure only one instance runs (so the DB file is not opened twice).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      // In `dev:desktop`, point the window at an already-running `next dev`
      // server instead of forking the production standalone build.
      const devUrl = process.env.MERAGLYM_DEV_URL;
      if (devUrl) {
        createWindow(devUrl);
      } else {
        const port = await startServer();
        createWindow(`http://127.0.0.1:${port}/`);
        // Only an installed build can update itself; MERAGLYM_DISABLE_UPDATES
        // turns it off (e.g. for CI runs of the packaged app).
        if (!isDev && !process.env.MERAGLYM_DISABLE_UPDATES) setUpAutoUpdate();
      }
    } catch (err) {
      console.error("Failed to start MERAGLYM:", err);
      app.quit();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0 && serverProcess) {
        // Server already running; recreate the window against the same port is
        // non-trivial without tracking the port, so start fresh.
      }
    });
  });

  app.on("window-all-closed", () => {
    stopServer();
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", stopServer);
}
