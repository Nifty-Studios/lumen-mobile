import { useEffect, useRef } from "react";
import { board, frame, hair, type ExpressOptions } from "@lumen/shared/express";
import type { StageProps } from "./Stage";

// Metro's web asset modules supply a URL, or an image descriptor with a URI.
function url(asset: string | { uri: string }) {
  return typeof asset === "string" ? asset : asset.uri;
}

export function Express({ look, motion, paused, veil, foot }: StageProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ReturnType<typeof board> | null>(null);
  const options: ExpressOptions = { look, motion, suspended: paused, paused: () => false, cadence: () => 66 };
  useEffect(() => {
    const ride = board(
      ref.current!,
      url(require("@lumen/shared/express/cabin.png")),
      url(require("@lumen/shared/express/reader.png")),
      options,
    );
    stage.current = ride;
    return () => {
      ride.leave();
      stage.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => stage.current?.update(options), [options]);
  return (
    <div className="stage" style={{ background: "#241919" }}>
      <div style={{ position: "absolute", inset: `0 0 ${foot}px`, overflow: "hidden" }}>
        <div style={{ position: "absolute", right: 0, height: "100%", aspectRatio: frame.width / frame.height, minWidth: "100%" }}>
          <canvas ref={ref} style={{ display: "block", width: "100%", height: "100%" }} />
          {motion === "full" && (
            <button
              type="button"
              aria-label="Ruffle her curls"
              onClick={() => stage.current?.touch()}
              style={{
                position: "absolute",
                background: "transparent",
                border: 0,
                top: (hair.top / frame.height) * 100 + "%",
                left: ((hair.left - frame.left) / frame.width) * 100 + "%",
                width: (hair.width / frame.width) * 100 + "%",
                height: (hair.height / frame.height) * 100 + "%",
              }}
            />
          )}
        </div>
        {veil && <div className="stage-veil" style={{ zIndex: 1, background: `linear-gradient(90deg,${veil},transparent 78%)` }} />}
      </div>
    </div>
  );
}
