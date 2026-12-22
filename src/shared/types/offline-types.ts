import type { Album, Playlist, Song } from '/@/shared/types/domain-types';

export type OfflineCollection = {
    addedAt: string;
    cover: null | string;
    id: string;
    // Snapshot of the server item, used to answer API calls while offline
    item?: Album | Playlist | Song;
    name: string;
    serverId: string;
    songs: Song[];
    type: OfflineCollectionType;
};

export type OfflineCollectionType = 'album' | 'playlist' | 'song';

export type OfflineManifest = {
    collections: Record<string, OfflineCollection>;
    // `${serverId}:${songId}` -> file path relative to the offline root
    files: Record<string, string>;
    // `${serverId}:img:${imageId}` -> image path relative to the offline root
    images: Record<string, string>;
    // `${serverId}:${songId}` -> size of the server's file when it was downloaded
    sizes?: Record<string, number>;
};

export type OfflineProgress = {
    done: number;
    failed: number;
    key: string;
    total: number;
};

export type OfflineSaveImage = {
    headers?: Record<string, string>;
    imageId: string;
    url: string;
};

export type OfflineSaveItem = {
    size: null | number;
    songId: string;
    suffix: null | string;
    url: string;
};

export type OfflineSaveRequest = {
    collection: Omit<OfflineCollection, 'addedAt' | 'cover'>;
    coverUrl?: null | string;
    images?: OfflineSaveImage[];
    items: OfflineSaveItem[];
};

export const offlineCollectionKey = (c: { id: string; serverId: string; type: string }) =>
    `${c.serverId}:${c.type}:${c.id}`;

export const offlineImageKey = (serverId: string, imageId: string) => `${serverId}:img:${imageId}`;

export const offlineSongKey = (serverId: string, songId: string) => `${serverId}:${songId}`;

// True if the song isn't downloaded, or its file changed on the server since (same song id: tags
// edited, better version...). Unknown for downloads that predate `sizes`: main then checks the file.
export const needsOfflineDownload = (
    manifest: OfflineManifest,
    serverId: string,
    song: { id: string; size: null | number },
) => {
    const key = offlineSongKey(serverId, song.id);
    return !manifest.files[key] || (Boolean(song.size) && manifest.sizes?.[key] !== song.size);
};

export const OFFLINE_SCHEME = 'feishin-offline';
