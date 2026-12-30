// How the flat pieces (lib/floorPiece) look on the designer's plan: the game's
// design_canvas.gd has the same colours.
import { dotColour } from "@/lib/floorPiece";

export const DOT_PAINT = { orange: { fill: "#ff5a1a", edge: "#b53a0a" }, green: { fill: "#12b850", edge: "#0b7a35" } } as const;
export const dotPaint = (type: string) => DOT_PAINT[dotColour(type)];
