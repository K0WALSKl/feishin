import { BrowserWindow, ipcMain, session, shell } from 'electron';

import { getMainWindow } from '../../../index';
import log from '../../../logger';

import { parseImporterUrl } from '/@/shared/types/importer-types';

const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

let importerWindow: BrowserWindow | null = null;

const openInBrowser = (url: string) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
};

// A remote page: no preload (no access to the app), and its own session, which keeps its login
// cookie apart and isn't subject to the CSP of the app's session (it embeds YouTube previews).
const openImporter = (value: string) => {
    const url = parseImporterUrl(value);
    if (!url) {
        log.warn('Importer: invalid address');
        return false;
    }

    if (importerWindow) {
        if (importerWindow.isMinimized()) importerWindow.restore();
        importerWindow.focus();
        return true;
    }

    const importerSession = session.fromPartition('persist:importer');
    importerSession.setPermissionCheckHandler((_wc, permission) =>
        ALLOWED_PERMISSIONS.has(permission),
    );
    importerSession.setPermissionRequestHandler((_wc, permission, callback) =>
        callback(ALLOWED_PERMISSIONS.has(permission)),
    );

    // Child of the main window, so it can't keep the app running once that one is closed
    const win = new BrowserWindow({
        autoHideMenuBar: true,
        backgroundColor: '#141418',
        height: 860,
        minHeight: 400,
        minWidth: 420,
        parent: getMainWindow() ?? undefined,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            session: importerSession,
        },
        width: 940,
    });
    importerWindow = win;
    win.on('closed', () => {
        importerWindow = null;
    });

    // Links leave for the browser; this window only ever shows the importer
    win.webContents.setWindowOpenHandler((details) => {
        openInBrowser(details.url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event) => {
        if (new URL(event.url).origin === url.origin) return;
        event.preventDefault();
        openInBrowser(event.url);
    });

    win.loadURL(url.href).catch((error) => {
        log.error('Importer: page failed to load', error);
        if (win.isDestroyed()) return;
        win.close();
        getMainWindow()?.webContents.send('toast-from-main', {
            message: `${url.host}: ${error?.code ?? error}`,
            type: 'error',
        });
    });
    return true;
};

ipcMain.handle('importer-open', (_event, url: string) => openImporter(url));
