"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  deleteField,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { formatLength } from "@/lib/formatLength";
import { ensureUserProfile, type UserRole } from "@/lib/userProfile";
import { HALL_KINDS, HALL_LABELS, HALL_ROSTRUM, marginsFor, normaliseHall, type HallKind } from "@/lib/hallKind";
import { noMargins, normaliseMargins, standardMargins, type HallMargins } from "@/lib/hallMargins";
import { matsSide } from "@/lib/crashMats";
import HallMarginsFields from "@/components/HallMarginsFields";
import { normaliseBoards, type HallBoards } from "@/lib/hallBoards";
import { normaliseRostrumHeight, ROSTRUM_STANDARD, rostrumHeights } from "@/lib/rostrumStand";
import { normalisePitTables, type PitTable } from "@/lib/pitTables";
import { normaliseViewPoints, POINT_COLOURS, pointLabels, type ViewPoint } from "@/lib/viewPoints";
import {
  cleanGrid,
  cleanStartLine,
  GRID_MARK,
  gridOrder,
  MAX_GRID,
  raceStart,
  startLineDirection,
  type DriveGridPosition,
  type DriveStartLine,
} from "@/components/drive/trackGeometry";
import { flipGrid, gridRotation, gridRow, moveGrid, rotateGrid } from "@/lib/gridPositions";
import { copiedSet, copyOf, isShared, offeredSets, setLabel } from "@/lib/trackSets";
import jsPDF from "jspdf";
import { ARC_MIN_LENGTH, arcApex, arcInward, bendThrough, cleanBend, pieceEnds, pieceLength, piecePath, SMOOTH_SNAP, smoothBend } from "@/lib/arcPiece";
import { zoomKey, zoomWheel } from "@/components/drive/viewZoom";
import { flexDots, flexPoints, isFlexType, isTape, MOST_POINTS, middlesOf, savedFlex, type FlexType } from "@/lib/flexPiece";
import { CURVE_DOT, DOT_GAP, dotColour, dotLabel, dotsAlong, dotSize, isDot, isDots, isFlat, isLow, LOW_WIDE, type FlatType } from "@/lib/floorPiece";
import { dotPaint } from "@/lib/flatPaint";
import BotDot from "@/components/BotDot";
import dynamic from "next/dynamic";

// The 3D driving simulator (three.js + WebXR) is only loaded when opened.
const TrackDriveSim = dynamic(() => import("@/components/drive/TrackDriveSim"), {
  ssr: false,
});

type Piece = {
  id: string;
  type: "straight" | "oval" | "arc" | "flex" | "tape" | "orange-tape" | FlatType | "yellow-marker" | "red-marker";
  length: number;
  quantity?: number;
};
type InventoryConnector = {
  id: string;
  type: "forty-five" | "ninety-degree-join" | "t-piece" | "straight-join";
  length: number;
  quantity?: number;
};
type TrackSet = { id: string; name: string; ownerId: string; ownerName?: string; ownerUsername?: string; officialClubTrackSet?: boolean; description?: string; copiedFrom?: string; pieces: Array<Piece | InventoryConnector> };
type TrackVisibility = "private" | "public";
type AngleSnapMode = "45" | "22.5" | "infinite";
type Club = { id: string; name: string };
type RostrumPosition = "top" | "bottom" | "left" | "right";

type CanvasPoint = {
  x: number;
  y: number;
};

type PlacedPiece = Piece & {
  instanceId: string;
  x: number;
  y: number;
  rotation: number;
  /** A curve's bend (see lib/arcPiece). */
  bend?: number;
  /** A flexible barrier's or strip of tape's points (see lib/flexPiece). */
  pts?: number[];
  locked?: boolean;
};

type DragPreview = Piece & {
  x: number;
  y: number;
  rotation: number;
};

type Measurement = {
  start: CanvasPoint;
  end: CanvasPoint;
  distance: number;
};

const NO_FLEX: FlexDraft = { points: [], at: null, snap: null };
/** How near a flexible barrier's point snaps to another barrier's end (m). */
const FLEX_SNAP = 0.12;
/** Zooming the track: each step, and the closest (the game's design_canvas.gd is the same). */
const ZOOM_STEP = 1.15;
const MOST_ZOOM = 8;

/** The flexible barrier or tape being drawn: its points so far, and where the next would go (metres). */
type FlexDraft = { points: CanvasPoint[]; at: CanvasPoint | null; snap: CanvasPoint | null };

/** The curve being drawn, as far as it's got (metres). */
type ArcDraft = { at: CanvasPoint; snap: CanvasPoint | null; a?: CanvasPoint; b?: CanvasPoint; bend: number; smooth: boolean };

type HistoryState = {
  placedPieces: PlacedPiece[];
  measurements: Measurement[];
  startLine: DriveStartLine | null;
  gridPositions: DriveGridPosition[];
};

/** A rectangle of a grid position (metres from the middle of its car, x the way it faces) as points on the track. */
function gridCorners(g: DriveGridPosition, x0: number, x1: number, y0: number, y1: number): Array<{ x: number; y: number }> {
  const c = Math.cos((g.rotation * Math.PI) / 180);
  const s = Math.sin((g.rotation * Math.PI) / 180);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x: g.x + c * x - s * y, y: g.y + s * x + c * y }));
}

/** The start / timing line from a to b (metres), the way round that agrees with the race direction arrow if there is one. */
function orientStartLine(a: CanvasPoint, b: CanvasPoint, arrow: { rotation: number } | null): DriveStartLine {
  const line = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  if (!arrow) return line;
  const dir = startLineDirection(line);
  const heading = (arrow.rotation * Math.PI) / 180;
  return dir.x * Math.cos(heading) + dir.y * Math.sin(heading) < 0 ? { a: line.b, b: line.a } : line;
}

/** Where a heat's eight cars line up behind a start line (rows of three, 10 cm apart), as the sim places them on a straight. */
function startLineCarBoxes(line: DriveStartLine): Array<Array<{ x: number; y: number }>> {
  const dir = startLineDirection(line);
  const u = { x: dir.y, y: -dir.x };
  const mid = { x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 };
  const carLength = 0.41;
  const carWidth = 0.19;
  const boxes: Array<Array<{ x: number; y: number }>> = [];
  for (let row = 0; row < 3; row += 1) {
    const back = 0.1 + carLength / 2 + row * (carLength + 0.1);
    for (const across of row < 2 ? [-1, 0, 1] : [-1, 0]) {
      const c = { x: mid.x - dir.x * back + u.x * across * 0.26, y: mid.y - dir.y * back + u.y * across * 0.26 };
      boxes.push(
        [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([l, w]) => ({
          x: c.x + (dir.x * l * carLength) / 2 + (u.x * w * carWidth) / 2,
          y: c.y + (dir.y * l * carLength) / 2 + (u.y * w * carWidth) / 2,
        }))
      );
    }
  }
  return boxes;
}

type DirectionArrow = {
  x: number;
  y: number;
  rotation: number;
};

type DisconnectedEndpoint = {
  instanceId: string;
  endpoint: CanvasPoint;
};

type BoundaryViolation = {
  instanceId: string;
  amount: number;
};

type PickingListRow = {
  key: string;
  label: string;
  quantity: number;
  section: "Track Pieces" | "Markers" | "Connectors";
};

type TrackComment = {
  id: string;
  authorId: string;
  authorUsername: string;
  text: string;
  createdAt?: { toDate?: () => Date };
};

function formatCommentDate(timestamp?: { toDate?: () => Date }) {
  if (!timestamp?.toDate) return "Just now";
  return timestamp.toDate().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const normaliseRotation = (rotation: number) => ((rotation % 360) + 360) % 360;

function isHorizontal(rotation: number) {
  const normalised = normaliseRotation(rotation);
  return normalised === 0 || normalised === 180;
}

const MARKER_DIAMETER_METRES = 0.3;
const MARKER_RADIUS_METRES = MARKER_DIAMETER_METRES / 2;

/** The round ones: corner markers and single bot dots. */
const isRound = (type: string) => type === "yellow-marker" || type === "red-marker" || isDot(type);
const roundRadius = (piece: { type: string; length: number }) => (isDot(piece.type) ? dotSize(piece.length) / 2 : MARKER_RADIUS_METRES);
/** Nothing's joined to the ends of these: tape and bot dots. */
const hasNoEnds = (type: string) => isTape(type) || isDot(type) || isDots(type);

function sortAvailablePieces(a: Piece, b: Piece) {
  const typeOrder: Record<Piece["type"], number> = {
    straight: 0,
    oval: 1,
    arc: 1.5,
    flex: 1.6,
    tape: 1.7,
    "orange-tape": 1.8,
    "orange-dots": 1.81,
    "green-dots": 1.82,
    "low-straight": 1.85,
    "orange-dot": 1.9,
    "green-dot": 1.95,
    "yellow-marker": 2,
    "red-marker": 3,
  };

  const typeDifference = typeOrder[a.type] - typeOrder[b.type];
  if (typeDifference !== 0) return typeDifference;

  return Number(b.length || 0) - Number(a.length || 0);
}

function labelPosition(piece: { x: number; rotation?: number }) {
  if (piece.rotation === undefined || isHorizontal(piece.rotation)) return "above";
  return piece.x < 50 ? "left" : "right";
}


function getTrackPrintColour(length: number): string {
  const colours: Record<string, string> = {
    "1": "#3498DB",
    "1.5": "#9B59B6",
    "2": "#2ECC71",
    "2.5": "#F1C40F",
    "3": "#E67E22",
    "3.5": "#E74C3C",
    "4": "#1ABC9C",
    "5": "#34495E",
    "6": "#7F8C8D",
    "7": "#8E44AD",
    "8": "#27AE60",
  };

  return colours[String(length)] ?? "#646464";
}

function getPrintPieceColour(
  piece: Pick<Piece, "type" | "length">
): string {
  if (piece.type === "yellow-marker") return "#facc15";
  if (piece.type === "red-marker") return "#dc2626";
  if (piece.type === "arc") return "#646464";
  if (piece.type === "flex") return "#dc2626";
  if (piece.type === "tape") return "#d8a900";
  if (piece.type === "orange-tape") return "#ea580c";
  if (isDot(piece.type) || isDots(piece.type)) return dotColour(piece.type) === "green" ? "#16a34a" : "#f4511e";

  return getTrackPrintColour(piece.length);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const value =
    clean.length === 3
      ? clean
          .split("")
          .map((character) => character + character)
          .join("")
      : clean;

  const numberValue = Number.parseInt(value, 16);

  return [
    (numberValue >> 16) & 255,
    (numberValue >> 8) & 255,
    numberValue & 255,
  ];
}

const dotsNote = (count: number) => `${count} dot${count === 1 ? "" : "s"}`;

/** Where a flexible barrier's or tape's length is written: beside its middle. */
function flexLabelAt(line: CanvasPoint[], gap: number): CanvasPoint {
  const i = Math.floor((line.length - 1) / 2);
  const a = line[i];
  const b = line[i + 1] ?? a;
  const far = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const out = { x: (b.y - a.y) / far, y: -(b.x - a.x) / far };
  const way = out.y < 0 || (out.y === 0 && out.x > 0) ? gap : -gap;
  return { x: (a.x + b.x) / 2 + out.x * way, y: (a.y + b.y) / 2 + out.y * way };
}

function exportTrackLayoutPdf(
  trackName: string,
  trackLength: number,
  trackWidth: number,
  rostrum: RostrumPosition,
  pieces: PlacedPiece[],
  pickingList: PickingListRow[],
  directionArrow: DirectionArrow | null,
  measurements: Measurement[],
  startLine: DriveStartLine | null = null,
  gridPositions: DriveGridPosition[] = [],
  viewPoints: ViewPoint[] = []
) {
  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  const margin = 10;
  const pickingWidth = 45;
  const gap = 5;

  const layoutX = margin + pickingWidth + gap;
  const layoutY = 18;
  const availableWidth = pageWidth - layoutX - margin;
  const availableHeight = pageHeight - layoutY - margin;

  // The printed track boundary must preserve the exact editor aspect ratio.
  // Do not stretch the 19m × 12m track to fill the available PDF area.
  const trackBoxWidth = Math.min(
    availableWidth,
    availableHeight * (trackLength / trackWidth)
  );
  const trackBoxHeight = trackBoxWidth * (trackWidth / trackLength);

  const layoutWidth = trackBoxWidth;
  const layoutHeight = trackBoxHeight;

  const printableTrackName = trackName.trim() || "Untitled Track";

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(20);
  pdf.text(printableTrackName, pageWidth / 2, 11, {
    align: "center",
  });

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(
    `${formatLength(trackLength)} × ${formatLength(trackWidth)} track`,
    pageWidth - margin,
    11,
    { align: "right" }
  );

  // Picking list: deliberately kept on the left of Page 1.
  pdf.setDrawColor(185, 185, 185);
  pdf.setLineWidth(0.3);
  // (down the page past the track when it's long, and closer together if that's not enough)
  const sections = new Set(pickingList.map((row) => row.section)).size;
  const needed = 24 + pickingList.length * 5.5 + sections * 8;
  const listHeight = Math.min(availableHeight, Math.max(layoutHeight, needed));
  const close = Math.min(1, (listHeight - 24) / Math.max(needed - 24, 1));
  pdf.rect(margin, layoutY, pickingWidth, listHeight);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("Picking list", margin + 4, layoutY + 7);

  pdf.setFontSize(9.5);
  pdf.text("Item", margin + 4, layoutY + 14);
  pdf.text("Qty", margin + pickingWidth - 4, layoutY + 14, {
    align: "right",
  });

  pdf.setLineWidth(0.2);
  pdf.line(
    margin + 4,
    layoutY + 16,
    margin + pickingWidth - 4,
    layoutY + 16
  );

  const pickingSections: Array<PickingListRow["section"]> = [
    "Track Pieces",
    "Markers",
    "Connectors",
  ];

  let rowY = layoutY + 22;

  for (const section of pickingSections) {
    const sectionRows = pickingList.filter(
      (row) => row.section === section
    );

    if (sectionRows.length === 0) continue;

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5 * close);
    pdf.text(section, margin + 4, rowY);
    rowY += 5.5 * close;

    pdf.setFont("helvetica", "normal");

    for (const row of sectionRows) {
  
      pdf.setFontSize(9.5 * close);
      // (a long name is written smaller, clear of its quantity)
      pdf.setFontSize(9.5 * close * Math.min(1, (pickingWidth - 16) / Math.max(pdf.getTextWidth(row.label), 1)));
      pdf.text(row.label, margin + 4, rowY);
      pdf.setFontSize(9.5 * close);
      pdf.setFont("helvetica", "bold");
      pdf.text(String(row.quantity), margin + pickingWidth - 4, rowY, {
        align: "right",
      });
      pdf.setFont("helvetica", "normal");
      rowY += 5.5 * close;
    }

    rowY += 2.5 * close;
  }

  // Track layout area.
  pdf.setDrawColor(75, 75, 75);
  pdf.setLineWidth(0.4);
  pdf.rect(layoutX, layoutY, layoutWidth, layoutHeight);

  // One uniform scale is used for both axes, exactly as in the editor.
  const scale = layoutWidth / trackLength;

  const drawnWidth = trackLength * scale;
  const drawnHeight = trackWidth * scale;
  const originX = layoutX;
  const originY = layoutY;

  const toPdfX = (metres: number) => originX + metres * scale;
  const toPdfY = (metres: number) => originY + metres * scale;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7);

  // Keep the visible edge of ROSTRUM 0.1 px from the actual
  // track boundary. jsPDF's rotated text uses the text width as part
  // of the transformed anchor position, so account for that explicitly.
  const rostrumGap = 0.1322917;
  const rostrumTextWidth = pdf.getTextWidth("ROSTRUM");
  const rostrumTextHeight = pdf.getTextDimensions("ROSTRUM").h;

  if (rostrum === "top") {
    pdf.text(
      "ROSTRUM",
      originX + drawnWidth / 2,
      originY - rostrumGap,
      { align: "center" }
    );
  } else if (rostrum === "bottom") {
    pdf.text(
      "ROSTRUM",
      originX + drawnWidth / 2,
      originY + drawnHeight + rostrumGap + rostrumTextHeight,
      { align: "center" }
    );
  } else if (rostrum === "left") {
    pdf.text(
      "ROSTRUM",
      originX + rostrumTextWidth + rostrumGap,
      originY + drawnHeight / 2,
      { angle: 90, align: "right" }
    );
  } else {
    pdf.text(
      "ROSTRUM",
      originX + drawnWidth - rostrumTextWidth - rostrumGap,
      originY + drawnHeight / 2,
      { angle: 90, align: "left" }
    );
  }

  const getPdfPieceLabel = (piece: PlacedPiece) => {
    if (piece.type === "yellow-marker") return "Yellow Marker";
    if (piece.type === "red-marker") return "Red Marker";
    if (piece.type === "oval") return `${formatLength(piece.length)} (W)`;
    return formatLength(piece.length);
  };

  const drawPdfLabel = (label: string, x: number, y: number) => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);

    const paddingX = 1.8;
    const paddingY = 1.5;
    const textWidth = pdf.getTextWidth(label);
    const boxWidth = textWidth + paddingX * 2;
    const boxHeight = 6.2;

    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(255, 255, 255);
    pdf.roundedRect(
      x - boxWidth / 2,
      y - boxHeight / 2,
      boxWidth,
      boxHeight,
      0.8,
      0.8,
      "F"
    );

    pdf.setTextColor(20, 20, 20);
    pdf.text(label, x, y + paddingY - 0.2, {
      align: "center",
    });
    pdf.setTextColor(0, 0, 0);
  };

  // Draw the physical track pieces.
  for (const piece of pieces) {
    const centreX = (piece.x / 100) * trackLength;
    const centreY = (piece.y / 100) * trackWidth;

    if (isRound(piece.type)) {
      const radius = roundRadius(piece) * scale;
      const [red, green, blue] = hexToRgb(getPrintPieceColour(piece));

      pdf.setFillColor(red, green, blue);
      pdf.setDrawColor(40, 40, 40);
      pdf.setLineWidth(0.3);
      pdf.circle(toPdfX(centreX), toPdfY(centreY), radius, "FD");

      continue;
    }

    const rotation = (piece.rotation * Math.PI) / 180;
    const directionX = Math.cos(rotation);
    const directionY = Math.sin(rotation);

    const halfLength = piece.length / 2;
    const startX = centreX - halfLength * directionX;
    const startY = centreY - halfLength * directionY;
    const endX = centreX + halfLength * directionX;
    const endY = centreY + halfLength * directionY;

    const [red, green, blue] = hexToRgb(getPrintPieceColour(piece));

    pdf.setDrawColor(red, green, blue);
    pdf.setLineWidth(Math.max(2.5, 0.20 * scale));
    if (piece.type === "arc") {
      const path = piecePath(piece, trackLength, trackWidth);
      pdf.setLineCap("round"); // (no gaps on the outside of the bend)
      for (let i = 1; i < path.length; i += 1) {
        pdf.line(toPdfX(path[i - 1].x), toPdfY(path[i - 1].y), toPdfX(path[i].x), toPdfY(path[i].y));
      }
      pdf.setLineCap("butt");
      const { at, out } = arcApex(piece, trackLength, trackWidth);
      drawPdfLabel(formatLength(pieceLength(piece)), toPdfX(at.x + out.x * 0.7), toPdfY(at.y + out.y * 0.7));
      continue;
    }
    if (isDots(piece.type)) {
      const dots = flexDots(piece, trackLength, trackWidth);
      pdf.setFillColor(red, green, blue);
      pdf.setDrawColor(40, 40, 40);
      pdf.setLineWidth(0.15);
      for (const dot of dots) pdf.circle(toPdfX(dot.x), toPdfY(dot.y), (CURVE_DOT / 2) * scale, "FD");
      const at = flexLabelAt(piecePath(piece, trackLength, trackWidth), 0.25 + 7 / scale); // (clear of the dots)
      drawPdfLabel(dotsNote(dots.length), toPdfX(at.x), toPdfY(at.y));
      continue;
    }
    if (isFlexType(piece.type)) {
      const path = piecePath(piece, trackLength, trackWidth);
      if (isTape(piece.type)) pdf.setLineWidth(Math.max(0.6, 0.05 * scale));
      pdf.setLineCap("round");
      for (let i = 1; i < path.length; i += 1) {
        pdf.line(toPdfX(path[i - 1].x), toPdfY(path[i - 1].y), toPdfX(path[i].x), toPdfY(path[i].y));
      }
      pdf.setLineCap("butt");
      if (piece.type === "flex") {
        // (tape's are too short to have room for one: it's in the list)
        const at = flexLabelAt(path, 0.5);
        drawPdfLabel(formatLength(piece.length), toPdfX(at.x), toPdfY(at.y));
      }
      continue;
    }
    if (isLow(piece.type)) {
      // (white, with a dark edge)
      const wide = Math.max(1.4, LOW_WIDE * scale);
      pdf.setDrawColor(40, 40, 40);
      pdf.setLineWidth(wide);
      pdf.line(toPdfX(startX), toPdfY(startY), toPdfX(endX), toPdfY(endY));
      pdf.setDrawColor(255, 255, 255);
      pdf.setLineWidth(wide - 0.6);
      const [inX, inY] = [directionX * 0.3, directionY * 0.3];
      pdf.line(toPdfX(startX) + inX, toPdfY(startY) + inY, toPdfX(endX) - inX, toPdfY(endY) - inY);
    } else {
      pdf.line(
        toPdfX(startX),
        toPdfY(startY),
        toPdfX(endX),
        toPdfY(endY)
      );
    }

    const midpointX = (startX + endX) / 2;
    const midpointY = (startY + endY) / 2;
    const normalisedRotation =
      ((piece.rotation % 360) + 360) % 360;
    const horizontal =
      normalisedRotation === 0 || normalisedRotation === 180;

    // The track's vertical centreline divides the map into left and right.
    // Horizontal pieces are always labelled above.
    const trackCentreX = trackLength / 2;
    // Leave a clear visible gap so the larger labels never touch the track.
    const labelGap = 0.70;

    let labelX = midpointX;
    let labelY = midpointY;

    if (horizontal) {
      labelY -= labelGap;
    } else if (midpointX < trackCentreX) {
      labelX -= labelGap;
    } else {
      labelX += labelGap;
    }

    drawPdfLabel(
      getPdfPieceLabel(piece),
      toPdfX(labelX),
      toPdfY(labelY)
    );

    // Ovals are represented by the straight centreline plus a
    // rounded/hairpin end at the "end" endpoint.
    if (piece.type === "oval") {
      const radius = 0.10 * scale;
      const endPdfX = toPdfX(endX);
      const endPdfY = toPdfY(endY);
      const startAngle = (piece.rotation + 90) % 360;
      const endAngle = (piece.rotation + 270) % 360;

      pdf.setLineWidth(Math.max(1.6, 0.12 * scale));
      const points: Array<[number, number]> = [];
      const startRadians = (startAngle * Math.PI) / 180;
      const endRadians = (endAngle * Math.PI) / 180;

      for (let step = 0; step <= 24; step += 1) {
        const angle =
          startRadians + ((endRadians - startRadians) * step) / 24;
        points.push([
          endPdfX + radius * Math.cos(angle),
          endPdfY + radius * Math.sin(angle),
        ]);
      }

      for (let step = 1; step < points.length; step += 1) {
        pdf.line(
          points[step - 1][0],
          points[step - 1][1],
          points[step][0],
          points[step][1]
        );
      }
    }
  }

  // Draw saved measurements on the exported plan. Measurement text uses
  // the same 9.5pt font size as the track-piece labels above.
  // Dimension arrows point outward, with the dimension text centred on the
  // dimension line, matching a conventional engineering drawing.
  const drawPdfMeasurement = (measurement: Measurement) => {
    const startX = toPdfX(measurement.start.x);
    const startY = toPdfY(measurement.start.y);
    const endX = toPdfX(measurement.end.x);
    const endY = toPdfY(measurement.end.y);

    const dx = endX - startX;
    const dy = endY - startY;
    const lineLength = Math.hypot(dx, dy);
    if (lineLength === 0) return;

    const ux = dx / lineLength;
    const uy = dy / lineLength;
    const nx = -uy;
    const ny = ux;

    pdf.setDrawColor(20, 20, 20);
    pdf.setFillColor(20, 20, 20);
    pdf.setLineWidth(0.45);
    pdf.line(startX, startY, endX, endY);

    const arrowLength = Math.min(3.0, Math.max(1.8, lineLength * 0.12));
    const arrowWidth = Math.min(1.8, arrowLength * 0.65);

    const drawArrowhead = (tipX: number, tipY: number, direction: 1 | -1) => {
      const baseX = tipX - direction * arrowLength * ux;
      const baseY = tipY - direction * arrowLength * uy;

      pdf.triangle(
        tipX,
        tipY,
        baseX + arrowWidth * nx,
        baseY + arrowWidth * ny,
        baseX - arrowWidth * nx,
        baseY - arrowWidth * ny,
        "F"
      );
    };

    // Point away from the measured distance: left/start arrow points left
    // and right/end arrow points right (or equivalently outward along any
    // measurement orientation).
    drawArrowhead(startX, startY, -1);
    drawArrowhead(endX, endY, 1);

    const midpointX = (startX + endX) / 2;
    const midpointY = (startY + endY) / 2;
    const label = `${measurement.distance.toFixed(2)} m`;

    // Cover the dimension line immediately behind the centred text, as in
    // a conventional dimension annotation.
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    const textWidth = pdf.getTextWidth(label);
    const textHeight = 6.2;
    const paddingX = 1.8;
    const paddingY = 1.5;
    const boxWidth = textWidth + paddingX * 2;
    const boxHeight = textHeight;
    const labelX = midpointX;
    const labelY = midpointY;

    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(255, 255, 255);
    pdf.rect(
      labelX - boxWidth / 2,
      labelY - boxHeight / 2,
      boxWidth,
      boxHeight,
      "F"
    );

    pdf.setTextColor(20, 20, 20);
    pdf.text(label, labelX, labelY + paddingY - 0.2, {
      align: "center",
    });
    pdf.setTextColor(0, 0, 0);
  };

  for (const measurement of measurements) {
    drawPdfMeasurement(measurement);
  }

  // Marshal (M) and spectator (S) points; those off the track at its edge.
  const pointNames = pointLabels(viewPoints);
  viewPoints.forEach((p, i) => {
    const x = Math.min(Math.max(toPdfX(p.x), toPdfX(0) - 3.2), toPdfX(trackLength) + 3.2);
    const y = Math.min(Math.max(toPdfY(p.y), toPdfY(0) - 3.2), toPdfY(trackWidth) + 3.2);
    pdf.setDrawColor(40, 40, 40);
    pdf.setLineWidth(0.3);
    pdf.setFillColor(POINT_COLOURS[p.kind]);
    pdf.circle(x, y, 2.6, "FD");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(20, 20, 20);
    pdf.text(pointNames[i][0] + pointNames[i].split(" ")[1], x, y + 0.9, { align: "center" });
  });

  // The finals grid: each position's marking, and its place behind it.
  gridPositions.forEach((g, i) => {
    pdf.setFillColor(20, 20, 20);
    const bold = Math.max(1, 0.7 / (0.026 * scale)); // never thinner than 0.7 mm
    for (const [x0, x1, y0, y1] of GRID_MARK) {
      const front = y1 - y0 > 0.1;
      const q = gridCorners(g, x0, front ? x0 + (x1 - x0) * bold : x1, y0, y1).map((p) => ({ x: toPdfX(p.x), y: toPdfY(p.y) }));
      pdf.triangle(q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, "F");
      pdf.triangle(q[0].x, q[0].y, q[2].x, q[2].y, q[3].x, q[3].y, "F");
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(20, 20, 20);
    const width = pdf.getTextWidth(String(i + 1)) + 0.8;
    pdf.setFillColor(255, 255, 255);
    pdf.rect(toPdfX(g.x) - width / 2, toPdfY(g.y) - 1.3, width, 2.6, "F");
    pdf.text(String(i + 1), toPdfX(g.x), toPdfY(g.y) + 0.9, { align: "center" });
  });

  // The start / timing line: chequered, with the race direction across it.
  if (startLine) {
    const ax = toPdfX(startLine.a.x);
    const ay = toPdfY(startLine.a.y);
    const bx = toPdfX(startLine.b.x);
    const by = toPdfY(startLine.b.y);
    const length = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const dir = startLineDirection(startLine);
    const squares = Math.max(2, Math.round(length / 5));
    const step = length / squares;
    const half = 1.25;
    for (let i = 0; i < squares; i += 1) {
      for (let row = 0; row < 2; row += 1) {
        const x0 = ax + ux * step * i + dir.x * half * (row - 1);
        const y0 = ay + uy * step * i + dir.y * half * (row - 1);
        const corners = [
          [x0, y0],
          [x0 + ux * step, y0 + uy * step],
          [x0 + ux * step + dir.x * half, y0 + uy * step + dir.y * half],
          [x0 + dir.x * half, y0 + dir.y * half],
        ];
        if ((i + row) % 2 === 1) pdf.setFillColor(20, 20, 20);
        else pdf.setFillColor(255, 255, 255);
        pdf.triangle(corners[0][0], corners[0][1], corners[1][0], corners[1][1], corners[2][0], corners[2][1], "F");
        pdf.triangle(corners[0][0], corners[0][1], corners[2][0], corners[2][1], corners[3][0], corners[3][1], "F");
      }
    }
    pdf.setDrawColor(20, 20, 20);
    pdf.setLineWidth(0.2);
    pdf.lines(
      [
        [ux * length, uy * length],
        [dir.x * half * 2, dir.y * half * 2],
        [-ux * length, -uy * length],
        [-dir.x * half * 2, -dir.y * half * 2],
      ],
      ax - dir.x * half,
      ay - dir.y * half,
      [1, 1],
      "S",
      true
    );
    const cx = (ax + bx) / 2 + dir.x * 2.5;
    const cy = (ay + by) / 2 + dir.y * 2.5;
    pdf.setFillColor(229, 75, 56);
    pdf.triangle(cx + dir.x * 7, cy + dir.y * 7, cx + ux * 3.5, cy + uy * 3.5, cx - ux * 3.5, cy - uy * 3.5, "F");
  }

  // Race-direction arrow: an annotation, not a track piece.
  // It is deliberately drawn after the physical track so it remains visible
  // in both the editor and the exported race plan.
  if (directionArrow) {
    const arrowX = toPdfX((directionArrow.x / 100) * trackLength);
    const arrowY = toPdfY((directionArrow.y / 100) * trackWidth);
    const arrowLength = Math.min(trackLength * 0.22, 3.0) * scale;
    const shaftWidth = 1.2;
    const headLength = Math.min(7, arrowLength * 0.24);
    const headWidth = Math.min(4.8, arrowLength * 0.17);
    const angle = (directionArrow.rotation * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const nx = -dy;
    const ny = dx;
    const tailX = arrowX - (arrowLength / 2) * dx;
    const tailY = arrowY - (arrowLength / 2) * dy;
    const tipX = arrowX + (arrowLength / 2) * dx;
    const tipY = arrowY + (arrowLength / 2) * dy;
    const shaftEndX = tipX - headLength * dx;
    const shaftEndY = tipY - headLength * dy;

    pdf.setDrawColor(20, 20, 20);
    pdf.setFillColor(20, 20, 20);
    pdf.setLineCap("round");
    pdf.setLineWidth(shaftWidth);
    pdf.line(tailX, tailY, shaftEndX, shaftEndY);
    pdf.triangle(
      tipX,
      tipY,
      shaftEndX + headWidth * nx,
      shaftEndY + headWidth * ny,
      shaftEndX - headWidth * nx,
      shaftEndY - headWidth * ny,
      "F"
    );
    pdf.setLineCap("butt");
  }

  pdf.save("track-layout.pdf");
}


export default function TrackDesigner() {
  
  const [user, setUser] = useState<User | null>(null);
  const [ownSets, setOwnSets] = useState<TrackSet[]>([]);
  const [sharedSets, setSharedSets] = useState<TrackSet[]>([]); // public ones, anybody's
  const [selectedSetId, setSelectedSetId] = useState("");
  const [savedTrackSetId, setSavedTrackSetId] = useState("");
  const [trackSetFallbackNotice, setTrackSetFallbackNotice] = useState("");
  const [trackLength, setTrackLength] = useState(12);
  const [trackWidth, setTrackWidth] = useState(8);
  const [rostrum, setRostrum] = useState<RostrumPosition>("bottom");
  const [rostrumHeight, setRostrumHeight] = useState(ROSTRUM_STANDARD);
  const [hall, setHall] = useState<HallKind>("");
  /** The drivers stand across it from where the club has them: kept as it was saved, until the hall's changed. */
  const [hallTurned, setHallTurned] = useState(false);
  /** Its gaps and rostrum height before it was put in the Forest of Dean hall. */
  const [clubGaps, setClubGaps] = useState<{ margins: HallMargins | null; height: number } | null>(null);
  // null: a saved track that has never had any margins set.
  const [hallMargins, setHallMargins] = useState<HallMargins | null>(noMargins);
  const [hallBoards, setHallBoards] = useState<HallBoards | null>(null);
  const [pitTables, setPitTables] = useState<PitTable[]>([]);
  const [viewPoints, setViewPoints] = useState<ViewPoint[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [pickingListOpen, setPickingListOpen] = useState(false);
  const [comments, setComments] = useState<TrackComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commentSaving, setCommentSaving] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const [commentActionId, setCommentActionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

const [placedPieces, setPlacedPieces] = useState<PlacedPiece[]>([]);
const [draggingPiece, setDraggingPiece] = useState<Piece | null>(null);
const [movingId, setMovingId] = useState<string | null>(null);
const movingIdsRef = useRef<Set<string>>(new Set());
const movingStartStateRef = useRef<PlacedPiece[] | null>(null);
const movingDidChangeRef = useRef(false);
const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
const [snapIndicator, setSnapIndicator] = useState<{ x: number; y: number } | null>(null);
const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
const [selectedPieceIds, setSelectedPieceIds] = useState<Set<string>>(
  new Set()
);
const selectedPieceIdsRef = useRef<Set<string>>(new Set());
const [collidingPieceIds, setCollidingPieceIds] = useState<string[]>([]);
const [measureMode, setMeasureMode] = useState(false);
const [measurementStart, setMeasurementStart] = useState<CanvasPoint | null>(null);
const [measurements, setMeasurements] = useState<Measurement[]>([]);
const [selectedMeasurementIndex, setSelectedMeasurementIndex] = useState<number | null>(null);
const [directionArrow, setDirectionArrow] = useState<DirectionArrow | null>(null);
// The start / timing line, and drawing it (two clicks, like a measurement).
const [startLine, setStartLine] = useState<DriveStartLine | null>(null);
const [startLineMode, setStartLineMode] = useState(false);
// Drawing a curve: click its two ends, then bend the line and click again.
const [arcMode, setArcMode] = useState(false);
const [arcDraft, setArcDraft] = useState<ArcDraft | null>(null);
// Drawing a flexible barrier or masking tape: click each of its points, then
// the last one again to finish.
const [flexMode, setFlexMode] = useState<FlexType | "">("");
const [flexDraft, setFlexDraft] = useState<FlexDraft>(NO_FLEX);
// A selected one's point being dragged, and the one picked last (Delete takes it out).
const flexDragRef = useRef<{ id: string; index: number; moved: boolean; x: number; y: number } | null>(null);
const [flexPoint, setFlexPoint] = useState<{ id: string; index: number } | null>(null);
const [flexSnap, setFlexSnap] = useState<CanvasPoint | null>(null);
// Where a flexible barrier was picked up, from its middle (% of the track).
const movingOffsetRef = useRef({ x: 0, y: 0 });
// A selected curve's handle being dragged: its ends, or its apex.
const arcDragRef = useRef<{ id: string; handle: "a" | "b" | "apex"; shape: number; moved: boolean } | null>(null);
const [arcDragging, setArcDragging] = useState<{ id: string; smooth: boolean; snap: CanvasPoint | null } | null>(null);
// The finals grid, pole first, and placing it: a click puts gridCount
// positions down, gridSpacing metres apart.
const [gridPositions, setGridPositions] = useState<DriveGridPosition[]>([]);
const [selectedGrid, setSelectedGrid] = useState<number[]>([]);
const [gridMode, setGridMode] = useState(false);
const [gridCount, setGridCount] = useState("1");
const [gridSpacing, setGridSpacing] = useState("1.1");
const [gridPointer, setGridPointer] = useState<CanvasPoint | null>(null);
const gridDragRef = useRef<{ at: CanvasPoint; hit: number; ids: number[]; start: DriveGridPosition[]; moved: boolean } | null>(null);
const directionArrowDragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
const [measurementCurrent, setMeasurementCurrent] = useState<CanvasPoint | null>(null);
const [measurementSnapPoint, setMeasurementSnapPoint] =
  useState<CanvasPoint | null>(null);
const [undoStack, setUndoStack] = useState<HistoryState[]>([]);
const [redoStack, setRedoStack] = useState<HistoryState[]>([]);
const [validationSelectionIndex, setValidationSelectionIndex] = useState(0);
const [angleSnapMode, setAngleSnapMode] = useState<AngleSnapMode>("45");
const [validationEnabled, setValidationEnabled] = useState(true);
const [driveOpen, setDriveOpen] = useState(false);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackLoadError, setTrackLoadError] = useState("");
  const [trackVisibility, setTrackVisibility] = useState<TrackVisibility>("private");
  const [userRole, setUserRole] = useState<UserRole>("user");
  const [userUsername, setUserUsername] = useState("");
  const [userClubId, setUserClubId] = useState<string | null>(null);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [officialClubTrack, setOfficialClubTrack] = useState(false);
  const [officialClubId, setOfficialClubId] = useState<string | null>(null);
  const [officialClubName, setOfficialClubName] = useState("");
  const [officialUpdating, setOfficialUpdating] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [copying, setCopying] = useState(false);
  
  const [designName, setDesignName] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  // Zoomed in, the track's drawn bigger inside its box, which stays the size it was.
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const [boxHeight, setBoxHeight] = useState<number | null>(null);
  /** What to keep where on the screen: a place on the track (0 to 1), and the pointer. */
  const zoomHeldRef = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  const [, setZoomLaid] = useState(1);
  const marqueeSelectionRef = useRef<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    additive: boolean;
  } | null>(null);
  const [marqueeSelection, setMarqueeSelection] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  useEffect(() => {
    selectedPieceIdsRef.current = new Set(selectedPieceIds);
  }, [selectedPieceIds]);

  useEffect(() => {
    let unsubscribeSets: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (currentUser) {
        try {
          const profile = await ensureUserProfile(currentUser);
          setUserRole(profile.role);
          setUserUsername(profile.username?.trim() || currentUser.displayName?.trim() || "Racer");
          setUserClubId(profile.clubId ?? null);
          if (profile.role === "admin") {
            const clubSnapshot = await getDocs(collection(db, "clubs"));
            setClubs(clubSnapshot.docs.map((clubDoc) => ({ id: clubDoc.id, name: String(clubDoc.data().name ?? "") })).filter((club) => club.name).sort((a, b) => a.name.localeCompare(b.name)));
          } else if (profile.role === "clubRep" && profile.clubId) {
            const clubSnapshot = await getDoc(doc(db, "clubs", profile.clubId));
            setClubs(clubSnapshot.exists() ? [{ id: clubSnapshot.id, name: String(clubSnapshot.data().name ?? "") }] : []);
          } else {
            setClubs([]);
          }
        } catch (profileError) {
          console.error("Unable to load user profile:", profileError);
          setUserRole("user");
          setUserUsername("");
          setUserClubId(null);
          setClubs([]);
        }
      } else {
        setUserRole("user");
        setUserUsername("");
        setUserClubId(null);
        setClubs([]);
      }

      if (unsubscribeSets) unsubscribeSets();

      if (!currentUser) {
        setOwnSets([]);
        setSharedSets([]);
        setLoading(false);
        return;
      }

      // Other people's public sets, read once: without them there are still your own.
      let shared: TrackSet[] = [];
      try {
        const found = await getDocs(query(collection(db, "trackSets"), where("visibility", "==", "public")));
        shared = found.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<TrackSet, "id">) }));
      } catch (sharedError) {
        console.error("Unable to load public track sets:", sharedError);
      }
      if (auth.currentUser?.uid !== currentUser.uid) return; // signed out meanwhile
      setSharedSets(shared);

      const q = query(
        collection(db, "trackSets"),
        where("ownerId", "==", currentUser.uid)
      );

      unsubscribeSets = onSnapshot(
        q,
        (snapshot) => {
          setOwnSets(snapshot.docs.map((item) => ({
            id: item.id,
            ...(item.data() as Omit<TrackSet, "id">),
          })));
          setLoading(false);
        },
        (snapshotError) => {
          console.error(snapshotError);
          setError("Unable to load your track sets.");
          setLoading(false);
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeSets) unsubscribeSets();
    };
  }, []);

  const trackSets = useMemo(() => (user ? offeredSets(ownSets, sharedSets, user.uid) : []), [user, ownSets, sharedSets]);

  useEffect(() => {
    if (loading) return; // (your own come after the public ones)
    if (!user || trackSets.length === 0) {
      if (trackSets.length === 0) {
        setSelectedSetId("");
      }
      return;
    }

    // When loading a saved track, restore the exact Track Set that was
    // selected when the track was last saved. Manual Track Set changes
    // do not re-run this effect because selectedSetId is intentionally
    // not a dependency.
    if (savedTrackSetId) {
      if (trackSets.some((set) => set.id === savedTrackSetId)) {
        setSelectedSetId(savedTrackSetId);
        setTrackSetFallbackNotice("");
        return;
      }

      // The original Track Set is no longer available to this user.
      // Fall back to the first available set and make that explicit.
      setSelectedSetId(trackSets[0].id);
      setTrackSetFallbackNotice(
        "This design was saved with a different track set. Your first available track set has been selected."
      );
      return;
    }

    // New track: use the first available Track Set unless the user has
    // already selected one manually.
    if (!selectedSetId || !trackSets.some((set) => set.id === selectedSetId)) {
      setSelectedSetId(trackSets[0].id);
    }

    setTrackSetFallbackNotice("");
  }, [user, loading, trackSets, savedTrackSetId]);

useEffect(() => {
  if (!user) {
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const requestedTrackId = params.get("track");

  if (!requestedTrackId) {
    setTrackId(null);
    setTrackLoading(false);
    setTrackLoadError("");
    setReadOnly(false);
    setTrackVisibility("private");
    setOfficialClubTrack(false);
    setOfficialClubId(null);
    setOfficialClubName("");
    setSavedTrackSetId("");
    setTrackSetFallbackNotice("");
    return;
  }

  const currentUser = user;
  const currentTrackId = requestedTrackId;

  let cancelled = false;

  async function loadTrack() {
    setTrackLoading(true);
    setTrackLoadError("");

    try {
      const trackRef = doc(db, "trackDesigns", currentTrackId);
      const trackSnapshot = await getDoc(trackRef);

      if (cancelled) return;

      if (!trackSnapshot.exists()) {
        setTrackLoadError("This saved track could not be found.");
        return;
      }

      const data = trackSnapshot.data();

      const isOwner = data.ownerId === currentUser.uid;
      const visibility: TrackVisibility =
        data.visibility === "public" ? "public" : "private";

      if (!isOwner && visibility !== "public") {
        setTrackLoadError("You do not have permission to open this track.");
        return;
      }

      setReadOnly(!isOwner);
      setTrackVisibility(visibility);
      setOfficialClubTrack(data.officialClubTrack === true);
      setOfficialClubId(typeof data.officialClubId === "string" ? data.officialClubId : null);
      setOfficialClubName(String(data.officialClubName ?? ""));
      setTrackId(trackSnapshot.id);
      setDesignName(data.name ?? "");
      setTrackLength(Number(data.trackLength) || 12);
      setTrackWidth(Number(data.trackWidth) || 8);

      if (
        data.rostrum === "top" ||
        data.rostrum === "bottom" ||
        data.rostrum === "left" ||
        data.rostrum === "right"
      ) {
        setRostrum(data.rostrum);
      }
      setRostrumHeight(normaliseRostrumHeight(data.rostrumHeight));
      setHall(normaliseHall(data.hall));
      setHallTurned(data.hallTurned === true);
      setClubGaps(null);
      setHallMargins(normaliseMargins(data.hallMargins));
      setHallBoards(normaliseBoards(data.hallBoards));
      setPitTables(normalisePitTables(data.pitTables));
      setViewPoints(normaliseViewPoints(data.viewPoints));

      setSavedTrackSetId(data.trackSetId ?? "");

      if (data.directionArrow && Number.isFinite(Number(data.directionArrow.x)) && Number.isFinite(Number(data.directionArrow.y))) {
        setDirectionArrow({
          x: Number(data.directionArrow.x),
          y: Number(data.directionArrow.y),
          rotation: Number(data.directionArrow.rotation) || 0,
        });
      } else {
        setDirectionArrow(null);
      }
      setStartLine(cleanStartLine(data.startLine));
      setStartLineMode(false);
      setArcMode(false);
      setArcDraft(null);
      setFlexMode("");
      setFlexDraft(NO_FLEX);
      setGridPositions(cleanGrid(data.gridPositions));
      setSelectedGrid([]);
      setGridMode(false);

      setPlacedPieces(
        Array.isArray(data.placedPieces)
          ? data.placedPieces
          : []
      );

      const savedMeasurements = Array.isArray(data.measurements)
        ? data.measurements
            .map((measurement: unknown) => {
              const item = measurement as Partial<Measurement> | null;
              if (!item || !item.start || !item.end) return null;
              const start = { x: Number(item.start.x), y: Number(item.start.y) };
              const end = { x: Number(item.end.x), y: Number(item.end.y) };
              const distance = Number(item.distance);
              if (![start.x, start.y, end.x, end.y, distance].every(Number.isFinite)) return null;
              return { start, end, distance };
            })
            .filter((measurement): measurement is Measurement => measurement !== null)
        : [];
      setMeasurements(savedMeasurements);
      setSelectedMeasurementIndex(null);

      setSelectedPieceId(null);
      setSettingsOpen(false);
    } catch (loadError) {
      console.error("Unable to load saved track:", loadError);

      if (!cancelled) {
        setTrackLoadError(
          "Unable to load this saved track. Please try again."
        );
      }
    } finally {
      if (!cancelled) {
        setTrackLoading(false);
      }
    }
  }

  loadTrack();

  return () => {
    cancelled = true;
  };
}, [user]);

  useEffect(() => {
    if (!trackId || trackVisibility !== "public") {
      setComments([]);
      setCommentText("");
      setCommentError("");
      setCommentsLoading(false);
      return;
    }

    const currentTrackId = trackId;
    let cancelled = false;

    async function loadComments() {
      setCommentsLoading(true);
      setCommentError("");
      try {
        const snapshot = await getDocs(
          query(
            collection(db, "trackDesigns", currentTrackId, "comments"),
            orderBy("createdAt", "asc")
          )
        );
        if (cancelled) return;
        setComments(snapshot.docs.map((commentDoc) => ({
          id: commentDoc.id,
          ...(commentDoc.data() as Omit<TrackComment, "id">),
        })));
      } catch (loadError) {
        console.error("Unable to load track comments:", loadError);
        if (!cancelled) {
          setComments([]);
          setCommentError("Unable to load comments for this track.");
        }
      } finally {
        if (!cancelled) setCommentsLoading(false);
      }
    }

    void loadComments();
    return () => { cancelled = true; };
  }, [trackId, trackVisibility]);

  async function addTrackComment() {
    if (!user || !trackId || trackVisibility !== "public" || commentSaving) return;
    const text = commentText.trim();
    if (!text) return;

    if (!userUsername.trim()) {
      setCommentError("Your account needs a username before you can comment.");
      return;
    }

    const currentTrackId = trackId;
    setCommentSaving(true);
    setCommentError("");
    try {
      const commentRef = await addDoc(
        collection(db, "trackDesigns", currentTrackId, "comments"),
        {
          authorId: user.uid,
          authorUsername: userUsername.trim(),
          text,
          createdAt: serverTimestamp(),
        }
      );
      setComments((current) => [...current, {
        id: commentRef.id,
        authorId: user.uid,
        authorUsername: userUsername.trim(),
        text,
      }]);
      setCommentText("");
    } catch (saveError) {
      console.error("Unable to add track comment:", saveError);
      setCommentError("Unable to add your comment. Please try again.");
    } finally {
      setCommentSaving(false);
    }
  }

  function beginEditComment(comment: TrackComment) {
    if (!user || comment.authorId !== user.uid) return;
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.text);
    setCommentError("");
  }

  function cancelEditComment() {
    if (commentActionId) return;
    setEditingCommentId(null);
    setEditingCommentText("");
  }

  async function saveEditedComment() {
    if (!user || !trackId || !editingCommentId || commentActionId) return;
    const text = editingCommentText.trim();
    if (!text) {
      setCommentError("Comment cannot be empty.");
      return;
    }

    setCommentActionId(editingCommentId);
    setCommentError("");
    try {
      await updateDoc(
        doc(db, "trackDesigns", trackId, "comments", editingCommentId),
        { text }
      );
      setComments((current) => current.map((comment) =>
        comment.id === editingCommentId ? { ...comment, text } : comment
      ));
      setEditingCommentId(null);
      setEditingCommentText("");
    } catch (saveError) {
      console.error("Unable to edit track comment:", saveError);
      setCommentError("Unable to save your comment. Please try again.");
    } finally {
      setCommentActionId(null);
    }
  }

  async function deleteTrackComment(commentId: string) {
    if (!user || !trackId || commentActionId) return;
    const comment = comments.find((item) => item.id === commentId);
    if (!comment || comment.authorId !== user.uid) return;

    if (!window.confirm("Delete this comment?")) return;

    setCommentActionId(commentId);
    setCommentError("");
    try {
      await deleteDoc(doc(db, "trackDesigns", trackId, "comments", commentId));
      setComments((current) => current.filter((item) => item.id !== commentId));
      if (editingCommentId === commentId) {
        setEditingCommentId(null);
        setEditingCommentText("");
      }
    } catch (deleteError) {
      console.error("Unable to delete track comment:", deleteError);
      setCommentError("Unable to delete your comment. Please try again.");
    } finally {
      setCommentActionId(null);
    }
  }

  const safeLength = Math.max(1, Math.min(50, Number(trackLength) || 1));
  const safeWidth = Math.max(1, Math.min(50, Number(trackWidth) || 1));

  /** Puts the track in another hall, with the gaps round it that go with that one. */
  function changeHall(kind: HallKind) {
    if (kind) {
      if (!hall) setClubGaps({ margins: hallMargins, height: rostrumHeight });
      setHallMargins(marginsFor(kind, rostrum, safeLength, safeWidth));
      setRostrumHeight(HALL_ROSTRUM[kind]);
    } else if (hall !== kind) {
      setHallMargins(clubGaps ? clubGaps.margins : standardMargins(rostrum));
      setRostrumHeight(clubGaps ? clubGaps.height : ROSTRUM_STANDARD);
    }
    setHall(kind);
    setHallTurned(false);
  }

  const selectedSet = useMemo(
    () => trackSets.find((set) => set.id === selectedSetId),
    [trackSets, selectedSetId]
  );
const inventoryIssues = useMemo(() => {
    if (!validationEnabled || !selectedSet) return [];

    const keyForPiece = (piece: { type: string; length: number }) => {
      if (piece.type === "yellow-marker" || piece.type === "red-marker" || piece.type === "forty-five" || piece.type === "ninety-degree-join" || piece.type === "t-piece" || piece.type === "straight-join") {
        return piece.type;
      }
      if (isDot(piece.type)) return `${piece.type}-${dotSize(piece.length)}`;

      return `${piece.type}-${Math.round(Number(piece.length) * 1000) / 1000}`;
    };

    const availableCounts = new Map<string, number>();
    for (const piece of selectedSet.pieces) {
      const key = keyForPiece(piece);
      const quantity = piece.quantity === undefined ? 1 : Number(piece.quantity);

      if (quantity === 0) {
        availableCounts.set(key, Number.POSITIVE_INFINITY);
      } else if (Number.isFinite(quantity) && quantity > 0) {
        const current = availableCounts.get(key);
        if (current !== Number.POSITIVE_INFINITY) {
          availableCounts.set(key, (current ?? 0) + Math.floor(quantity));
        }
      }
    }

    const usedCounts = new Map<string, number>();
    for (const piece of placedPieces) {
      if (isDots(piece.type)) {
        // (a curve's dots are the set's own)
        const key = keyForPiece({ type: `${dotColour(piece.type)}-dot`, length: CURVE_DOT });
        usedCounts.set(key, (usedCounts.get(key) ?? 0) + flexDots(piece, safeLength, safeWidth).length);
        continue;
      }
      if (piece.type === "arc" || isFlexType(piece.type)) continue; // made to measure: not in track sets
      const key = keyForPiece(piece);
      usedCounts.set(key, (usedCounts.get(key) ?? 0) + 1);
    }

    const issues: string[] = [];

    for (const [key, used] of usedCounts) {
      const available = availableCounts.get(key) ?? 0;
      if (available >= used) continue;

      const separator = key.endsWith("-marker") ? -1 : key.lastIndexOf("-");
      const type = separator === -1 ? key : key.slice(0, separator);
      const lengthValue = separator === -1 ? "0" : key.slice(separator + 1);
      const label =
        type === "yellow-marker"
          ? "Yellow Marker"
          : type === "red-marker"
            ? "Red Marker"
            : isDot(type)
            ? dotLabel(type, Number(lengthValue))
            : `${formatLength(Number(lengthValue))} ${
                type === "straight" ? "Straight" : isLow(type) ? "White straight (low)" : "Oval end"
              }`;

      issues.push(
        available === 0
          ? `${label}: uses ${used}, but your track set has none`
          : `${label}: uses ${used}, but your track set has ${available}`
      );
    }

    const connectorRequirements = calculateConnectorRequirements(placedPieces, safeLength, safeWidth);
    const connectorUsage: Array<["t-piece" | "forty-five" | "ninety-degree-join" | "straight-join", number, string]> = [
      ["t-piece", connectorRequirements.tPiece, "T-Piece"],
      ["forty-five", connectorRequirements.fortyFive, "45° Join"],
      ["ninety-degree-join", connectorRequirements.ninetyDegreeJoin, "90° Join"],
      ["straight-join", connectorRequirements.straightJoin, "Straight Join"],
    ];

    for (const [key, used, label] of connectorUsage) {
      if (used <= 0) continue;
      const available = availableCounts.get(key) ?? 0;
      if (available >= used) continue;

      issues.push(
        available === 0
          ? `${label}: requires ${used}, but your track set inventory has none`
          : `${label}: requires ${used}, but your track set inventory has ${available}`
      );
    }

    return issues;
  }, [selectedSet, placedPieces, safeLength, safeWidth, validationEnabled]);

  const selectedPiece = useMemo(
    () => placedPieces.find((piece) => piece.instanceId === selectedPieceId) ?? null,
    [placedPieces, selectedPieceId]
  );

  const availableLengths = useMemo(() => {
    if (!selectedPiece || !selectedSet) return [];

    return [...new Set(
      selectedSet.pieces
        .filter((piece): piece is Piece =>
          (piece.type === "straight" || piece.type === "oval" || isLow(piece.type) || isRound(piece.type)) &&
          piece.type === selectedPiece.type
        )
        .map((piece) => Number(piece.length))
        .filter((length) => Number.isFinite(length) && length > 0)
    )].sort((a, b) => a - b);
  }, [selectedPiece, selectedSet]);

  /** In or out, keeping what's under the pointer (or in the middle) where it is. */
  function zoomBy(times: number, at?: { x: number; y: number }) {
    const box = canvasBoxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas || marqueeSelectionRef.current) return;
    let next = Math.min(MOST_ZOOM, Math.max(1, zoomRef.current * times));
    if (next < 1.01) next = 1;
    if (next === zoomRef.current) return;
    if (zoomRef.current === 1) setBoxHeight(box.offsetHeight);
    if (next === 1) setBoxHeight(null);
    const rect = canvas.getBoundingClientRect();
    const seen = box.getBoundingClientRect();
    const clientX = at?.x ?? (Math.max(rect.left, seen.left) + Math.min(rect.right, seen.right)) / 2;
    const clientY = at?.y ?? (Math.max(rect.top, seen.top) + Math.min(rect.bottom, seen.bottom)) / 2;
    zoomHeldRef.current = { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height, clientX, clientY };
    zoomRef.current = next;
    setZoom(next);
  }
  const zoomByRef = useRef(zoomBy);
  useEffect(() => {
    zoomByRef.current = zoomBy;
  });

  useLayoutEffect(() => {
    const box = canvasBoxRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    const held = zoomHeldRef.current;
    zoomHeldRef.current = null;
    if (box && rect && held) {
      box.scrollLeft += rect.left + held.x * rect.width - held.clientX;
      box.scrollTop += rect.top + held.y * rect.height - held.clientY;
    }
    setZoomLaid(zoom); // (some lines are measured off the screen: draw them again at the new size)
  }, [zoom]);

  // The wheel over the track, and dragging it about with the middle button.
  useEffect(() => {
    const box = canvasBoxRef.current;
    if (!box) return;
    const steps = zoomWheel();
    let pan: { x: number; y: number } | null = null;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return; // (the browser's own zoom)
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // (along it)
      if (zoomRef.current === 1 && event.deltaY > 0) return; // as far out as it goes: the page scrolls on
      event.preventDefault();
      const dir = steps(event);
      if (dir) zoomByRef.current(dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, { x: event.clientX, y: event.clientY });
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 1 || zoomRef.current === 1) return;
      event.preventDefault();
      event.stopPropagation();
      pan = { x: event.clientX, y: event.clientY };
    };
    // (or the browser starts its own scrolling)
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 1 && zoomRef.current > 1) event.preventDefault();
    };
    const onMove = (event: PointerEvent) => {
      if (!pan) return;
      box.scrollLeft -= event.clientX - pan.x;
      box.scrollTop -= event.clientY - pan.y;
      pan = { x: event.clientX, y: event.clientY };
    };
    const onUp = () => {
      pan = null;
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("pointerdown", onDown, true);
    box.addEventListener("mousedown", onMouseDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("pointerdown", onDown, true);
      box.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  function pointToCanvas(clientX: number, clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    // Zoomed in, the track goes on out of sight: nothing's dropped there.
    const box = draggingPiece && canvasBoxRef.current?.getBoundingClientRect();
    if (box && (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom)) return null;

    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) return null;

    return {
      x: Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)),
    };
  }

function getPieceEndpoints(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type" | "pts">
): [CanvasPoint, CanvasPoint] {
  if (isFlexType(piece.type)) return pieceEnds(piece, safeLength, safeWidth);

  const centreX = (piece.x / 100) * safeLength;
  const centreY = (piece.y / 100) * safeWidth;

  // Markers and dots are circular and do not have track endpoints.
  // Return their centre twice so existing geometry functions
  // never treat them as a 30 cm straight track piece.
  if (isRound(piece.type)) {
    const centre = {
      x: centreX,
      y: centreY,
    };

    return [centre, centre];
  }

  const angle = (piece.rotation * Math.PI) / 180;
  const halfLength = piece.length / 2;

  const start = {
    x: centreX - Math.cos(angle) * halfLength,
    y: centreY - Math.sin(angle) * halfLength,
  };

  const end = {
    x: centreX + Math.cos(angle) * halfLength,
    y: centreY + Math.sin(angle) * halfLength,
  };

  return [start, end];
}

/** The way a piece leaves one of its ends, towards the rest of it. */
function pieceInward(piece: PlacedPiece, end: CanvasPoint): CanvasPoint {
  const [a, b] = getPieceEndpoints(piece);
  const atEnd = distanceBetween(end, b) < distanceBetween(end, a);
  if (isFlexType(piece.type)) {
    const line = piecePath(piece, safeLength, safeWidth);
    const [from, to] = atEnd ? [line[line.length - 1], line[line.length - 2]] : [line[0], line[1]];
    const far = distanceBetween(from, to) || 1;
    return { x: (to.x - from.x) / far, y: (to.y - from.y) / far };
  }
  return arcInward(a, b, piece.type === "arc" ? piece.bend ?? 0 : 0, atEnd);
}

function getRequiredEndpoints(
  piece: PlacedPiece
): CanvasPoint[] {
  // Markers are deliberately not required track endpoints, and a flexible
  // barrier, tape or anything flat can lie anywhere.
  if (isFlexType(piece.type) || isFlat(piece.type) || isRound(piece.type)) {
    return [];
  }

  const [start, end] = getPieceEndpoints(piece);

  // Straights and curves must have both ends connected.
  if (piece.type === "straight" || piece.type === "arc") {
    return [start, end];
  }

  // Oval pieces only require the end opposite the oval/hairpin.
  // The oval is rendered at the "end" endpoint.
  return [start];
}
                              
type ConnectorRequirements = {
  tPiece: number;
  fortyFive: number;
  straightJoin: number;
  ninetyDegreeJoin: number;
};


type ConnectionEndpoint = {
  instanceId: string;
  piece: PlacedPiece;
  endpoint: CanvasPoint;
};

type ConnectionNode = {
  endpoints: ConnectionEndpoint[];
  point: CanvasPoint;
};

function findConnectionNodes(pieces: PlacedPiece[]): ConnectionNode[] {
  const CONNECTION_TOLERANCE_METRES = 0.35;

  const requiredEndpoints: ConnectionEndpoint[] = pieces.flatMap((piece) =>
    getRequiredEndpoints(piece).map((endpoint) => ({
      instanceId: piece.instanceId,
      piece,
      endpoint,
    }))
  );

  const nodes: ConnectionNode[] = [];

  for (const connectionEndpoint of requiredEndpoints) {
    const existingNode = nodes.find((node) =>
      node.endpoints.some(
        (existingEndpoint) =>
          existingEndpoint.instanceId !== connectionEndpoint.instanceId &&
          distanceBetween(existingEndpoint.endpoint, connectionEndpoint.endpoint) <=
            CONNECTION_TOLERANCE_METRES
      )
    );

    if (!existingNode) {
      nodes.push({
        endpoints: [connectionEndpoint],
        point: { ...connectionEndpoint.endpoint },
      });
      continue;
    }

    existingNode.endpoints.push(connectionEndpoint);

    const totalX = existingNode.endpoints.reduce(
      (sum, item) => sum + item.endpoint.x,
      0
    );
    const totalY = existingNode.endpoints.reduce(
      (sum, item) => sum + item.endpoint.y,
      0
    );

    existingNode.point = {
      x: totalX / existingNode.endpoints.length,
      y: totalY / existingNode.endpoints.length,
    };
  }

  return nodes.filter((node) => {
    const uniquePieceIds = new Set(
      node.endpoints.map((endpoint) => endpoint.instanceId)
    );

    return uniquePieceIds.size >= 2;
  });
}

function getConnectionDirection(
  connectionEndpoint: ConnectionEndpoint,
  trackLengthMetres: number,
  trackWidthMetres: number
): CanvasPoint {
  if (connectionEndpoint.piece.type === "arc") {
    return pieceInward(connectionEndpoint.piece, connectionEndpoint.endpoint);
  }

  const centre = {
    x: (connectionEndpoint.piece.x / 100) * trackLengthMetres,
    y: (connectionEndpoint.piece.y / 100) * trackWidthMetres,
  };

  const dx = centre.x - connectionEndpoint.endpoint.x;
  const dy = centre.y - connectionEndpoint.endpoint.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return { x: 0, y: 0 };
  }

  return {
    x: dx / length,
    y: dy / length,
  };
}

function angleBetweenDirections(
  first: CanvasPoint,
  second: CanvasPoint
): number {
  const dot = first.x * second.x + first.y * second.y;
  const firstLength = Math.hypot(first.x, first.y);
  const secondLength = Math.hypot(second.x, second.y);

  if (firstLength === 0 || secondLength === 0) {
    return 0;
  }

  const cosine = Math.max(
    -1,
    Math.min(1, dot / (firstLength * secondLength))
  );

  return Math.acos(cosine) * (180 / Math.PI);
}

function calculateConnectorRequirements(
  pieces: PlacedPiece[],
  trackLengthMetres: number,
  trackWidthMetres: number
): ConnectorRequirements {
  const CONNECTOR_ANGLE_TOLERANCE_DEGREES = 10;
  const requirements: ConnectorRequirements = {
    tPiece: 0,
    fortyFive: 0,
    straightJoin: 0,
    ninetyDegreeJoin: 0,
  };

  const connectionNodes = findConnectionNodes(pieces);

  for (const node of connectionNodes) {
    const uniquePieces = Array.from(
      new Map(
        node.endpoints.map((endpoint) => [endpoint.instanceId, endpoint])
      ).values()
    );

    if (uniquePieces.length === 3) {
      requirements.tPiece += 1;
      continue;
    }

    if (uniquePieces.length !== 2) {
      continue;
    }

    const firstDirection = getConnectionDirection(uniquePieces[0], trackLengthMetres, trackWidthMetres);
    const secondDirection = getConnectionDirection(uniquePieces[1], trackLengthMetres, trackWidthMetres);
    const angle = angleBetweenDirections(firstDirection, secondDirection);

    if (
      Math.abs(angle - 180) <= CONNECTOR_ANGLE_TOLERANCE_DEGREES
    ) {
      requirements.straightJoin += 1;
      continue;
    }

    if (
      Math.abs(angle - 135) <= CONNECTOR_ANGLE_TOLERANCE_DEGREES
    ) {
      requirements.fortyFive += 1;
      continue;
    }

    if (
      Math.abs(angle - 90) <= CONNECTOR_ANGLE_TOLERANCE_DEGREES
    ) {
      requirements.ninetyDegreeJoin += 1;
    }
  }

  return requirements;
}

const TRACK_PRINT_COLOURS: Record<string, string> = {
  "1": "#2563eb",
  "1.5": "#16a34a",
  "2": "#0891b2",
  "2.5": "#7c3aed",
  "3": "#ea580c",
  "3.5": "#0f766e",
  "4": "#4338ca",
  "5": "#92400e",
  "6": "#db2777",
  "7": "#1d4ed8",
  "8": "#4d7c0f",
};

const PRINT_COLOUR_PALETTE = [
  "#2563eb",
  "#16a34a",
  "#0891b2",
  "#7c3aed",
  "#ea580c",
  "#0f766e",
  "#4338ca",
  "#92400e",
  "#db2777",
  "#1d4ed8",
  "#4d7c0f",
];



function calculatePickingList(
  pieces: PlacedPiece[],
  trackLengthMetres: number,
  trackWidthMetres: number,
  availableConnectorTypes: Set<InventoryConnector["type"]> = new Set()
): PickingListRow[] {
  const straightLengths = new Map<number, number>();
  const ovalLengths = new Map<number, number>();
  const curveLengths = new Map<number, number>();
  const flexLengths = new Map<number, number>();
  let tape = 0;
  let orangeTape = 0;
  const lowLengths = new Map<number, number>();
  const botDots = new Map<string, number>();
  const addDots = (label: string, count: number) => botDots.set(label, (botDots.get(label) ?? 0) + count);
  let yellowMarker = 0;
  let redMarker = 0;

  for (const piece of pieces) {
    if (isLow(piece.type)) {
      const length = Number(piece.length);
      if (Number.isFinite(length) && length > 0) lowLengths.set(length, (lowLengths.get(length) ?? 0) + 1);
      continue;
    }

    if (isDot(piece.type)) {
      addDots(dotLabel(piece.type, piece.length), 1);
      continue;
    }

    if (isDots(piece.type)) {
      addDots(dotLabel(piece.type, CURVE_DOT), flexDots(piece, trackLengthMetres, trackWidthMetres).length);
      continue;
    }

    if (piece.type === "straight") {
      const length = Number(piece.length);
      if (Number.isFinite(length) && length > 0) {
        straightLengths.set(
          length,
          (straightLengths.get(length) ?? 0) + 1
        );
      }
      continue;
    }

    if (piece.type === "oval") {
      const length = Number(piece.length);
      if (Number.isFinite(length) && length > 0) {
        ovalLengths.set(
          length,
          (ovalLengths.get(length) ?? 0) + 1
        );
      }
      continue;
    }

    if (piece.type === "arc") {
      const length = pieceLength(piece);
      curveLengths.set(length, (curveLengths.get(length) ?? 0) + 1);
      continue;
    }

    if (piece.type === "flex") {
      flexLengths.set(piece.length, (flexLengths.get(piece.length) ?? 0) + 1);
      continue;
    }

    if (piece.type === "tape") {
      tape += piece.length;
      continue;
    }

    if (piece.type === "orange-tape") {
      orangeTape += piece.length;
      continue;
    }

    if (piece.type === "yellow-marker") {
      yellowMarker += 1;
      continue;
    }

    if (piece.type === "red-marker") {
      redMarker += 1;
    }
  }

  const connectorRequirements = calculateConnectorRequirements(pieces, trackLengthMetres, trackWidthMetres);
  const rows: PickingListRow[] = [];

  Array.from(straightLengths.entries())
    .sort(([first], [second]) => second - first)
    .forEach(([length, quantity]) => {
      rows.push({
        key: `straight-${length}`,
        label: `${formatLength(length)} Straight`,
        quantity,
        section: "Track Pieces",
      });
    });

  Array.from(ovalLengths.entries())
    .sort(([first], [second]) => second - first)
    .forEach(([length, quantity]) => {
      rows.push({
        key: `oval-${length}`,
        label: `${formatLength(length)} (W)`,
        quantity,
        section: "Track Pieces",
      });
    });

  Array.from(lowLengths.entries())
    .sort(([first], [second]) => second - first)
    .forEach(([length, quantity]) => {
      rows.push({ key: `low-straight-${length}`, label: `${formatLength(length)} White straight (low)`, quantity, section: "Track Pieces" });
    });

  Array.from(curveLengths.entries())
    .sort(([first], [second]) => second - first)
    .forEach(([length, quantity]) => {
      rows.push({
        key: `arc-${length}`,
        label: `${formatLength(length)} Curve`,
        quantity,
        section: "Track Pieces",
      });
    });

  Array.from(flexLengths.entries())
    .sort(([first], [second]) => second - first)
    .forEach(([length, quantity]) => {
      rows.push({ key: `flex-${length}`, label: `${formatLength(length)} Flexible`, quantity, section: "Track Pieces" });
    });

  if (tape > 0) {
    rows.push({ key: "tape", label: `${formatLength(Math.round(tape * 10) / 10)} Masking tape`, quantity: 1, section: "Track Pieces" });
  }

  if (orangeTape > 0) {
    rows.push({ key: "orange-tape", label: `${formatLength(Math.round(orangeTape * 10) / 10)} Orange tape`, quantity: 1, section: "Track Pieces" });
  }

  for (const type of ["orange-dot", "green-dot"]) {
    for (const size of [0.3, 0.25]) {
      const label = dotLabel(type, size);
      const quantity = botDots.get(label) ?? 0;
      if (quantity > 0) rows.push({ key: `${type}-${size}`, label, quantity, section: "Markers" });
    }
  }

  if (yellowMarker > 0) {
    rows.push({
      key: "yellow-marker",
      label: "Yellow Marker",
      quantity: yellowMarker,
      section: "Markers",
    });
  }

  if (redMarker > 0) {
    rows.push({
      key: "red-marker",
      label: "Red Marker",
      quantity: redMarker,
      section: "Markers",
    });
  }

  if (connectorRequirements.tPiece > 0) {
    rows.push({
      key: "t-piece",
      label: "T-Piece",
      quantity: connectorRequirements.tPiece,
      section: "Connectors",
    });
  }

  if (connectorRequirements.fortyFive > 0) {
    rows.push({
      key: "forty-five",
      label: "45°",
      quantity: connectorRequirements.fortyFive,
      section: "Connectors",
    });
  }

  if (
    connectorRequirements.ninetyDegreeJoin > 0 &&
    availableConnectorTypes.has("ninety-degree-join")
  ) {
    rows.push({
      key: "ninety-degree-join",
      label: "90° Join",
      quantity: connectorRequirements.ninetyDegreeJoin,
      section: "Connectors",
    });
  }

  if (connectorRequirements.straightJoin > 0) {
    rows.push({
      key: "straight-join",
      label: "Straight Join",
      quantity: connectorRequirements.straightJoin,
      section: "Connectors",
    });
  }

  return rows;
}

function metresToCanvasPoint(point: CanvasPoint) {
  return {
    x: (point.x / safeLength) * 100,
    y: (point.y / safeWidth) * 100,
  };
}

function nearestPointOnSegment(
  point: CanvasPoint,
  start: CanvasPoint,
  end: CanvasPoint
): CanvasPoint {
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (dx === 0 && dy === 0) {
    return start;
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) /
        (dx * dx + dy * dy)
    )
  );

  return {
    x: start.x + t * dx,
    y: start.y + t * dy,
  };
}

function getMeasurementPoint(
  clientX: number,
  clientY: number,
  piece?: PlacedPiece
): CanvasPoint | null {
  const point = pointToCanvas(clientX, clientY);

  if (!point) {
    return null;
  }

  const canvasPoint: CanvasPoint = {
    x: (point.x / 100) * safeLength,
    y: (point.y / 100) * safeWidth,
  };

  if (!piece) {
    return canvasPoint;
  }

  const path = piecePath(piece, safeLength, safeWidth);
  let nearest = path[0];
  for (let i = 1; i < path.length; i += 1) {
    const near = nearestPointOnSegment(canvasPoint, path[i - 1], path[i]);
    if (distanceBetween(near, canvasPoint) < distanceBetween(nearest, canvasPoint)) nearest = near;
  }
  return nearest;
}

function getMeasurementLineStyle(
  start: CanvasPoint,
  end: CanvasPoint
) {
  const startPercent = metresToCanvasPoint(start);
  const endPercent = metresToCanvasPoint(end);

  const canvas = canvasRef.current;
  if (!canvas) return null;

  const rect = canvas.getBoundingClientRect();

  const startX = (startPercent.x / 100) * rect.width;
  const startY = (startPercent.y / 100) * rect.height;
  const endX = (endPercent.x / 100) * rect.width;
  const endY = (endPercent.y / 100) * rect.height;

  const dx = endX - startX;
  const dy = endY - startY;
  const screenLength = Math.hypot(dx, dy);

  if (screenLength === 0) return null;

  return {
    left: startPercent.x,
    top: startPercent.y,
    width: screenLength,
    angle: Math.atan2(dy, dx) * (180 / Math.PI),
  };
}
  
function distanceBetween(a: CanvasPoint, b: CanvasPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

 function orientation(
  a: CanvasPoint,
  b: CanvasPoint,
  c: CanvasPoint
) {
  const value =
    (b.y - a.y) * (c.x - b.x) -
    (b.x - a.x) * (c.y - b.y);

  if (Math.abs(value) < 0.000001) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(
  a: CanvasPoint,
  b: CanvasPoint,
  c: CanvasPoint
) {
  return (
    b.x <= Math.max(a.x, c.x) &&
    b.x >= Math.min(a.x, c.x) &&
    b.y <= Math.max(a.y, c.y) &&
    b.y >= Math.min(a.y, c.y)
  );
}

function segmentsIntersect(
  a: CanvasPoint,
  b: CanvasPoint,
  c: CanvasPoint,
  d: CanvasPoint
) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }

  if (o1 === 0 && onSegment(a, c, b)) return true;
  if (o2 === 0 && onSegment(a, d, b)) return true;
  if (o3 === 0 && onSegment(c, a, d)) return true;
  if (o4 === 0 && onSegment(c, b, d)) return true;

  return false;
}

function pointToSegmentDistance(
  point: CanvasPoint,
  start: CanvasPoint,
  end: CanvasPoint
) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (dx === 0 && dy === 0) {
    return distanceBetween(point, start);
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) /
        (dx * dx + dy * dy)
    )
  );

  const closestPoint = {
    x: start.x + t * dx,
    y: start.y + t * dy,
  };

  return distanceBetween(point, closestPoint);
}

function segmentDistance(
  a: CanvasPoint,
  b: CanvasPoint,
  c: CanvasPoint,
  d: CanvasPoint
) {
  if (segmentsIntersect(a, b, c, d)) {
    return 0;
  }

  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b)
  );
}

function piecesCollide(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type" | "bend">,
  otherPiece: PlacedPiece
) {
    // (a flexible barrier is often laid against another, and what's flat goes under anything)
    if ([piece.type, otherPiece.type].some((type) => isFlexType(type) || isFlat(type) || isRound(type))) {
    return false;
  }
  
  const [pieceStart, pieceEnd] = getPieceEndpoints(piece);
  const [otherStart, otherEnd] = getPieceEndpoints(otherPiece);

  /*
   * Treat each track piece as having physical width.
   *
   * If the centre lines are within 20 cm of each other,
   * the physical track surfaces are considered to overlap.
   */
  const COLLISION_WIDTH_METRES = 0.2;

  const path = piecePath(piece, safeLength, safeWidth);
  const otherPath = piecePath(otherPiece, safeLength, safeWidth);
  let centrelineDistance = Infinity;
  for (let i = 1; i < path.length; i += 1) {
    for (let j = 1; j < otherPath.length; j += 1) {
      centrelineDistance = Math.min(centrelineDistance, segmentDistance(path[i - 1], path[i], otherPath[j - 1], otherPath[j]));
    }
  }

  if (centrelineDistance > COLLISION_WIDTH_METRES) {
    return false;
  }

  /*
   * Touching at an endpoint is a valid track connection,
   * so it should not count as a collision.
   */
  const endpointTolerance = 0.02;

  const endpointDistances = [
    distanceBetween(pieceStart, otherStart),
    distanceBetween(pieceStart, otherEnd),
    distanceBetween(pieceEnd, otherStart),
    distanceBetween(pieceEnd, otherEnd),
  ];

  const onlyTouchesAtEndpoint = endpointDistances.some(
    (distance) => distance <= endpointTolerance
  );

  return !onlyTouchesAtEndpoint;
}
  
function findCollisions(pieces: PlacedPiece[]) {
  const collisions = new Set<string>();

  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      if (piecesCollide(pieces[i], pieces[j])) {
        collisions.add(pieces[i].instanceId);
        collisions.add(pieces[j].instanceId);
      }
    }
  }

  return Array.from(collisions);
}

function findDisconnectedEndpoints(
  pieces: PlacedPiece[]
): DisconnectedEndpoint[] {
  const CONNECTION_TOLERANCE_METRES = 0.35;

  function isEndpointOnBoundary(endpoint: CanvasPoint) {
    return (
      endpoint.x <= CONNECTION_TOLERANCE_METRES ||
      endpoint.x >= safeLength - CONNECTION_TOLERANCE_METRES ||
      endpoint.y <= CONNECTION_TOLERANCE_METRES ||
      endpoint.y >= safeWidth - CONNECTION_TOLERANCE_METRES
    );
  }

  function markerCentre(piece: PlacedPiece): CanvasPoint {
    return {
      x: (piece.x / 100) * safeLength,
      y: (piece.y / 100) * safeWidth,
    };
  }

  function yellowMarkerConnectsToStraightEndpoint(
    marker: PlacedPiece,
    straight: PlacedPiece,
    endpoint: CanvasPoint
  ) {
    if (
      marker.type !== "yellow-marker" ||
      (straight.type !== "straight" && straight.type !== "arc")
    ) {
      return false;
    }

    const centre = markerCentre(marker);
    const direction = pieceInward(straight, endpoint);

    const expectedCentres = [
      {
        x: endpoint.x - direction.x * MARKER_RADIUS_METRES,
        y: endpoint.y - direction.y * MARKER_RADIUS_METRES,
      },
      {
        x: endpoint.x + direction.x * MARKER_RADIUS_METRES,
        y: endpoint.y + direction.y * MARKER_RADIUS_METRES,
      },
    ];

    return expectedCentres.some(
      (expectedCentre) =>
        distanceBetween(centre, expectedCentre) <=
        CONNECTION_TOLERANCE_METRES
    );
  }

  function isConnectedToYellowMarker(
    piece: PlacedPiece,
    endpoint: CanvasPoint
  ) {
    if (piece.type !== "straight" && piece.type !== "arc") {
      return false;
    }

    return pieces.some((marker) =>
      yellowMarkerConnectsToStraightEndpoint(
        marker,
        piece,
        endpoint
      )
    );
  }

  const flexible = pieces.filter((piece) => piece.type === "flex").map((piece) => piecePath(piece, safeLength, safeWidth));
  // (the edge of the track carries on there without a barrier)
  for (const piece of pieces) {
    if (!isFlat(piece.type)) continue;
    const line = piecePath(piece, safeLength, safeWidth);
    flexible.push(isDot(piece.type) ? [getPieceEndpoints(piece)[0], getPieceEndpoints(piece)[0]] : line);
  }
  const isBesideFlexible = (endpoint: CanvasPoint) =>
    flexible.some((line) => line.some((b, i) => i > 0 && pointToSegmentDistance(endpoint, line[i - 1], b) <= CONNECTION_TOLERANCE_METRES));

  const requiredEndpoints = pieces.flatMap((piece) =>
    getRequiredEndpoints(piece).map((endpoint) => ({
      instanceId: piece.instanceId,
      endpoint,
      piece,
    }))
  );

  return requiredEndpoints.filter(
    ({ instanceId, endpoint, piece }) => {
      if (isEndpointOnBoundary(endpoint)) {
        return false;
      }

      const connectedToTrack = requiredEndpoints.some(
        (other) =>
          other.instanceId !== instanceId &&
          distanceBetween(endpoint, other.endpoint) <=
            CONNECTION_TOLERANCE_METRES
      );

      if (connectedToTrack) {
        return false;
      }

      if (isBesideFlexible(endpoint)) {
        return false;
      }

      if (isConnectedToYellowMarker(piece, endpoint)) {
        return false;
      }

      return true;
    }
  );
}

function findBoundaryViolations(
  pieces: PlacedPiece[]
): BoundaryViolation[] {
  const TRACK_HALF_WIDTH_METRES = 0.1;
  const BOUNDARY_EPSILON_METRES = 0.000001;
  const violations: BoundaryViolation[] = [];

  for (const piece of pieces) {
    /*
     * Markers are circular 30 cm pieces, and bot dots 25 or 30 cm.
     *
     * Their complete circular footprint must remain inside the
     * track area. Touching the boundary is allowed.
     */
    if (isRound(piece.type)) {
      const radius = roundRadius(piece);
      const centreX = (piece.x / 100) * safeLength;
      const centreY = (piece.y / 100) * safeWidth;

      const minX = centreX - radius;
      const maxX = centreX + radius;
      const minY = centreY - radius;
      const maxY = centreY + radius;

      const outsideLeft = Math.max(0, -minX);
      const outsideRight = Math.max(0, maxX - safeLength);
      const outsideTop = Math.max(0, -minY);
      const outsideBottom = Math.max(0, maxY - safeWidth);

      const amount = Math.max(
        outsideLeft,
        outsideRight,
        outsideTop,
        outsideBottom
      );

      if (amount > BOUNDARY_EPSILON_METRES) {
        violations.push({
          instanceId: piece.instanceId,
          amount,
        });
      }

      continue;
    }

    /*
     * Normal track pieces are 20 cm wide rectangles.
     *
     * Calculate the four actual corners of the physical track
     * surface from the centreline and its rotation.
     *
     * This is important for 45 degree pieces because an
     * axis-aligned bounding box does not represent their actual
     * physical footprint.
     */
    const [start, end] = getPieceEndpoints(piece);

    if (piece.type === "arc" || isFlexType(piece.type)) {
      // By its centre line: a curve may end at the edge, at a slant.
      const amount = Math.max(
        ...piecePath(piece, safeLength, safeWidth).map((p) => Math.max(-p.x, p.x - safeLength, -p.y, p.y - safeWidth))
      );
      if (amount > BOUNDARY_EPSILON_METRES) violations.push({ instanceId: piece.instanceId, amount });
      continue;
    }

    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const centrelineLength = Math.hypot(dx, dy);

    if (centrelineLength === 0) {
      continue;
    }

    const halfWidth = isLow(piece.type) ? LOW_WIDE / 2 : TRACK_HALF_WIDTH_METRES;
    const perpendicular = {
      x: (-dy / centrelineLength) * halfWidth,
      y: (dx / centrelineLength) * halfWidth,
    };

    const corners = [
      {
        x: start.x + perpendicular.x,
        y: start.y + perpendicular.y,
      },
      {
        x: start.x - perpendicular.x,
        y: start.y - perpendicular.y,
      },
      {
        x: end.x + perpendicular.x,
        y: end.y + perpendicular.y,
      },
      {
        x: end.x - perpendicular.x,
        y: end.y - perpendicular.y,
      },
    ];

    let amount = 0;

    for (const corner of corners) {
      amount = Math.max(
        amount,
        -corner.x,
        corner.x - safeLength,
        -corner.y,
        corner.y - safeWidth
      );
    }

    /*
     * Touching the boundary is valid.
     * Only a genuine amount outside the track area creates
     * a boundary violation.
     */
    if (amount > BOUNDARY_EPSILON_METRES) {
      violations.push({
        instanceId: piece.instanceId,
        amount,
      });
    }
  }

  return violations;
}

function snapYellowMarkerPosition(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">,
  otherPieces: PlacedPiece[]
) {
  const SNAP_DISTANCE_METRES = 0.35;

  const markerCentre = {
    x: (piece.x / 100) * safeLength,
    y: (piece.y / 100) * safeWidth,
  };

  let closest:
    | {
        distance: number;
        x: number;
        y: number;
        target: CanvasPoint;
      }
    | null = null;

  for (const otherPiece of otherPieces) {
    if (otherPiece.type !== "straight" && otherPiece.type !== "arc") {
      continue;
    }

    const candidateCentres = getPieceEndpoints(otherPiece).map((target) => {
      const inward = pieceInward(otherPiece, target);
      return {
        target,
        x: target.x - inward.x * MARKER_RADIUS_METRES,
        y: target.y - inward.y * MARKER_RADIUS_METRES,
      };
    });

    for (const candidate of candidateCentres) {
      const distance = distanceBetween(markerCentre, {
        x: candidate.x,
        y: candidate.y,
      });

      if (
        distance <= SNAP_DISTANCE_METRES &&
        (!closest || distance < closest.distance)
      ) {
        closest = {
          distance,
          x: candidate.x,
          y: candidate.y,
          target: candidate.target,
        };
      }
    }
  }

  if (!closest) {
    return {
      x: piece.x,
      y: piece.y,
      rotation: piece.rotation,
      target: null,
    };
  }

  const snappedPosition = metresToCanvasPoint({
    x: closest.x,
    y: closest.y,
  });

  return {
    ...snappedPosition,
    rotation: piece.rotation,
    target: closest.target,
  };
}

function snapRedMarkerPosition(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">,
  otherPieces: PlacedPiece[]
) {
  const SNAP_DISTANCE_METRES = 0.35;

  const markerCentre = {
    x: (piece.x / 100) * safeLength,
    y: (piece.y / 100) * safeWidth,
  };

  let closest:
    | {
        distance: number;
        x: number;
        y: number;
        target: CanvasPoint;
      }
    | null = null;

  for (const otherPiece of otherPieces) {
    if (otherPiece.type !== "oval") {
      continue;
    }

    const [, ovalEnd] = getPieceEndpoints(otherPiece);

    const ovalAngle =
      (otherPiece.rotation * Math.PI) / 180;

    const direction = {
      x: Math.cos(ovalAngle),
      y: Math.sin(ovalAngle),
    };

    const candidateCentre = {
      x: ovalEnd.x + direction.x * MARKER_RADIUS_METRES,
      y: ovalEnd.y + direction.y * MARKER_RADIUS_METRES,
    };

    const distance = distanceBetween(
      markerCentre,
      candidateCentre
    );

    if (
      distance <= SNAP_DISTANCE_METRES &&
      (!closest || distance < closest.distance)
    ) {
      closest = {
        distance,
        x: candidateCentre.x,
        y: candidateCentre.y,
        target: ovalEnd,
      };
    }
  }

  if (!closest) {
    return {
      x: piece.x,
      y: piece.y,
      rotation: piece.rotation,
      target: null,
    };
  }

  const snappedPosition = metresToCanvasPoint({
    x: closest.x,
    y: closest.y,
  });

  return {
    ...snappedPosition,
    rotation: piece.rotation,
    target: closest.target,
  };
}

function snapPieceToBoundary(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">
) {
  const SNAP_DISTANCE_METRES = 0.35;

  const centreX = (piece.x / 100) * safeLength;
  const centreY = (piece.y / 100) * safeWidth;

  /*
   * Boundary snapping does not change rotation.
   *
   * Track pieces are rotated in 45° increments, so every permitted
   * orientation is either perpendicular to a boundary or 45° to it.
   *
   * 0° and 180° are equivalent for a vertical boundary.
   * 90° and 270° are equivalent for a horizontal boundary.
   * 45°, 135°, 225° and 315° are 45° to the boundary.
   *
   * Therefore no additional angle filtering is required here.
   */

  if (
    piece.type === "yellow-marker" ||
    piece.type === "red-marker"
  ) {
    /*
     * Markers are circular. The marker edge, rather than its centre,
     * must be within the snap distance of the boundary.
     *
     * The marker centre is placed exactly one radius inside the
     * boundary when snapped.
     */
    const boundaries = [
      {
        distance: Math.abs(centreY - MARKER_RADIUS_METRES),
        x: centreX,
        y: MARKER_RADIUS_METRES,
        target: { x: centreX, y: 0 },
      },
      {
        distance: Math.abs(
          safeWidth - centreY - MARKER_RADIUS_METRES
        ),
        x: centreX,
        y: safeWidth - MARKER_RADIUS_METRES,
        target: { x: centreX, y: safeWidth },
      },
      {
        distance: Math.abs(centreX - MARKER_RADIUS_METRES),
        x: MARKER_RADIUS_METRES,
        y: centreY,
        target: { x: 0, y: centreY },
      },
      {
        distance: Math.abs(
          safeLength - centreX - MARKER_RADIUS_METRES
        ),
        x: safeLength - MARKER_RADIUS_METRES,
        y: centreY,
        target: { x: safeLength, y: centreY },
      },
    ];

    const closest = boundaries
      .filter(
        (boundary) =>
          boundary.distance <= SNAP_DISTANCE_METRES
      )
      .reduce<
        (typeof boundaries)[number] | null
      >(
        (best, boundary) =>
          !best || boundary.distance < best.distance
            ? boundary
            : best,
        null
      );

    if (!closest) {
      return {
        x: piece.x,
        y: piece.y,
        rotation: piece.rotation,
        target: null,
      };
    }

    return {
      ...metresToCanvasPoint({
        x: closest.x,
        y: closest.y,
      }),
      rotation: piece.rotation,
      target: closest.target,
    };
  }

  const [start, end] = getPieceEndpoints(piece);

  const endpoints = [start, end];

  let closest:
    | {
        distance: number;
        endpoint: CanvasPoint;
        target: CanvasPoint;
      }
    | null = null;

  for (const endpoint of endpoints) {
    const boundaries = [
      {
        distance: Math.abs(endpoint.y),
        target: { x: endpoint.x, y: 0 },
      },
      {
        distance: Math.abs(safeWidth - endpoint.y),
        target: { x: endpoint.x, y: safeWidth },
      },
      {
        distance: Math.abs(endpoint.x),
        target: { x: 0, y: endpoint.y },
      },
      {
        distance: Math.abs(safeLength - endpoint.x),
        target: { x: safeLength, y: endpoint.y },
      },
    ];

    for (const boundary of boundaries) {
      if (
        boundary.distance <= SNAP_DISTANCE_METRES &&
        (!closest || boundary.distance < closest.distance)
      ) {
        closest = {
          distance: boundary.distance,
          endpoint,
          target: boundary.target,
        };
      }
    }
  }

  if (!closest) {
    return {
      x: piece.x,
      y: piece.y,
      rotation: piece.rotation,
      target: null,
    };
  }

  const centre = {
    x: (piece.x / 100) * safeLength,
    y: (piece.y / 100) * safeWidth,
  };

  const snappedCentre = {
    x:
      centre.x +
      (closest.target.x - closest.endpoint.x),
    y:
      centre.y +
      (closest.target.y - closest.endpoint.y),
  };

  return {
    ...metresToCanvasPoint(snappedCentre),
    rotation: piece.rotation,
    target: closest.target,
  };
}
  
/** A bot dot lies just off the end of a piece, or DOT_GAP from another dot. */
function snapDotPosition(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">,
  otherPieces: PlacedPiece[]
): { x: number; y: number; target: CanvasPoint | null } {
  const centre = { x: (piece.x / 100) * safeLength, y: (piece.y / 100) * safeWidth };
  const radius = roundRadius(piece);
  let best: { distance: number; at: CanvasPoint; target: CanvasPoint } | null = null;
  const offer = (at: CanvasPoint, target: CanvasPoint) => {
    const distance = distanceBetween(centre, at);
    if (distance <= FLEX_SNAP && (!best || distance < best.distance)) best = { distance, at, target };
  };
  for (const other of otherPieces) {
    if (isDot(other.type)) {
      const [target] = getPieceEndpoints(other);
      const far = distanceBetween(centre, target);
      if (far <= 0.001) continue;
      const apart = (radius + roundRadius(other) + DOT_GAP) / far;
      offer({ x: target.x + (centre.x - target.x) * apart, y: target.y + (centre.y - target.y) * apart }, target);
    } else if (!isRound(other.type) && !hasNoEnds(other.type)) {
      const ends = getPieceEndpoints(other);
      for (const end of other.type === "oval" ? ends.slice(0, 1) : ends) {
        const inward = pieceInward(other, end);
        offer({ x: end.x - inward.x * (radius + DOT_GAP), y: end.y - inward.y * (radius + DOT_GAP) }, end);
      }
    }
  }
  const found = best as { at: CanvasPoint; target: CanvasPoint } | null;
  return found ? { ...metresToCanvasPoint(found.at), target: found.target } : { x: piece.x, y: piece.y, target: null };
}

function snapPiecePosition(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">,
  otherPieces: PlacedPiece[]
) {
 // (it goes just where it's put: only its points snap, as they're drawn)
 if (isFlexType(piece.type)) return { x: piece.x, y: piece.y, rotation: piece.rotation };

 if (isDot(piece.type)) {
  const { x, y } = snapDotPosition(piece, otherPieces);
  return { x, y, rotation: piece.rotation };
 }

 if (piece.type === "yellow-marker") {
  const snapped = snapYellowMarkerPosition(piece, otherPieces);

  if (snapped.target) {
    return {
      x: snapped.x,
      y: snapped.y,
      rotation: snapped.rotation,
    };
  }

  const boundarySnap = snapPieceToBoundary(piece);

  if (boundarySnap.target) {
    return {
      x: boundarySnap.x,
      y: boundarySnap.y,
      rotation: boundarySnap.rotation,
    };
  }

  return {
    x: piece.x,
    y: piece.y,
    rotation: piece.rotation,
  };
}

if (piece.type === "red-marker") {
  const snapped = snapRedMarkerPosition(piece, otherPieces);

  return {
    x: snapped.x,
    y: snapped.y,
    rotation: snapped.rotation,
  };
}

  const boundarySnap = snapPieceToBoundary(piece);

  if (boundarySnap.target) {
    return {
      x: boundarySnap.x,
      y: boundarySnap.y,
      rotation: boundarySnap.rotation,
    };
  }

  const SNAP_DISTANCE_METRES = 0.35;

  const [pieceStart, pieceEnd] = getPieceEndpoints(piece);

  let closest:
    | {
        distance: number;
        movingEndpoint: CanvasPoint;
        targetEndpoint: CanvasPoint;
      }
    | null = null;

  for (const otherPiece of otherPieces) {
    if (hasNoEnds(otherPiece.type)) continue;
    const [otherStart, otherEnd] = getPieceEndpoints(otherPiece);

    const endpointPairs = [
      {
        movingEndpoint: pieceStart,
        targetEndpoint: otherStart,
      },
      {
        movingEndpoint: pieceStart,
        targetEndpoint: otherEnd,
      },
      {
        movingEndpoint: pieceEnd,
        targetEndpoint: otherStart,
      },
      {
        movingEndpoint: pieceEnd,
        targetEndpoint: otherEnd,
      },
    ];

    for (const pair of endpointPairs) {
      const distance = distanceBetween(
        pair.movingEndpoint,
        pair.targetEndpoint
      );

      if (
        distance <= SNAP_DISTANCE_METRES &&
        (!closest || distance < closest.distance)
      ) {
        closest = {
          distance,
          movingEndpoint: pair.movingEndpoint,
          targetEndpoint: pair.targetEndpoint,
        };
      }
    }
  }

  if (!closest) {
    const boundarySnap = snapPieceToBoundary(piece);

    if (boundarySnap.target) {
      return {
        x: boundarySnap.x,
        y: boundarySnap.y,
        rotation: boundarySnap.rotation,
      };
    }

    return {
      x: piece.x,
      y: piece.y,
      rotation: piece.rotation,
    };
  }

  /*
   * Keep the piece at its current rotation.
   *
   * Snapping should only move the piece so that its closest
   * endpoint meets the target endpoint. It must not change
   * the orientation chosen by the user.
   */

  const centreX = (piece.x / 100) * safeLength;
  const centreY = (piece.y / 100) * safeWidth;

  const offsetX =
    closest.targetEndpoint.x - closest.movingEndpoint.x;

  const offsetY =
    closest.targetEndpoint.y - closest.movingEndpoint.y;

  const snappedPosition = metresToCanvasPoint({
    x: centreX + offsetX,
    y: centreY + offsetY,
  });

  return {
    ...snappedPosition,
    rotation: piece.rotation,
  };
}

function findSnapTarget(
  piece: Pick<PlacedPiece, "x" | "y" | "length" | "rotation" | "type">,
  otherPieces: PlacedPiece[]
): CanvasPoint | null {
  if (isDot(piece.type)) return snapDotPosition(piece, otherPieces).target;

  if (piece.type === "yellow-marker") {
    const snapped = snapYellowMarkerPosition(piece, otherPieces);
    return snapped.target;
  }

if (piece.type === "red-marker") {
  const snapped = snapRedMarkerPosition(piece, otherPieces);
  return snapped.target;
}
  const SNAP_DISTANCE_METRES = 0.35;

  const [pieceStart, pieceEnd] = getPieceEndpoints(piece);

  let closest:
    | {
        distance: number;
        targetEndpoint: CanvasPoint;
      }
    | null = null;

  for (const otherPiece of otherPieces) {
    if (hasNoEnds(otherPiece.type)) continue;
    const [otherStart, otherEnd] = getPieceEndpoints(otherPiece);

    const targets = [otherStart, otherEnd];

    for (const targetEndpoint of targets) {
      const startDistance = distanceBetween(
        pieceStart,
        targetEndpoint
      );

      if (
        startDistance <= SNAP_DISTANCE_METRES &&
        (!closest || startDistance < closest.distance)
      ) {
        closest = {
          distance: startDistance,
          targetEndpoint,
        };
      }

      const endDistance = distanceBetween(
        pieceEnd,
        targetEndpoint
      );

      if (
        endDistance <= SNAP_DISTANCE_METRES &&
        (!closest || endDistance < closest.distance)
      ) {
        closest = {
          distance: endDistance,
          targetEndpoint,
        };
      }
    }
  }

  if (closest) {
    return closest.targetEndpoint;
  }

  return snapPieceToBoundary(piece).target;
}

useEffect(() => {
  setCollidingPieceIds(validationEnabled ? findCollisions(placedPieces) : []);
}, [placedPieces, validationEnabled]);

const disconnectedEndpoints = useMemo(
  () => validationEnabled ? findDisconnectedEndpoints(placedPieces) : [],
  [placedPieces, validationEnabled]
);

const boundaryViolations = useMemo(
  () => validationEnabled ? findBoundaryViolations(placedPieces) : [],
  [placedPieces, safeLength, safeWidth, validationEnabled]
);

const boundaryViolationIds = useMemo(
  () =>
    new Set(
      boundaryViolations.map(
        ({ instanceId }) => instanceId
      )
    ),
  [boundaryViolations]
);

  const disconnectedPieceIds = useMemo(
  () => new Set(disconnectedEndpoints.map(({ instanceId }) => instanceId)),
  [disconnectedEndpoints]
);

const availableConnectorTypes = useMemo(
  () =>
    new Set(
      (selectedSet?.pieces ?? [])
        .filter(
          (piece): piece is InventoryConnector =>
            piece.type === "forty-five" ||
            piece.type === "ninety-degree-join" ||
            piece.type === "t-piece" ||
            piece.type === "straight-join"
        )
        .map((piece) => piece.type)
    ),
  [selectedSet]
);

const pickingList = useMemo(
  () =>
    calculatePickingList(
      placedPieces,
      safeLength,
      safeWidth,
      availableConnectorTypes
    ),
  [placedPieces, safeLength, safeWidth, availableConnectorTypes]
);


function selectNextValidationIssue() {
  if (!validationEnabled || disconnectedEndpoints.length === 0) return;

  const nextIndex =
    validationSelectionIndex % disconnectedEndpoints.length;

  setSelectedPieceId(disconnectedEndpoints[nextIndex].instanceId);
  setSelectedPieceIds(
    new Set([disconnectedEndpoints[nextIndex].instanceId])
  );

  setValidationSelectionIndex(
    (current) => (current + 1) % disconnectedEndpoints.length
  );
}

useEffect(() => {
  setValidationSelectionIndex(0);
}, [disconnectedEndpoints.length]);
  
function updateDragPreview(clientX: number, clientY: number) {
  if (!draggingPiece) return;

  const point = pointToCanvas(clientX, clientY);

  if (!point) {
    setDragPreview(null);
    setSnapIndicator(null);
    return;
  }

  const candidate: PlacedPiece = {
    ...draggingPiece,
    instanceId: "preview",
    rotation: 0,
    ...point,
  };

  const snappedPosition = snapPiecePosition(
    candidate,
    placedPieces
  );

  const snappedPiece: DragPreview = {
    ...draggingPiece,
    ...snappedPosition,
  };

  const snapTarget = findSnapTarget(
    snappedPiece,
    placedPieces
  );

  setDragPreview(snappedPiece);
  setSnapIndicator(snapTarget);
}

function startPaletteDrag(event: React.PointerEvent, piece: Piece) {
  if (readOnly) return;
  event.preventDefault();
  setSelectedGrid([]);
  setSelectedPieceId(null);
  setSelectedPieceIds(new Set());
  setDraggingPiece({
    id: piece.id,
    type: piece.type,
    length: piece.length,
  });
  setDragPreview(null);
  setSnapIndicator(null);
}

function selectPiece(
  event: React.PointerEvent,
  instanceId: string
) {
  if (readOnly) return;

  event.stopPropagation();
  event.preventDefault();
  setSelectedMeasurementIndex(null);

  const multiSelect = event.ctrlKey || event.metaKey || event.shiftKey;

  if (multiSelect) {
    setSelectedPieceIds((current) => {
      const next = new Set(current);

      if (next.has(instanceId)) {
        next.delete(instanceId);
      } else {
        next.add(instanceId);
      }

      return next;
    });

    setSelectedPieceId(instanceId);
    return;
  }

  setSelectedPieceIds(new Set([instanceId]));
  setSelectedPieceId(instanceId);
}

function clearSelection() {
  setSelectedGrid([]);
  setSelectedPieceId(null);
  setSelectedPieceIds(new Set());
  setSelectedMeasurementIndex(null);
}

  function startMarqueeSelection(event: React.PointerEvent<HTMLDivElement>) {
    if (readOnly || measureMode || startLineMode || arcMode || flexMode || draggingPiece || movingId || event.target !== event.currentTarget) return;

    const point = pointToCanvas(event.clientX, event.clientY);
    if (!point) return;

    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const selection = {
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY,
      additive,
    };

    marqueeSelectionRef.current = selection;
    setMarqueeSelection(selection);
    setFlexPoint(null);
    setSelectedMeasurementIndex(null);
    if (!additive) {
      setSelectedGrid([]);
      setSelectedPieceId(null);
      setSelectedPieceIds(new Set());
    }

    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  function startMoving(event: React.PointerEvent, instanceId: string) {
    if (readOnly) return;
    setSelectedGrid([]);
    setFlexPoint(null);
    event.stopPropagation();
    event.preventDefault();
    setSelectedMeasurementIndex(null);

    const multiSelect = event.ctrlKey || event.metaKey || event.shiftKey;

    // CTRL/SHIFT clicking is selection only. It must never begin a drag.
    if (multiSelect) {
      setSelectedPieceIds((current) => {
        const next = new Set(current);

        if (next.has(instanceId)) {
          next.delete(instanceId);
        } else {
          next.add(instanceId);
        }

        return next;
      });
      setSelectedPieceId(instanceId);
      movingIdsRef.current = new Set();
      setMovingId(null);
      return;
    }

    const clickedPiece = placedPieces.find((piece) => piece.instanceId === instanceId);
    if (!clickedPiece || clickedPiece.locked) {
      setSelectedPieceId(instanceId);
      setSelectedPieceIds(new Set([instanceId]));
      movingIdsRef.current = new Set();
      setMovingId(null);
      return;
    }

    // Clicking an already-selected piece without CTRL/SHIFT starts moving
    // the whole current selection, just like a Windows multi-selection.
    const nextSelection = selectedPieceIds.has(instanceId)
      ? new Set(selectedPieceIds)
      : new Set([instanceId]);

    setSelectedPieceIds(nextSelection);
    setSelectedPieceId(instanceId);
    movingIdsRef.current = new Set(
      placedPieces
        .filter((piece) => nextSelection.has(piece.instanceId) && !piece.locked)
        .map((piece) => piece.instanceId)
    );
    // Capture the exact pre-move state. We only commit this snapshot to
    // undo history if the pointer movement actually changes a piece. This
    // makes a single-piece move and a multi-piece move one clean undo step.
    movingStartStateRef.current = placedPieces;
    movingDidChangeRef.current = false;
    // (a long flexible barrier or tape is held where it was picked up)
    const at = isFlexType(clickedPiece.type) ? pointToCanvas(event.clientX, event.clientY) : null;
    movingOffsetRef.current = at ? { x: at.x - clickedPiece.x, y: at.y - clickedPiece.y } : { x: 0, y: 0 };
    setMovingId(instanceId);
  }

  function addDirectionArrow() {
    if (readOnly) return;

    setDirectionArrow((current) =>
      current ?? { x: 50, y: 20, rotation: 0 }
    );
    setSaveMessage("");
  }

  function toggleStartLineMode() {
    if (readOnly) return;
    setStartLineMode((current) => !current);
    setArcMode(false);
    setFlexMode("");
    setMeasureMode(false);
    setGridMode(false);
    setMeasurementStart(null);
    setMeasurementCurrent(null);
    setMeasurementSnapPoint(null);
  }

  const trackSize = { length: safeLength, width: safeWidth };

  function toggleArcMode() {
    if (readOnly) return;
    setArcMode((current) => !current);
    setArcDraft(null);
    setFlexMode("");
    setMeasureMode(false);
    setStartLineMode(false);
    setGridMode(false);
    setMeasurementStart(null);
    setMeasurementCurrent(null);
    setMeasurementSnapPoint(null);
    clearSelection();
  }

  function toggleFlexMode(type: FlexType) {
    if (readOnly) return;
    setFlexMode((current) => (current === type ? "" : type));
    setFlexDraft(NO_FLEX);
    setArcMode(false);
    setArcDraft(null);
    setMeasureMode(false);
    setStartLineMode(false);
    setGridMode(false);
    setMeasurementStart(null);
    setMeasurementCurrent(null);
    setMeasurementSnapPoint(null);
    clearSelection();
  }

  /** The pointer in metres, kept on the track. */
  function pointOnTrack(clientX: number, clientY: number): CanvasPoint | null {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * safeLength,
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)) * safeWidth,
    };
  }

  /** Where the end of a curve snaps to: the end of another piece, or the edge of the track. `but` is the curve itself. */
  function snapArcEnd(at: CanvasPoint, but = ""): CanvasPoint | null {
    const nearest = (points: CanvasPoint[]) =>
      points
        .filter((p) => distanceBetween(at, p) <= 0.35)
        .reduce<CanvasPoint | null>((best, p) => (!best || distanceBetween(at, p) < distanceBetween(at, best) ? p : best), null);
    return (
      nearest(placedPieces.filter((p) => p.instanceId !== but && !isRound(p.type) && !hasNoEnds(p.type)).flatMap(getPieceEndpoints)) ??
      nearest([{ x: at.x, y: 0 }, { x: at.x, y: safeWidth }, { x: 0, y: at.y }, { x: safeLength, y: at.y }])
    );
  }

  /**
   * The bend for a curve from a to b pulled to a point: through the point, or
   * the one near it that carries straight on from a piece it joins.
   */
  function arcBendAt(a: CanvasPoint, b: CanvasPoint, at: CanvasPoint, but = "") {
    const bend = bendThrough(a, b, at);
    let best = { bend, smooth: false };
    let gap = SMOOTH_SNAP;
    for (const piece of placedPieces) {
      if (piece.instanceId === but || isRound(piece.type) || hasNoEnds(piece.type)) continue;
      for (const end of getPieceEndpoints(piece)) {
        for (const atEnd of [false, true]) {
          if (distanceBetween(end, atEnd ? b : a) > 0.02) continue;
          const smooth = smoothBend(a, b, pieceInward(piece, end), atEnd);
          if (Number.isFinite(smooth) && Math.abs(smooth - bend) <= gap) {
            gap = Math.abs(smooth - bend);
            best = { bend: smooth, smooth: true };
          }
        }
      }
    }
    return best;
  }

  /** A curve's place, from its ends (metres) and bend. */
  function arcFrom(a: CanvasPoint, b: CanvasPoint, bend: number) {
    const length = distanceBetween(a, b);
    return {
      ...metresToCanvasPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      length,
      rotation: normaliseRotation((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI),
      bend: cleanBend(Math.round(bend * 1000) / 1000, length),
    };
  }

  /** The curve being drawn, with the pointer here. */
  function arcDraftAt(event: React.PointerEvent): ArcDraft | null {
    const point = pointOnTrack(event.clientX, event.clientY);
    if (!point) return null;
    if (arcDraft?.a && arcDraft.b) return { ...arcDraft, snap: null, at: point, ...arcBendAt(arcDraft.a, arcDraft.b, point) };
    const snap = snapArcEnd(point);
    return { a: arcDraft?.a, bend: 0, smooth: false, snap, at: snap ?? point };
  }

  function clickArc(event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    const draft = arcDraftAt(event);
    if (readOnly || !draft || event.button !== 0) return;
    if (!draft.a) {
      setArcDraft({ ...draft, a: draft.at });
    } else if (!draft.b) {
      if (distanceBetween(draft.a, draft.at) >= ARC_MIN_LENGTH) setArcDraft({ ...draft, b: draft.at, snap: null });
    } else {
      const instanceId = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const piece: PlacedPiece = { id: "arc", type: "arc", instanceId, ...arcFrom(draft.a, draft.b, draft.bend) };
      recordHistory();
      setPlacedPieces((current) => [...current, piece]);
      setArcMode(false);
      setArcDraft(null);
      setSelectedPieceId(instanceId);
      setSelectedPieceIds(new Set([instanceId]));
      setSaveMessage("");
    }
  }

  function startArcDrag(event: React.PointerEvent<SVGCircleElement>, piece: PlacedPiece, handle: "a" | "b" | "apex") {
    if (readOnly || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    arcDragRef.current = { id: piece.instanceId, handle, shape: (piece.bend ?? 0) / Math.max(piece.length, 0.001), moved: false };
    setArcDragging({ id: piece.instanceId, smooth: false, snap: null });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  /** Drags a selected curve's end (keeping its shape) or apex. */
  function moveArcDrag(event: React.PointerEvent) {
    const drag = arcDragRef.current;
    const point = pointOnTrack(event.clientX, event.clientY);
    const piece = drag && placedPieces.find((p) => p.instanceId === drag.id);
    if (!drag || !point || !piece) return;
    let [a, b] = getPieceEndpoints(piece);
    let bend: number;
    let smooth = false;
    let snap: CanvasPoint | null = null;
    if (drag.handle === "apex") {
      ({ bend, smooth } = arcBendAt(a, b, point, piece.instanceId));
    } else {
      snap = snapArcEnd(point, piece.instanceId);
      if (drag.handle === "a") a = snap ?? point;
      else b = snap ?? point;
      if (distanceBetween(a, b) < ARC_MIN_LENGTH) return;
      bend = drag.shape * distanceBetween(a, b);
    }
    if (!drag.moved) recordHistory();
    drag.moved = true;
    const next = arcFrom(a, b, bend);
    setPlacedPieces((current) => current.map((p) => (p.instanceId === drag.id ? { ...p, ...next } : p)));
    setArcDragging({ id: drag.id, smooth, snap });
    setSaveMessage("");
  }

  function endArcDrag() {
    arcDragRef.current = null;
    setArcDragging(null);
  }

  /** Something written just outside a curve's apex, clear of the curve. */
  function arcLabel(piece: Omit<PlacedPiece, "id" | "instanceId">, text: string, colour?: string) {
    const { at, out } = arcApex(piece, safeLength, safeWidth);
    const place = metresToCanvasPoint(at);
    return (
      <span
        className="placed-length-canvas"
        style={{
          left: `${place.x}%`,
          top: `${place.y}%`,
          transform: `translate(calc(-50% + ${out.x.toFixed(4)} * (50% + 12px)), calc(-50% + ${out.y.toFixed(4)} * (50% + 12px)))`,
          ...(colour ? { color: colour, zIndex: 21 } : {}),
        }}
      >
        {text}
      </span>
    );
  }

  const arcNote = (piece: { type: string; length: number; bend?: number }, smooth: boolean) =>
    `${formatLength(pieceLength(piece))} · apex ${Math.abs(piece.bend ?? 0).toFixed(2)} m${smooth ? " · smooth" : ""}`;

  /** A placed curve: its line, its length and, when it's the piece selected, its handles. */
  function renderArc(piece: PlacedPiece) {
    const selected = selectedPieceIds.has(piece.instanceId);
    const colliding = validationEnabled && collidingPieceIds.includes(piece.instanceId);
    const line = piecePath(piece, safeLength, safeWidth).map((p) => `${p.x},${p.y}`).join(" ");
    const [a, b] = getPieceEndpoints(piece);
    const apex = arcApex(piece, safeLength, safeWidth).at;
    const idle = !measureMode && !startLineMode && !gridMode && !arcMode && !flexMode;
    const handles = selected && selectedPieceIds.size === 1 && !piece.locked && !readOnly && idle;
    const dragging = arcDragging?.id === piece.instanceId ? arcDragging : null;
    const spot = (p: CanvasPoint) => ({ left: `${(p.x / safeLength) * 100}%`, top: `${(p.y / safeWidth) * 100}%` });
    return (
      <Fragment key={piece.instanceId}>
        <svg
          className={`placed-arc ${selected ? "selected" : ""} ${colliding ? "collision" : ""} ${piece.locked ? "locked" : ""}`}
          viewBox={`0 0 ${safeLength} ${safeWidth}`}
          preserveAspectRatio="none"
        >
          {selected && <polyline className="placed-arc-glow" points={line} />}
          <polyline className="placed-arc-line" points={line} />
          {handles && <line className="placed-arc-chord" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />}
          <polyline className="placed-arc-hit" data-instance-id={piece.instanceId} points={line} onPointerDown={(event) => pressPiece(event, piece)} />
        </svg>
        {piece.locked && <span className="piece-lock-indicator" style={spot(apex)} aria-label="Locked">🔒</span>}
        {handles &&
          ([["a", a], ["b", b], ["apex", apex]] as const).map(([handle, p]) => (
            <svg key={handle} className={`placed-arc-handle ${handle}`} style={spot(p)} viewBox="-10 -10 20 20">
              <title>{handle === "apex" ? "Drag to bend the curve" : "Drag to move this end"}</title>
              <circle
                r={6}
                onPointerDown={(event) => startArcDrag(event, piece, handle)}
                onPointerMove={moveArcDrag}
                onPointerUp={endArcDrag}
                onPointerCancel={endArcDrag}
              />
            </svg>
          ))}
        {dragging
          ? arcLabel(piece, arcNote(piece, dragging.smooth), dragging.smooth ? "#22c55e" : "#ff8a1f")
          : arcLabel(piece, formatLength(pieceLength(piece)))}
        {dragging?.snap && <div className="snap-indicator" style={spot(dragging.snap)}><span></span></div>}
      </Fragment>
    );
  }

  /**
   * Where a point of a flexible barrier or tape snaps to, or null: the end of a
   * barrier close by. Masking tape lies level, upright or at 45 degrees when it's nearly so.
   */
  function snapFlex(type: FlexType, at: CanvasPoint, from?: CanvasPoint, but = ""): CanvasPoint | null {
    if (type === "tape") {
      if (!from || distanceBetween(at, from) < 0.1) return null;
      const way = Math.atan2(at.y - from.y, at.x - from.x);
      const straight = Math.round(way / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(way - straight) > (3 * Math.PI) / 180) return null;
      const far = distanceBetween(at, from);
      return { x: from.x + Math.cos(straight) * far, y: from.y + Math.sin(straight) * far };
    }
    return placedPieces
      .filter((p) => p.instanceId !== but && !isRound(p.type) && !hasNoEnds(p.type))
      .flatMap(getPieceEndpoints)
      .filter((p) => distanceBetween(at, p) <= FLEX_SNAP)
      .reduce<CanvasPoint | null>((best, p) => (!best || distanceBetween(at, p) < distanceBetween(at, best) ? p : best), null);
  }

  /** What a piece through these points is, or null: too few, or two on top of each other. */
  function flexFrom(type: FlexType, points: CanvasPoint[]) {
    const saved = savedFlex(type, points, safeLength, safeWidth);
    return saved && saved.pts.length === points.length * 2 ? saved : null;
  }

  /** Pixels to a metre on the screen now. */
  const pixelsPerMetre = () => (canvasRef.current?.getBoundingClientRect().width ?? 800) / safeLength;

  function moveFlexDraft(event: React.PointerEvent) {
    const at = pointOnTrack(event.clientX, event.clientY);
    if (!at || !flexMode) return;
    setFlexDraft((draft) => {
      const snap = snapFlex(flexMode, at, draft.points[draft.points.length - 1]);
      return { ...draft, at: snap ?? at, snap: flexMode === "tape" ? null : snap };
    });
  }

  function clickFlex(event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    const at = pointOnTrack(event.clientX, event.clientY);
    if (readOnly || !flexMode || !at || event.button !== 0) return;
    const { points } = flexDraft;
    const last = points[points.length - 1];
    if (last && distanceBetween(at, last) * pixelsPerMetre() <= 9) {
      finishFlex(points);
      return;
    }
    const next = [...points, snapFlex(flexMode, at, last) ?? at];
    if (next.length >= MOST_POINTS) finishFlex(next);
    else setFlexDraft({ points: next, at: null, snap: null });
  }

  /** Ends what's being drawn at the last point put down. */
  function finishFlex(points = flexDraft.points) {
    const saved = flexMode && flexFrom(flexMode, points);
    if (!flexMode || !saved) return;
    const instanceId = `${flexMode}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    recordHistory();
    setPlacedPieces((current) => [...current, { id: flexMode, type: flexMode, instanceId, ...saved }]);
    setFlexMode("");
    setFlexDraft(NO_FLEX);
    setSelectedPieceId(instanceId);
    setSelectedPieceIds(new Set([instanceId]));
    setSaveMessage("");
  }

  /** Takes back the last point put down. */
  const undoFlexPoint = () => setFlexDraft((draft) => ({ ...draft, points: draft.points.slice(0, -1) }));

  /** A press on one of a selected one's points, or (fresh) on a place between two, which makes a new one there. */
  function pressFlexPoint(event: React.PointerEvent, piece: PlacedPiece, index: number, fresh?: CanvasPoint) {
    if (readOnly || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    if (fresh) {
      const points = flexPoints(piece, safeLength, safeWidth);
      points.splice(index, 0, fresh);
      if (!changeFlex(piece, points)) return;
    }
    flexDragRef.current = { id: piece.instanceId, index, moved: !!fresh, x: event.clientX, y: event.clientY };
    setFlexPoint({ id: piece.instanceId, index });
  }

  /** Puts a piece through these points. (remember: a new step to undo) */
  function changeFlex(piece: PlacedPiece, points: CanvasPoint[], remember = true) {
    const saved = isFlexType(piece.type) && flexFrom(piece.type, points);
    if (!saved) return false;
    if (remember) recordHistory();
    setPlacedPieces((current) => current.map((p) => (p.instanceId === piece.instanceId ? { ...p, ...saved } : p)));
    setSaveMessage("");
    return true;
  }

  function dragFlexPoint(clientX: number, clientY: number) {
    const drag = flexDragRef.current;
    const at = pointOnTrack(clientX, clientY);
    const piece = drag && placedPieces.find((p) => p.instanceId === drag.id);
    if (!drag || !at || !piece || !isFlexType(piece.type)) return;
    if (!drag.moved && Math.hypot(clientX - drag.x, clientY - drag.y) < 3) return;
    const points = flexPoints(piece, safeLength, safeWidth);
    const snap = snapFlex(piece.type, at, points[drag.index > 0 ? drag.index - 1 : 1], piece.instanceId);
    points[drag.index] = snap ?? at;
    if (changeFlex(piece, points, !drag.moved)) drag.moved = true;
    setFlexSnap(piece.type === "tape" ? null : snap);
  }

  /** Takes out one of its points; the last but one takes the whole piece. */
  function deleteFlexPoint(piece: PlacedPiece, index: number) {
    if (readOnly || piece.locked) return;
    setFlexPoint(null);
    const points = flexPoints(piece, safeLength, safeWidth);
    if (points.length <= 2) {
      recordHistory();
      setPlacedPieces((current) => current.filter((p) => p.instanceId !== piece.instanceId));
      clearSelection();
      setSaveMessage("");
      return;
    }
    points.splice(index, 1);
    changeFlex(piece, points);
  }

  const onScreen = (p: CanvasPoint) => ({ left: `${(p.x / safeLength) * 100}%`, top: `${(p.y / safeWidth) * 100}%` });
  const asLine = (points: CanvasPoint[]) => points.map((p) => `${p.x},${p.y}`).join(" ");

  /** What's written beside a piece drawn through points. */
  const flexNote = (type: string, length: number, line: CanvasPoint[]) => (isDots(type) ? dotsNote(dotsAlong(line).length) : formatLength(length));

  /** A flexible barrier in its red and white bands, a strip of tape, or a curve of dots. */
  const flexLines = (type: string, line: CanvasPoint[]) => isDots(type) ? (
    <g className="placed-dots" fill={dotPaint(type).fill} stroke={dotPaint(type).edge}>
      {dotsAlong(line).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={CURVE_DOT / 2} />)}
    </g>
  ) : (    <>
      <polyline className={`placed-${type}-edge`} points={asLine(line)} />
      <polyline className={`placed-${type}-line`} points={asLine(line)} />
      {type === "flex" && <polyline className="placed-flex-bands" points={asLine(line)} />}
    </>
  );

  /** A placed flexible barrier or strip of tape and, when it's the piece selected, its points. */
  function renderFlex(piece: PlacedPiece) {
    const line = piecePath(piece, safeLength, safeWidth);
    const selected = selectedPieceIds.has(piece.instanceId);
    const outside = validationEnabled && boundaryViolationIds.has(piece.instanceId);
    const idle = !measureMode && !startLineMode && !gridMode && !arcMode && !flexMode;
    const handles = selected && selectedPieceIds.size === 1 && !piece.locked && !readOnly && idle;
    const points = handles ? flexPoints(piece, safeLength, safeWidth) : [];
    const middles = handles && points.length < MOST_POINTS ? middlesOf(piece.type, points) : [];
    const scale = pixelsPerMetre();
    // Smaller dots when they're close together on the screen.
    const closest = Math.min(...points.slice(1).map((p, i) => distanceBetween(p, points[i]) * scale));
    const size = Math.min(7.5, Math.max(4, closest * 0.42));
    const middle = line[Math.floor(line.length / 2)];
    return (
      <Fragment key={piece.instanceId}>
        <svg
          className={`placed-arc placed-${piece.type} ${selected ? "selected" : ""} ${outside ? "outside" : ""} ${piece.locked ? "locked" : ""}`}
          viewBox={`0 0 ${safeLength} ${safeWidth}`}
          preserveAspectRatio="none"
        >
          {selected && <polyline className="placed-arc-glow" points={asLine(line)} />}
          {flexLines(piece.type, line)}
          <polyline className="placed-arc-hit" data-instance-id={piece.instanceId} points={asLine(line)} onPointerDown={(event) => pressPiece(event, piece)} />
        </svg>
        {piece.locked && <span className="piece-lock-indicator" style={onScreen(middle)} aria-label="Locked">🔒</span>}
        {middles.map((p, i) => distanceBetween(points[i], points[i + 1]) * scale >= 34 && (
          <svg key={`new-${i}`} className="placed-arc-handle between" style={onScreen(p)} viewBox="-10 -10 20 20">
            <title>Drag to add a point here</title>
            <circle r={4} onPointerDown={(event) => pressFlexPoint(event, piece, i + 1, p)} />
          </svg>
        ))}
        {points.map((p, i) => (
          <svg
            key={i}
            className={`placed-arc-handle point ${flexPoint?.id === piece.instanceId && flexPoint.index === i ? "picked" : ""}`}
            style={onScreen(p)}
            viewBox="-10 -10 20 20"
          >
            <title>Drag to move this point. Right-click takes it out</title>
            <circle
              r={size}
              onPointerDown={(event) => pressFlexPoint(event, piece, i)}
              onContextMenu={(event) => {
                event.preventDefault();
                deleteFlexPoint(piece, i);
              }}
            />
          </svg>
        ))}
        {handles && (
          <div className="arc-hint">
            {`${flexNote(piece.type, piece.length, line)}${isDots(piece.type) ? ", 10 mm apart" : " long"}. Drag a dot to move that point, or a small one to add another. Right-click a dot to take it out`}
          </div>
        )}
        {!isTape(piece.type) && !selected && (
          <span className="placed-length-canvas flex-length" style={onScreen(flexLabelAt(line, isDots(piece.type) ? 0.2 + 30 / scale : 22 / scale))}>{flexNote(piece.type, piece.length, line)}</span>
        )}
        {handles && flexSnap && <div className="snap-indicator" style={onScreen(flexSnap)}><span></span></div>}
      </Fragment>
    );
  }

  /** The flexible barrier or tape being drawn, and what to do next. */
  function renderFlexDraft(type: FlexType) {
    const { points, at, snap } = flexDraft;
    const last = points[points.length - 1];
    const ahead = last && at && distanceBetween(last, at) >= 0.03 ? [...points, at] : points;
    const saved = flexFrom(type, ahead);
    const what = isTape(type) ? "tape" : isDots(type) ? "curve of dots" : "barrier";
    return (
      <>
        <div className="arc-hint">
          {points.length === 0
            ? `Click where the ${what} starts`
            : points.length === 1
              ? "Click each point it goes through"
              : "Click the next point, or the last one again to finish (or press Enter). Right-click takes one back"}
        </div>
        {saved && (
          <svg className={`placed-arc placed-${type} selected`} viewBox={`0 0 ${safeLength} ${safeWidth}`} preserveAspectRatio="none">
            {flexLines(type, piecePath({ type, ...saved }, safeLength, safeWidth))}
          </svg>
        )}
        {saved && (
          <span className="placed-length-canvas label-above" style={{ ...onScreen(ahead[ahead.length - 1]), marginTop: -14, zIndex: 21 }}>
            {flexNote(type, saved.length, piecePath({ type, ...saved }, safeLength, safeWidth))}
          </span>
        )}
        {points.map((p, i) => <div key={i} className="measurement-start-marker" style={onScreen(p)} />)}
        {snap && <div className="snap-indicator" style={onScreen(snap)}><span></span></div>}
        <div
          aria-label={`Draw the ${what}`}
          style={{ position: "absolute", inset: 0, zIndex: 22, cursor: "crosshair", touchAction: "none" }}
          onPointerMove={moveFlexDraft}
          onPointerDown={clickFlex}
          onContextMenu={(event) => {
            event.preventDefault();
            undoFlexPoint();
          }}
        />
      </>
    );
  }

  /** A press on a placed piece: measuring or drawing the start line on it, else moving it. */
  function pressPiece(event: React.PointerEvent, piece: PlacedPiece) {
    if (measureMode || startLineMode) {
      event.stopPropagation();

      const measurementPoint = getMeasurementPoint(
        event.clientX,
        event.clientY,
        piece
      );

      if (!measurementPoint) return;

      if (!measurementStart) {
        setMeasurementStart(measurementPoint);
        setMeasurementCurrent(measurementPoint);
        setMeasurementSnapPoint(measurementPoint);
        return;
      }

      if (startLineMode) {
        if (distanceBetween(measurementStart, measurementPoint) < 0.2) return;
        recordHistory();
        setStartLine(orientStartLine(measurementStart, measurementPoint, directionArrow));
        setStartLineMode(false);
        setMeasurementStart(null);
        setMeasurementCurrent(null);
        setMeasurementSnapPoint(null);
        setSaveMessage("");
        return;
      }

      const distance = distanceBetween(
        measurementStart,
        measurementPoint
      );

      recordHistory();

      setMeasurements((current) => [
        ...current,
        {
          start: measurementStart,
          end: measurementPoint,
          distance,
        },
      ]);

      setMeasurementStart(null);
      setMeasurementCurrent(null);
      setMeasurementSnapPoint(null);
      setSelectedMeasurementIndex(null);
      return;
    }

    startMoving(event, piece.instanceId);
  }

  /** The curve being drawn, and what to do next. */
  function renderArcDraft() {
    const spot = (p: CanvasPoint) => ({ left: `${(p.x / safeLength) * 100}%`, top: `${(p.y / safeWidth) * 100}%` });
    const { a, b, at, snap, bend, smooth } = arcDraft ?? { at: null, snap: null, bend: 0, smooth: false };
    const piece = a && b ? { type: "arc" as const, ...arcFrom(a, b, bend) } : null;
    const line = piece ? piecePath(piece, safeLength, safeWidth) : a && at ? [a, at] : [];
    return (
      <>
        <div className="arc-hint">
          {!a ? "Click where the curve starts (it snaps to the end of a piece)" : !b ? "Click where it ends" : "Move the mouse to bend it, then click to finish"}
        </div>
        {line.length > 1 && (
          <svg className="placed-arc selected" viewBox={`0 0 ${safeLength} ${safeWidth}`} preserveAspectRatio="none">
            <polyline className="placed-arc-glow" points={line.map((p) => `${p.x},${p.y}`).join(" ")} />
            <polyline className="placed-arc-line" points={line.map((p) => `${p.x},${p.y}`).join(" ")} />
            {a && b && <line className="placed-arc-chord" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />}
          </svg>
        )}
        {piece && arcLabel(piece, arcNote(piece, smooth), smooth ? "#22c55e" : "#ff8a1f")}
        {a && !b && at && distanceBetween(a, at) > 0.01 && (
          <span className="placed-length-canvas label-above" style={{ ...spot({ x: (a.x + at.x) / 2, y: (a.y + at.y) / 2 }), marginTop: -8, color: "#ff8a1f", zIndex: 21 }}>
            {distanceBetween(a, at).toFixed(2)} m
          </span>
        )}
        {[a, b].map((p, i) => p && <div key={i} className="measurement-start-marker" style={spot(p)} />)}
        {snap && <div className="snap-indicator" style={spot(snap)}><span></span></div>}
        <div
          aria-label="Draw the curve"
          style={{ position: "absolute", inset: 0, zIndex: 22, cursor: "crosshair", touchAction: "none" }}
          onPointerMove={(event) => setArcDraft(arcDraftAt(event))}
          onPointerDown={clickArc}
        />
      </>
    );
  }

  function toggleGridMode() {
    if (readOnly) return;
    setGridMode((current) => !current);
    setGridPointer(null);
    setMeasureMode(false);
    setStartLineMode(false);
    setArcMode(false);
    setFlexMode("");
    setMeasurementStart(null);
    setMeasurementCurrent(null);
    setMeasurementSnapPoint(null);
  }

  /** The positions a click at this point would add. */
  function gridRowAt(point: CanvasPoint) {
    const count = Math.min(MAX_GRID, Math.max(1, Math.round(Number(gridCount)) || 1));
    const spacing = Math.min(10, Math.max(0.5, Number(gridSpacing) || 1.1));
    return gridRow(gridPositions.length, point, gridRotation(startLine, directionArrow), count, spacing, trackSize);
  }

  /** Sets the grid after a change, in its order, with these of its positions selected. */
  function applyGrid(grid: DriveGridPosition[], selected: number[]) {
    const order = gridOrder(grid);
    setGridPositions(order.map((i) => grid[i]));
    setSelectedGrid(selected.map((i) => order.indexOf(i)));
  }

  function placeGrid(event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    const point = getMeasurementPoint(event.clientX, event.clientY);
    const row = point ? gridRowAt(point) : [];
    if (readOnly || row.length === 0) return;
    recordHistory();
    clearSelection();
    applyGrid([...gridPositions, ...row], row.map((_, i) => gridPositions.length + i));
    setGridMode(false);
    setGridPointer(null);
    setSaveMessage("");
  }

  function rotateSelectedGrid(direction: -1 | 1) {
    if (readOnly || selectedGrid.length === 0) return;
    recordHistory();
    applyGrid(rotateGrid(gridPositions, selectedGrid, direction * getRotationStep(), trackSize), selectedGrid);
    setSaveMessage("");
  }

  function flipSelectedGrid() {
    if (readOnly || gridPositions.length === 0) return;
    recordHistory();
    applyGrid(flipGrid(gridPositions, selectedGrid.length > 0 ? selectedGrid : gridPositions.map((_, i) => i)), selectedGrid);
    setSaveMessage("");
  }

  function deleteSelectedGrid() {
    if (readOnly || selectedGrid.length === 0) return;
    recordHistory();
    applyGrid(gridPositions.filter((_, i) => !selectedGrid.includes(i)), []);
    setSaveMessage("");
  }

  function startMovingGrid(event: React.PointerEvent<SVGGElement>, index: number) {
    if (readOnly || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const already = selectedGrid.includes(index);
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      // Only selects.
      clearSelection();
      setSelectedMeasurementIndex(null);
      setSelectedGrid(already ? selectedGrid.filter((i) => i !== index) : [...selectedGrid, index]);
      return;
    }
    const point = getMeasurementPoint(event.clientX, event.clientY);
    if (!point) return;
    const ids = already ? selectedGrid : [index];
    clearSelection();
    setSelectedMeasurementIndex(null);
    setSelectedGrid(ids);
    gridDragRef.current = { at: point, hit: index, ids, start: gridPositions, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveGridDrag(event: React.PointerEvent<SVGGElement>) {
    const drag = gridDragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!drag || !rect) return;
    // (Not getMeasurementPoint: the pointer may be past the track's edge.)
    const dx = ((event.clientX - rect.left) / rect.width) * safeLength - drag.at.x;
    const dy = ((event.clientY - rect.top) / rect.height) * safeWidth - drag.at.y;
    if (!drag.moved && (Math.hypot(dx, dy) / safeLength) * rect.width < 4) return;
    if (!drag.moved) recordHistory();
    drag.moved = true;
    setGridPositions(moveGrid(drag.start, drag.ids, dx, dy, trackSize));
  }

  function endGridDrag() {
    const drag = gridDragRef.current;
    gridDragRef.current = null;
    if (!drag) return;
    if (drag.moved) {
      applyGrid(gridPositions, drag.ids);
      setSaveMessage("");
    } else setSelectedGrid([drag.hit]); // a plain click on one of several
  }

  function flipStartLine() {
    if (readOnly || !startLine) return;
    recordHistory();
    setStartLine({ a: startLine.b, b: startLine.a });
    setSaveMessage("");
  }

  function deleteStartLine() {
    if (readOnly || !startLine) return;
    recordHistory();
    setStartLine(null);
    setStartLineMode(false);
    setSaveMessage("");
  }

  function deleteDirectionArrow() {
    if (readOnly || !directionArrow) return;
    setDirectionArrow(null);
    directionArrowDragRef.current = null;
    setSaveMessage("");
  }

  function rotateDirectionArrow(direction: -1 | 1) {
    if (readOnly || !directionArrow) return;
    setDirectionArrow((current) =>
      current
        ? { ...current, rotation: normaliseRotation(current.rotation + direction * 45) }
        : current
    );
    setSaveMessage("");
  }

  function startMovingDirectionArrow(event: React.PointerEvent) {
    if (readOnly || !directionArrow) return;
    event.stopPropagation();
    event.preventDefault();

    const point = pointToCanvas(event.clientX, event.clientY);
    if (!point) return;

    setDirectionArrow((current) => current);
    directionArrowDragRef.current = {
      offsetX: point.x - directionArrow.x,
      offsetY: point.y - directionArrow.y,
    };
  }

  function recordHistory() {
  setUndoStack((current) => [
    ...current,
    {
      placedPieces,
      measurements,
      startLine,
      gridPositions,
    },
  ]);
  setRedoStack([]);
}

function getRotationStep() {
  if (angleSnapMode === "22.5") return 22.5;
  if (angleSnapMode === "infinite") return 1;
  return 45;
}

function rotateSelected(direction: -1 | 1) {
  if (readOnly || selectedPieceIds.size === 0) return;

  const selectedPieces = placedPieces.filter((piece) =>
    selectedPieceIds.has(piece.instanceId) && !piece.locked
  );

  if (selectedPieces.length === 0) return;

  const rotationStep = getRotationStep();
  recordHistory();

  // A multi-selection behaves as one object: rotate every selected piece
  // around the centre of the selection while preserving each piece's
  // position relative to the rest of the group.
  if (selectedPieces.length === 1) {
    const selectedId = selectedPieces[0].instanceId;

    setPlacedPieces((current) =>
      current.map((piece) =>
        piece.instanceId === selectedId
          ? {
              ...piece,
              rotation: normaliseRotation(piece.rotation + direction * rotationStep),
            }
          : piece
      )
    );
    return;
  }

  // IMPORTANT: x/y are stored as percentages of the track canvas, but the
  // canvas represents a real-world rectangle whose length and width are not
  // necessarily equal. Rotate the group in metres, not percentage space, so
  // distances between connected endpoints are preserved at every angle.
  const selectedCentres = selectedPieces.map((piece) => ({
    piece,
    x: (piece.x / 100) * safeLength,
    y: (piece.y / 100) * safeWidth,
  }));

  const centreX =
    selectedCentres.reduce((sum, item) => sum + item.x, 0) /
    selectedCentres.length;
  const centreY =
    selectedCentres.reduce((sum, item) => sum + item.y, 0) /
    selectedCentres.length;

  const angle = (direction * rotationStep * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  setPlacedPieces((current) =>
    current.map((piece) => {
      if (!selectedPieceIds.has(piece.instanceId)) return piece;

      const centre = selectedCentres.find(
        (item) => item.piece.instanceId === piece.instanceId
      );

      if (!centre) return piece;

      const offsetX = centre.x - centreX;
      const offsetY = centre.y - centreY;

      const rotatedX = centreX + offsetX * cos - offsetY * sin;
      const rotatedY = centreY + offsetX * sin + offsetY * cos;

      return {
        ...piece,
        x: (rotatedX / safeLength) * 100,
        y: (rotatedY / safeWidth) * 100,
        rotation: normaliseRotation(piece.rotation + direction * rotationStep),
      };
    })
  );
}

function setSelectedPieceRotation(deltaOrAbsolute: number, absolute = false) {
  if (readOnly || !selectedPiece || selectedPiece.locked || selectedPieceIds.size !== 1) return;

  const nextRotation = normaliseRotation(
    absolute ? deltaOrAbsolute : selectedPiece.rotation + deltaOrAbsolute
  );

  if (Math.abs(selectedPiece.rotation - nextRotation) < 0.000001) return;

  recordHistory();
  setPlacedPieces((current) =>
    current.map((piece) =>
      piece.instanceId === selectedPiece.instanceId
        ? { ...piece, rotation: nextRotation }
        : piece
    )
  );
  setSaveMessage("");
}

function adjustInfiniteRotation(direction: -1 | 1) {
  if (angleSnapMode !== "infinite") return;
  setSelectedPieceRotation(direction);
}

function changeSelectedLength(direction: -1 | 1) {
  if (
    readOnly ||
    !selectedPieceId ||
    !selectedPiece ||
    selectedPiece.locked ||
selectedPiece.type === "yellow-marker" ||
selectedPiece.type === "red-marker" ||
isFlexType(selectedPiece.type) ||
    availableLengths.length === 0
  ) {
    return;
  }

    const currentIndex = availableLengths.findIndex(
      (length) => Math.abs(length - selectedPiece.length) < 0.000001
    );

    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const nextIndex = Math.max(
  0,
  Math.min(availableLengths.length - 1, safeIndex + direction)
);

recordHistory();

setPlacedPieces((current) =>
      current.map((piece) =>
        piece.instanceId === selectedPieceId
          ? { ...piece, length: availableLengths[nextIndex] }
          : piece
      )
    );
  }

function duplicateSelected() {
  if (readOnly || selectedPieceIds.size === 0) return;

  const selectedPieces = placedPieces.filter((piece) =>
    selectedPieceIds.has(piece.instanceId) && !piece.locked
  );

  if (selectedPieces.length === 0) return;

  const duplicateOffsetX = 2;
  const duplicateOffsetY = 2;

  const duplicatedPieces = selectedPieces.map((piece) => ({
    ...piece,
    instanceId: `${piece.type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    x: Math.min(100, Math.max(0, piece.x + (duplicateOffsetX / safeLength) * 100)),
    y: Math.min(100, Math.max(0, piece.y + (duplicateOffsetY / safeWidth) * 100)),
  }));

  setPlacedPieces((current) => [...current, ...duplicatedPieces]);
  setSelectedPieceId(duplicatedPieces[0].instanceId);
  setSelectedPieceIds(new Set(duplicatedPieces.map((piece) => piece.instanceId)));
  setSaveMessage('');
}

function toggleLockSelected() {
  if (readOnly || selectedPieceIdsRef.current.size === 0) return;

  const selectedPieces = placedPieces.filter((piece) =>
    selectedPieceIdsRef.current.has(piece.instanceId)
  );

  if (selectedPieces.length === 0) return;

  const shouldUnlock = selectedPieces.every((piece) => piece.locked);
  recordHistory();

  setPlacedPieces((current) =>
    current.map((piece) =>
      selectedPieceIdsRef.current.has(piece.instanceId)
        ? { ...piece, locked: !shouldUnlock }
        : piece
    )
  );
  setSaveMessage("");
}

function deleteSelected() {
  const idsToDelete = new Set(
    placedPieces
      .filter(
        (piece) =>
          selectedPieceIdsRef.current.has(piece.instanceId) && !piece.locked
      )
      .map((piece) => piece.instanceId)
  );

  if (readOnly || idsToDelete.size === 0) return;

  recordHistory();

  setPlacedPieces((current) =>
    current.filter((piece) => !idsToDelete.has(piece.instanceId))
  );

  setSelectedPieceId(null);
  selectedPieceIdsRef.current = new Set();
  setSelectedPieceIds(new Set());
  setMovingId(null);
  movingIdsRef.current = new Set();
  setSaveMessage('');
}

function deleteSelectedMeasurement() {
  if (readOnly || selectedMeasurementIndex === null) return;
  if (!measurements[selectedMeasurementIndex]) return;

  recordHistory();
  setMeasurements((current) =>
    current.filter((_, index) => index !== selectedMeasurementIndex)
  );
  setSelectedMeasurementIndex(null);
  setSaveMessage("");
}

function undo() {
  if (readOnly || undoStack.length === 0) return;

  const previousState = undoStack[undoStack.length - 1];

  setUndoStack((current) => current.slice(0, -1));
  setRedoStack((current) => [
    ...current,
    { placedPieces, measurements, startLine, gridPositions },
  ]);
  setPlacedPieces(previousState.placedPieces);
  setMeasurements(previousState.measurements);
  setStartLine(previousState.startLine);
  setGridPositions(previousState.gridPositions);
  setSelectedGrid([]);
  setSelectedPieceId(null);
  setSelectedPieceIds(new Set());
}

function redo() {
  if (readOnly || redoStack.length === 0) return;

  const nextState = redoStack[redoStack.length - 1];

  setRedoStack((current) => current.slice(0, -1));
  setUndoStack((current) => [
    ...current,
    { placedPieces, measurements, startLine, gridPositions },
  ]);
  setPlacedPieces(nextState.placedPieces);
  setMeasurements(nextState.measurements);
  setStartLine(nextState.startLine);
  setGridPositions(nextState.gridPositions);
  setSelectedGrid([]);
  setSelectedPieceId(null);
}

useEffect(() => {
  function handleKeyboardShortcut(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const tagName = target?.tagName?.toLowerCase();
    const isTextEntry =
      tagName === "input" ||
      tagName === "textarea" ||
      tagName === "select" ||
      target?.isContentEditable === true;

    if (!driveOpen && !isTextEntry && !event.ctrlKey && !event.metaKey && !event.altKey && zoomKey(event.key)) {
      event.preventDefault();
      zoomByRef.current(zoomKey(event.key) > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
      return;
    }

    if (driveOpen || isTextEntry || readOnly || movingId !== null || draggingPiece !== null) {
      return;
    }

    const isModifierPressed = event.ctrlKey || event.metaKey;

    if (isModifierPressed && !event.shiftKey && event.key.toLowerCase() === "z") {
      if (undoStack.length === 0) return;
      event.preventDefault();
      undo();
      return;
    }

    if (
      (isModifierPressed && event.key.toLowerCase() === "y") ||
      (event.metaKey && event.shiftKey && event.key.toLowerCase() === "z")
    ) {
      if (redoStack.length === 0) return;
      event.preventDefault();
      redo();
      return;
    }

    if (!isModifierPressed && event.key.toLowerCase() === "l") {
      if (selectedPieceIdsRef.current.size === 0) return;
      event.preventDefault();
      toggleLockSelected();
      return;
    }

    if (event.key === "Escape" && arcMode) {
      setArcMode(false);
      setArcDraft(null);
      return;
    }

    if (flexMode) {
      if (event.key === "Escape") {
        setFlexMode("");
        setFlexDraft(NO_FLEX);
      } else if (event.key === "Enter") {
        event.preventDefault();
        finishFlex();
      } else if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        undoFlexPoint();
      }
      return;
    }

    if ((event.key === "Delete" || event.key === "Backspace") && flexPoint && selectedPieceIds.size === 1 && selectedPieceIds.has(flexPoint.id)) {
      const piece = placedPieces.find((p) => p.instanceId === flexPoint.id);
      if (piece && !piece.locked && flexPoint.index < (piece.pts?.length ?? 0) / 2) {
        event.preventDefault();
        deleteFlexPoint(piece, flexPoint.index);
        return;
      }
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      if (selectedMeasurementIndex !== null) {
        event.preventDefault();
        deleteSelectedMeasurement();
        return;
      }
      if (selectedGrid.length > 0) {
        event.preventDefault();
        deleteSelectedGrid();
        return;
      }
      if (selectedPieceIdsRef.current.size === 0) return;
      event.preventDefault();
      deleteSelected();
      return;
    }

    if (selectedGrid.length > 0 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      rotateSelectedGrid(event.key === "ArrowLeft" ? -1 : 1);
      return;
    }

    if (event.key === "ArrowLeft") {
      if (selectedPieceIdsRef.current.size === 0) return;
      event.preventDefault();
      rotateSelected(-1);
      return;
    }

    if (event.key === "ArrowRight") {
      if (selectedPieceIdsRef.current.size === 0) return;
      event.preventDefault();
      rotateSelected(1);
      return;
    }

    if (event.key === "ArrowUp") {
      if (!selectedPieceId) return;
      event.preventDefault();
      changeSelectedLength(1);
      return;
    }

    if (event.key === "ArrowDown") {
      if (!selectedPieceId) return;
      event.preventDefault();
      changeSelectedLength(-1);
    }
  }

  window.addEventListener("keydown", handleKeyboardShortcut);

  return () => {
    window.removeEventListener("keydown", handleKeyboardShortcut);
  };
}, [
  driveOpen,
  arcMode,
  flexMode,
  flexDraft,
  flexPoint,
  readOnly,
  movingId,
  draggingPiece,
  selectedPieceId,
  selectedMeasurementIndex,
  undoStack.length,
  redoStack.length,
  measurements,
  startLine,
  gridPositions,
  selectedGrid,
  placedPieces,
  selectedPieceIds,
  selectedPieceIdsRef,
  selectedPiece,
  availableLengths,
  angleSnapMode,
  safeLength,
  safeWidth,
]);

/** Your username as it is now: it can be chosen while the designer is open,
 *  and the rules refuse a track with any other. */
async function currentUsername(currentUser: User) {
  const profile = await ensureUserProfile(currentUser);
  const name = profile.username ?? (currentUser.displayName?.trim() || "Racer");
  setUserUsername(name);
  return name;
}

async function copyPublicTrack() {
  if (!user || !readOnly || !trackId || copying) return;

  setCopying(true);
  setSaveMessage("");

  try {
    const ownerUsername = await currentUsername(user);
    const copiedTrack = await addDoc(
      collection(db, "trackDesigns"),
      {
        ownerId: user.uid,
        ownerName: user.displayName || "",
        ownerUsername,
        name: `${designName.trim() || "Untitled Track"} (Copy)`,
        trackLength: safeLength,
        trackWidth: safeWidth,
        rostrum,
        rostrumHeight,
        ...(hall ? { hall } : {}),
        ...(hallTurned ? { hallTurned } : {}),
        ...(hallMargins ? { hallMargins } : {}),
        ...(hallBoards ? { hallBoards } : {}),
        pitTables,
        viewPoints,
        trackSetId: selectedSetId,
        placedPieces,
        measurements,
        directionArrow,
        startLine,
        gridPositions,
        visibility: "private",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
    );

    window.location.href = `/designer?track=${copiedTrack.id}`;
  } catch (copyError) {
    console.error(copyError);
    setSaveMessage("Unable to copy this public track. Please try again.");
    setCopying(false);
  }
}

async function setTrackOfficialStatus(nextValue: boolean) {
  if (!user || !trackId || officialUpdating) return;

  const selectedClubId = userRole === "clubRep" ? userClubId : officialClubId;
  if (nextValue && !selectedClubId) {
    setSaveMessage(userRole === "clubRep" ? "Your Club Rep account is not assigned to a club." : "Select a club before marking this track official.");
    return;
  }
  if (nextValue && userRole === "clubRep" && selectedClubId !== userClubId) {
    setSaveMessage("A Club Rep can only publish official tracks for their assigned club.");
    return;
  }

  const selectedClubName = selectedClubId
    ? clubs.find((club) => club.id === selectedClubId)?.name || officialClubName
    : "";

  setOfficialUpdating(true);
  setSaveMessage("");
  try {
    await updateDoc(doc(db, "trackDesigns", trackId), {
      officialClubTrack: nextValue,
      officialClubId: nextValue ? selectedClubId : null,
      officialClubName: nextValue ? selectedClubName || null : null,
      officialClubTrackBy: nextValue ? user.uid : null,
      officialClubTrackAt: nextValue ? serverTimestamp() : null,
      visibility: nextValue ? "public" : trackVisibility,
      updatedAt: serverTimestamp(),
    });
    setOfficialClubTrack(nextValue);
    setOfficialClubId(nextValue ? selectedClubId : null);
    setOfficialClubName(nextValue ? selectedClubName : "");
    if (nextValue) setTrackVisibility("public");
    setSaveMessage(nextValue ? `Track marked official for ${selectedClubName || "the selected club"}.` : "Official track status removed.");
  } catch (error) {
    console.error(error);
    setSaveMessage("Unable to change official track status. Please try again.");
  } finally {
    setOfficialUpdating(false);
  }
}

async function saveTrackDesign() {
  if (!user) {
    setSaveMessage("Please log in before saving a track design.");
    return;
  }

  const trimmedName = designName.trim();

  if (!trimmedName) {
    setSaveMessage("Please enter a name for your track design.");
    return;
  }

  if (!selectedSetId || !selectedSet) {
    setSaveMessage(
      loading
        ? "Your track sets are still loading. Please try again in a moment."
        : "Please select a track set before saving, under Available pieces: one of yours, or a public one."
    );
    return;
  }

  if (readOnly) {
    setSaveMessage(
      "This is a public track and can only be viewed here. Make a copy to edit it."
    );
    return;
  }

  const selectedOfficialClubId = officialClubTrack
    ? (officialClubId ?? (userRole === "clubRep" ? userClubId : null))
    : null;
  if (officialClubTrack && !selectedOfficialClubId) {
    setSaveMessage(
      userRole === "clubRep"
        ? "Your Club Rep account must be assigned to a club before it can publish an official track."
        : "Select a club for this official track."
    );
    return;
  }

  const selectedOfficialClubName = selectedOfficialClubId
    ? clubs.find((club) => club.id === selectedOfficialClubId)?.name || officialClubName
    : "";

  setSaving(true);
  setSaveMessage("");

  try {
    const ownerUsername = await currentUsername(user);
    const batch = writeBatch(db); // the track and any copied set: both are saved, or neither

    // Somebody else's track set: the track is saved with your own copy of it.
    let trackSetId = selectedSetId;
    let copiedSetName = "";
    if (isShared(selectedSet, user.uid)) {
      const mine = copyOf(selectedSet, trackSets, user.uid);
      if (mine) {
        trackSetId = mine.id;
      } else {
        const setRef = doc(collection(db, "trackSets"));
        const copy = copiedSet(selectedSet, { uid: user.uid, name: user.displayName || "", username: ownerUsername }, () => crypto.randomUUID());
        batch.set(setRef, { ...copy, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        trackSetId = setRef.id;
        copiedSetName = copy.name;
      }
    }

    const trackData = {
      ownerId: user.uid,
      ownerName: user.displayName || "",
      ownerUsername,
      name: trimmedName,
      trackLength: safeLength,
      trackWidth: safeWidth,
      rostrum,
      rostrumHeight,
      hall,
      hallTurned,
      ...(hallMargins ? { hallMargins } : {}),
      ...(hallBoards ? { hallBoards } : {}),
      pitTables,
      viewPoints,
      trackSetId,
      placedPieces,
      measurements,
      directionArrow,
      startLine,
      gridPositions,
      visibility: officialClubTrack ? "public" : trackVisibility,
      ...(trackId
        ? {}
        : {
            officialClubTrack,
            officialClubId: selectedOfficialClubId,
            officialClubName: selectedOfficialClubName || null,
            officialClubTrackBy: officialClubTrack ? user.uid : null,
            officialClubTrackAt: officialClubTrack ? serverTimestamp() : null,
          }),
      updatedAt: serverTimestamp(),
      ...(trackId && (trackVisibility === "public" || officialClubTrack) ? { ownerEmail: deleteField() } : {}),
    };

    if (trackId) {
      batch.update(doc(db, "trackDesigns", trackId), trackData);
      await batch.commit();
    } else {
      const newTrack = doc(collection(db, "trackDesigns"));
      batch.set(newTrack, { ...trackData, createdAt: serverTimestamp() });
      await batch.commit();
      setTrackId(newTrack.id);
    }

    setSelectedSetId(trackSetId);
    setSavedTrackSetId(trackSetId);
    setTrackSetFallbackNotice("");
    setSaveMessage(
      (trackId ? "Track changes saved successfully." : "Track design saved successfully.") +
        (copiedSetName ? ` The track set was added to My Track Sets as "${copiedSetName}".` : "")
    );
  } catch (saveError) {
    console.error(saveError);
    setSelectedSetId(selectedSetId);
    setSaveMessage("Unable to save the track design. Please try again.");
  } finally {
    setSaving(false);
  }
}
  
  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      if (draggingPiece) updateDragPreview(event.clientX, event.clientY);
      if (flexDragRef.current) dragFlexPoint(event.clientX, event.clientY);

      const marquee = marqueeSelectionRef.current;
      if (marquee && canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        const nextMarquee = {
          ...marquee,
          currentX: Math.max(rect.left, Math.min(rect.right, event.clientX)),
          currentY: Math.max(rect.top, Math.min(rect.bottom, event.clientY)),
        };
        marqueeSelectionRef.current = nextMarquee;
        setMarqueeSelection(nextMarquee);
      }
      
if ((measureMode || startLineMode) && measurementStart) {
  const target = event.target as HTMLElement;
  const pieceElement = target.closest("[data-instance-id]");
  const pieceId = pieceElement?.getAttribute("data-instance-id");

  const hoveredPiece = pieceId
    ? placedPieces.find((piece) => piece.instanceId === pieceId)
    : undefined;

  const measurementPoint = getMeasurementPoint(
    event.clientX,
    event.clientY,
    hoveredPiece
  );

  if (measurementPoint) {
    setMeasurementCurrent(measurementPoint);
    setMeasurementSnapPoint(hoveredPiece ? measurementPoint : null);
  }
}

if (directionArrowDragRef.current && directionArrow) {
  const point = pointToCanvas(event.clientX, event.clientY);
  if (point) {
    const { offsetX, offsetY } = directionArrowDragRef.current;
    setDirectionArrow((current) =>
      current
        ? {
            ...current,
            x: Math.min(100, Math.max(0, point.x - offsetX)),
            y: Math.min(100, Math.max(0, point.y - offsetY)),
          }
        : current
    );
  }
}

if (movingId) {
  const point = pointToCanvas(
    event.clientX,
    event.clientY
  );

  if (point) {
    const movingIds = movingIdsRef.current;

    setPlacedPieces((current) => {
      const movingPiece = current.find(
        (piece) => piece.instanceId === movingId
      );

      if (!movingPiece) return current;

      const deltaX = point.x - movingOffsetRef.current.x - movingPiece.x;
      const deltaY = point.y - movingOffsetRef.current.y - movingPiece.y;

      const movedCandidates = current.map((piece) => {
        if (!movingIds.has(piece.instanceId)) return piece;
        return {
          ...piece,
          x: Math.min(100, Math.max(0, piece.x + deltaX)),
          y: Math.min(100, Math.max(0, piece.y + deltaY)),
        };
      });

      const movedAnchor = movedCandidates.find(
        (piece) => piece.instanceId === movingId
      );
      if (!movedAnchor) return current;

      const otherPieces = movedCandidates.filter(
        (piece) => !movingIds.has(piece.instanceId)
      );

      const snappedPosition = snapPiecePosition(
        movedAnchor,
        otherPieces
      );

      const snapDeltaX = snappedPosition.x - movedAnchor.x;
      const snapDeltaY = snappedPosition.y - movedAnchor.y;

      const nextPieces = movedCandidates.map((piece) =>
        movingIds.has(piece.instanceId)
          ? {
              ...piece,
              x: Math.min(100, Math.max(0, piece.x + snapDeltaX)),
              y: Math.min(100, Math.max(0, piece.y + snapDeltaY)),
            }
          : piece
      );

      if (
        !movingDidChangeRef.current &&
        movingStartStateRef.current &&
        nextPieces.some((nextPiece) => {
          const previousPiece = movingStartStateRef.current?.find(
            (piece) => piece.instanceId === nextPiece.instanceId
          );
          return (
            previousPiece &&
            (Math.abs(previousPiece.x - nextPiece.x) > 0.000001 ||
              Math.abs(previousPiece.y - nextPiece.y) > 0.000001)
          );
        })
      ) {
        movingDidChangeRef.current = true;
      }

      return nextPieces;
    });
  }
}
      
    }

    function handlePointerUp(event: PointerEvent) {
      if (flexDragRef.current) {
        flexDragRef.current = null;
        setFlexSnap(null);
      }
      const point = pointToCanvas(event.clientX, event.clientY);

      const marquee = marqueeSelectionRef.current;

      if (marquee) {
        const dragDistance = Math.hypot(
          event.clientX - marquee.startX,
          event.clientY - marquee.startY
        );

        if (dragDistance >= 4 && canvasRef.current) {
          const left = Math.min(marquee.startX, event.clientX);
          const right = Math.max(marquee.startX, event.clientX);
          const top = Math.min(marquee.startY, event.clientY);
          const bottom = Math.max(marquee.startY, event.clientY);
          const selectedIds = new Set<string>(marquee.additive ? selectedPieceIdsRef.current : []);

          canvasRef.current
            .querySelectorAll<HTMLElement>('[data-instance-id]')
            .forEach((element) => {
              const rect = element.getBoundingClientRect();
              const intersects =
                rect.right >= left &&
                rect.left <= right &&
                rect.bottom >= top &&
                rect.top <= bottom;

              if (intersects) {
                const instanceId = element.getAttribute('data-instance-id');
                if (instanceId) selectedIds.add(instanceId);
              }
            });

          // Grid positions, when the box has no pieces in it.
          const from = pointToCanvas(left, top);
          const to = pointToCanvas(right, bottom);
          if (selectedIds.size === 0 && from && to) {
            setSelectedGrid(
              gridPositions.flatMap((g, i) => {
                const x = (g.x / safeLength) * 100;
                const y = (g.y / safeWidth) * 100;
                return x >= from.x && x <= to.x && y >= from.y && y <= to.y ? [i] : [];
              })
            );
          } else {
            setSelectedGrid([]);
          }

          setSelectedPieceIds(selectedIds);
          setSelectedPieceId(
            selectedIds.size > 0 ? Array.from(selectedIds)[selectedIds.size - 1] : null
          );
          setSelectedMeasurementIndex(null);
        } else if (!marquee.additive) {
          clearSelection();
        }

        marqueeSelectionRef.current = null;
        setMarqueeSelection(null);
      }

if (draggingPiece && point) {
  const instanceId =
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
recordHistory();
  setPlacedPieces((current) => {
    const newPiece: PlacedPiece = {
      ...draggingPiece,
      instanceId,
      rotation: 0,
      ...point,
    };

    const snappedPosition = snapPiecePosition(
      newPiece,
      current
    );

    return [
      ...current,
      {
        ...newPiece,
        ...snappedPosition,
      },
    ];
  });

  // Only the new piece is selected, so the arrow keys turn it straight away.
  setSelectedGrid([]);
  setSelectedPieceId(instanceId);
  setSelectedPieceIds(new Set([instanceId]));
}

if (
  movingDidChangeRef.current &&
  movingStartStateRef.current
) {
  const previousState = movingStartStateRef.current;
  setUndoStack((current) => [
    ...current,
    {
      placedPieces: previousState,
      measurements,
      startLine,
      gridPositions,
    },
  ]);
  setRedoStack([]);
}

movingStartStateRef.current = null;
movingDidChangeRef.current = false;
setDraggingPiece(null);
setMovingId(null);
directionArrowDragRef.current = null;
movingIdsRef.current = new Set();
setDragPreview(null);
setSnapIndicator(null);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
}, [
  draggingPiece,
  movingId,
  directionArrow,
  placedPieces,
  measurements,
  startLine,
  gridPositions,
  measureMode,
  startLineMode,
  measurementStart,
  safeLength,
  safeWidth,
]);

  const previewLengthPercent = dragPreview
    ? Math.min(100, (dragPreview.length / safeLength) * 100)
    : 0;

  const currentLengthIndex = selectedPiece
    ? availableLengths.findIndex(
        (length) => Math.abs(length - selectedPiece.length) < 0.000001
      )
    : -1;

  const atSmallestLength = currentLengthIndex <= 0;
  const atLargestLength =
    currentLengthIndex === -1 ||
    currentLengthIndex >= availableLengths.length - 1;

  return (
    <div className="designer-shell">
<div className="designer-toolbar">
  <div>
    <p className="eyebrow">NEW TRACK DESIGN</p>
    <h1>Track Designer</h1>
  </div>

  <div className="designer-toolbar-actions">
    {readOnly ? (
      <>
        <div className="designer-toolbar-badges">
          {officialClubTrack && <div className="official-track-badge" role="status">OFFICIAL TRACK{officialClubName ? ` · ${officialClubName}` : ""}</div>}
          <div className="public-track-badge" role="status">Public track · View only</div>
        </div>

        <button
          type="button"
          className="save-design-button"
          onClick={copyPublicTrack}
          disabled={copying}
          style={{
            height: "50px",
            boxSizing: "border-box",
          }}
        >
          {copying ? "Copying..." : "Make a Copy"}
        </button>
      </>
    ) : (
      <>
        <input
          className="design-name-input"
          type="text"
          placeholder="Name this track design"
          value={designName}
          onChange={(event) => {
            setDesignName(event.target.value);
            setSaveMessage("");
          }}
        />

        <button
          className="save-design-button"
          type="button"
          style={{
            height: "50px",
            boxSizing: "border-box",
          }}
          onClick={saveTrackDesign}
          disabled={saving}
        >
          {saving
            ? "Saving..."
            : trackId
              ? "Save Changes"
              : "Save Track"}
        </button>
      </>
    )}

    <button
      type="button"
      onClick={() =>
        exportTrackLayoutPdf(
          designName,
          safeLength,
          safeWidth,
          rostrum,
          placedPieces,
          pickingList,
          directionArrow,
          measurements,
          startLine,
          gridPositions,
          viewPoints
        )
      }
      disabled={placedPieces.length === 0}
      style={{
        height: "50px",
        boxSizing: "border-box",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "7px",
        minHeight: "38px",
        padding: "9px 15px",
        borderRadius: "9px",
        border: "1px solid rgba(255, 255, 255, 0.09)",
        background: "#1d1f24",
        color: "#f4f4f5",
        opacity: placedPieces.length === 0 ? 0.45 : 1,
        cursor: placedPieces.length === 0 ? "not-allowed" : "pointer",
        fontFamily: '"Oswald", sans-serif',
        fontStyle: "italic",
        fontWeight: 600,
        letterSpacing: "1.1px",
        textTransform: "uppercase",
        boxShadow: "none",
      }}
      title={
        placedPieces.length === 0
          ? "Add track pieces before exporting"
          : "Export the track layout as a PDF"
      }
    >
      <span aria-hidden="true" style={{ fontSize: "1rem", lineHeight: 1 }}>
        📄
      </span>
      Export PDF
    </button>
    <button
      className="designer-settings-toggle"
      onClick={() => setSettingsOpen((open) => !open)}
      style={{
        height: "50px",
        boxSizing: "border-box",
      }}
    >
      ⚙ Settings
    </button>
    <button
      type="button"
      className="drive-track-button"
      onClick={() => setDriveOpen(true)}
      disabled={placedPieces.length === 0}
      title={
        placedPieces.length === 0
          ? "Add track pieces before driving"
          : "Drive this layout in a simulated RC car (VR supported)"
      }
      style={{ height: "50px", boxSizing: "border-box" }}
    >
      🏎 Drive Track
    </button>
  </div>
</div>

{driveOpen && (
  <TrackDriveSim
    pieces={placedPieces}
    trackLength={safeLength}
    trackWidth={safeWidth}
    rostrum={rostrum}
    rostrumHeight={rostrumHeight}
    hall={hall}
    hallTurned={hallTurned}
    hallMargins={hallMargins}
    hallBoards={hallBoards}
    pitTables={pitTables}
    viewPoints={viewPoints}
    directionArrow={directionArrow}
    startLine={startLine}
    gridPositions={gridPositions}
    trackName={designName}
    onClose={() => setDriveOpen(false)}
  />
)}

{saveMessage && (
  <p className="save-design-message">
    {saveMessage}
  </p>
)}

      {settingsOpen && (
        <section className="designer-settings-panel">
          <div className="settings-heading">
            <div>
              <h2>Track settings</h2>
              <p>Set the size of the racing area, where the rostrum is and the gaps to the walls.</p>
            </div>
            <button onClick={() => setSettingsOpen(false)} aria-label="Close settings">×</button>
          </div>

          <div className="settings-fields">
            <label>
              Track length
              <div className="input-with-unit">
                <input type="number" min="1" max="50" step="0.1" value={trackLength}
                  disabled={readOnly}
                  onChange={(e) => setTrackLength(Number(e.target.value))} />
                <span>m</span>
              </div>
            </label>

            <label>
              Track width
              <div className="input-with-unit">
                <input type="number" min="1" max="50" step="0.1" value={trackWidth}
                  disabled={readOnly}
                  onChange={(e) => setTrackWidth(Number(e.target.value))} />
                <span>m</span>
              </div>
            </label>

            <fieldset className="rostrum-picker">
              <legend>Rostrum position</legend>
              <div className="rostrum-options">
                {(["top", "bottom", "left", "right"] as RostrumPosition[]).map((position) => (
                  <button type="button" key={position}
                    className={rostrum === position ? "active" : ""}
                    onClick={() => setRostrum(position)}
                    disabled={readOnly}>
                    {position}
                  </button>
                ))}
              </div>
            </fieldset>

            <label title={`How high the drivers stand above the floor: ${ROSTRUM_STANDARD} m is the usual. Its steps take up the same room at any height`}>
              Rostrum height
              <select value={rostrumHeight} disabled={readOnly || hall === "ews" /* (they stand on its balcony) */} onChange={(e) => setRostrumHeight(normaliseRostrumHeight(Number(e.target.value)))}>
                {rostrumHeights(rostrumHeight).map((height) => (
                  <option key={height} value={height}>{height.toFixed(Math.abs(height * 10 - Math.round(height * 10)) < 1e-6 ? 1 : 2)} m</option>
                ))}
              </select>
            </label>
            <label title="Which hall the track is in. The Forest of Dean, Holbeach, Rug Racers, Essex Winter Series, Kettering, UMCC Belfast, Crewe, Stoke and St Austell ones come at their real size, with the track where the club puts it">
              Hall
              <select value={hall} disabled={readOnly} onChange={(e) => changeHall(normaliseHall(e.target.value))}>
                {HALL_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{HALL_LABELS[kind]}</option>
                ))}
              </select>
            </label>
            {hall && !readOnly && (
              <button type="button" onClick={() => changeHall(hall)}>Fit the hall round the track again</button>
            )}
            <HallMarginsFields
              margins={hallMargins}
              rostrum={rostrum}
              trackLength={safeLength}
              trackWidth={safeWidth}
              disabled={readOnly}
              onChange={setHallMargins}
              boards={hallBoards}
              onBoardsChange={setHallBoards}
              tables={pitTables}
              onTablesChange={setPitTables}
              points={viewPoints}
              onPointsChange={setViewPoints}
              pipes={placedPieces.filter((p) => !isTape(p.type) && !isFlat(p.type)).flatMap((p) => {
                const path = piecePath(p, safeLength, safeWidth);
                return path.slice(1).map((b, i): [number, number, number, number] => [path[i].x, path[i].y, b.x, b.y]);
              })}
              matsSide={matsSide(rostrum, raceStart(startLine, directionArrow, safeLength, safeWidth)?.dir ?? null, hall)}
              hall={hall}
            />
            {((userRole === "clubRep" && !!userClubId) || userRole === "admin") && (
              <fieldset className="official-track-picker">
                <legend>Club publishing</legend>
                {userRole === "admin" ? (
                  <label className="official-track-club-select">
                    Club
                    <select value={officialClubId ?? ""} onChange={(event) => setOfficialClubId(event.target.value || null)} disabled={officialClubTrack || officialUpdating}>
                      <option value="">Select a club…</option>
                      {clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <p className="official-track-club-fixed">Club: <strong>{clubs.find((club) => club.id === userClubId)?.name || officialClubName || "Assigned club"}</strong></p>
                )}
                <label className="official-track-option">
                  <input type="checkbox" checked={officialClubTrack} disabled={officialUpdating || (userRole === "admin" && !officialClubId)} onChange={(event) => {
                    const checked = event.target.checked;
                    if (trackId) void setTrackOfficialStatus(checked);
                    else { setOfficialClubTrack(checked); if (checked) setTrackVisibility("public"); }
                  }} />
                  <span>Official track for this club</span>
                </label>
                <span className="visibility-help">Making a track official automatically makes it public. Club Reps can only publish for their assigned club.</span>
              </fieldset>
            )}
            {!readOnly && (
              <fieldset className="visibility-picker">
                <legend>Who can view this track?</legend>
                <div className="visibility-options">
                  <button
                    type="button"
                    className={trackVisibility === "private" ? "active" : ""}
                    onClick={() => { if (!officialClubTrack) setTrackVisibility("private"); }}
                    disabled={officialClubTrack}
                  >
                    Private
                  </button>
                  <button
                    type="button"
                    className={trackVisibility === "public" ? "active" : ""}
                    onClick={() => setTrackVisibility("public")}
                  >
                    Public
                  </button>
                </div>
                <span className="visibility-help">
                  Public tracks can be viewed by other signed-in users. Private tracks are only available to you.
                </span>
              </fieldset>
            )}
          </div>
        </section>
      )}


      {trackLoading && (
        <p className="designer-note">
          Loading saved track...
        </p>
      )}

      {trackLoadError && (
        <p className="designer-error">
          {trackLoadError}
        </p>
      )}      
      
      <div className="designer-workspace">
        <aside className="track-pieces-panel">
          <div>
            <p className="eyebrow">TRACK PIECES</p>
            <h2>Available pieces</h2>
          </div>

          {!user && !loading && <p className="designer-note">Log in to load your track sets and the public ones.</p>}
          {loading && <p className="designer-note">Loading track sets...</p>}

          {user && !loading && trackSets.length === 0 && (
            <p className="designer-note">There are no track sets to use yet. Create one first, then return here.</p>
          )}

          {user && trackSets.length > 0 && (
            <>
              <label className="track-set-select">
                Track set
                <select value={selectedSetId}
                  disabled={readOnly}
                  onChange={(e) => {
                    setSelectedSetId(e.target.value);
                    setTrackSetFallbackNotice("");
                    setSelectedPieceId(null);
                  }}>
                  {[false, true].map((shared) => {
                    const some = trackSets.filter((set) => isShared(set, user.uid) === shared);
                    return some.length > 0 && (
                      <optgroup key={String(shared)} label={shared ? "Public track sets" : "Your track sets"}>
                        {some.map((set) => <option key={set.id} value={set.id}>{setLabel(set, user.uid)}</option>)}
                      </optgroup>
                    );
                  })}
                </select>
              </label>

              {trackSetFallbackNotice && (
                <p className="designer-note track-set-fallback-notice">
                  {trackSetFallbackNotice}
                </p>
              )}

              <div className="designer-piece-list">
                {[...(selectedSet?.pieces ?? [])]
                  .filter((piece): piece is Piece => piece.type === "straight" || piece.type === "oval" || isLow(piece.type) || isRound(piece.type))
                  .sort(sortAvailablePieces)
                  .map((piece) => (
                  <button className="designer-piece-card draggable-piece" key={piece.id}
                    disabled={readOnly}
                    onPointerDown={(e) => startPaletteDrag(e, piece)}>
<div className={`designer-piece-graphic ${piece.type}`}>
  {piece.type === "straight" && (
    <span className="piece-line"></span>
  )}

  {piece.type === "oval" && (
    <>
      <span className="piece-line"></span>
      <span className="piece-oval"></span>
    </>
  )}

{isLow(piece.type) && <span className="piece-low"></span>}

{isDot(piece.type) && <BotDot type={piece.type} size={dotSize(piece.length) > 0.275 ? 26 : 22} />}

{piece.type === "yellow-marker" && (
  <span
    className="piece-dot yellow-marker"
    style={{
      display: "block",
      width: "22px",
      height: "22px",
      borderRadius: "50%",
      background: "#f2c94c",
      border: "2px solid #d8a900",
      boxSizing: "border-box",
    }}
  />
)}

{piece.type === "red-marker" && (
  <span
    className="piece-dot red-marker"
    style={{
      display: "block",
      width: "22px",
      height: "22px",
      borderRadius: "50%",
      background: "#e4503b",
      border: "2px solid #c93427",
      boxSizing: "border-box",
    }}
  />
)}
</div>
                    <div>
<strong>
  {piece.type === "yellow-marker" || piece.type === "red-marker"
    ? "30 cm"
    : isDot(piece.type)
    ? `${Math.round(dotSize(piece.length) * 1000)} mm`
    : formatLength(piece.length)}
</strong>

<span>
  {piece.type === "straight"
    ? "Straight"
    : piece.type === "oval"
      ? "Oval end"
      : isLow(piece.type)
      ? "White straight (low)"
      : isDot(piece.type)
      ? `${dotColour(piece.type) === "green" ? "Green" : "Orange"} dot`
      : piece.type === "yellow-marker"
        ? "Yellow marker"
        : "Red marker"}
</span>
<span className="designer-piece-quantity">
  Qty: {piece.quantity === undefined ? 1 : piece.quantity === 0 ? "Unlimited" : piece.quantity}
</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {error && <p className="designer-error">{error}</p>}

          <div className="designer-phase-note">
            <strong>Phase 4.5</strong>
            <span>Length labels intelligently position around each piece, and selected pieces can be deleted.</span>
          </div>
        </aside>

        <section className="track-canvas-section">
          <div className="canvas-heading">
            <div>
              <h2>Editable track area</h2>
              <p>{safeLength}m × {safeWidth}m · 1m grid · {zoom === 1 ? "+ - or the mouse wheel to zoom" : `zoom ${Math.round(zoom * 100)}%, drag with the middle button to move`}</p>
            </div>
            <span className="placed-count">{placedPieces.length} placed</span>
          </div>

<div
className={`track-validation ${
  !validationEnabled
    ? "valid validation-disabled"
    : disconnectedEndpoints.length === 0 &&
      collidingPieceIds.length === 0 &&
      boundaryViolations.length === 0 &&
      inventoryIssues.length === 0
        ? "valid"
        : "warning"
}`}
>
{!validationEnabled ? (
  <>
    <strong>✓ Validation disabled</strong>
    <span>Disconnected endpoints, overlaps, boundary and inventory checks are not being reported.</span>
  </>
) : disconnectedEndpoints.length === 0 &&
collidingPieceIds.length === 0 &&
boundaryViolations.length === 0 &&
inventoryIssues.length === 0 ? (
    <>
      <strong>✓ Track layout looks valid</strong>
      <span>
        All required track ends are connected, no pieces overlap, and the track set contains all required pieces.
      </span>
    </>
  ) : (
    <>
      <strong>⚠ Track layout needs attention</strong>
      <span>See message panel below track area</span>
    </>
  )}
</div>

<div className="piece-controls cad-piece-toolbar">
<div className="piece-controls-info cad-selection-summary">
  <strong>Editing Tools</strong>
</div>

  <div className="piece-edit-buttons cad-tool-groups">
    <div className="cad-tool-group cad-tool-group-edit">
      <span className="cad-tool-group-label">Edit</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className="history-button"
          onClick={undo}
          disabled={readOnly || undoStack.length === 0}
          title="Undo last change"
        >
          ↶
        </button>

        <button
          type="button"
          className="history-button"
          onClick={redo}
          disabled={readOnly || redoStack.length === 0}
          title="Redo last undone change"
        >
          ↷
        </button>

        <button
          type="button"
          className="delete-piece-button"
          onClick={deleteSelected}
          disabled={readOnly || selectedPieceIds.size === 0}
          title="Delete selected piece(s)"
        >
          🗑
        </button>
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-transform">
      <span className="cad-tool-group-label">Transform</span>
      <div className="cad-tool-group-buttons">
        <div className="length-buttons">
  <button
    type="button"
    className="length-adjust-button"
    onClick={() => changeSelectedLength(-1)}
    disabled={readOnly || !selectedPiece || atSmallestLength}
    title="Use the next shorter available piece"
    aria-label="Decrease length"
  >
    <span aria-hidden="true">← − →</span>
  </button>

  <button
    type="button"
    className="length-adjust-button"
    onClick={() => changeSelectedLength(1)}
    disabled={readOnly || !selectedPiece || atLargestLength}
    title="Use the next longer available piece"
    aria-label="Increase length"
  >
    <span aria-hidden="true">← + →</span>
  </button>
</div>

        <div className="rotation-buttons">
          <button
            type="button"
            onClick={() => rotateSelected(-1)}
            disabled={readOnly || !selectedPiece}
            title={`Rotate anti-clockwise ${angleSnapMode === "45" ? "45" : angleSnapMode === "22.5" ? "22.5" : "1"} degrees`}
          >
            ↺ <span>{angleSnapMode === "45" ? "45°" : angleSnapMode === "22.5" ? "22.5°" : "1°"}</span>
          </button>

          <button
            type="button"
            onClick={() => rotateSelected(1)}
            disabled={readOnly || !selectedPiece}
            title={`Rotate clockwise ${angleSnapMode === "45" ? "45" : angleSnapMode === "22.5" ? "22.5" : "1"} degrees`}
          >
            ↻ <span>{angleSnapMode === "45" ? "45°" : angleSnapMode === "22.5" ? "22.5°" : "1°"}</span>
          </button>
        </div>

        <button
          type="button"
          className="duplicate-piece-button"
          onClick={duplicateSelected}
          disabled={readOnly || selectedPieceIds.size === 0}
          title="Duplicate selected piece(s)"
        >
          ⧉ <span>Duplicate</span>
        </button>
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-angle">
      <span className="cad-tool-group-label">Angle snapping</span>
      <div className="cad-tool-group-buttons angle-snapping-controls">
        <select value={angleSnapMode} onChange={(event) => setAngleSnapMode(event.target.value as AngleSnapMode)} aria-label="Angle snapping" className="angle-snap-select" disabled={readOnly}>
          <option value="45">45 degrees</option>
          <option value="22.5">22.5 degrees</option>
          <option value="infinite">Infinite / Free rotation</option>
        </select>
        {angleSnapMode === "infinite" && (
          <div className="rotation-angle-spinner" aria-label="Current rotation angle">
            <span className="rotation-angle-value">{selectedPieceIds.size === 1 && selectedPiece ? `${Math.round(selectedPiece.rotation)}°` : "Multiple"}</span>
            <div className="rotation-angle-arrows">
              <button type="button" onClick={() => adjustInfiniteRotation(1)} disabled={readOnly || selectedPieceIds.size !== 1 || !selectedPiece || !!selectedPiece.locked} aria-label="Increase rotation by 1 degree" title="Increase rotation by 1 degree">▲</button>
              <button type="button" onClick={() => adjustInfiniteRotation(-1)} disabled={readOnly || selectedPieceIds.size !== 1 || !selectedPiece || !!selectedPiece.locked} aria-label="Decrease rotation by 1 degree" title="Decrease rotation by 1 degree">▼</button>
            </div>
          </div>
        )}
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-validation">
      <span className="cad-tool-group-label">Validation</span>
      <label className="validation-toggle">
        <input type="checkbox" checked={validationEnabled} onChange={(event) => setValidationEnabled(event.target.checked)} />
        <span className="validation-toggle-track" aria-hidden="true"><span /></span>
        <span>Validate connections &amp; layout</span>
      </label>
    </div>

    <div className="cad-tool-group cad-tool-group-curve">
      <span className="cad-tool-group-label">Curve</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`measure-button ${arcMode ? "active" : ""}`}
          onClick={toggleArcMode}
          disabled={readOnly}
          title="A curved barrier: click its two ends (they snap to the ends of other pieces), then move the mouse to bend it and click again. Select it later to drag its ends, or the blue dot for its apex."
        >
          {arcMode ? "Cancel" : "Draw curve"}
        </button>
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-flex">
      <span className="cad-tool-group-label">Flexible barrier &amp; tape</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`measure-button ${flexMode === "flex" ? "active" : ""}`}
          onClick={() => toggleFlexMode("flex")}
          disabled={readOnly}
          title="A red and white barrier that bends through as many points as you like: click each one, then the last one again to finish. Select it later to move, add or take out points."
        >
          {flexMode === "flex" ? "Cancel" : "Draw flexible barrier"}
        </button>
        <button
          type="button"
          className={`measure-button ${flexMode === "orange-tape" ? "active" : ""}`}
          onClick={() => toggleFlexMode("orange-tape")}
          disabled={readOnly}
          title="Orange tape on the floor, to help drivers see the inside and outside edges of the track. It's only a guide: cars drive over it. Click each point it curves through, then the last one again to finish."
        >
          {flexMode === "orange-tape" ? "Cancel" : "Lay orange tape"}
        </button>
        <button
          type="button"
          className={`measure-button ${flexMode === "tape" ? "active" : ""}`}
          onClick={() => toggleFlexMode("tape")}
          disabled={readOnly}
          title="Masking tape stuck to the floor, to show where cars are put down or pulled off. Cars drive over it. Click each point, then the last one again to finish."
        >
          {flexMode === "tape" ? "Cancel" : "Lay masking tape"}
        </button>
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-flex">
      <span className="cad-tool-group-label">Bot dot curve</span>
      <div className="cad-tool-group-buttons">
        {(["orange-dots", "green-dots"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className={`measure-button ${flexMode === type ? "active" : ""}`}
            onClick={() => toggleFlexMode(type)}
            disabled={readOnly}
            title={`A curve of 250 mm ${dotColour(type)} bot dots, 10 mm apart: click each point it goes through, then the last one again to finish. Select it later to move its points. Cars drive over them. Single dots are in the list of pieces.`}
          >
            {flexMode === type ? "Cancel" : dotColour(type) === "green" ? "Green dots" : "Orange dots"}
          </button>
        ))}
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-measure">
      <span className="cad-tool-group-label">Measure</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`measure-button ${measureMode ? "active" : ""}`}
          onClick={() => {
            setMeasureMode((current) => !current);
            setStartLineMode(false);
            setArcMode(false);
            setFlexMode("");
            setGridMode(false);
            setMeasurementStart(null);
            setMeasurementCurrent(null);
            setMeasurementSnapPoint(null);
            setSelectedMeasurementIndex(null);
          }}
        >
          {measureMode ? "Exit Measure" : "Measure"}
        </button>
        <button
          type="button"
          className="measure-delete-button"
          onClick={deleteSelectedMeasurement}
          disabled={readOnly || selectedMeasurementIndex === null}
          title="Delete selected measurement"
        >
          Delete measurement
        </button>
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-direction">
      <span className="cad-tool-group-label">Race Direction</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`direction-arrow-button ${directionArrow ? "active" : ""}`}
          onClick={addDirectionArrow}
          disabled={readOnly}
          title={directionArrow ? "Select the race direction arrow" : "Add a race direction arrow"}
        >
          ➜ <span>{directionArrow ? "Arrow placed" : "Add Arrow"}</span>
        </button>
        {directionArrow && (
          <>
            <button
              type="button"
              className="direction-arrow-rotate-button"
              onClick={() => rotateDirectionArrow(-1)}
              disabled={readOnly}
              title="Rotate arrow anti-clockwise 45 degrees"
            >↺</button>
            <button
              type="button"
              className="direction-arrow-rotate-button"
              onClick={() => rotateDirectionArrow(1)}
              disabled={readOnly}
              title="Rotate arrow clockwise 45 degrees"
            >↻</button>
            <button
              type="button"
              className="direction-arrow-delete-button"
              onClick={deleteDirectionArrow}
              disabled={readOnly}
              title="Delete race direction arrow"
            >🗑</button>
          </>
        )}
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-start">
      <span className="cad-tool-group-label">Start / timing line</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`direction-arrow-button ${startLineMode || startLine ? "active" : ""}`}
          onClick={toggleStartLineMode}
          disabled={readOnly}
          title="Click the two ends of the start line, across the track (on a pipe, it snaps to its centre line). Cars line up behind it for heats, practice and timed sessions, and laps are timed across it."
        >
          🏁 <span>{startLineMode ? "Cancel" : startLine ? "Redraw" : "Draw line"}</span>
        </button>
        {startLine && !startLineMode && (
          <>
            <button
              type="button"
              className="direction-arrow-rotate-button"
              onClick={flipStartLine}
              disabled={readOnly}
              title="Race the other way across the start line"
            >⇅</button>
            <button
              type="button"
              className="direction-arrow-delete-button"
              onClick={deleteStartLine}
              disabled={readOnly}
              title="Delete the start line"
            >🗑</button>
          </>
        )}
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-grid">
      <span className="cad-tool-group-label">Finals grid</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className={`direction-arrow-button ${gridMode || gridPositions.length > 0 ? "active" : ""}`}
          onClick={toggleGridMode}
          disabled={readOnly || (!gridMode && gridPositions.length >= MAX_GRID)}
          title={`Click where the front position goes: the rest line up behind it. Finals start from these, numbered from whichever is furthest forward (${MAX_GRID} at most). Drag them to move; Ctrl/Shift-click or drag a box to select several.`}
        >
          {gridMode ? "Cancel" : gridPositions.length > 0 ? `Place more (${gridPositions.length} of ${MAX_GRID})` : "Place grid"}
        </button>
        <label className="grid-field">
          How many
          <input type="number" min={1} max={MAX_GRID} step={1} value={gridCount} onChange={(event) => setGridCount(event.target.value)} disabled={readOnly} />
        </label>
        <label className="grid-field">
          Spaced (m)
          <input type="number" min={0.5} max={10} step={0.1} value={gridSpacing} onChange={(event) => setGridSpacing(event.target.value)} disabled={readOnly} />
        </label>
        {gridPositions.length > 0 && !gridMode && (
          <>
            <button type="button" className="direction-arrow-rotate-button" onClick={() => rotateSelectedGrid(-1)} disabled={readOnly || selectedGrid.length === 0} title="Turn the selected positions anti-clockwise, by the angle snapping step">↺</button>
            <button type="button" className="direction-arrow-rotate-button" onClick={() => rotateSelectedGrid(1)} disabled={readOnly || selectedGrid.length === 0} title="Turn the selected positions clockwise, by the angle snapping step">↻</button>
            <button type="button" className="direction-arrow-rotate-button" onClick={flipSelectedGrid} disabled={readOnly} title="For racing the other way: turns the selected positions (or all of them) round and reverses their order">⇅</button>
            <button type="button" className="direction-arrow-delete-button" onClick={deleteSelectedGrid} disabled={readOnly || selectedGrid.length === 0} title="Delete the selected positions">🗑</button>
          </>
        )}
      </div>
    </div>

    <div className="cad-tool-group cad-tool-group-lock">
      <span className="cad-tool-group-label">Lock</span>
      <div className="cad-tool-group-buttons">
        <button
          type="button"
          className="lock-piece-button"
          onClick={toggleLockSelected}
          disabled={readOnly || selectedPieceIds.size === 0}
          title="Lock or unlock selected piece(s)"
        >
          {selectedPieceIds.size > 0 && selectedPieceIds.size === placedPieces.filter((piece) => selectedPieceIds.has(piece.instanceId) && piece.locked).length ? "🔓" : "🔒"}
          <span>{selectedPieceIds.size > 0 && selectedPieceIds.size === placedPieces.filter((piece) => selectedPieceIds.has(piece.instanceId) && piece.locked).length ? "Unlock" : "Lock"}</span>
        </button>
      </div>
    </div>
  </div>
</div>

          <div className="canvas-scroll" ref={canvasBoxRef} style={boxHeight ? { height: boxHeight } : undefined}>
            <div
              ref={canvasRef}

              
              onPointerDown={(event) => {
  if (measureMode || startLineMode) {
    const measurementPoint = getMeasurementPoint(
      event.clientX,
      event.clientY
    );

    if (!measurementPoint) return;

    if (!measurementStart) {
      setMeasurementStart(measurementPoint);
      setMeasurementCurrent(measurementPoint);
      return;
    }

    if (startLineMode) {
      if (distanceBetween(measurementStart, measurementPoint) < 0.2) return;
      recordHistory();
      setStartLine(orientStartLine(measurementStart, measurementPoint, directionArrow));
      setStartLineMode(false);
      setMeasurementStart(null);
      setMeasurementCurrent(null);
      setMeasurementSnapPoint(null);
      setSaveMessage("");
      return;
    }

    const distance = distanceBetween(
      measurementStart,
      measurementPoint
    );

    recordHistory();

    setMeasurements((current) => [
      ...current,
      {
        start: measurementStart,
        end: measurementPoint,
        distance,
      },
    ]);

    setMeasurementStart(null);
    setMeasurementCurrent(null);
    setMeasurementSnapPoint(null);
    setSelectedMeasurementIndex(null);
    return;
  }

  if (event.target === event.currentTarget) {
    startMarqueeSelection(event);
  }
}}


              className={`track-canvas rostrum-${rostrum} ${draggingPiece ? "is-droppable" : ""}`}
              style={{
                "--track-columns": safeLength,
                "--track-rows": safeWidth,
                aspectRatio: `${safeLength} / ${safeWidth}`,
                ...(zoom > 1 ? { width: `${zoom * 100}%` } : {}),
              } as CSSProperties}
            >

{marqueeSelection && (() => {
  const rect = canvasRef.current?.getBoundingClientRect();
  if (!rect) return null;

  const left = Math.max(0, Math.min(100, ((Math.min(marqueeSelection.startX, marqueeSelection.currentX) - rect.left) / rect.width) * 100));
  const top = Math.max(0, Math.min(100, ((Math.min(marqueeSelection.startY, marqueeSelection.currentY) - rect.top) / rect.height) * 100));
  const right = Math.max(0, Math.min(100, ((Math.max(marqueeSelection.startX, marqueeSelection.currentX) - rect.left) / rect.width) * 100));
  const bottom = Math.max(0, Math.min(100, ((Math.max(marqueeSelection.startY, marqueeSelection.currentY) - rect.top) / rect.height) * 100));

  return (
    <div
      className="selection-marquee"
      style={{
        left: `${left}%`,
        top: `${top}%`,
        width: `${Math.max(0, right - left)}%`,
        height: `${Math.max(0, bottom - top)}%`,
      }}
      aria-hidden="true"
    />
  );
})()}
              <div className="rostrum-label">ROSTRUM</div>
              <div className="canvas-dimensions canvas-dimensions-top">{safeLength}m</div>
              <div className="canvas-dimensions canvas-dimensions-side">{safeWidth}m</div>

{directionArrow && (
  <div
    className="direction-arrow-overlay"
    style={{
      left: `${directionArrow.x}%`,
      top: `${directionArrow.y}%`,
      transform: `translate(-50%, -50%) rotate(${directionArrow.rotation}deg)`,
    }}
    onPointerDown={startMovingDirectionArrow}
    title="Race direction — drag to move, use the rotate buttons to turn"
    role="img"
    aria-label="Race direction arrow"
  >
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <line x1="4" y1="14" x2="76" y2="14" />
      <polygon points="72,4 98,14 72,24" />
    </svg>
  </div>
)}

{arcMode && renderArcDraft()}
{flexMode && renderFlexDraft(flexMode)}

{placedPieces.map((piece) => {
if (piece.type === "arc") return renderArc(piece);
if (isFlexType(piece.type)) return renderFlex(piece);
const lengthPercent =
  isRound(piece.type)
    ? ((roundRadius(piece) * 2) / safeLength) * 100
    : Math.min(
        100,
        (piece.length / safeLength) * 100
      );

  const position = labelPosition(piece);

  const labelStyle: CSSProperties = {
    left:
      position === "left"
        ? `calc(${piece.x}% - 3%)`
        : position === "right"
          ? `calc(${piece.x}% + 3%)`
          : `${piece.x}%`,

    top:
      position === "above"
        ? `calc(${piece.y}% - 4%)`
        : `${piece.y}%`,
  };

  return (
    <>
      <div
        key={piece.instanceId}
        data-instance-id={piece.instanceId}
className={`placed-piece ${piece.type} ${
  selectedPieceIds.has(piece.instanceId) ? "selected" : ""
} ${
  validationEnabled && collidingPieceIds.includes(piece.instanceId) ? "collision" : ""
} ${
  validationEnabled && disconnectedPieceIds.has(piece.instanceId) ? "disconnected" : ""
} ${
  validationEnabled && boundaryViolationIds.has(piece.instanceId) ? "boundary-warning" : ""
} ${
  piece.locked ? "locked" : ""
}`}
        style={{
          left: `${piece.x}%`,
          top: `${piece.y}%`,
          width: `${lengthPercent}%`,
          transform: `translate(-50%, -50%) rotate(${piece.rotation}deg)`,
        }}

  onPointerDown={(event) => pressPiece(event, piece)}
        
      >
{piece.locked && (
  <span className="piece-lock-indicator" aria-label="Locked">🔒</span>
)}
{(piece.type === "straight" || piece.type === "oval") && (
  <span className="placed-line"></span>
)}

{piece.type === "oval" && (
  <span className="placed-oval"></span>
)}

{isLow(piece.type) && <span className="placed-low" style={{ aspectRatio: `${piece.length} / ${LOW_WIDE}` }}></span>}

{isDot(piece.type) && <BotDot type={piece.type} />}

{piece.type === "yellow-marker" && (
  <span
    className="placed-dot yellow-marker"
    style={{
      display: "block",
      width: "100%",
      aspectRatio: "1 / 1",
      borderRadius: "50%",
      background: "#f2c94c",
      border: "2px solid #d8a900",
      boxSizing: "border-box",
    }}
  />
)}

{piece.type === "red-marker" && (
  <span
    className="placed-dot red-marker"
    style={{
      display: "block",
      width: "100%",
      aspectRatio: "1 / 1",
      borderRadius: "50%",
      background: "#e4503b",
      border: "2px solid #c93427",
      boxSizing: "border-box",
    }}
  />
)}
      </div>

      {!isRound(piece.type) && (
  <span
    key={`${piece.instanceId}-label`}
    className={`placed-length-canvas label-${position}`}
    style={labelStyle}
  >
    {formatLength(piece.length)}
  </span>
)}
    </>
   );
})}

{validationEnabled && disconnectedEndpoints.map(({ instanceId, endpoint }) => {
  const point = metresToCanvasPoint(endpoint);

  return (
    <button
      type="button"
      key={`disconnected-${instanceId}-${endpoint.x}-${endpoint.y}`}
      className="disconnected-endpoint"
      style={{
        left: `${point.x}%`,
        top: `${point.y}%`,
      }}
      title="Disconnected track end — click to select this piece"
      aria-label="Select track piece with disconnected end"
      onPointerDown={(event) => {
        event.stopPropagation();
        setSelectedPieceId(instanceId);
        setSelectedPieceIds(new Set([instanceId]));
      }}
    >
      <span>!</span>
    </button>
  );
})}

{dragPreview && (
  <div
    className={`placed-piece drag-preview ${dragPreview.type}`}
    style={{
      left: `${dragPreview.x}%`,
      top: `${dragPreview.y}%`,
      width: `${previewLengthPercent}%`,
      aspectRatio:
        isRound(dragPreview.type)
          ? "1 / 1"
          : undefined,
      transform: "translate(-50%, -50%)",
    }}
  >
    {(dragPreview.type === "straight" ||
      dragPreview.type === "oval") && (
      <span className="placed-line"></span>
    )}

    {dragPreview.type === "oval" && (
      <span className="placed-oval"></span>
    )}

    {isLow(dragPreview.type) && <span className="placed-low" style={{ aspectRatio: `${dragPreview.length} / ${LOW_WIDE}` }}></span>}

    {isDot(dragPreview.type) && <BotDot type={dragPreview.type} />}

    {dragPreview.type === "yellow-marker" && (
      <span
        className="placed-dot yellow-marker"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          borderRadius: "50%",
          background: "#f2c94c",
          border: "2px solid #d8a900",
          boxSizing: "border-box",
        }}
      />
    )}

    {dragPreview.type === "red-marker" && (
      <span
        className="placed-dot red-marker"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          borderRadius: "50%",
          background: "#e4503b",
          border: "2px solid #c93427",
          boxSizing: "border-box",
        }}
      />
    )}

    {!isRound(dragPreview.type) && (
        <span className="placed-length label-above">
          {formatLength(dragPreview.length)}
        </span>
      )}
  </div>
)}

              {snapIndicator && (
  <div
    className="snap-indicator"
    style={{
      left: `${snapIndicator.x}%`,
      top: `${snapIndicator.y}%`,
    }}
  >
    <span></span>
  </div>
)}

{measurements.map((measurement, index) => {
  const line = getMeasurementLineStyle(
    measurement.start,
    measurement.end
  );

  if (!line) return null;

  return (
    <div
      key={`measurement-${index}`}
      className={`measurement-line ${selectedMeasurementIndex === index ? "selected" : ""}`}
      onPointerDown={(event) => {
        if (measureMode) return;
        event.stopPropagation();
        setSelectedMeasurementIndex(index);
        setSelectedGrid([]);
        setSelectedPieceId(null);
        setSelectedPieceIds(new Set());
      }}
      style={{
        left: `${line.left}%`,
        top: `${line.top}%`,
        width: `${line.width}px`,
        transform: `rotate(${line.angle}deg)`,
        pointerEvents: measureMode ? "none" : "auto",
      }}
    >
      <span className="measurement-arrow measurement-arrow-start"></span>
      <span className="measurement-arrow measurement-arrow-end"></span>

      <span className="measurement-label">
        {measurement.distance.toFixed(2)} m
      </span>
    </div>
  );
})}

{(() => {
  // The start line (and the one being drawn): chequered, the race direction
  // across it, and where a heat's eight cars line up behind it.
  const drawing =
    startLineMode && measurementStart && measurementCurrent && distanceBetween(measurementStart, measurementCurrent) >= 0.2
      ? orientStartLine(measurementStart, measurementCurrent, directionArrow)
      : null;
  const line = drawing ?? (startLineMode ? null : startLine);
  if (!line) return null;
  const dir = startLineDirection(line);
  const length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  const u = { x: (line.b.x - line.a.x) / length, y: (line.b.y - line.a.y) / length };
  const squares = Math.max(2, Math.round(length / 0.14));
  const step = length / squares;
  const half = 0.07;
  const pts = (list: Array<{ x: number; y: number }>) => list.map((p) => `${p.x},${p.y}`).join(" ");
  const mid = { x: (line.a.x + line.b.x) / 2, y: (line.a.y + line.b.y) / 2 };
  const tip = { x: mid.x + dir.x * 0.55, y: mid.y + dir.y * 0.55 };
  const base = { x: mid.x + dir.x * 0.3, y: mid.y + dir.y * 0.3 };
  return (
    <svg
      className="start-line-overlay"
      viewBox={`0 0 ${safeLength} ${safeWidth}`}
      preserveAspectRatio="none"
      aria-label="Start / timing line"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible", zIndex: 13, opacity: drawing ? 0.75 : 1 }}
    >
      {startLineCarBoxes(line).map((box, i) => (
        <polygon key={i} points={pts(box)} fill="rgba(148, 163, 184, 0.22)" stroke="rgba(148, 163, 184, 0.75)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
      {Array.from({ length: squares * 2 }, (_, k) => {
        const i = Math.floor(k / 2);
        const row = k % 2;
        const p0 = { x: line.a.x + u.x * step * i + dir.x * half * (row - 1), y: line.a.y + u.y * step * i + dir.y * half * (row - 1) };
        return (
          <polygon
            key={`s${k}`}
            points={pts([p0, { x: p0.x + u.x * step, y: p0.y + u.y * step }, { x: p0.x + u.x * step + dir.x * half, y: p0.y + u.y * step + dir.y * half }, { x: p0.x + dir.x * half, y: p0.y + dir.y * half }])}
            fill={(i + row) % 2 === 0 ? "#f4f4f5" : "#111820"}
          />
        );
      })}
      <polygon
        points={pts([
          { x: line.a.x - dir.x * half, y: line.a.y - dir.y * half },
          { x: line.b.x - dir.x * half, y: line.b.y - dir.y * half },
          { x: line.b.x + dir.x * half, y: line.b.y + dir.y * half },
          { x: line.a.x + dir.x * half, y: line.a.y + dir.y * half },
        ])}
        fill="none"
        stroke="#9daab2"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points={pts([tip, { x: base.x + u.x * 0.12, y: base.y + u.y * 0.12 }, { x: base.x - u.x * 0.12, y: base.y - u.y * 0.12 }])}
        fill="#e54b38"
      />
    </svg>
  );
})()}

{/* Marshal (M) and spectator (S) points; those off the track at its edge.
    They're moved on the plan of the hall, in the settings. */}
{viewPoints.map((p, i) => {
  const name = pointLabels(viewPoints)[i];
  return (
    <div
      key={i}
      title={`${name} (move it on the plan in Settings)`}
      style={{
        position: "absolute",
        left: `clamp(-14px, ${(p.x / safeLength) * 100}%, calc(100% + 14px))`,
        top: `clamp(-14px, ${(p.y / safeWidth) * 100}%, calc(100% + 14px))`,
        transform: "translate(-50%, -50%)",
        zIndex: 14,
        minWidth: 22,
        height: 22,
        padding: "0 4px",
        boxSizing: "border-box",
        borderRadius: 11,
        display: "grid",
        placeItems: "center",
        pointerEvents: "none",
        background: POINT_COLOURS[p.kind],
        border: "1px solid #14161a",
        color: "#14161a",
        fontSize: 11,
        fontWeight: 800,
      }}
    >
      {name[0] + name.split(" ")[1]}
    </div>
  );
})}

{/* The finals grid (and the positions about to be placed): each one's
    painted marking, its car's space and its place. */}
{(gridPositions.length > 0 || gridMode) && (
  <svg
    viewBox={`0 0 ${safeLength} ${safeWidth}`}
    preserveAspectRatio="none"
    aria-label="Finals grid"
    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible", zIndex: 15 }}
  >
    {[...gridPositions, ...(gridMode && gridPointer ? gridRowAt(gridPointer) : [])].map((g, i, all) => {
      const place = gridOrder(all).indexOf(i) + 1;
      const selected = selectedGrid.includes(i);
      const colour = selected ? "#ff8a1f" : "#f4f4f5";
      const pts = (x0: number, x1: number, y0: number, y1: number) => gridCorners(g, x0, x1, y0, y1).map((p) => `${p.x},${p.y}`).join(" ");
      const placed = i < gridPositions.length;
      return (
        <g
          key={i}
          data-grid-position={place}
          opacity={placed ? 1 : 0.6}
          style={{ pointerEvents: placed && !readOnly && !measureMode && !startLineMode && !gridMode && !arcMode && !flexMode ? "auto" : "none", cursor: "grab", touchAction: "none" }}
          onPointerDown={(event) => startMovingGrid(event, i)}
          onPointerMove={moveGridDrag}
          onPointerUp={endGridDrag}
          onPointerCancel={endGridDrag}
        >
          <title>{`Grid position ${place}`}</title>
          <polygon points={pts(-0.205, 0.241, -0.15, 0.15)} fill={selected ? "rgba(255, 138, 31, 0.28)" : "rgba(20, 22, 26, 0.85)"} stroke={selected ? "#ff8a1f" : "rgba(148, 163, 184, 0.6)"} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {GRID_MARK.map(([x0, x1, y0, y1], k) => (
            <polygon key={k} points={pts(x0, x1, y0, y1)} fill={colour} stroke={colour} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          ))}
          <text x={g.x} y={g.y} fill={colour} fontSize={0.24} fontWeight={700} textAnchor="middle" dominantBaseline="central" style={{ userSelect: "none" }}>
            {place}
          </text>
        </g>
      );
    })}
  </svg>
)}

{gridMode && (
  <div
    aria-label="Click to place the grid"
    style={{ position: "absolute", inset: 0, zIndex: 20, cursor: "crosshair", touchAction: "none" }}
    onPointerMove={(event) => setGridPointer(getMeasurementPoint(event.clientX, event.clientY))}
    onPointerLeave={() => setGridPointer(null)}
    onPointerDown={placeGrid}
  />
)}

{startLineMode && measurementStart && (
  <div
    className="measurement-start-marker"
    style={{
      left: `${(measurementStart.x / safeLength) * 100}%`,
      top: `${(measurementStart.y / safeWidth) * 100}%`,
    }}
  />
)}

{startLineMode && measurementSnapPoint && (
  <div
    className="measurement-snap-marker"
    style={{
      left: `${metresToCanvasPoint(measurementSnapPoint).x}%`,
      top: `${metresToCanvasPoint(measurementSnapPoint).y}%`,
    }}
  />
)}

{measureMode && measurementStart && measurementCurrent && (
  (() => {
    const line = getMeasurementLineStyle(
      measurementStart,
      measurementCurrent
    );

    if (!line) return null;

    return (
      <div
        className="measurement-line measurement-live"
        style={{
          left: `${line.left}%`,
          top: `${line.top}%`,
          width: `${line.width}px`,
          transform: `rotate(${line.angle}deg)`,
        }}
      >
        <span className="measurement-arrow measurement-arrow-start"></span>
        <span className="measurement-arrow measurement-arrow-end"></span>

        <span className="measurement-label">
          {distanceBetween(
            measurementStart,
            measurementCurrent
          ).toFixed(2)}{" "}
          m
        </span>
      </div>
    );
  })()
)}

{measureMode && measurementStart && (
  <div
    className="measurement-start-marker"
    style={{
      left: `${(measurementStart.x / safeLength) * 100}%`,
      top: `${(measurementStart.y / safeWidth) * 100}%`,
    }}
  />
)}

{measureMode && measurementSnapPoint && (
  (() => {
    const point = metresToCanvasPoint(measurementSnapPoint);

    return (
      <div
        className="measurement-snap-marker"
        style={{
          left: `${point.x}%`,
          top: `${point.y}%`,
        }}
      />
    );
  })()
)}
              
              {placedPieces.length === 0 && !dragPreview && !flexMode && (
                <div className="canvas-empty-message">
                  <span>+</span>
                  <strong>Your track design starts here</strong>
                  <small>Drag a track piece from the left onto the grid.</small>
                </div>
              )}
            </div>
          </div>

          <section className="designer-messages" aria-label="Messages">
            <div className="designer-messages-header">
              <div>
                <strong>Messages</strong>
                <span>Validation and design information</span>
              </div>
              <span className={`designer-message-count ${
                disconnectedEndpoints.length +
                collidingPieceIds.length +
                boundaryViolations.length +
                inventoryIssues.length === 0 ? "clear" : "has-issues"
              }`}>
                {disconnectedEndpoints.length +
                  collidingPieceIds.length +
                  boundaryViolations.length +
                  inventoryIssues.length} {disconnectedEndpoints.length + collidingPieceIds.length + boundaryViolations.length + inventoryIssues.length === 1 ? "issue" : "issues"}
              </span>
            </div>

            <div className="designer-message-filters" role="tablist" aria-label="Message filters">
              <button type="button" className="active">All</button>
              <button type="button">⚠ Errors</button>
              <button type="button">⚠ Warnings</button>
              <button type="button">ℹ Info</button>
            </div>

            {!validationEnabled ? (
              <div className="designer-message-row designer-message-success">
                <span className="designer-message-icon">✓</span>
                <strong>Validation disabled</strong>
                <span>Validation checks are currently switched off in Editing Tools.</span>
              </div>
            ) : disconnectedEndpoints.length === 0 &&
            collidingPieceIds.length === 0 &&
            boundaryViolations.length === 0 &&
            inventoryIssues.length === 0 ? (
              <div className="designer-message-row designer-message-success">
                <span className="designer-message-icon">✓</span>
                <strong>All checks passed</strong>
                <span>The track is connected, inside the boundary, collision-free and within inventory.</span>
              </div>
            ) : (
              <div className="designer-message-list">
                {disconnectedEndpoints.length > 0 && (
                  <div className="designer-message-row designer-message-error">
                    <span className="designer-message-icon">!</span>
                    <strong>Track layout needs attention</strong>
                    <span>{disconnectedEndpoints.length} disconnected track {disconnectedEndpoints.length === 1 ? "end" : "ends"} found.</span>
                    <button type="button" onClick={selectNextValidationIssue}>Select next</button>
                  </div>
                )}

                {collidingPieceIds.length > 0 && (
                  <div className="designer-message-row designer-message-error">
                    <span className="designer-message-icon">!</span>
                    <strong>Overlap detected</strong>
                    <span>{collidingPieceIds.length} overlapping {collidingPieceIds.length === 1 ? "piece" : "pieces"}. Move the highlighted pieces apart.</span>
                  </div>
                )}

                {boundaryViolations.length > 0 && (
                  <div className="designer-message-row designer-message-warning">
                    <span className="designer-message-icon">!</span>
                    <strong>Boundary warning</strong>
                    <span>{boundaryViolations.length} piece{boundaryViolations.length === 1 ? "" : "s"} outside the track area.</span>
                  </div>
                )}

                {inventoryIssues.map((issue) => (
                  <div className="designer-message-row designer-message-info" key={issue}>
                    <span className="designer-message-icon">i</span>
                    <strong>Track set inventory</strong>
                    <span>{issue}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={`designer-picking-list ${pickingListOpen ? "open" : ""}`}>
            <button
              type="button"
              className="designer-picking-toggle"
              onClick={() => setPickingListOpen((open) => !open)}
              aria-expanded={pickingListOpen}
            >
              <span className="designer-picking-title">
                <span className="designer-picking-icon">▤</span>
                <strong>Picking list</strong>
              </span>
              <span className="designer-picking-chevron" aria-hidden="true">⌄</span>
            </button>

            {pickingListOpen && (
              <div className="designer-picking-content">
                {pickingList.length === 0 ? (
                  <span className="designer-note">Add track pieces to build the picking list.</span>
                ) : (
                  <>
                    <div className="designer-picking-grid designer-picking-head">
                      <strong>Item</strong>
                      <strong>Qty</strong>
                    </div>
                    {(["Track Pieces", "Markers", "Connectors"] as const).map((section) => {
                      const sectionRows = pickingList.filter((row) => row.section === section);
                      if (sectionRows.length === 0) return null;
                      return (
                        <div key={section} className="designer-picking-section">
                          <strong>{section}</strong>
                          <div className="designer-picking-grid">
                            {sectionRows.map((row) => (
                              <div key={row.key} className="designer-picking-row">
                                <span>{row.label}</span>
                                <strong>{row.quantity}</strong>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </section>

          {trackId && trackVisibility === "public" && (
            <section className="designer-comments-section">
              <div className="designer-comments-header">
                <div>
                  <p className="eyebrow">TRACK COMMENTS</p>
                  <h3>Comments</h3>
                </div>
                <span className="designer-comments-count">
                  {comments.length} {comments.length === 1 ? "comment" : "comments"}
                </span>
              </div>

              <div className="designer-comments-list">
                {commentsLoading ? (
                  <p className="designer-note">Loading comments…</p>
                ) : comments.length === 0 ? (
                  <p className="designer-note">No comments yet. Be the first to comment.</p>
                ) : (
                  comments.map((comment) => {
                    const isOwnComment = user?.uid === comment.authorId;
                    const isEditing = editingCommentId === comment.id;
                    const isActing = commentActionId === comment.id;

                    return (
                      <article className="designer-comment" key={comment.id}>
                        <div className="designer-comment-meta">
                          <div>
                            <strong>{comment.authorUsername || "Racer"}</strong>
                            <span>{formatCommentDate(comment.createdAt)}</span>
                          </div>
                          {isOwnComment && !isEditing && (
                            <div className="designer-comment-actions">
                              <button type="button" onClick={() => beginEditComment(comment)} disabled={!!commentActionId}>Edit</button>
                              <button type="button" onClick={() => void deleteTrackComment(comment.id)} disabled={!!commentActionId}>
                                {isActing ? "Deleting…" : "Delete"}
                              </button>
                            </div>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="designer-comment-edit">
                            <textarea
                              value={editingCommentText}
                              onChange={(event) => setEditingCommentText(event.target.value)}
                              maxLength={1000}
                              rows={4}
                              autoFocus
                            />
                            <div className="designer-comment-edit-actions">
                              <button type="button" onClick={cancelEditComment} disabled={isActing}>Cancel</button>
                              <button type="button" className="primary-button" onClick={() => void saveEditedComment()} disabled={isActing || !editingCommentText.trim()}>
                                {isActing ? "Saving…" : "Save changes"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p>{comment.text}</p>
                        )}
                      </article>
                    );
                  })
                )}
              </div>

              {commentError && (
                <p className="designer-comments-error" role="alert">
                  {commentError}
                </p>
              )}

              <form
                className="designer-comment-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void addTrackComment();
                }}
              >
                <label>
                  Add a comment
                  <textarea
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    placeholder="Share a thought about this track…"
                    maxLength={1000}
                    rows={4}
                  />
                </label>
                <div className="designer-comment-form-footer">
                  <span>Commenting as <strong>{userUsername || "Racer"}</strong></span>
                  <button type="submit" className="primary-button" disabled={commentSaving || !commentText.trim()}>
                    {commentSaving ? "Posting…" : "Post comment"}
                  </button>
                </div>
              </form>
            </section>
          )}

        </section>

      </div>
    </div>
  );
}
