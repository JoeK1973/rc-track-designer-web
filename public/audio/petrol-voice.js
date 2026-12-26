// The 1:5 car's engine, on the browser's audio thread: the same as the game's
// scripts/petrol_voice.gd, so keep them in step. It plays single turns of the
// real engine, cut out of recordings of it at ten speeds, pulling and slowing
// (petrol.bin), end to end at whatever speed the engine is turning, with gear
// whine, tyres on tarmac, the steering servo and knocks on top.

const BANDS = [56, 100, 122, 148, 176, 206, 238, 274, 314, 360]; // turns a second
const RUNS = 4;
const TURNS = 5;
const N = 512; // samples a turn
const TAIL = 96; // of the last run, fading out under the next
const RUN = TURNS * N + TAIL;
const BAND = RUNS * RUN;
const SLOWING = BANDS.length * BAND;
const BLOCK = 32;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

class Biquad {
  constructor() {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  /** band: a band-pass with a 0 dB peak, rather than a low-pass. */
  setup(band, freq, q) {
    const w = (TAU * clamp(freq, 20, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const a0 = 1 + alpha;
    this.b0 = (band ? alpha : (1 - c) / 2) / a0;
    this.b1 = (band ? 0 : 1 - c) / a0;
    this.b2 = (band ? -alpha : (1 - c) / 2) / a0;
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - alpha) / a0;
    return this;
  }
  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

class PetrolVoice extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const raw = new Int16Array(options.processorOptions.bank);
    this.bank = Float32Array.from(raw, (v) => v / 32768);
    this.now = { turn: 55, load: 0, wheel: 0, slip: 0, servo: 0, level: 0 };
    this.want = { turn: 55, load: 0, wheel: 0, slip: 0, servo: 0, loud: 0 };
    this.at = 0;
    this.run = 0;
    this.last = 1;
    this.wander = 0;
    this.mesh = 0;
    this.buzz = 0;
    this.thud = 0;
    this.clack = 0;
    this.lp = new Biquad().setup(false, 6000, 0.7);
    this.roll = new Biquad().setup(true, 700, 0.5);
    this.scrub = new Biquad().setup(true, 1500, 1.1);
    this.low = new Biquad().setup(false, 260, 0.9);
    this.crack = new Biquad().setup(true, 1700, 2);
    this.port.onmessage = ({ data }) => {
      this.want = data;
      if (data.hit > 0) {
        this.thud = Math.min(1, data.hit * 0.3);
        this.clack = Math.min(0.5, data.hit * 0.15);
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    const { bank, now, want } = this;
    if (bank.length < 2 * SLOWING) return true;
    if (now.level < 1e-4 && want.loud === 0) return true; // (switched off, or another car's turn)
    const inv = 1 / sampleRate;
    const t = BLOCK * inv;
    const thudFall = Math.pow(0.001, inv / 0.2);
    const clackFall = Math.pow(0.001, inv / 0.05);
    const ease = (tau) => 1 - Math.exp(-t / tau);
    for (let i = 0; i < out.length; ) {
      // It picks up quickly and runs down more slowly.
      now.turn += (want.turn - now.turn) * ease(want.turn > now.turn ? 0.045 : 0.13);
      now.load += (want.load - now.load) * ease(0.035);
      now.wheel += (want.wheel - now.wheel) * ease(0.03);
      now.slip += (want.slip - now.slip) * ease(0.08);
      now.servo += (want.servo - now.servo) * ease(0.04);
      const was = now.level;
      now.level += (want.loud - now.level) * ease(0.08);
      // Ticking over, it hunts up and down a little.
      this.wander += (Math.random() * 2 - 1 - this.wander) * 0.02;
      const idling = clamp(1 - (now.turn - 60) / 60, 0, 1);
      const f = Math.max(20, now.turn * (1 + this.wander * (0.06 + 0.3 * idling)));
      let b = 0;
      while (b < BANDS.length - 2 && f > BANDS[b + 1]) b += 1;
      const up = clamp(Math.log(f / BANDS[b]) / Math.log(BANDS[b + 1] / BANDS[b]), 0, 1);
      const pull = clamp(now.load, 0, 1);
      const high = clamp((f - 60) / 190, 0, 1);
      const engine = (0.2 + 0.8 * Math.pow(high, 0.8)) * (0.5 + 0.5 * pull);
      const a00 = (1 - up) * pull * engine;
      const a01 = (1 - up) * (1 - pull) * engine;
      const a10 = up * pull * engine;
      const a11 = up * (1 - pull) * engine;
      const whine = 0.02 * Math.min(1, now.wheel / 25) * (0.3 + 0.7 * pull);
      const roll = 0.1 * Math.pow(Math.min(now.wheel / 50, 1.3), 0.9);
      const scrub = clamp((now.slip - 0.5) * 0.12, 0, 0.3) * Math.min(1, now.wheel / 4);
      const servo = clamp((now.servo - 0.6) * 0.008, 0, 0.03);
      this.lp.setup(false, 3500 + 4000 * high + 9000 * pull * high, 0.7);
      this.roll.setup(true, 450 + 900 * Math.min(now.wheel / 50, 1.2), 0.5);
      const step = f * N * inv;
      const dMesh = ((now.wheel * 72) / 24) * 63 * inv; // (the first pair's teeth meeting)
      const dServo = (900 + Math.min(now.servo, 10) * 50) * inv;
      const from = b * BAND;
      for (let k = 0; k < BLOCK && i < out.length; k += 1, i += 1) {
        this.at += step;
        if (this.at >= TURNS * N) {
          this.at -= TURNS * N;
          this.last = this.run;
          this.run = (this.run + 1 + Math.floor(Math.random() * (RUNS - 1))) % RUNS;
        }
        const n = Math.floor(this.at);
        const part = this.at - n;
        const p = from + this.run * RUN + n;
        const q = p + BAND;
        let s = a00 * lerp(bank[p], bank[p + 1], part) + a10 * lerp(bank[q], bank[q + 1], part);
        s += a01 * lerp(bank[p + SLOWING], bank[p + SLOWING + 1], part) + a11 * lerp(bank[q + SLOWING], bank[q + SLOWING + 1], part);
        if (n < TAIL - 1) {
          const o = from + this.last * RUN + TURNS * N + n;
          const r = o + BAND;
          const fade = this.at / (TAIL - 1);
          s = s * fade + (1 - fade) * (a00 * bank[o] + a10 * bank[r] + a01 * bank[o + SLOWING] + a11 * bank[r + SLOWING]);
        }
        s = this.lp.process(s);
        const w1 = Math.random() * 2 - 1;
        const w2 = Math.random() * 2 - 1;
        this.mesh = (this.mesh + dMesh) % 1;
        this.buzz = (this.buzz + dServo) % 1;
        s += Math.sin(this.mesh * TAU) * whine * (0.7 + 0.3 * w1);
        s += this.roll.process(w1) * roll + this.scrub.process(w2) * scrub;
        s += (2 * this.buzz - 1) * servo;
        if (this.thud > 0.0005) {
          s += this.low.process(w2) * this.thud * 2.5;
          this.thud *= thudFall;
        }
        if (this.clack > 0.0005) {
          s += this.crack.process(w1) * this.clack;
          this.clack *= clackFall;
        }
        s *= lerp(was, now.level, k / BLOCK) * 1.15;
        out[i] = s / (1 + 0.25 * s * s);
      }
    }
    return true;
  }
}

registerProcessor("petrol-voice", PetrolVoice);
