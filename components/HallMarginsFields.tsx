"use client";

import type { HallKind } from "@/lib/hallKind";
import { useRef, useState, type PointerEvent } from "react";
import { rostrumPlacement, STEPS_RUN } from "@/components/drive/trackGeometry";
import {
  effectiveMargins,
  HALL_SIDES,
  MAX_GAP,
  marginsWithMats,
  MATS_ROOM,
  ROSTRUM_ROOM,
  standardMargins,
  TABLE_ROOM,
  type HallMargin,
  type HallMargins,
  type HallSide,
} from "@/lib/hallMargins";
import {
  BOARD_KEYS,
  BOARD_LABELS,
  BOARD_SIZES,
  hallBounds,
  placeBoards,
  standardBoards,
  type BoardKey,
  type HallBoard,
  cornerOf,
  CORNERS,
  cornerBounds,
  cornerSpot,
  TIMING_SIZE,
  type Corner,
  type HallBoards,
} from "@/lib/hallBoards";
import {
  fitTable,
  MOST_TABLES,
  placedTables,
  TABLE_DEEP,
  tableHalf,
  underRostrum,
  type PitTable,
} from "@/lib/pitTables";
import {
  fitViewPoint,
  MOST_POINTS,
  POINT_COLOURS,
  POINT_KINDS,
  pointLabels,
  type PointKind,
  type ViewPoint,
} from "@/lib/viewPoints";
import { addPitTable, round } from "./addPitTable";
import styles from "./HallMarginsFields.module.css";

type Props = {
  /** null: never set, shown as the standard hall. */
  margins: HallMargins | null;
  rostrum: HallSide;
  trackLength: number;
  trackWidth: number;
  disabled?: boolean;
  onChange: (margins: HallMargins) => void;
  /** null: never set, shown where they usually go. */
  boards: HallBoards | null;
  onBoardsChange: (boards: HallBoards) => void;
  /** Pit tables placed one at a time. */
  tables: PitTable[];
  onTablesChange: (tables: PitTable[]) => void;
  /** Where marshals and spectators stand: places to watch from. */
  points: ViewPoint[];
  onPointsChange: (points: ViewPoint[]) => void;
  /** The track's pieces, as lines in metres, to find your way round the plan. */
  pipes: Array<[number, number, number, number]>;
  /** The wall the crash mats stand at: the end of the straight (null: no mats). */
  matsSide: HallSide | null;
  /** Which hall it's in. */
  hall: HallKind;
};

const BOARD_COLOURS: Record<BoardKey, string> = { info: "#ff3b24", tv: "#1f8fff" };
const TIMING_COLOUR = "#ffb01f";

/**
 * Track settings: whether there's a gap between the track and the wall on
 * each side, how big, and whether it has pit tables, and where the race
 * information board and the TV hang, with a plan of the hall.
 */
export default function HallMarginsFields({
  margins,
  rostrum,
  trackLength,
  trackWidth,
  disabled,
  onChange,
  boards,
  onBoardsChange,
  tables,
  onTablesChange,
  points,
  onPointsChange,
  pipes,
  matsSide,
  hall,
}: Props) {
  const roomy = marginsWithMats(margins, matsSide);
  // The pit table picked on the plan (-1: none).
  const [picked, setPicked] = useState(-1);
  const [full, setFull] = useState(false);
  const table = tables[picked];
  const moveTable = (i: number, to: PitTable) => {
    const fitted = fitTable({ x: round(to.x, 0.05), y: round(to.y, 0.05), turn: to.turn }, roomy, rostrum, trackLength, trackWidth);
    if (!fitted) return;
    setFull(false);
    onTablesChange(tables.map((t, k) => (k === i ? { ...fitted, x: round(fitted.x, 0.001), y: round(fitted.y, 0.001) } : t)));
  };
  const addTable = () => {
    const next = addPitTable(tables, roomy, rostrum, trackLength, trackWidth, hall);
    setFull(!next);
    if (!next) return;
    onTablesChange(next);
    setPicked(next.length - 1);
  };
  const stand = rostrumPlacement(rostrum, trackLength, trackWidth, roomy, tables, hall);
  const lost = tables.length - placedTables(tables, roomy, rostrum, trackLength, trackWidth).filter((t) => !underRostrum(t, stand, STEPS_RUN)).length;

  // What's being typed in a gap's box, which may not be a number yet.
  const [typing, setTyping] = useState<{ side: HallSide; text: string } | null>(null);
  const shown = margins ?? standardMargins(rostrum);
  const real = effectiveMargins(marginsWithMats(shown, matsSide)!, rostrum);
  const set = (side: HallSide, change: Partial<HallMargin>) =>
    onChange({ ...shown, [side]: { ...shown[side], ...change } });

  const bounds = hallBounds(roomy, rostrum, trackLength, trackWidth);
  // The marshal or spectator point picked on the plan (-1: none).
  const [pickedPoint, setPickedPoint] = useState(-1);
  const labels = pointLabels(points);
  const placePoint = (to: ViewPoint): ViewPoint => {
    const p = fitViewPoint(to, bounds, stand, STEPS_RUN);
    return { x: round(p.x, 0.01), y: round(p.y, 0.01), kind: to.kind };
  };
  const addPoint = (kind: PointKind) => {
    // Beside the last one of its kind, or by a corner of the track away from the rostrum (spectators off it).
    const last = points.filter((p) => p.kind === kind).at(-1);
    const first = kind === "marshal";
    const corner = {
      x: rostrum === "right" || (rostrum !== "left" && first) ? 0.6 : trackLength - 0.6,
      y: rostrum === "bottom" || (rostrum !== "top" && first) ? (first ? 0.6 : -0.8) : trackWidth + (first ? -0.6 : 0.8),
    };
    const from = last ?? corner;
    const step = last && from.x + 1.5 > trackLength ? -1.5 : 1.5;
    onPointsChange([...points, placePoint({ x: last ? from.x + step : from.x, y: from.y, kind })]);
    setPickedPoint(points.length);
    setPicked(-1);
  };
  const walls = boards ?? standardBoards(rostrum, bounds);
  const setBoard = (key: BoardKey, change: Partial<HallBoard>) => onBoardsChange({ ...walls, [key]: { ...walls[key], ...change } });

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
          else if (side === matsSide && gap < MATS_ROOM) note = `Just enough room is left for the crash mats (${MATS_ROOM} m).`;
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
        {BOARD_KEYS.map((key) => (
          <div className={styles.boardRow} key={key}>
            <label className={styles.check}>
              <input type="checkbox" checked={walls[key].on} disabled={disabled} onChange={(event) => setBoard(key, { on: event.target.checked })} />
              <i className={styles.swatch} style={{ background: BOARD_COLOURS[key] }} />
              {BOARD_LABELS[key]}
            </label>
            <select
              aria-label={`Wall for the ${BOARD_LABELS[key]}`}
              value={walls[key].side}
              disabled={disabled || !walls[key].on}
              onChange={(event) => setBoard(key, { side: event.target.value as HallSide })}
            >
              {HALL_SIDES.map((side) => (
                <option key={side} value={side}>
                  {side[0].toUpperCase() + side.slice(1)} wall
                </option>
              ))}
            </select>
            <input
              type="range"
              aria-label={`Where along the wall the ${BOARD_LABELS[key]} is`}
              title="Where along the wall (it keeps clear of doors)"
              min="0"
              max="1"
              step="0.01"
              value={walls[key].at}
              disabled={disabled || !walls[key].on}
              onChange={(event) => setBoard(key, { at: event.target.valueAsNumber })}
            />
          </div>
        ))}
        <div className={styles.boardRow}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={walls.timing.on}
              disabled={disabled}
              onChange={(event) => onBoardsChange({ ...walls, timing: { ...walls.timing, on: event.target.checked } })}
            />
            <i className={styles.swatch} style={{ background: TIMING_COLOUR }} />
            Timing board in a corner
          </label>
          <select
            aria-label="Corner for the timing board"
            title="Which corner, as on the plan. It turns to face the rostrum"
            value={cornerOf(walls, rostrum)}
            disabled={disabled || !walls.timing.on}
            onChange={(event) => onBoardsChange({ ...walls, timing: { ...walls.timing, corner: event.target.value as Corner } })}
          >
            {CORNERS.map((corner) => (
              <option key={corner} value={corner}>
                {corner[0].toUpperCase() + corner.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={styles.tables}>
        <HallPlan
          hall={hall}
          boards={walls}
          margins={roomy}
          real={real}
          rostrum={rostrum}
          trackLength={trackLength}
          trackWidth={trackWidth}
          tables={tables}
          picked={picked}
          onPick={
            disabled
              ? undefined
              : (i) => {
                  setPicked(i);
                  setPickedPoint(-1);
                }
          }
          onMove={moveTable}
          pipes={pipes}
          points={points.map(placePoint)}
          labels={labels}
          pickedPoint={pickedPoint}
          onPickPoint={(i) => {
            setPicked(-1);
            setPickedPoint(i);
          }}
          onMovePoint={(i, to) => onPointsChange(points.map((p, k) => (k === i ? placePoint({ ...p, ...to }) : p)))}
        />
        <div className={styles.tableButtons}>
          <button type="button" disabled={disabled || tables.length >= MOST_TABLES} title="Puts a folding table (1.8 × 0.75 m) by a wall: then drag it on the plan" onClick={addTable}>
            Add a pit table
          </button>
          <button type="button" disabled={disabled || !table} title="Turns the table picked on the plan" onClick={() => moveTable(picked, { ...table, turn: table.turn === 90 ? 0 : 90 })}>
            ↻ Turn
          </button>
          <button
            type="button"
            disabled={disabled || !table}
            title="Takes away the table picked on the plan"
            onClick={() => {
              onTablesChange(tables.filter((_, i) => i !== picked));
              setPicked(-1);
              setFull(false);
            }}
          >
            Remove
          </button>
        </div>
        <span className={styles.note}>
          {full
            ? `No room: the gap by a wall needs to be ${TABLE_DEEP} m or more.`
            : lost > 0
              ? `${lost} table${lost === 1 ? "" : "s"} left out: no room with the rostrum and track.`
              : tables.length > 0
                ? "Drag tables on the plan. The rostrum makes room for them."
                : ""}
        </span>
        <div className={styles.tableButtons}>
          {POINT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={disabled || points.length >= MOST_POINTS}
              title={`Puts a ${kind} point on the plan: then drag it to where they stand, on the track or round it`}
              onClick={() => addPoint(kind)}
            >
              <i className={styles.dot} style={{ background: POINT_COLOURS[kind] }} />
              {`Add a ${kind} point`}
            </button>
          ))}
          <button
            type="button"
            disabled={disabled || !points[pickedPoint]}
            title="Takes away the marshal or spectator point picked on the plan"
            onClick={() => {
              onPointsChange(points.filter((_, i) => i !== pickedPoint));
              setPickedPoint(-1);
            }}
          >
            Remove
          </button>
        </div>
        <span className={styles.note}>
          {points[pickedPoint]
            ? `${labels[pickedPoint]} is picked: drag it to where they stand.`
            : points.length > 0
              ? "Drag the points on the plan. They're places to watch races and replays from."
              : "Marshal and spectator points are places to watch races and replays from."}
        </span>
      </div>
    </fieldset>
  );
}

/** The walls, the track inside them, the rostrum and any pit tables, to scale. */
function HallPlan({
  hall,
  boards,
  margins,
  real,
  rostrum,
  trackLength,
  trackWidth,
  tables: own,
  picked,
  onPick,
  onMove,
  pipes,
  points,
  labels,
  pickedPoint,
  onPickPoint,
  onMovePoint,
}: {
  hall: HallKind;
  boards: HallBoards;
  margins: HallMargins | null;
  real: HallMargins;
  rostrum: HallSide;
  trackLength: number;
  trackWidth: number;
  tables: PitTable[];
  picked: number;
  /** Not given: the tables can't be picked or moved. */
  onPick?: (i: number) => void;
  onMove: (i: number, to: PitTable) => void;
  pipes: Array<[number, number, number, number]>;
  points: ViewPoint[];
  labels: string[];
  pickedPoint: number;
  onPickPoint: (i: number) => void;
  onMovePoint: (i: number, to: { x: number; y: number }) => void;
}) {
  const plan = useRef<SVGSVGElement>(null);
  // From the middle of the table or point being dragged to the pointer.
  const grab = useRef<{ i: number; x: number; y: number; point?: boolean } | null>(null);
  const metres = (event: PointerEvent) => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(plan.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const fitted = own.map((t) => fitTable(t, margins, rostrum, trackLength, trackWidth));
  const x = -real.left.gap;
  const y = -real.top.gap;
  const w = trackLength + real.left.gap + real.right.gap;
  const h = trackWidth + real.top.gap + real.bottom.gap;
  const line = Math.max(w, h) / 80;
  const place = rostrumPlacement(rostrum, trackLength, trackWidth, margins, own, hall);
  // (the Essex Winter Series' is a balcony over the wall: drawn just inside it)
  const inside = (v: number, from: number, long: number) => (hall === "ews" ? Math.min(from + long - 0.67, Math.max(from + 0.67, v)) : v);
  const spot = { ...place, x: inside(place.x, x, w), y: inside(place.y, y, h) };
  const spots = placeBoards(boards, rostrum, { minX: x, maxX: x + w, minZ: y, maxZ: y + h }, {});
  const corner = cornerSpot(boards, rostrum, cornerBounds(hall, { minX: x, maxX: x + w, minZ: y, maxZ: y + h }, trackLength, trackWidth), spot);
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
        !fitted.some((o) => o && Math.abs(o.x - t.cx) < tableHalf(o).x + t.tw / 2 && Math.abs(o.y - t.cy) < tableHalf(o).y + t.th / 2) &&
        (t.side !== rostrum ||
          Math.abs(t.cx - spot.x) > (t.tw + keepW) / 2 + 0.3 ||
          Math.abs(t.cy - spot.y) > (t.th + keepH) / 2 + 0.3)
    );
  });
  return (
    <svg
      ref={plan}
      className={styles.plan}
      onPointerDown={() => !grab.current && onPick?.(-1)}
      onPointerMove={(event) => {
        if (!grab.current) return;
        const p = metres(event);
        if (grab.current.point) return onMovePoint(grab.current.i, { x: p.x - grab.current.x, y: p.y - grab.current.y });
        if (!own[grab.current.i]) return;
        onMove(grab.current.i, { x: p.x - grab.current.x, y: p.y - grab.current.y, turn: own[grab.current.i].turn });
      }}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
      viewBox={`${x - line} ${y - line} ${w + 2 * line} ${h + 2 * line}`}
      role="img"
      aria-label={`Plan of the hall, ${Number(w.toFixed(2))} by ${Number(h.toFixed(2))} metres`}
    >
      <rect x={x} y={y} width={w} height={h} fill="#d9b98c" stroke="#8a7a55" strokeWidth={line} />
      <rect x={0} y={0} width={trackLength} height={trackWidth} fill="#2b3138" />
      {pipes.map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#aeb6bd" strokeWidth={line * 0.55} strokeLinecap="round" />
      ))}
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
      {fitted.map((t, i) => {
        if (!t) return null;
        const h = tableHalf(t);
        const clash = underRostrum(t, spot, STEPS_RUN);
        return (
          <rect
            key={i}
            x={t.x - h.x}
            y={t.y - h.y}
            width={2 * h.x}
            height={2 * h.y}
            fill="#fff"
            stroke={i === picked ? "#ff8a1f" : clash ? "#ff3b24" : "#4b5058"}
            strokeWidth={i === picked || clash ? line * 0.8 : line / 2.5}
            className={onPick ? styles.table : undefined}
            onPointerDown={(event) => {
              if (!onPick) return;
              event.stopPropagation();
              event.preventDefault();
              plan.current!.setPointerCapture(event.pointerId);
              const p = metres(event);
              grab.current = { i, x: p.x - t.x, y: p.y - t.y };
              onPick(i);
            }}
          />
        );
      })}
      {BOARD_KEYS.map((key) => {
        const board = spots[key];
        if (!board) return null;
        const flat = board.side === "top" || board.side === "bottom";
        const [bw, bh] = flat ? [BOARD_SIZES[key][0], line * 2] : [line * 2, BOARD_SIZES[key][0]];
        return <rect key={key} x={board.x - bw / 2} y={board.y - bh / 2} width={bw} height={bh} fill={BOARD_COLOURS[key]} />;
      })}
      {corner && (
        <rect
          x={-TIMING_SIZE[0] / 2}
          y={-line}
          width={TIMING_SIZE[0]}
          height={line * 2}
          fill={TIMING_COLOUR}
          transform={`translate(${corner.x} ${corner.y}) rotate(${(corner.facing * 180) / Math.PI + 90})`}
        />
      )}
      {points.map((p, i) => (
        <g
          key={`p${i}`}
          data-point={labels[i]}
          className={onPick ? styles.table : undefined}
          onPointerDown={(event) => {
            if (!onPick) return;
            event.stopPropagation();
            event.preventDefault();
            plan.current!.setPointerCapture(event.pointerId);
            const at = metres(event);
            grab.current = { i, x: at.x - p.x, y: at.y - p.y, point: true };
            onPickPoint(i);
          }}
        >
          <title>{labels[i]}</title>
          <circle cx={p.x} cy={p.y} r={line * 2.2} fill={POINT_COLOURS[p.kind]} stroke={i === pickedPoint ? "#fff" : "#14161a"} strokeWidth={i === pickedPoint ? line * 0.8 : line * 0.35} />
          <text x={p.x} y={p.y} fontSize={line * 2.7} fontWeight={800} fill="#14161a" textAnchor="middle" dominantBaseline="central" style={{ userSelect: "none", pointerEvents: "none" }}>
            {labels[i].split(" ")[1]}
          </text>
        </g>
      ))}
    </svg>
  );
}
