// Draws QR codes on the phone, so that no service learns what is in them (ISO 18004, bytes, error level M).

const RAJAN_QR_ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const RAJAN_QR_BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

// Returns rows of true (dark) and false.
function rajanQr(text) {
    const bytes = [...new TextEncoder().encode(text)];
    const places = version => {
        if (version === 1) return [];
        const count = Math.floor(version / 7) + 2;
        const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
        return [6, ...Array.from({length: count - 1}, (_, i) => version * 4 + 10 - (count - 2 - i) * step)];
    };
    const room = version => {
        const marks = places(version).length;
        return Math.floor(((16 * version + 128) * version + 64 - (marks && (25 * marks - 10) * marks - 55) - (version > 6 ? 36 : 0)) / 8);
    };
    const data = version => room(version) - RAJAN_QR_ECC[version - 1] * RAJAN_QR_BLOCKS[version - 1];
    let version = 1;
    while (version <= 20 && bytes.length + (version < 10 ? 2 : 3) > data(version)) version++;
    if (version > 20) throw new Error('This text is too long for a QR code.');

    // ---------- The bytes ----------
    const bits = [];
    const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push(value >> i & 1); };
    put(4, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    bytes.forEach(byte => put(byte, 8));
    put(0, Math.min(4, data(version) * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let pad = 0xEC; bits.length < data(version) * 8; pad ^= 0xFD) put(pad, 8);
    const words = Array.from({length: bits.length / 8}, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));

    const times = (a, b) => {
        let product = 0;
        for (let i = 7; i >= 0; i--) product = product << 1 ^ (product >> 7) * 0x11D ^ (b >> i & 1) * a;
        return product;
    };
    const degree = RAJAN_QR_ECC[version - 1], blocks = RAJAN_QR_BLOCKS[version - 1];
    const divisor = [...Array(degree - 1).fill(0), 1];
    for (let i = 0, root = 1; i < degree; i++, root = times(root, 2)) {
        for (let j = 0; j < degree; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] || 0);
    }
    const short = Math.floor(room(version) / blocks) - degree;
    const shorts = blocks - room(version) % blocks;
    const parts = [];
    for (let i = 0, at = 0; i < blocks; i++) {
        const part = words.slice(at, at += short + (i < shorts ? 0 : 1));
        const rest = Array(degree).fill(0);
        for (const word of part) {
            const factor = word ^ rest.shift();
            rest.push(0);
            divisor.forEach((value, j) => { rest[j] ^= times(value, factor); });
        }
        parts.push([part, rest]);
    }
    const stream = [];
    for (let i = 0; i <= short; i++) for (const [part] of parts) if (i < part.length) stream.push(part[i]);
    for (let i = 0; i < degree; i++) for (const [, rest] of parts) stream.push(rest[i]);

    // ---------- The picture ----------
    const size = version * 4 + 17;
    const grid = Array.from({length: size}, () => Array(size).fill(false));
    const fixed = Array.from({length: size}, () => Array(size).fill(false));
    const set = (x, y, dark) => { if (grid[y]?.[x] !== undefined) { grid[y][x] = !!dark; fixed[y][x] = true; } };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const ring = Math.max(Math.abs(dx), Math.abs(dy));
            set(x + dx, y + dy, ring !== 2 && ring !== 4);
        }
    }
    const marks = places(version), end = marks.length - 1;
    marks.forEach((x, i) => marks.forEach((y, j) => {
        if ((!i && !j) || (!i && j === end) || (i === end && !j)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const format = mask => {
        // Level M is 00, so only the number of the mask is left.
        let rest = mask;
        for (let i = 0; i < 10; i++) rest = rest << 1 ^ (rest >> 9) * 0x537;
        const value = (mask << 10 | rest) ^ 0x5412, bit = i => value >> i & 1;
        for (let i = 0; i < 6; i++) set(8, i, bit(i));
        set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    };
    format(0);
    if (version > 6) {
        let rest = version;
        for (let i = 0; i < 12; i++) rest = rest << 1 ^ (rest >> 11) * 0x1F25;
        const value = version << 12 | rest;
        for (let i = 0; i < 18; i++) {
            const a = size - 11 + i % 3, b = Math.floor(i / 3);
            set(a, b, value >> i & 1);
            set(b, a, value >> i & 1);
        }
    }
    let next = 0;
    for (let right = size - 1; right > 0; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) for (const x of [right, right - 1]) {
            const y = (right + 1 & 2) === 0 ? size - 1 - step : step;
            if (!fixed[y][x] && next < stream.length * 8) { grid[y][x] = !!(stream[next >> 3] >> 7 - (next & 7) & 1); next++; }
        }
    }

    // ---------- The mask that is easiest to read ----------
    const masks = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
        (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
    const paint = mask => {
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && masks[mask](x, y) === 0) grid[y][x] = !grid[y][x];
    };
    const faults = () => {
        let sum = 0, dark = 0;
        for (const line of [...grid, ...grid.map((_, x) => grid.map(row => row[x]))]) {
            const word = line.map(Number).join('');
            for (const run of word.match(/0{5,}|1{5,}/g) || []) sum += run.length - 2;
            sum += ((word.match(/(?=10111010000)/g) || []).length + (word.match(/(?=00001011101)/g) || []).length) * 40;
        }
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            dark += grid[y][x];
            if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) sum += 3;
        }
        return sum + Math.floor(Math.abs(dark / size / size * 20 - 10)) * 10;
    };
    let best = 0, least = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        format(mask);
        paint(mask);
        const found = faults();
        if (found < least) { least = found; best = mask; }
        paint(mask);
    }
    format(best);
    paint(best);
    return grid;
}
