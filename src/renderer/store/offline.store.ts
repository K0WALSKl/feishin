import isElectron from 'is-electron';
import { createWithEqualityFn } from 'zustand/traditional';

import { logger } from '/@/renderer/utils/logger';
import {
    OFFLINE_SCHEME,
    offlineCollectionKey,
    offlineImageKey,
    OfflineManifest,
    OfflineProgress,
    offlineSongKey,
} from '/@/shared/types/offline-types';

interface OfflineState {
    manifest: OfflineManifest;
    // Server unreachable: playlist API calls are answered from offline data
    offlineMode: boolean;
    progress: Record<string, OfflineProgress>;
    root: string;
}

const offlineApi = isElectron() ? window.api?.offline : null;

export const useOfflineStore = createWithEqualityFn<OfflineState>()(() => ({
    manifest: { collections: {}, files: {}, images: {} },
    offlineMode: false,
    progress: {},
    root: '',
}));

export const setOfflineManifest = (manifest: OfflineManifest) =>
    useOfflineStore.setState({ manifest });

export const setOfflineMode = (offlineMode: boolean) => {
    if (useOfflineStore.getState().offlineMode === offlineMode) return;
    logger.info(offlineMode ? 'Entering offline mode' : 'Leaving offline mode');
    useOfflineStore.setState({ offlineMode });
};

export const useOfflineMode = () => useOfflineStore((state) => state.offlineMode);

export const hasOfflineCollections = (serverId: string) =>
    Object.values(useOfflineStore.getState().manifest.collections).some(
        (c) => c.serverId === serverId,
    );

export const useIsCollectionOffline = (serverId: string | undefined, type: string, id: string) =>
    useOfflineStore((state) =>
        serverId
            ? Boolean(state.manifest.collections[offlineCollectionKey({ id, serverId, type })])
            : false,
    );

export const offlineReady: Promise<void> = offlineApi
    ? offlineApi
          .getManifest()
          .then(({ manifest, root }) => useOfflineStore.setState({ manifest, root }))
          .catch((error) => logger.error('Failed to load offline manifest', { error }))
    : Promise.resolve();

offlineApi?.onProgress((progress) => {
    useOfflineStore.setState((state) => ({
        progress: { ...state.progress, [progress.key]: progress },
    }));
});

const sep = () => window.api?.utils?.separator ?? '/';

// Local file for a downloaded song: absolute path for mpv, custom-scheme URL for the renderer.
export const getOfflineSongUrl = (
    song: undefined | { _serverId: string; id: string },
    forMpv: boolean,
): string | undefined => {
    if (!song) return undefined;
    const { manifest, root } = useOfflineStore.getState();
    const rel = manifest.files[offlineSongKey(song._serverId, song.id)];
    if (!rel || !root) return undefined;
    return forMpv ? `${root}${sep()}${rel}` : getOfflineFileUrl(rel);
};

// Locally saved cover art for an image id, if any.
export const getOfflineImageUrl = (
    serverId: null | string | undefined,
    imageId: null | string | undefined,
) => {
    if (!serverId || !imageId) return undefined;
    const rel = useOfflineStore.getState().manifest.images?.[offlineImageKey(serverId, imageId)];
    return rel ? getOfflineFileUrl(rel) : undefined;
};

export const getOfflineFileUrl = (rel: string) =>
    `${OFFLINE_SCHEME}://${rel.split(/[\\/]/).map(encodeURIComponent).join('/')}`;

export const useIsSongOffline = (song: undefined | { _serverId: string; id: string }) =>
    useOfflineStore((state) =>
        song ? Boolean(state.manifest.files[offlineSongKey(song._serverId, song.id)]) : false,
    );
