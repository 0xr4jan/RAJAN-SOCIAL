// Fetches photos and stories away from the screen. They are large, and reading them where the
// screen is drawn makes scrolling and taps wait. The page does the same itself if this cannot start.
// A photo never changes after it is posted, so it is downloaded once and then kept on this device,
// in the same store as the copy for a quick start. Logging out removes both.
const STORE = 'social-start';
const MOST = 150;
const address = key => new URL('../start-copy/photo/' + encodeURIComponent(key), self.location).href;

async function read(url, init, time) {
    // AbortSignal.timeout() is missing on phones that stopped at iOS 15.
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), time);
    try {
        const response = await fetch(url, {...init, signal: stop.signal});
        if (!response.ok) throw Object.assign(new Error('Server answer ' + response.status), {status: response.status});
        return await response.json();
    } finally { clearTimeout(timer); }
}

// The addresses of the kept photos, oldest first. Null when this browser cannot keep any.
let kept;
function keptPhotos() {
    return kept ??= caches.open(STORE).then(store => store.keys())
        .then(keys => new Set(keys.map(key => key.url).filter(url => url.includes('/start-copy/photo/')))).catch(() => null);
}
// A story keeps its id when a new one replaces it, so the time belongs to the name.
const photoOf = doc => address(doc.name.split('/').slice(-2).join('/') + '@' + doc.fields.createdAt?.timestampValue);

// The other fields go into a header, so that the page can show the photo without asking the server.
async function keep(at, text, fields) {
    const known = await kept;
    if (!known || known.has(at)) return;
    known.add(at);
    try {
        const store = await caches.open(STORE);
        await store.put(at, new Response(text, {headers: {'X-Doc': fields}}));
        for (const old of [...known].slice(0, Math.max(0, known.size - MOST))) {
            known.delete(old);
            await store.delete(old);
        }
    } catch { known.delete(at); }
}

// Asks for everything except the photos, then adds those from this device or from the server.
async function readWithPhotos({url, init, time, picture: {field, others}}) {
    const known = await keptPhotos();
    const query = init.body && JSON.parse(init.body);
    const start = address((query ? query.structuredQuery.from[0].collectionId : url.split('/').slice(-2).join('/')) + (query ? '/' : '@'));
    const split = known && [...known].some(at => at.startsWith(start));
    const mask = fields => '?' + fields.map(name => 'mask.fieldPaths=' + name).join('&');
    if (split && query) query.structuredQuery.select = {fields: others.map(fieldPath => ({fieldPath}))};
    const answer = split
        ? await read(query ? url : url + mask(others), query ? {...init, body: JSON.stringify(query)} : init, time)
        : await read(url, init, time);
    const rows = query ? answer : [{document: answer}];
    await Promise.all(rows.map(async row => {
        const doc = row.document;
        if (!doc?.fields) return;
        const at = photoOf(doc);
        // The story of a short has no photo of its own.
        if (split && !doc.fields.reelId?.stringValue) {
            const found = known.has(at) && await caches.match(at).catch(() => null);
            const text = found && await found.text().catch(() => null);
            if (text) {
                // Saved again when the caption was changed.
                if (found.headers.get('X-Doc') !== encodeURIComponent(JSON.stringify(doc.fields))) known.delete(at);
                doc.fields[field] = {stringValue: text};
            }
            else {
                try {
                    const photo = await read(url.slice(0, url.indexOf('/v1/') + 4) + doc.name + mask([field]), {headers: init.headers}, time);
                    Object.assign(doc.fields, photo.fields);
                    known.delete(at);
                } catch (error) {
                    // Deleted or expired since the list was made.
                    if (![403, 404].includes(error.status)) throw error;
                    row.document = null;
                    return;
                }
            }
        }
        const {[field]: photo, ...rest} = doc.fields;
        if (photo?.stringValue) void keep(at, photo.stringValue, encodeURIComponent(JSON.stringify(rest)));
    }));
    if (!query && !rows[0].document) throw new Error('Photo is gone');
    return query ? rows : rows[0].document;
}

onmessage = async ({data}) => {
    try {
        postMessage({id: data.id, answer: data.picture ? await readWithPhotos(data) : await read(data.url, data.init, data.time)});
    } catch (error) { postMessage({id: data.id, error: error.message}); }
};
