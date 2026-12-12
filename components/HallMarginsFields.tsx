"use client";

import { useState } from "react";
import { rostrumPlacement, STEPS_RUN } from "@/components/drive/trackGeometry";
import {
  effectiveMargins,
  HALL_SIDES,
  MAX_GAP,
  ROSTRUM_ROOM,
  standardMargins,
  TABLE_ROOM,
  type HallMargin,
  type HallMargins,
  type HallSide,
} from "@/lib/hallMargins";
import styles from "./HallMarginsFields.module.css";

type Props = {
  /** null: never set, shown as the standard hall. */
  margins: HallMargins | null;
  rostrum: HallSide;
  trackLength: number;
  trackWidth: number;
  disabled?: boolean;
  onChange: (margins: HallMargins) => void;
};

/**
 * Track settings: whether there's a gap between the track and the wall on
 * each side, how big, and whether it has pit tables, with a plan of the hall.
 */
export default function HallMarginsFields({ margins, rostrum, trackLength, trackWidth, disabled, onChange }: Props) {
  // What's being typed in a gap's box, which may not be a number yet.
  const [typing, setTyping] = useState<{ side: HallSide; text: string } | null>(null);
  const shown = margins ?? standardMargins(rostrum);
  const real = effectiveMargins(shown, rostrum);
  const set = (side: HallSide, change: Partial<HallMargin>) =>
    onChange({ ...shown, [side]: { ...shown[side], ...change } });

  return (
    <fieldset className={styles.margins}>
      <legend>Margins between the track and the walls</legend>
      <div className={styles.rows}>
        {HALL_SIDES.map((side) => {
          const { gap, pitTables } = shown[side];
          const fits = real[side].gap >= TABLE_ROOM - 0.001;
          let note = "";
          if (side === rostrum && gap < ROSTRUM_ROOM)
            note = `Just enough room is left for the rostrum (${ROSTRUM_ROOM} m).`;
          else if (!fits && (gap > 0 || pitTables)) note = `Pit tables need a gap of ${TABLE_ROOM} m or more.`;
          return (
            <div className={styles.row} key={side}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={gap > 0}
                  disabled={disabled}
                  onChange={(event) => set(side, event.target.checked ? { gap: 1 } : { gap: 0, pitTables: false })}
                />
                {side}
              </label>
              <div className="input-with-unit">
                <input
                  type="number"
                  aria-label={`Gap at the ${side}, in metres`}
                  min="0"
                  max={MAX_GAP}
                  step="0.1"
                  value={typing?.side === side ? typing.text : gap}
                  disabled={disabled || gap === 0}
                  onChange={(event) => {
                    setTyping({ side, text: event.target.value });
                    const value = event.target.valueAsNumber;
                    if (value > 0) set(side, { gap: Math.min(MAX_GAP, value) });
                  }}
                  onBlur={() => {
                    if (typing?.side === side && Number(typing.text) === 0 && typing.text !== "")
                      set(side, { gap: 0, pitTables: false });
                    setTyping(null);
                  }}
                />
                <span>m</span>
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={pitTables}
                  disabled={disabled || (!fits && !pitTables)}
                  onChange={(event) => set(side, { pitTables: event.target.checked })}
                />
                Pit tables
              </label>
              <span className={styles.note}>{note}</span>
            </div>
          );
        })}
      </div>
      <HallPlan margins={margins} real={real} rostrum={rostrum} trackLength={trackLength} trackWidth={trackWidth} />
    </fieldset>
  );
}

/** The walls, the track inside them, the rostrum and any pit tables, to scale. */
function HallPlan({
  margins,
  real,
  rostrum,
  trackLength,
  trackWidth,
}: {
  margins: HallMargins | null;
  real: HallMargins;
  rostrum: HallSide;
  trackLength: number;
  trackWidth: number;
}) {
  const x = -real.left.gap;
  const y = -real.top.gap;
  const w = trackLength + real.left.gap + real.right.gap;
  const h = trackWidth + real.top.gap + real.bottom.gap;
  const line = Math.max(w, h) / 80;
  const spot = rostrumPlacement(rostrum, trackLength, trackWidth, margins);
  const upright = rostrum === "left" || rostrum === "right";
  const [sw, sh] = upright ? [1.33, spot.span] : [spot.span, 1.33];
  // With the steps at its ends.
  const [keepW, keepH] = upright ? [sw, sh + 2 * STEPS_RUN] : [sw + 2 * STEPS_RUN, sh];
  const tables = HALL_SIDES.filter((side) => real[side].pitTables).flatMap((side) => {
    const level = side === "top" || side === "bottom";
    const long = level ? w : h;
    const count = Math.max(1, Math.floor((long - 1.9) / 2.2));
    return Array.from({ length: count }, (_, i) => {
      const along = (level ? x : y) + 1.1 + ((long - 1.9) * (i + 0.5)) / count;
      const across = { top: y + 0.45, bottom: y + h - 0.45, left: x + 0.45, right: x + w - 0.45 }[side];
      const [tw, th] = level ? [1.7, 0.75] : [0.75, 1.7];
      const [cx, cy] = level ? [along, across] : [across, along];
      return { key: `${side}${i}`, side, cx, cy, tw, th };
    }).filter(
      (t) =>
        t.side !== rostrum ||
        Math.abs(t.cx - spot.x) > (t.tw + keepW) / 2 + 0.3 ||
        Math.abs(t.cy - spot.y) > (t.th + keepH) / 2 + 0.3
    );
  });
  return (
    <svg
      className={styles.plan}
      viewBox={`${x - line} ${y - line} ${w + 2 * line} ${h + 2 * line}`}
      role="img"
      aria-label={`Plan of the hall, ${Number(w.toFixed(2))} by ${Number(h.toFixed(2))} metres`}
    >
      <rect x={x} y={y} width={w} height={h} fill="#d9b98c" stroke="#8a7a55" strokeWidth={line} />
      <rect x={0} y={0} width={trackLength} height={trackWidth} fill="#2b3138" />
      {tables.map((t) => (
        <rect
          key={t.key}
          x={t.cx - t.tw / 2}
          y={t.cy - t.th / 2}
          width={t.tw}
          height={t.th}
          fill="#fff"
          stroke="#8a7a55"
          strokeWidth={line / 4}
        />
      ))}
      <rect
        x={spot.x - (upright ? 0.4 : keepW / 2)}
        y={spot.y - (upright ? keepH / 2 : 0.4)}
        width={upright ? 0.8 : keepW}
        height={upright ? keepH : 0.8}
        fill="#a33a2c"
      />
      <rect x={spot.x - sw / 2} y={spot.y - sh / 2} width={sw} height={sh} fill="#e54b38" />
    </svg>
  );
}
