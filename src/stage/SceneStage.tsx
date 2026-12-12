"use dom";

// A story theme's live stage (Medieval, Cyberpunk) in the card at the top of the home screen.
// The drawing and the stories are in Stage.tsx, which the reader uses too.

import type { DOMProps } from "expo/dom";
import { Stage, type StageProps } from "./Stage";

export interface SceneStageProps extends StageProps {
  dom?: DOMProps;
}

export default function SceneStage({ dom: _dom, ...props }: SceneStageProps) {
  return <Stage {...props} />;
}
