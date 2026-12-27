// M8 sound control: a small speaker pill that opens a warm wooden popover with volume sliders and a mute toggle.
// Any click on it also unlocks WebAudio (browsers only allow audio after a user gesture).
import { useEffect, useRef, useState } from "preact/hooks";
import type { Sound, SoundSettings } from "../audio/sound";

type Level = "master" | "sfx" | "ambience" | "music";
const ROWS: { key: Level; label: string; icon: string; testid: string }[] = [
  { key: "master", label: "Volume", icon: "🔊", testid: "sound-master" },
  { key: "sfx", label: "Effects", icon: "🔨", testid: "sound-sfx" },
  { key: "ambience", label: "Ambience", icon: "🌲", testid: "sound-ambience" },
  { key: "music", label: "Music", icon: "🎵", testid: "sound-music" },
];

export function SoundControl({ sound }: { sound: Sound }) {
  const [s, setS] = useState<SoundSettings>(sound.settings);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => sound.subscribe(() => setS(sound.settings)), [sound]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const silent = s.muted || s.master <= 0;
  return (
    <div class="snd" ref={root} onPointerDown={() => sound.unlock()}>
      <button
        class={"snd-pill" + (silent ? " off" : "") + (open ? " on" : "")}
        data-testid="sound-toggle"
        aria-label={silent ? "Sound (off)" : "Sound"}
        title={silent ? "Sound is off" : "Sound"}
        aria-expanded={open}
        onClick={() => {
          sound.unlock();
          setOpen(!open);
          sound.play("click");
        }}
      >
        <span class="snd-ico">{silent ? "🔇" : "🔊"}</span>
      </button>
      {open && (
        <div class="snd-pop" role="dialog" aria-label="Sound">
          <div class="snd-head">
            <b>Sound</b>
            <label class={"snd-mute" + (s.muted ? " on" : "")}>
              <input type="checkbox" data-testid="sound-mute" checked={s.muted} onChange={(e) => sound.set({ muted: (e.currentTarget as HTMLInputElement).checked })} />
              <span>{s.muted ? "Muted" : "Mute"}</span>
            </label>
          </div>
          {ROWS.map((r) => {
            const v = Math.round(s[r.key] * 100);
            return (
              <label class={"snd-row" + (s.muted ? " dim" : "")} key={r.key}>
                <span class="snd-lbl">
                  <span class="snd-ri">{r.icon}</span>
                  {r.label}
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={v}
                  data-testid={r.testid}
                  style={{ "--snd-fill": `${v}%` }}
                  onInput={(e) => sound.set({ [r.key]: Number((e.currentTarget as HTMLInputElement).value) / 100 } as Partial<SoundSettings>)}
                  onChange={() => r.key !== "music" && r.key !== "ambience" && sound.play("click")}
                />
                <span class="snd-val">{r.key === "music" && v === 0 ? "off" : v}</span>
              </label>
            );
          })}
          <div class="snd-foot">Every sound is made live in your browser — no recordings.</div>
        </div>
      )}
    </div>
  );
}
