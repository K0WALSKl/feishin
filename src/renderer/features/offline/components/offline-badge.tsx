import isElectron from 'is-electron';
import { useTranslation } from 'react-i18next';

import { useIsCollectionOffline, useOfflineStore } from '/@/renderer/store/offline.store';
import { Group } from '/@/shared/components/group/group';
import { Icon } from '/@/shared/components/icon/icon';
import { Text } from '/@/shared/components/text/text';
import { Tooltip } from '/@/shared/components/tooltip/tooltip';
import { offlineCollectionKey, OfflineCollectionType } from '/@/shared/types/offline-types';

interface OfflineBadgeProps {
    id: string;
    serverId: string | undefined;
    type: OfflineCollectionType;
    withLabel?: boolean;
}

// Small marker shown on items that are saved for offline playback.
export const OfflineBadge = ({ id, serverId, type, withLabel }: OfflineBadgeProps) => {
    const { t } = useTranslation();
    const isOffline = useIsCollectionOffline(serverId, type, id);
    const isSyncing = useOfflineStore((state) => {
        const p = serverId && state.progress[offlineCollectionKey({ id, serverId, type })];
        return Boolean(p && p.done + p.failed < p.total);
    });

    if (!isElectron() || !isOffline) return null;

    const label = isSyncing ? t('offline.syncing') : t('offline.available');

    return (
        <Tooltip label={label} openDelay={300}>
            <Group gap={4} style={{ flexShrink: 0 }} wrap="nowrap">
                <Icon
                    animate={isSyncing ? 'pulse' : undefined}
                    color="primary"
                    icon="cache"
                    size="sm"
                />
                {withLabel && (
                    <Text isMuted size="sm">
                        {label}
                    </Text>
                )}
            </Group>
        </Tooltip>
    );
};
