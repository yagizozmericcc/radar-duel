import { Composition } from "remotion";
import { HowToPlay, TOTAL_FRAMES } from "./HowToPlay";
import "./fonts";

export const Root = () => (
  <Composition id="HowToPlay" component={HowToPlay} durationInFrames={TOTAL_FRAMES} fps={30} width={1920} height={1080} />
);
