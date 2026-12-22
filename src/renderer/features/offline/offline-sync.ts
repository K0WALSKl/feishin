import { useQueryClient } from '@tanstack/react-query';
import isElectron from 'is-electron';
import { useEffect } from 'react';

import i18n from '/@/i18n/i18n';
import { api } from '/@/renderer/api';
import { setPlaylistSongsListener } from '/@/renderer/api/offline-fallback';
import { useCurrentServerId } from '/@/renderer/store';
import {
    offlineReady,
    setOfflineManifest,
    useOfflineMode,
    useOfflineStore,
} from '/@/renderer/store/offline.store';
import { logger } from '/@/renderer/utils/logger';
import { toast } from '/@/shared/components/toast/toast';
import {
    Album,
    LibraryItem,
    Playlist,
    PlaylistListSort,
    Song,
    SongListSort,
    SortOrder,
} from '/@/shared/types/domain-types';
import {
    needsOfflineDownload,
    OfflineCollection,
    offlineCollectionKey,
    OfflineCollectionType,
    offlineImageKey,
    OfflineSaveImage,
    offlineSongKey,
} from '/@/shared/types/offline-types';

const SYNC_INTERVAL_MS = 15 * 60 * 1000;
const IMAGE_SIZE = 600;

const ITEM_TYPES: Record<OfflineCollectionType, LibraryItem> = {
    album: LibraryItem.ALBUM,
    playlist: LibraryItem.PLAYLIST,
    song: LibraryItem.SONG,
};

const collectionImageIds = (
    item: Album | Playlist | Song | undefined,
    type: OfflineCollectionType,
    songs: Song[],
) => {
    const ids = new Map<string, LibraryItem>();
    if (item?.imageId) ids.set(item.imageId, ITEM_TYPES[type]);
    for (const song of songs) {
        if (song.imageId && !ids.has(song.imageId)) ids.set(song.imageId, LibraryItem.SONG);
    }
    return ids;
};

const hasAllImages = (c: OfflineCollection, songs = c.songs) => {
    const { images } = useOfflineStore.getState().manifest;
    return [...collectionImageIds(c.item, c.type, songs).keys()].every(
        (id) => images?.[offlineImageKey(c.serverId, id)],
    );
};

// Cover art not saved yet, with the request (url + auth headers) to fetch it.
const missingImages = (
    serverId: string,
    item: Album | Playlist | Song,
    type: OfflineCollectionType,
    songs: Song[],
): OfflineSaveImage[] => {
    const { images } = useOfflineStore.getState().manifest;
    const result: OfflineSaveImage[] = [];
    for (const [imageId, itemType] of collectionImageIds(item, type, songs)) {
        if (images?.[offlineImageKey(serverId, imageId)]) continue;
        const request = api.controller.getImageRequest({
            apiClientProps: { serverId },
            query: { id: imageId, itemType, size: IMAGE_SIZE },
        });
        if (request) result.push({ headers: request.headers, imageId, url: request.url });
    }
    return result;
};
const RECONNECT_INTERVAL_MS = 30 * 1000;

export const saveOfflineCollection = async (args: {
    item: Album | Playlist | Song;
    serverId: string;
    songs: Song[];
    type: OfflineCollectionType;
    withCover?: boolean;
}) => {
    const { item, serverId, songs, type } = args;
    const result = await window.api.offline.saveCollection({
        collection: { id: item.id, item, name: item.name, serverId, songs, type },
        coverUrl: args.withCover ? item.imageUrl : null,
        images: missingImages(serverId, item, type, songs),
        items: songs.map((song) => ({
            size: song.size,
            songId: song.id,
            suffix: song.container,
            url: api.controller.getDownloadUrl({
                apiClientProps: { serverId },
                query: { id: song.id },
            }),
        })),
    });
    setOfflineManifest(result.manifest);
    return result;
};

const syncing = new Set<string>();

const isSameOrder = (a: Song[], b: Song[]) =>
    a.length === b.length && a.every((song, i) => song.id === b[i].id);

// Brings a saved playlist in line with the server: downloads new songs, drops removed ones.
const resyncPlaylist = async (c: OfflineCollection, songs: Song[]) => {
    const key = offlineCollectionKey(c);
    const { manifest } = useOfflineStore.getState();
    const { files } = manifest;
    const isComplete = !songs.some((s) => needsOfflineDownload(manifest, c.serverId, s));
    if (c.item && isComplete && isSameOrder(c.songs, songs) && hasAllImages(c, songs)) return;
    if (syncing.has(key)) return;

    syncing.add(key);
    try {
        const playlist = await api.controller.getPlaylistDetail({
            apiClientProps: { serverId: c.serverId },
            query: { id: c.id },
        });
        const added = songs.filter((s) => !files[offlineSongKey(c.serverId, s.id)]).length;
        const removed = c.songs.filter((s) => !songs.some((n) => n.id === s.id)).length;

        const { failed } = await saveOfflineCollection({
            item: playlist ?? c.item!,
            serverId: c.serverId,
            songs,
            type: 'playlist',
        });

        logger.info('Offline playlist synced', { added, failed, key, removed });
        if (added || removed) {
            toast.info({
                message: i18n.t('offline.synced', { added, name: c.name, removed }),
            });
        }
    } catch (error) {
        logger.warn('Offline playlist sync failed', { error, key });
    } finally {
        syncing.delete(key);
    }
};

const savedPlaylists = (serverId: string) =>
    Object.values(useOfflineStore.getState().manifest.collections).filter(
        (c) => c.type === 'playlist' && c.serverId === serverId,
    );

// The songs of a saved album or song as the server has them now, or as saved if it can't tell.
const currentSongs = async (c: OfflineCollection) => {
    const apiClientProps = { serverId: c.serverId };
    try {
        if (c.type === 'song') {
            const song = await api.controller.getSongDetail({
                apiClientProps,
                query: { id: c.id },
            });
            return song ? [song] : c.songs;
        }
        const res = await api.controller.getSongList({
            apiClientProps,
            query: {
                albumIds: [c.id],
                sortBy: SongListSort.ALBUM,
                sortOrder: SortOrder.ASC,
                startIndex: 0,
            },
        });
        return res?.items.length ? res.items : c.songs;
    } catch {
        return c.songs;
    }
};

// Fetching each saved playlist triggers a resync through the controller listener when it changed.
// Other saved items get files that changed on the server, and missing cover art.
const syncAll = async (serverId: string) => {
    for (const c of savedPlaylists(serverId)) {
        await api.controller
            .getPlaylistSongList({ apiClientProps: { serverId }, query: { id: c.id } })
            .catch(() => undefined);
    }

    const others = Object.values(useOfflineStore.getState().manifest.collections).filter(
        (c) => c.type !== 'playlist' && c.serverId === serverId && c.item,
    );
    for (const c of others) {
        const songs = await currentSongs(c);
        const { manifest } = useOfflineStore.getState();
        const isComplete = !songs.some((s) => needsOfflineDownload(manifest, serverId, s));
        if (isComplete && hasAllImages(c)) continue;
        await saveOfflineCollection({
            item: c.item!,
            serverId,
            songs,
            type: c.type,
        }).catch((error) => logger.warn('Offline item sync failed', { error, id: c.id }));
    }
};

const probeServer = (serverId: string) =>
    api.controller
        .getPlaylistList({
            apiClientProps: { serverId },
            query: { sortBy: PlaylistListSort.NAME, sortOrder: SortOrder.ASC, startIndex: 0 },
        })
        .catch(() => undefined);

export const useOfflineSync = () => {
    const serverId = useCurrentServerId();
    const offlineMode = useOfflineMode();
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!isElectron()) return undefined;
        setPlaylistSongsListener((sid, playlistId, res) => {
            const c =
                useOfflineStore.getState().manifest.collections[
                    offlineCollectionKey({ id: playlistId, serverId: sid, type: 'playlist' })
                ];
            if (c) resyncPlaylist(c, res.items);
        });
        return () => setPlaylistSongsListener(null);
    }, []);

    useEffect(() => {
        if (!isElectron() || !serverId) return undefined;

        // Offline: poll until the server answers. Online: check saved playlists periodically.
        const tick = async () => {
            await offlineReady;
            if (useOfflineStore.getState().offlineMode) await probeServer(serverId);
            else await syncAll(serverId);
        };

        if (!offlineMode) tick();
        const timer = setInterval(tick, offlineMode ? RECONNECT_INTERVAL_MS : SYNC_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [offlineMode, serverId]);

    // Back online: refetch everything that failed while offline
    useEffect(() => {
        return useOfflineStore.subscribe((state, prev) => {
            if (prev.offlineMode && !state.offlineMode) {
                toast.success({ message: i18n.t('offline.backOnline') });
                queryClient.invalidateQueries();
            }
        });
    }, [queryClient]);
};
