import { flexDots } from "@/lib/flexPiece";
import { CURVE_DOT, dotSize, isDot, isDots } from "@/lib/floorPiece";
import { dotPaint } from "@/lib/flatPaint";

type Piece = { type: string; length: number; x: number; y: number; rotation: number; pts?: number[] };

/** Bot dots in a track's preview (an svg in metres): a single one, or a curve of them. */
export default function FlatPieceShape({ piece, trackLength, trackWidth }: { piece: Piece; trackLength: number; trackWidth: number }) {
  if (!isDot(piece.type) && !isDots(piece.type)) return null;
  const at = isDot(piece.type) ? [{ x: (piece.x / 100) * trackLength, y: (piece.y / 100) * trackWidth }] : flexDots(piece, trackLength, trackWidth);
  const radius = (isDot(piece.type) ? dotSize(piece.length) : CURVE_DOT) / 2;
  return (
    <g fill={dotPaint(piece.type).fill}>
      {at.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={radius} />)}
    </g>
  );
}
