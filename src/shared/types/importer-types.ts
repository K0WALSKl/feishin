// The importer watches this playlist and replaces the file of each song in it by a better one.
export const BETTER_QUALITY_PLAYLIST = 'Better quality';

// Address of the importer page, or null if it can't be used. It asks for a password, so plain
// http is only accepted on this computer.
export const parseImporterUrl = (value: null | string | undefined): null | URL => {
    if (!value) return null;
    try {
        const url = new URL(value.trim());
        const isLocal = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
        return url.protocol === 'https:' || (url.protocol === 'http:' && isLocal) ? url : null;
    } catch {
        return null;
    }
};
