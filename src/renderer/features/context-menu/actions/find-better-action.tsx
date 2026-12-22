import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '/@/renderer/api';
import { queryKeys } from '/@/renderer/api/query-keys';
import { infiniteLoaderDataQueryKey } from '/@/renderer/components/item-list/helpers/item-list-infinite-loader';
import { useImporter } from '/@/renderer/features/importer/use-importer';
import { useCurrentServer } from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { ContextMenu } from '/@/shared/components/context-menu/context-menu';
import { toast } from '/@/shared/components/toast/toast';
import { LibraryItem, PlaylistListSort, SortOrder } from '/@/shared/types/domain-types';
import { BETTER_QUALITY_PLAYLIST } from '/@/shared/types/importer-types';

interface FindBetterActionProps {
    ids: string[];
}

// Tags songs for the importer, by adding them to the playlist it watches.
export const FindBetterAction = ({ ids }: FindBetterActionProps) => {
    const { t } = useTranslation();
    const server = useCurrentServer();
    const queryClient = useQueryClient();
    const { enabled } = useImporter();

    const onSelect = useCallback(async () => {
        if (!server) return;
        const apiClientProps = { serverId: server.id };

        try {
            const playlists = await api.controller.getPlaylistList({
                apiClientProps,
                query: {
                    excludeSmartPlaylists: true,
                    sortBy: PlaylistListSort.NAME,
                    sortOrder: SortOrder.ASC,
                    startIndex: 0,
                },
            });
            // Other users' public playlists are listed too
            const existing = playlists?.items.find(
                (p) =>
                    p.name.trim().toLowerCase() === BETTER_QUALITY_PLAYLIST.toLowerCase() &&
                    (p.ownerId === server.userId || p.owner === server.username),
            );

            let playlistId = existing?.id;
            let songId = [...new Set(ids)];
            if (existing) {
                const tagged = await api.controller.getPlaylistSongIds({
                    apiClientProps,
                    query: { id: existing.id },
                });
                songId = songId.filter((id) => !tagged?.items.includes(id));
            } else {
                const created = await api.controller.createPlaylist({
                    apiClientProps,
                    body: { name: BETTER_QUALITY_PLAYLIST, public: false },
                });
                playlistId = created?.id;
            }
            if (!playlistId) throw new Error(t('error.genericError'));

            if (songId.length === 0) {
                toast.info({ message: t('importer.alreadyTagged') });
                return;
            }

            await api.controller.addToPlaylist({
                apiClientProps,
                body: { songId },
                query: { id: playlistId },
            });
            toast.success({ message: t('importer.tagged', { count: songId.length }) });

            queryClient.invalidateQueries({ queryKey: queryKeys.playlists.root(server.id) });
            queryClient.invalidateQueries({
                queryKey: infiniteLoaderDataQueryKey(server.id, LibraryItem.PLAYLIST),
            });
        } catch (error) {
            logger.error('Failed to tag songs for a better version', { error });
            toast.error({ message: (error as Error).message, title: t('error.genericError') });
        }
    }, [ids, queryClient, server, t]);

    if (!enabled || ids.length === 0) return null;

    return (
        <ContextMenu.Item leftIcon="arrowUpToLine" onSelect={onSelect}>
            {t('importer.findBetter')}
        </ContextMenu.Item>
    );
};
