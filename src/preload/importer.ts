import { ipcRenderer } from 'electron';

const open = (url: string): Promise<boolean> => ipcRenderer.invoke('importer-open', url);

export const importer = {
    open,
};
