import { app, BrowserWindow, dialog, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function runtimeRoot() {
  if (!app.isPackaged) return join(here, "..");
  const unpacked = join(process.resourcesPath, "app.asar.unpacked");
  if (existsSync(join(unpacked, "server.mjs"))) return unpacked;
  return app.getAppPath();
}

function findOpenPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForHealth(port, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("本地服务启动超时。");
}

function stopServer(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/f", "/t"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  child.kill("SIGTERM");
}

let mainWindow = null;
let serverProcess = null;
let quitting = false;

async function startWorkbench() {
  const root = runtimeRoot();
  const serverFile = join(root, "server.mjs");
  if (!existsSync(serverFile) || !existsSync(join(root, "dist", "index.html"))) {
    throw new Error("未找到已构建的工作台文件，请先运行 npm run build。");
  }

  const port = await findOpenPort();
  serverProcess = spawn(process.execPath, [serverFile], {
    cwd: root,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOST: "127.0.0.1",
      PORT: String(port),
      DATA_DIR: app.getPath("userData"),
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  serverProcess.stdout?.on("data", (chunk) => {
    process.stdout.write(chunk);
  });
  serverProcess.stderr?.on("data", (chunk) => {
    process.stderr.write(chunk);
  });
  serverProcess.on("exit", (code) => {
    if (!quitting && code) {
      dialog.showErrorBox("拾光工作台", `本地服务已退出（代码 ${code}）。`);
      app.quit();
    }
  });

  await waitForHealth(port);
  return port;
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    title: "拾光工作台",
    backgroundColor: "#141613",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      const port = await startWorkbench();
      await createWindow(port);
    } catch (error) {
      dialog.showErrorBox(
        "拾光工作台",
        error instanceof Error ? error.message : "无法启动本地服务。",
      );
      app.quit();
    }
  });
}

app.on("before-quit", () => {
  quitting = true;
  stopServer(serverProcess);
});

app.on("window-all-closed", () => {
  quitting = true;
  stopServer(serverProcess);
  app.quit();
});
