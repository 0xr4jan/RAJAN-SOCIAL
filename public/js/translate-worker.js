// Translates on the phone itself, so that no text leaves it. Started by translate.js for one translation after the other.
// The engine is Bergamot (translate-engine.js) and the language files are the ones of Firefox (translate-models.js).

const STORE = 'social-translate';
let engine = null, loaded = null;

// Files stay on the phone, compressed as they came. more(bytes) tells how much has arrived.
async function file(addresses, more) {
    const store = await caches.open(STORE).catch(() => null);
    const kept = await store?.match(addresses[0]);
    if (kept) {
        try { return await unpack(await kept.blob()); }
        catch { await store.delete(addresses[0]); }
    }
    let response = null;
    for (const address of addresses) {
        response = await fetch(address, {credentials: 'omit'}).catch(() => null);
        if (response?.ok) break;
    }
    if (!response?.ok) throw new Error('download');
    const parts = [], reader = response.body.getReader();
    try {
        for (let part; !(part = await reader.read()).done;) { parts.push(part.value); more(part.value.length); }
    } catch { throw new Error('download'); }
    const data = new Blob(parts);
    // A file that arrived only in part cannot be unpacked and is not kept.
    const bytes = await unpack(data).catch(() => { throw new Error('download'); });
    // Without room on the phone the translation still works, this once.
    await store?.put(addresses[0], new Response(data)).catch(() => {});
    return bytes;
}
const unpack = data => new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

// The engine's own, slower functions stand in for the ones that only Firefox has.
const GEMM = {int8_prepare_a: 'int8PrepareAFallback', int8_prepare_b: 'int8PrepareBFallback',
    int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
    int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
    int8_prepare_bias: 'int8PrepareBiasFallback', int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
    int8_select_columns_of_b: 'int8SelectColumnsOfBFallback'};

async function start({code, addresses}, more) {
    const program = await file(addresses, more);
    return new Promise((resolve, reject) => {
        self.Module = {
            instantiateWasm(imports, accept) {
                const gemm = Object.fromEntries(Object.entries(GEMM).map(([name, own]) => [name, (...args) => self.Module.asm[own](...args)]));
                WebAssembly.instantiate(program, {...imports, wasm_gemm: gemm}).then(({instance}) => accept(instance)).catch(reject);
                return {};
            },
            onAbort: reject,
            onRuntimeInitialized: () => resolve({module: self.Module, service: new self.Module.BlockingService({cacheSize: 0})})
        };
        importScripts(code);
    });
}

const SETUP = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;
function load({pair}, [model, ...words]) {
    const {module} = engine;
    // Two languages at once would need twice the memory.
    loaded?.model.delete();
    loaded = null;
    const memory = (data, align) => {
        const room = new module.AlignedMemory(data.byteLength, align);
        room.getByteArrayView().set(new Int8Array(data));
        return room;
    };
    const lists = new module.AlignedMemoryList();
    words.forEach(data => lists.push_back(memory(data, 64)));
    // The empty one is a list of likely words. It saves a little time and costs a larger download.
    loaded = {pair, model: new module.TranslationModel(SETUP, memory(model, 256), memory(new ArrayBuffer(0), 64), lists, null)};
}
function translate(texts) {
    const {module, service} = engine;
    const input = new module.VectorString(), options = new module.VectorResponseOptions();
    texts.forEach(text => { input.push_back(text); options.push_back({alignment: false, html: false, qualityScores: false}); });
    const answers = service.translate(loaded.model, input, options);
    const result = texts.map((_, i) => answers.get(i).getTranslatedText());
    [input, options, answers].forEach(list => list.delete());
    return result;
}

// The small Hindi and Bengali models spoil short sentences that end in a mark: letters go missing. So each sentence
// is translated without its mark, which comes back afterwards.
const WITHOUT_MARKS = ['en-hi', 'en-bn'];
function translateWithoutMarks(texts) {
    // Every second part is a mark.
    const split = texts.map(text => text.split(/(?<=[\p{L}\p{M}\p{N}]{2})([.?!]+)(?=\s|$)/u));
    const sentences = split.flatMap(parts => parts.filter((part, i) => i % 2 === 0 && part.trim()).map(part => part.trim()));
    const done = translate(sentences);
    let next = 0;
    return split.map(parts => parts.map((part, i) => i % 2 ? (part === '.' ? '।' : part)
        : part.trim() ? (i ? ' ' : '') + done[next++].trim() : '').join(''));
}

// {id, program, steps: [{pair, files}], texts}. Most languages go through English, which makes two steps.
let work = Promise.resolve();
self.onmessage = ({data: {id, program, steps, texts}}) => {
    work = work.then(async () => {
        let bytes = 0;
        const more = size => { bytes += size; self.postMessage({id, bytes}); };
        try {
            // Everything is here before the first step, so a lost connection shows up once.
            const files = [];
            engine ||= await start(program, more);
            for (const step of steps) {
                files.push(loaded?.pair === step.pair && steps.length === 1 ? null
                    : await Promise.all(step.files.map(address => file([address], more))));
            }
            for (const [i, step] of steps.entries()) {
                if (files[i]) load(step, files[i]);
                files[i] = null;
                texts = WITHOUT_MARKS.includes(step.pair) ? translateWithoutMarks(texts) : translate(texts);
            }
            self.postMessage({id, texts});
        } catch (error) {
            console.error('Translation:', error);
            self.postMessage({id, error: error?.message === 'download' ? 'download' : 'failed'});
        }
    });
};
