// Plays what lib/online/announcer.ts decides: speech by the computer's own
// voices and the start beeps.

import type { VoiceEvent } from "@/lib/online/announcer";

/** Which of the computer's voices are men's: they don't say. */
const MEN = /\b(george|ryan|thomas|daniel|arthur|oliver|james|harry|alfie|elliot|ethan|noah|david|mark|guy|christopher|eric|roger|steffan|andrew|brian|richard|william|liam|sean|connor|mitchell|luke|alex|fred|tom|male)\b/i;
const WOMEN = /\b(female|hazel|susan|sonia|libby|maisie|zira|jenny|aria)\b/i;
const COUNTRIES: Record<string, string> = {
  GB: "British", US: "American", AU: "Australian", IE: "Irish", CA: "Canadian", IN: "Indian", ZA: "South African", NZ: "New Zealand",
};

export type VoiceChoice = { id: string; label: string; british: boolean; man: boolean; voice: SpeechSynthesisVoice };

const speech = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

/** The English voices this browser has, British men's first. */
export function englishVoices(): VoiceChoice[] {
  const out = (speech()?.getVoices() ?? [])
    .filter((v) => /^en\b/i.test(v.lang.replace("_", "-")))
    .map((voice) => {
      const country = voice.lang.replace("_", "-").split("-")[1]?.toUpperCase() ?? "";
      const woman = WOMEN.test(voice.name);
      const man = MEN.test(voice.name) && !woman;
      const about = [COUNTRIES[country], man ? "male" : woman ? "female" : ""].filter(Boolean).join(", ");
      const short = voice.name.split(" - ")[0].replace(/^Microsoft /, "");
      return { id: voice.voiceURI, label: `${short}${about ? ` (${about})` : ""}`, british: country === "GB", man, voice };
    });
  const rank = (v: VoiceChoice) => (v.british ? 0 : 2) + (v.man ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

/** Calls back now and whenever the browser's list of voices changes (it loads late). */
export function watchVoices(changed: (voices: VoiceChoice[]) => void) {
  const synth = speech();
  const update = () => changed(englishVoices());
  update();
  synth?.addEventListener?.("voiceschanged", update);
  return () => synth?.removeEventListener?.("voiceschanged", update);
}

/** choice: "" for the first British man's voice, "off", or a voice's id. */
export function speak(text: string, choice: string, now = false, volume = 1) {
  const synth = speech();
  if (!synth || choice === "off") return;
  if (now) synth.cancel();
  if (!text) return;
  const voices = englishVoices();
  const picked = voices.find((v) => v.id === choice) ?? voices[0];
  const words = new SpeechSynthesisUtterance(text);
  if (picked) words.voice = picked.voice;
  words.lang = picked?.voice.lang ?? "en-GB";
  words.rate = 1.1;
  words.volume = volume;
  synth.speak(words);
}

export function createRaceVoice(choice: string) {
  let context: AudioContext | null = null;
  let volume = 1;
  const tone = (frequency: number, at: number, length: number) => {
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.25 * volume, at + 0.005);
    gain.gain.setValueAtTime(0.25 * volume, at + length - 0.01);
    gain.gain.linearRampToValueAtTime(0, at + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + length);
  };
  const beep = (kind: "tick" | "start") => {
    context ??= typeof AudioContext === "undefined" ? null : new AudioContext();
    if (!context) return;
    if (context.state === "suspended") void context.resume();
    const at = context.currentTime + 0.01;
    if (kind === "tick") tone(880, at, 0.15);
    else for (let k = 0; k < 10; k += 1) tone(k % 2 ? 990 : 1320, at + k * 0.1, 0.1);
  };
  let waiting: string[] = [];
  const quiet = () => {
    waiting = [];
    speech()?.cancel();
  };
  return {
    /** Called every frame: what's waiting is said one at a time. */
    play(events: VoiceEvent[], soundOn: boolean) {
      for (const e of events) {
        if ("beep" in e) {
          if (soundOn) beep(e.beep);
          continue;
        }
        if (e.now) waiting = [];
        if (e.now) speak(soundOn ? e.say : "", choice, true, volume);
        else if (soundOn) waiting.push(e.say);
      }
      const synth = speech();
      if (waiting.length && synth && !synth.speaking && !synth.pending) speak(waiting.shift()!, choice, false, volume);
    },
    /** A lap time: said even with the race announcer off, in place of any older one. */
    lap(text: string) {
      waiting = [];
      speak(text, choice === "off" ? "" : choice, true, volume);
    },
    /** 0 to 1, for what's said and beeped from now on. */
    setVolume(next: number) {
      volume = next;
    },
    /** Something's being said, or waiting to be. */
    busy() {
      const synth = speech();
      return !!synth && (waiting.length > 0 || synth.speaking || synth.pending);
    },
    quiet,
    dispose() {
      quiet();
      void context?.close().catch(() => undefined);
    },
  };
}
