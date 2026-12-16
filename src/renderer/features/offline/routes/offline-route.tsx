import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './offline-route.module.css';

import { PageHeader } from '/@/renderer/components/page-header/page-header';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import { AnimatedPage } from '/@/renderer/features/shared/components/animated-page';
import { PageErrorBoundary } from '/@/renderer/features/shared/components/page-error-boundary';
import {
    getOfflineFileUrl,
    setOfflineManifest,
    useOfflineStore,
} from '/@/renderer/store/offline.store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Button } from '/@/shared/components/button/button';
import { Group } from '/@/shared/components/group/group';
import { Progress } from '/@/shared/components/progress/progress';
import { ScrollArea } from '/@/shared/components/scroll-area/scroll-area';
import { Stack } from '/@/shared/components/stack/stack';
import { Text } from '/@/shared/components/text/text';
import { offlineSongKey } from '/@/shared/types/offline-types';
import { Play } from '/@/shared/types/types';

const OfflineRoute = () => {
    const { t } = useTranslation();
    const { addToQueueByData } = usePlayer();
    const manifest = useOfflineStore((state) => state.manifest);
    const progress = useOfflineStore((state) => state.progress);
    const [expanded, setExpanded] = useState<null | string>(null);

    const collections = useMemo(
        () =>
            Object.entries(manifest.collections)
                .map(([key, c]) => ({
                    ...c,
                    key,
                    // Only songs whose file actually made it to disk are playable offline
                    playable: c.songs.filter(
                        (s) => manifest.files[offlineSongKey(c.serverId, s.id)],
                    ),
                }))
                .sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
        [manifest],
    );

    const remove = async (key: string) => {
        setOfflineManifest(await window.api.offline.removeCollection(key));
    };

    return (
        <AnimatedPage>
            <PageHeader>
                <Text size="xl" weight={700}>
                    {t('offline.title')}
                </Text>
            </PageHeader>
            <ScrollArea style={{ height: '100%' }}>
                <Stack gap="xs" p="md">
                    {collections.length === 0 && <Text c="dimmed">{t('offline.empty')}</Text>}
                    {Object.values(progress)
                        .filter((p) => p.done + p.failed < p.total && !manifest.collections[p.key])
                        .map((p) => (
                            <Stack gap={4} key={p.key}>
                                <Text size="sm">
                                    {t('offline.downloading', { done: p.done, total: p.total })}
                                </Text>
                                <Progress value={(100 * p.done) / p.total} />
                            </Stack>
                        ))}
                    {collections.map((c) => {
                        const p = progress[c.key];
                        const isDownloading = p && p.done + p.failed < p.total;
                        return (
                            <Stack className={styles.row} gap="xs" key={c.key}>
                                <Group wrap="nowrap">
                                    {c.cover ? (
                                        <img
                                            alt=""
                                            className={styles.cover}
                                            src={getOfflineFileUrl(c.cover)}
                                        />
                                    ) : (
                                        <div className={styles.cover} />
                                    )}
                                    <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                                        <Text truncate weight={600}>
                                            {c.name}
                                        </Text>
                                        <Text c="dimmed" size="sm">
                                            {t(`offline.type.${c.type}`)} -{' '}
                                            {t('offline.tracks', {
                                                count: c.playable.length,
                                                total: c.songs.length,
                                            })}
                                        </Text>
                                        {isDownloading && (
                                            <Progress value={(100 * p.done) / p.total} />
                                        )}
                                    </Stack>
                                    <Button
                                        disabled={c.playable.length === 0}
                                        onClick={() => addToQueueByData(c.playable, Play.NOW)}
                                        variant="filled"
                                    >
                                        {t('player.play')}
                                    </Button>
                                    <ActionIcon
                                        disabled={c.playable.length === 0}
                                        icon="mediaShuffle"
                                        onClick={() => addToQueueByData(c.playable, Play.SHUFFLE)}
                                        tooltip={{ label: t('player.shuffle') }}
                                    />
                                    <ActionIcon
                                        icon={expanded === c.key ? 'arrowUpS' : 'arrowDownS'}
                                        onClick={() =>
                                            setExpanded(expanded === c.key ? null : c.key)
                                        }
                                    />
                                    <ActionIcon
                                        icon="delete"
                                        onClick={() => remove(c.key)}
                                        tooltip={{ label: t('offline.remove') }}
                                    />
                                </Group>
                                {expanded === c.key &&
                                    c.playable.map((song) => (
                                        <Group
                                            className={styles.song}
                                            key={song.id}
                                            onClick={() =>
                                                addToQueueByData(c.playable, Play.NOW, song.id)
                                            }
                                            wrap="nowrap"
                                        >
                                            <Text size="sm" style={{ flex: 1 }} truncate>
                                                {song.name}
                                            </Text>
                                            <Text c="dimmed" size="sm" truncate>
                                                {song.artistName}
                                            </Text>
                                        </Group>
                                    ))}
                            </Stack>
                        );
                    })}
                </Stack>
            </ScrollArea>
        </AnimatedPage>
    );
};

const OfflineRouteWithBoundary = () => (
    <PageErrorBoundary>
        <OfflineRoute />
    </PageErrorBoundary>
);

export default OfflineRouteWithBoundary;
