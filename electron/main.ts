import { app, BrowserWindow, dialog, shell, utilityProcess, type UtilityProcess } from "electron";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { createRequire } from "node:module";
import { prepareUserDatabase, type SqliteConstructor } from "./dbUpgrade";

/**
 * Electron main process for the MERAGLYM desktop app.
 *
 * It runs the Next.js standalone server as a Node utility process (Electron
 * bundles its own Node runtime, so nothing extra is required on the user's PC),
 * waits for it to become ready on a local port, then displays it in a window.
 * The app uses the embedded SQLite database (MERAGLYM_DB_MODE=local); the
 * database file lives in the user's writable app-data directory, is seeded
 * on first launch from the read-only copy shipped in the installer, and is
 * brought up to that copy's schema on every later launch (electron/dbUpgrade.ts).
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

/**
 * The better-sqlite3 driver from the Next.js standalone bundle: the copy the
 * server process loads, built for Electron's runtime. Required at run time
 * (esbuild cannot follow createRequire), so it stays out of main.js.
 */
function loadSqlite(): SqliteConstructor {
  return createRequire(standaloneServerPath())("better-sqlite3") as SqliteConstructor;
}

/**
 * Copy the bundled seed database into the writable user directory on first
 * run; on later runs, add the tables, columns and indexes that the installed
 * version's seed has and the user's file lacks, keeping the user's data.
 */
function ensureUserDatabase(): string {
  const target = userDbPath();
  try {
    const result = prepareUserDatabase(loadSqlite, target, seedDbPath());
    if (result.action === "upgraded") {
      console.log(
        `Upgraded ${target}: created tables [${result.createTables.join(", ")}], ` +
          `rebuilt [${result.rebuildTables.join(", ")}]; backup at ${result.backupPath}`,
      );
    }
  } catch (err) {
    // The file is unchanged (the upgrade runs in one transaction). Start
    // anyway so the catalogue stays usable, but say what failed.
    console.error("Database upgrade failed:", err);
    dialog.showErrorBox(
      "MERAGLYM could not update its database",
      `The app will start with the existing database at\n${target}\n` +
        "Features added in this version may not work.\n\n" +
        String(err instanceof Error ? err.message : err),
    );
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
