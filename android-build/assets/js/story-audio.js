// Story music: tunes made by the app itself, or up to 15 seconds of a sound file from the phone.

const RAJAN_CLIP = 15;
const RAJAN_RATE = 32000;
// Each tune is generated from these notes, so there is no recording to license.
const RAJAN_TUNES = {
    chill: {name: 'Chill evening', bars: 5, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 59, 64], [55, 59, 62, 65], [57, 60, 64, 67]], steps: [0, 2, 1, 3], wave: 'triangle', drums: 0.5},
    sunny: {name: 'Sunny morning', bars: 8, chords: [[60, 64, 67, 72], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65]], steps: [0, 1, 2, 3, 2, 1, 2, 1], wave: 'triangle', drums: 1},
    dreamy: {name: 'Dreamy sky', bars: 4, chords: [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 59, 62], [45, 52, 57, 61]], steps: [0, 1, 2, 3, 2, 3, 1, 2], wave: 'sine', drums: 0},
    night: {name: 'Night drive', bars: 7, chords: [[45, 52, 57, 60], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59]], steps: [0, 0, 3, 0, 2, 0, 3, 1], wave: 'sawtooth', drums: 1},
    festive: {name: 'Festive beat', bars: 8, chords: [[62, 66, 69, 74], [62, 67, 71, 74], [57, 64, 69, 73], [62, 66, 69, 74]], steps: [3, 2, 3, 1, 2, 0, 1, 2], wave: 'square', drums: 1.2}
};
let rajanAudioContext;

function openRajanAudio() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error('This browser cannot play story music.');
    rajanAudioContext ??= new Context();
    rajanAudioContext.resume();
    return rajanAudioContext;
}

async function makeRajanTune(id) {
    const {bars, chords, steps, wave, drums} = RAJAN_TUNES[id];
    const context = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, RAJAN_CLIP * RAJAN_RATE, RAJAN_RATE);
    const out = context.createDynamicsCompressor();
    out.connect(context.destination);
    const note = (midi, start, length, type, volume, cutoff) => {
        const tone = context.createOscillator();
        const gain = context.createGain();
        const filter = context.createBiquadFilter();
        tone.type = type;
        tone.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        filter.frequency.value = cutoff;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.02, length / 4));
        gain.gain.exponentialRampToValueAtTime(0.0008, start + length);
        tone.connect(filter).connect(gain).connect(out);
        tone.start(start);
        tone.stop(start + length);
    };
    const noise = context.createBuffer(1, RAJAN_RATE / 10, RAJAN_RATE);
    noise.getChannelData(0).forEach((_, i, data) => { data[i] = Math.random() * 2 - 1; });
    const hit = (start, volume, length, cutoff) => {
        const source = context.createBufferSource();
        const gain = context.createGain();
        const filter = context.createBiquadFilter();
        source.buffer = noise;
        filter.type = 'highpass';
        filter.frequency.value = cutoff;
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + length);
        source.connect(filter).connect(gain).connect(out);
        source.start(start);
    };
    const kick = start => {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.setValueAtTime(130, start);
        tone.frequency.exponentialRampToValueAtTime(45, start + 0.12);
        gain.gain.setValueAtTime(0.7 * drums, start);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.25);
        tone.connect(gain).connect(out);
        tone.start(start);
        tone.stop(start + 0.25);
    };
    const bar = RAJAN_CLIP / bars;
    const beat = bar / 4;
    for (let b = 0; b < bars; b++) {
        const chord = chords[b % chords.length];
        chord.forEach(midi => note(midi, b * bar, bar, 'triangle', 0.07, 900));
        note(chord[0] - 12, b * bar, beat * 1.8, 'sine', 0.3, 500);
        note(chord[0] - 12, b * bar + beat * 2, beat * 1.8, 'sine', 0.25, 500);
        steps.forEach((step, i) =>
            note(chord[step] + 12, b * bar + i * bar / steps.length, bar / steps.length * 1.5, wave, wave === 'square' || wave === 'sawtooth' ? 0.09 : 0.2, 2600));
        if (drums) for (let i = 0; i < 4; i++) {
            if (i % 2 === 0) kick(b * bar + i * beat);
            else hit(b * bar + i * beat, 0.25 * drums, 0.1, 1500);
            hit(b * bar + (i + 0.5) * beat, 0.1 * drums, 0.04, 6000);
        }
    }
    return context.startRendering();
}

// Loops 15 seconds of a buffer until it is stopped.
function playRajanClip(buffer, start = 0, muted = false) {
    const context = openRajanAudio();
    const gain = context.createGain();
    const source = context.createBufferSource();
    gain.gain.value = muted ? 0 : 1;
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = Math.min(buffer.duration, start + RAJAN_CLIP);
    source.connect(gain).connect(context.destination);
    source.start(0, start);
    let stopped = false;
    return {
        hold(on) { if (!stopped) on ? context.suspend() : context.resume(); },
        mute(on) { gain.gain.value = on ? 0 : 1; },
        stop() {
            if (stopped) return;
            stopped = true;
            source.stop();
            gain.disconnect();
            context.suspend();
        }
    };
}

// IMA ADPCM: 4 bits per sample, small enough for one Firestore document.
const RAJAN_ADPCM_STEPS = Array.from({length: 89}, (_, i) => Math.min(32767, Math.floor(7 * 1.1 ** i)));
const RAJAN_ADPCM_MOVES = [-1, -1, -1, -1, 2, 4, 6, 8];
function rajanAdpcmStep(state, code) {
    const step = RAJAN_ADPCM_STEPS[state.index];
    let change = step >> 3;
    if (code & 4) change += step;
    if (code & 2) change += step >> 1;
    if (code & 1) change += step >> 2;
    state.value = Math.max(-32768, Math.min(32767, state.value + (code & 8 ? -change : change)));
    state.index = Math.max(0, Math.min(88, state.index + RAJAN_ADPCM_MOVES[code & 7]));
    return state.value;
}
function encodeRajanClip(samples) {
    const state = {value: 0, index: 0};
    const bytes = new Uint8Array(Math.ceil(samples.length / 2));
    samples.forEach((sample, i) => {
        const step = RAJAN_ADPCM_STEPS[state.index];
        let gap = Math.max(-1, Math.min(1, sample)) * 32767 - state.value;
        let code = gap < 0 ? 8 : 0;
        gap = Math.abs(gap);
        if (gap >= step) { code |= 4; gap -= step; }
        if (gap >= step >> 1) { code |= 2; gap -= step >> 1; }
        if (gap >= step >> 2) code |= 1;
        rajanAdpcmStep(state, code);
        bytes[i >> 1] |= i % 2 ? code << 4 : code;
    });
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return window.btoa(text);
}
function decodeRajanClip(text) {
    const bytes = window.atob(text);
    const state = {value: 0, index: 0};
    const samples = new Float32Array(bytes.length * 2);
    for (let i = 0; i < samples.length; i++) {
        const byte = bytes.charCodeAt(i >> 1);
        samples[i] = rajanAdpcmStep(state, i % 2 ? byte >> 4 : byte & 15) / 32768;
    }
    return samples;
}

async function loadRajanMusic(music, storyRef) {
    if (music.tune !== 'own') return makeRajanTune(music.tune);
    const clip = (await storyRef.collection('media').doc('music').get()).data();
    if (!clip) throw new Error('Clip is missing');
    const samples = decodeRajanClip(clip.audio);
    const buffer = openRajanAudio().createBuffer(1, samples.length, RAJAN_RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
}

// Reads a sound file from the phone. Long files would not fit in memory once decoded.
async function readRajanSound(file) {
    if (file.size > 25 * 1024 * 1024) throw new Error('Choose a sound file under 25 MB.');
    const url = URL.createObjectURL(file);
    try {
        const seconds = await new Promise((resolve, reject) => {
            const probe = document.createElement('audio');
            probe.onloadedmetadata = () => resolve(probe.duration);
            probe.onerror = () => reject(new Error('This sound file cannot be played.'));
            probe.src = url;
        });
        if (seconds > 720 && seconds !== Infinity) throw new Error('Choose a sound under 12 minutes.');
    } finally { URL.revokeObjectURL(url); }
    return openRajanAudio().decodeAudioData(await file.arrayBuffer())
        .catch(() => { throw new Error('This sound file cannot be played.'); });
}

async function cutRajanClip(buffer, start) {
    const seconds = Math.min(RAJAN_CLIP, buffer.duration - start);
    const context = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.ceil(seconds * RAJAN_RATE), RAJAN_RATE);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0, start);
    return encodeRajanClip((await context.startRendering()).getChannelData(0));
}
