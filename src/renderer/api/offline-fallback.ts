import { isAxiosError } from 'axios';

import i18n from '/@/i18n/i18n';
import { setOfflineMode, useOfflineStore } from '/@/renderer/store/offline.store';
import {
    Playlist,
    PlaylistListResponse,
    PlaylistSongListResponse,
} from '/@/shared/types/domain-types';
import { OfflineCollection, offlineSongKey } from '/@/shared/types/offline-types';

export const isOfflineError = (error: unknown): boolean => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    if (isAxiosError(error)) {
        return ['ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT'].includes(error.code ?? '');
    }
    const message = (error as Error)?.message;
    return (
        typeof message === 'string' &&
        (message === i18n.t('error.networkError') || /network|timeout/i.test(message))
    );
};

const playableSongs = (c: OfflineCollection) => {
    const { files } = useOfflineStore.getState().manifest;
    return c.songs.filter((s) => files[offlineSongKey(c.serverId, s.id)]);
};

const offlinePlaylists = (serverId: string) =>
    Object.values(useOfflineStore.getState().manifest.collections).filter(
        (c) => c.type === 'playlist' && c.serverId === serverId && c.item,
    );

const toPlaylist = (c: OfflineCollection): Playlist => {
    const songs = playableSongs(c);
    return {
        ...(c.item as Playlist),
        duration: songs.reduce((sum, s) => sum + (s.duration ?? 0), 0),
        songCount: songs.length,
    };
};

// Answers playlist calls from offline data when the server can't be reached.
export const offlineFallback = {
    getPlaylistDetail: (serverId: string, id: string): Playlist | undefined => {
        const c = offlinePlaylists(serverId).find((p) => p.id === id);
        return c && toPlaylist(c);
    },
    getPlaylistList: (serverId: string): PlaylistListResponse | undefined => {
        const items = offlinePlaylists(serverId).map(toPlaylist);
        return items.length ? { items, startIndex: 0, totalRecordCount: items.length } : undefined;
    },
    getPlaylistListCount: (serverId: string): number | undefined =>
        offlinePlaylists(serverId).length || undefined,
    getPlaylistSongList: (serverId: string, id: string): PlaylistSongListResponse | undefined => {
        const c = offlinePlaylists(serverId).find((p) => p.id === id);
        if (!c) return undefined;
        const items = playableSongs(c);
        return { items, startIndex: 0, totalRecordCount: items.length };
    },
};

export const withOfflineFallback = async <T>(
    call: () => Promise<T>,
    fallback: () => T | undefined,
): Promise<T> => {
    try {
        const result = await call();
        setOfflineMode(false);
        return result;
    } catch (error) {
        if (!isOfflineError(error)) throw error;
        const data = fallback();
        if (data === undefined) throw error;
        setOfflineMode(true);
        return data;
    }
};

// Lets the sync loop react to fresh server data for a playlist that is saved offline.
type PlaylistSongsListener = (
    serverId: string,
    playlistId: string,
    songs: PlaylistSongListResponse,
) => void;
let playlistSongsListener: null | PlaylistSongsListener = null;
export const setPlaylistSongsListener = (listener: null | PlaylistSongsListener) => {
    playlistSongsListener = listener;
};
export const notifyPlaylistSongs: PlaylistSongsListener = (...args) =>
    playlistSongsListener?.(...args);
