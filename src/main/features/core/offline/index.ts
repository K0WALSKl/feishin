import { app, ipcMain, net, protocol } from 'electron';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

import { getMainWindow } from '../../../index';
import log from '../../../logger';

import {
    OFFLINE_SCHEME,
    offlineCollectionKey,
    offlineImageKey,
    OfflineManifest,
    OfflineSaveRequest,
    offlineSongKey,
} from '/@/shared/types/offline-types';

const isDevelopment = process.env.NODE_ENV === 'development';
const userDataPath = isDevelopment
    ? path.normalize(`${app.getPath('userData')}-dev`)
    : path.normalize(app.getPath('userData'));

const offlineRoot = path.join(userDataPath, 'offline');
const manifestPath = path.join(offlineRoot, 'manifest.json');

const MIME: Record<string, string> = {
    aac: 'audio/aac',
    alac: 'audio/mp4',
    flac: 'audio/flac',
    jpg: 'image/jpeg',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
    webm: 'audio/webm',
};

const safe = (value: string) => value.replace(/[^\w.-]/g, '_');

let manifest: OfflineManifest = { collections: {}, files: {}, images: {} };

const loaded = fs
    .readFile(manifestPath, 'utf-8')
    .then((raw) => {
        manifest = { collections: {}, files: {}, images: {}, ...JSON.parse(raw) };
    })
    .catch((error) => {
        if (error?.code !== 'ENOENT') log.error('Failed to read offline manifest', error);
    });

let writeChain = Promise.resolve();
const saveManifest = () => {
    writeChain = writeChain.then(async () => {
        await fs.mkdir(offlineRoot, { recursive: true });
        const tmp = `${manifestPath}.tmp`;
        await fs.writeFile(tmp, JSON.stringify(manifest));
        await fs.rename(tmp, manifestPath);
    });
    return writeChain;
};

const exists = (file: string) =>
    fs.access(file).then(
        () => true,
        () => false,
    );

const setSize = (songKey: string, size: number) => {
    manifest.sizes = { ...manifest.sizes, [songKey]: size };
};

// Whether a downloaded song is still the server's file (its size, when the server gives one)
const isCurrent = async (songKey: string, rel: string, size: null | number) => {
    const stat = await fs.stat(path.join(offlineRoot, rel)).catch(() => null);
    if (!stat) return false;
    if (!size || manifest.sizes?.[songKey] === size) return true;
    // Downloaded before sizes were recorded
    if (manifest.sizes?.[songKey] === undefined && stat.size === size) {
        setSize(songKey, size);
        return true;
    }
    return false;
};

const downloadTo = async (url: string, dest: string, headers?: Record<string, string>) => {
    // A file replaced on the server keeps its url: the HTTP cache would return the old one
    const res = await net.fetch(url, { cache: 'no-store', headers });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const part = `${dest}.part`;
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(part));
    await fs.rename(part, dest);
};

// Songs being downloaded by an in-progress save; never pruned.
const pending = new Map<string, number>();

// Deletes audio files and images that no collection references anymore.
const pruneFiles = async () => {
    const usedImages = new Set(
        Object.values(manifest.collections).flatMap((c) =>
            [c.item?.imageId, ...c.songs.map((s) => s.imageId)]
                .filter((id): id is string => Boolean(id))
                .map((id) => offlineImageKey(c.serverId, id)),
        ),
    );
    for (const [imageKey, rel] of Object.entries(manifest.images)) {
        if (usedImages.has(imageKey) || pending.has(imageKey)) continue;
        delete manifest.images[imageKey];
        await fs.rm(path.join(offlineRoot, rel), { force: true });
    }

    const used = new Set(
        Object.values(manifest.collections).flatMap((c) =>
            c.songs.map((s) => offlineSongKey(c.serverId, s.id)),
        ),
    );
    for (const [songKey, rel] of Object.entries(manifest.files)) {
        if (used.has(songKey) || pending.has(songKey)) continue;
        delete manifest.files[songKey];
        delete manifest.sizes?.[songKey];
        await fs.rm(path.join(offlineRoot, rel), { force: true });
    }
};

ipcMain.handle('offline-get-manifest', async () => {
    await loaded;
    return { manifest, root: offlineRoot };
});

ipcMain.handle('offline-save-collection', async (_event, req: OfflineSaveRequest) => {
    await loaded;
    const { collection } = req;
    const key = offlineCollectionKey(collection);
    const serverDir = safe(collection.serverId);
    const send = (done: number, failed: number) =>
        getMainWindow()?.webContents.send('offline-progress', {
            done,
            failed,
            key,
            total: req.items.length,
        });

    let cover: null | string = manifest.collections[key]?.cover ?? null;
    if (req.coverUrl) {
        const rel = path.join(
            'covers',
            serverDir,
            `${safe(collection.type)}-${safe(collection.id)}.jpg`,
        );
        try {
            await downloadTo(req.coverUrl, path.join(offlineRoot, rel));
            cover = rel;
        } catch (error) {
            log.warn('Offline: cover download failed', { error: String(error), key });
        }
    }

    const songKeys = [
        ...req.items.map((i) => offlineSongKey(collection.serverId, i.songId)),
        ...(req.images ?? []).map((i) => offlineImageKey(collection.serverId, i.imageId)),
    ];
    songKeys.forEach((k) => pending.set(k, (pending.get(k) ?? 0) + 1));
    try {
        return await saveItems();
    } finally {
        songKeys.forEach((k) => {
            const n = (pending.get(k) ?? 1) - 1;
            if (n > 0) pending.set(k, n);
            else pending.delete(k);
        });
    }

    async function saveItems() {
        let done = 0;
        let failed = 0;
        send(done, failed);

        for (const item of req.items) {
            const songKey = offlineSongKey(collection.serverId, item.songId);
            const existing = manifest.files[songKey];
            if (existing && (await isCurrent(songKey, existing, item.size))) {
                done++;
                send(done, failed);
                continue;
            }

            const ext = item.suffix && /^[a-z0-9]{1,5}$/i.test(item.suffix) ? item.suffix : 'audio';
            const rel = path.join('audio', serverDir, `${safe(item.songId)}.${ext.toLowerCase()}`);
            try {
                await downloadTo(item.url, path.join(offlineRoot, rel));
                manifest.files[songKey] = rel;
                if (item.size) setSize(songKey, item.size);
                // The file changed format: its old copy has another extension
                if (existing && existing !== rel) {
                    await fs.rm(path.join(offlineRoot, existing), { force: true });
                }
                done++;
            } catch (error) {
                failed++;
                log.error('Offline: song download failed', {
                    error: String(error),
                    songId: item.songId,
                });
            }
            send(done, failed);
        }

        // Cover art, so thumbnails show offline. Best effort: a missing image is not a failure.
        for (const image of req.images ?? []) {
            const imageKey = offlineImageKey(collection.serverId, image.imageId);
            const existing = manifest.images[imageKey];
            if (existing && (await exists(path.join(offlineRoot, existing)))) continue;
            const rel = path.join('images', serverDir, `${safe(image.imageId)}.jpg`);
            try {
                await downloadTo(image.url, path.join(offlineRoot, rel), image.headers);
                manifest.images[imageKey] = rel;
            } catch (error) {
                log.warn('Offline: image download failed', {
                    error: String(error),
                    imageId: image.imageId,
                });
            }
        }

        manifest.collections[key] = {
            ...collection,
            addedAt: manifest.collections[key]?.addedAt ?? new Date().toISOString(),
            cover,
        };
        // A re-sync may have dropped songs from the collection
        await pruneFiles();
        await saveManifest();
        log.info('Offline: collection saved', { done, failed, key, total: req.items.length });
        return { done, failed, manifest };
    }
});

ipcMain.handle('offline-remove-collection', async (_event, key: string) => {
    await loaded;
    const removed = manifest.collections[key];
    if (!removed) return manifest;
    delete manifest.collections[key];
    await pruneFiles();
    if (removed.cover) await fs.rm(path.join(offlineRoot, removed.cover), { force: true });

    await saveManifest();
    return manifest;
});

// Serves offline files to the renderer (web player, covers) with Range support so seeking works.
const handleOfflineRequest = async (request: Request) => {
    const rel = decodeURIComponent(request.url.slice(`${OFFLINE_SCHEME}://`.length)).replace(
        /^\/+/,
        '',
    );
    const file = path.resolve(offlineRoot, rel);
    if (!file.startsWith(offlineRoot + path.sep)) {
        return new Response(null, { status: 403 });
    }

    let size: number;
    try {
        size = (await fs.stat(file)).size;
    } catch {
        return new Response(null, { status: 404 });
    }

    const type = MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';
    const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '');

    if (!range) {
        return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
            headers: {
                'Accept-Ranges': 'bytes',
                'Content-Length': String(size),
                'Content-Type': type,
            },
            status: 200,
        });
    }

    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
        return new Response(null, { headers: { 'Content-Range': `bytes */${size}` }, status: 416 });
    }

    return new Response(Readable.toWeb(createReadStream(file, { end, start })) as ReadableStream, {
        headers: {
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Type': type,
        },
        status: 206,
    });
};

app.whenReady().then(() => {
    protocol.handle(OFFLINE_SCHEME, handleOfflineRequest);
});
