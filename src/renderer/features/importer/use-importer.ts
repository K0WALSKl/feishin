import isElectron from 'is-electron';
import { useCallback } from 'react';

import { useHotkeys } from '/@/renderer/hooks/use-hotkeys';
import { useGeneralSettings } from '/@/renderer/store';
import { parseImporterUrl } from '/@/shared/types/importer-types';

// The importer page set in the settings; `enabled` is false without a valid one.
export const useImporter = () => {
    const { importerUrl } = useGeneralSettings();
    const enabled = isElectron() && Boolean(parseImporterUrl(importerUrl));

    const open = useCallback(() => {
        if (enabled && importerUrl) window.api.importer.open(importerUrl);
    }, [enabled, importerUrl]);

    return { enabled, open };
};

export const useImporterHotkey = () => {
    const { open } = useImporter();
    useHotkeys([['alt+O', open]]);
};
