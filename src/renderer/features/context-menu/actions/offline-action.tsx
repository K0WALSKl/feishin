import { useQueryClient } from '@tanstack/react-query';
import isElectron from 'is-electron';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '/@/renderer/api';
import { saveOfflineCollection } from '/@/renderer/features/offline/offline-sync';
import { getAlbumSongsById } from '/@/renderer/features/player/utils';
import { useCurrentServer } from '/@/renderer/store';
import { setOfflineManifest, useOfflineStore } from '/@/renderer/store/offline.store';
import { logger } from '/@/renderer/utils/logger';
import { ContextMenu } from '/@/shared/components/context-menu/context-menu';
import { toast } from '/@/shared/components/toast/toast';
import { Album, Playlist, Song } from '/@/shared/types/domain-types';
import { offlineCollectionKey } from '/@/shared/types/offline-types';

type OfflineActionProps =
    | { item: Album; type: 'album' }
    | { item: Playlist; type: 'playlist' }
    | { item: Song; type: 'song' };

export const OfflineAction = ({ item, type }: OfflineActionProps) => {
    const { t } = useTranslation();
    const server = useCurrentServer();
    const queryClient = useQueryClient();
    const key = offlineCollectionKey({ id: item.id, serverId: server?.id ?? '', type });
    const isSaved = useOfflineStore((state) => Boolean(state.manifest.collections[key]));

    const onSelect = useCallback(async () => {
        if (!server) return;

        if (isSaved) {
            setOfflineManifest(await window.api.offline.removeCollection(key));
            toast.info({ message: t('offline.removed', { name: item.name }) });
            return;
        }

        try {
            let songs: Song[];
            if (type === 'playlist') {
                // Raw server order, so later auto-syncs compare like with like
                const res = await api.controller.getPlaylistSongList({
                    apiClientProps: { serverId: server.id },
                    query: { id: item.id },
                });
                songs = res?.items ?? [];
            } else if (type === 'album') {
                const res = await getAlbumSongsById({
                    id: [item.id],
                    queryClient,
                    serverId: server.id,
                });
                songs = res?.items ?? [];
            } else {
                songs = [item];
            }

            toast.info({ message: t('offline.started', { count: songs.length, name: item.name }) });

            const { failed } = await saveOfflineCollection({
                item,
                serverId: server.id,
                songs,
                type,
                withCover: true,
            });

            if (failed > 0) {
                toast.warn({ message: t('offline.partial', { failed, name: item.name }) });
            } else {
                toast.success({ message: t('offline.finished', { name: item.name }) });
            }
        } catch (error) {
            logger.error('Failed to make collection available offline', { error, key });
            toast.error({ message: (error as Error).message });
        }
    }, [isSaved, item, key, queryClient, server, t, type]);

    if (!isElectron()) return null;

    return (
        <ContextMenu.Item leftIcon={isSaved ? 'delete' : 'cache'} onSelect={onSelect}>
            {isSaved ? t('offline.remove') : t('offline.makeAvailable')}
        </ContextMenu.Item>
    );
};
