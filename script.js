// ===============================
// AUDIO CONTEXT
// ===============================
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// ===============================
// MASTER + ANALYSER
// ===============================
const masterGain = audioCtx.createGain();
masterGain.gain.value = 0.5;

const analyser = audioCtx.createAnalyser();
analyser.fftSize = 2048;

masterGain.connect(analyser);
analyser.connect(audioCtx.destination);

// ===============================
// CANVAS
// ===============================
const timeCanvas = document.getElementById("timeCanvas");
const freqCanvas = document.getElementById("freqCanvas");

const timeCtx = timeCanvas.getContext("2d");
const freqCtx = freqCanvas.getContext("2d");

// ===============================
// UI
// ===============================
const volumeSlider = document.querySelector(".volume-slider input");
const octaveSelect = document.getElementById("octave-select");

const lpfToggle = document.getElementById("lpf-toggle");
const hpfToggle = document.getElementById("hpf-toggle");

const lpfSlider = document.getElementById("lpf-cutoff");
const hpfSlider = document.getElementById("hpf-cutoff");

// ===============================
// SYNTH STATE
// ===============================
let currentOctave = 4;

let attack = 0.01;
let decay = 0.2;
let sustain = 0.7;
let release = 0.5;

let lpfCutoff = 8000;
let hpfCutoff = 40;

const oscStates = {
  1: { on: true, volume: 0.5 },
  2: { on: true, volume: 0.5 },
  3: { on: true, volume: 0.5 }
};

const oscWaveforms = {
  1: "sine",
  2: "sine",
  3: "sine"
};

// ===============================
// NOTE MAP (C4 base, A4 = 440)
// ===============================
const baseNoteMap = {
  a: 261.63, w: 277.18, s: 293.66, e: 311.13,
  d: 329.63, f: 349.23, t: 369.99, g: 392.0,
  y: 415.30, h: 440.0, u: 466.16, j: 493.88,
  k: 523.25, o: 554.37, l: 587.33, p: 622.25,
  ";": 659.25
};

const voices = {};

// ===============================
// UI → STATE
// ===============================
for (let i = 1; i <= 3; i++) {
  document.getElementById(`osc${i}-on`).onchange = e => {
    oscStates[i].on = e.target.checked;
  };

  document.getElementById(`osc${i}-vol`).oninput = e => {
    oscStates[i].volume = +e.target.value;
  };

  document.getElementById(`osc${i}-wave`).onchange = e => {
    oscWaveforms[i] = e.target.value;

    // actualizar osciladores activos
    Object.values(voices).forEach(v =>
      v.oscillators[i - 1] &&
      (v.oscillators[i - 1].type = oscWaveforms[i])
    );
  };
}

volumeSlider.oninput = e => masterGain.gain.value = e.target.value;
octaveSelect.onchange = e => currentOctave = +e.target.value;

lpfSlider.oninput = e => {
  lpfCutoff = +e.target.value;
  Object.values(voices).forEach(v => v.lowPass.frequency.value = lpfCutoff);
};

hpfSlider.oninput = e => {
  hpfCutoff = +e.target.value;
  Object.values(voices).forEach(v => v.highPass.frequency.value = hpfCutoff);
};

// ===============================
// HELPERS
// ===============================
function getFrequency(key) {
  return baseNoteMap[key] * Math.pow(2, currentOctave - 4);
}

// ===============================
// CREATE VOICE
// ===============================
function createVoice(freq) {

  const envGain = audioCtx.createGain();
  envGain.gain.value = 0;

  const lowPass = audioCtx.createBiquadFilter();
  lowPass.type = "lowpass";
  lowPass.frequency.value = lpfCutoff;

  const highPass = audioCtx.createBiquadFilter();
  highPass.type = "highpass";
  highPass.frequency.value = hpfCutoff;

  const inputNode = audioCtx.createGain();

  inputNode.connect(lowPass);
  lowPass.connect(highPass);
  highPass.connect(envGain);
  envGain.connect(masterGain);

  const oscillators = [];

  for (let i = 1; i <= 3; i++) {
    if (!oscStates[i].on) continue;

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = oscWaveforms[i];
    osc.frequency.value = freq;
    gain.gain.value = oscStates[i].volume;

    osc.connect(gain);
    gain.connect(inputNode);
    osc.start();

    oscillators.push(osc);
  }

  return { envGain, oscillators, lowPass, highPass };
}

// ===============================
// ADSR
// ===============================
function applyADSR(env) {
  const t = audioCtx.currentTime;
  env.gain.cancelScheduledValues(t);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + attack);
  env.gain.linearRampToValueAtTime(sustain, t + attack + decay);
}

function releaseADSR(env) {
  const t = audioCtx.currentTime;
  env.gain.cancelScheduledValues(t);
  env.gain.setValueAtTime(env.gain.value, t);
  env.gain.linearRampToValueAtTime(0, t + release);
}

// ===============================
// NOTE ON / OFF
// ===============================
function noteOn(key) {
  if (!baseNoteMap[key] || voices[key]) return;

  if (audioCtx.state === "suspended") audioCtx.resume();

  const voice = createVoice(getFrequency(key));
  applyADSR(voice.envGain);
  voices[key] = voice;
}

function noteOff(key) {
  const v = voices[key];
  if (!v) return;

  releaseADSR(v.envGain);
  setTimeout(() => {
    v.oscillators.forEach(o => o.stop());
    delete voices[key];
  }, release * 1000);
}

// ===============================
// KEYBOARD
// ===============================
document.addEventListener("keydown", e => {
  if (!e.repeat && baseNoteMap[e.key]) noteOn(e.key);
});

document.addEventListener("keyup", e => {
  if (baseNoteMap[e.key]) noteOff(e.key);
});

// ===============================
// VISUALIZATION
// ===============================
function drawTime() {
  requestAnimationFrame(drawTime);

  const buffer = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buffer);

  timeCtx.clearRect(0, 0, timeCanvas.width, timeCanvas.height);
  timeCtx.beginPath();

  buffer.forEach((v, i) => {
    const x = (i / buffer.length) * timeCanvas.width;
    const y = (v / 255) * timeCanvas.height;
    i === 0 ? timeCtx.moveTo(x, y) : timeCtx.lineTo(x, y);
  });

  timeCtx.stroke();
}

function drawFreq() {
  requestAnimationFrame(drawFreq);

  const buffer = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(buffer);

  freqCtx.clearRect(0, 0, freqCanvas.width, freqCanvas.height);

  buffer.forEach((v, i) => {
    const x = (i / buffer.length) * freqCanvas.width;
    const h = (v / 255) * freqCanvas.height;
    freqCtx.fillRect(x, freqCanvas.height - h, 2, h);
  });
}

drawTime();
drawFreq();
// Gira cualquier elemento .knob basado en su <input type="range" class="knob">
document.querySelectorAll('input.knob[type="range"]').forEach(input => {
  // mapear 0..1 (o min..max) a -135deg..135deg por ejemplo
  const min = parseFloat(input.min || 0);
  const max = parseFloat(input.max || 1);
  const setRotation = () => {
    const v = (parseFloat(input.value) - min) / (max - min);
    const deg = -135 + v * 270; // rango de -135 a +135
    input.style.setProperty('--rot', deg + 'deg');
  };
  // inicial
  setRotation();
  input.addEventListener('input', setRotation);
});
