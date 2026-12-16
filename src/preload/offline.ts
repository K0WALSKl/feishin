import type {
    OfflineManifest,
    OfflineProgress,
    OfflineSaveRequest,
} from '/@/shared/types/offline-types';

import { ipcRenderer, IpcRendererEvent } from 'electron';

const getManifest = (): Promise<{ manifest: OfflineManifest; root: string }> =>
    ipcRenderer.invoke('offline-get-manifest');

const saveCollection = (
    req: OfflineSaveRequest,
): Promise<{ done: number; failed: number; manifest: OfflineManifest }> =>
    ipcRenderer.invoke('offline-save-collection', req);

const removeCollection = (key: string): Promise<OfflineManifest> =>
    ipcRenderer.invoke('offline-remove-collection', key);

const onProgress = (cb: (progress: OfflineProgress) => void) => {
    const listener = (_: IpcRendererEvent, progress: OfflineProgress) => cb(progress);
    ipcRenderer.on('offline-progress', listener);
    return () => {
        ipcRenderer.removeListener('offline-progress', listener);
    };
};

export const offline = {
    getManifest,
    onProgress,
    removeCollection,
    saveCollection,
};
