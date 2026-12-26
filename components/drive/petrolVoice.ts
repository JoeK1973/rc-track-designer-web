// The 1:5 car's petrol engine. The sound itself is made on the browser's audio
// thread by public/audio/petrol-voice.js, the same way as the game's
// petrol_voice.gd; this loads it and tells it what the car is doing.

export type PetrolVoice = {
  /** engine: turns a second, the wheels' turns a second and the steering; null when an electric car is being driven. */
  update: (engine: { turn: number; wheel: number; steer: number } | null, throttle: number, slip: number, impact: number) => void;
};

const LOUDNESS = 3; // (the page's other sounds are quiet ones)

export function createPetrolVoice(ctx: AudioContext, out: AudioNode): PetrolVoice {
  let node: AudioWorkletNode | null = null;
  let before = { steer: 0, at: ctx.currentTime, hit: -1 };
  const load = async () => {
    if (!ctx.audioWorklet) return; // (only on a secure page: it stays silent)
    const [bank] = await Promise.all([
      fetch("/audio/petrol.bin").then((file) => (file.ok ? file.arrayBuffer() : Promise.reject(new Error("no engine sound")))),
      ctx.audioWorklet.addModule("/audio/petrol-voice.js"),
    ]);
    if (ctx.state === "closed") return;
    const made = new AudioWorkletNode(ctx, "petrol-voice", { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { bank } });
    const gain = ctx.createGain();
    gain.gain.value = LOUDNESS;
    made.connect(gain).connect(out);
    node = made;
  };
  void load().catch(() => undefined);
  return {
    update(engine, throttle, slip, impact) {
      const now = ctx.currentTime;
      const steer = engine?.steer ?? 0;
      const servo = Math.abs(steer - before.steer) / Math.max(now - before.at, 0.004);
      const hit = impact > 0.4 && now - before.hit > 0.12 ? impact : 0;
      before = { steer, at: now, hit: hit > 0 ? now : before.hit };
      node?.port.postMessage({ turn: engine?.turn ?? 55, load: throttle, wheel: engine?.wheel ?? 0, slip, servo, hit, loud: engine ? 1 : 0 });
    },
  };
}
