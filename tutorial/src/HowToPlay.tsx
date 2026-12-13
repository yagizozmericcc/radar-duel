import type { FC } from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";
import { Decoy, Dive, Energy, Intro, Outro, Setup, Sonar, TorpedoScene, Victory } from "./scenes";
import { C, F } from "./theme";
import { Background, LogoMark } from "./ui";

type Scene = { id: string; chapter?: string; frames: number; Comp: FC };

const SCENES: Scene[] = [
  { id: "intro", frames: 120, Comp: Intro },
  { id: "setup", chapter: "Setup", frames: 200, Comp: Setup },
  { id: "energy", chapter: "Energy", frames: 160, Comp: Energy },
  { id: "sonar", chapter: "Sonar", frames: 230, Comp: Sonar },
  { id: "torpedo", chapter: "Torpedo", frames: 230, Comp: TorpedoScene },
  { id: "decoy", chapter: "Decoy", frames: 165, Comp: Decoy },
  { id: "dive", chapter: "Dive", frames: 190, Comp: Dive },
  { id: "victory", chapter: "Victory", frames: 230, Comp: Victory },
  { id: "outro", frames: 150, Comp: Outro },
];

const starts = SCENES.reduce<number[]>((acc, s, i) => [...acc, i ? acc[i - 1] + SCENES[i - 1].frames : 0], []);
export const TOTAL_FRAMES = starts[starts.length - 1] + SCENES[SCENES.length - 1].frames;

const FADE = 10;

/** Fades a scene in and out at its edges. */
const Fade: FC<{ frames: number; children: React.ReactNode }> = ({ frames, children }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, FADE, frames - FADE, frames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};

export const HowToPlay: FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: F.body }}>
      <Background />
      {SCENES.map((s, i) => (
        <Sequence key={s.id} from={starts[i]} durationInFrames={s.frames} name={s.id}>
          <Fade frames={s.frames}>
            <s.Comp />
          </Fade>
        </Sequence>
      ))}
      <Chrome frame={frame} />
    </AbsoluteFill>
  );
};

/** Persistent corner logo and the chapter progress bar. */
function Chrome({ frame }: { frame: number }) {
  const chapters = SCENES.map((s, i) => ({ ...s, start: starts[i] })).filter((s) => s.chapter);
  const first = chapters[0].start;
  const last = chapters[chapters.length - 1];
  const visible = interpolate(frame, [first - 10, first + 5, last.start + last.frames - 5, last.start + last.frames + 10], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill style={{ opacity: visible, pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 130, top: 70, display: "flex", alignItems: "center", gap: 16 }}>
        <LogoMark size={52} spin={frame * 4} />
        <span style={{ fontFamily: F.display, fontWeight: 900, fontStretch: "125%", fontSize: 30, color: C.text, textTransform: "uppercase" }}>
          Radar <span style={{ color: C.zama }}>Duel</span>
        </span>
        <span style={{ marginLeft: 14, fontFamily: F.label, fontWeight: 700, fontSize: 18, letterSpacing: "0.3em", color: C.faint, textTransform: "uppercase" }}>
          How to play
        </span>
      </div>
      <div style={{ position: "absolute", left: 130, right: 130, bottom: 56, display: "flex", gap: 10 }}>
        {chapters.map((c) => {
          const p = interpolate(frame, [c.start, c.start + c.frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          const on = p > 0 && p < 1;
          return (
            <div key={c.id} style={{ flex: c.frames, display: "flex", flexDirection: "column", gap: 10 }}>
              <span
                style={{
                  fontFamily: F.label,
                  fontWeight: 700,
                  fontSize: 17,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: on ? C.zama : p >= 1 ? C.dim : C.faint,
                }}
              >
                {c.chapter}
              </span>
              <div style={{ height: 5, background: "rgba(140,220,255,0.16)" }}>
                <div style={{ height: "100%", width: `${p * 100}%`, background: C.zama }} />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}
