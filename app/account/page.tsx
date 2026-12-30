"use client";

import { flexDots, isFlexType } from "@/lib/flexPiece";
import { CURVE_DOT, dotLabel, isDot, isDots, isFlat, isLow, type FlatType } from "@/lib/floorPiece";
import FlatPieceShape from "@/components/FlatPieceShape";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";

import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { formatLength } from "@/lib/formatLength";
import { arcInward, pieceEnds, pieceLength, piecePath } from "@/lib/arcPiece";
import * as XLSX from "xlsx";

type PreviewPiece = {
  instanceId: string;
  type: "straight" | "oval" | "arc" | "flex" | "tape" | "orange-tape" | FlatType | "yellow-marker" | "red-marker";
  length: number;
  bend?: number;
  pts?: number[];
  rotation: number;
  x: number;
  y: number;
};

type TrackDesign = {
  id: string;
  name: string;
  ownerId: string;
  visibility?: "private" | "public";
  officialClubTrack?: boolean;
  officialClubName?: string | null;
  trackLength: number;
  trackWidth: number;
  rostrum: string;
  trackSetId: string;
  placedPieces: unknown[];
  createdAt?: {
    toDate?: () => Date;
  };
  updatedAt?: {
    toDate?: () => Date;
  };
};


type CanvasPoint = { x: number; y: number };

type PickingListRow = {
  key: string;
  label: string;
  quantity: number;
};

type ConnectionEndpoint = {
  instanceId: string;
  piece: PreviewPiece;
  endpoint: CanvasPoint;
};

type ConnectionNode = {
  endpoints: ConnectionEndpoint[];
  point: CanvasPoint;
};

function distanceBetween(a: CanvasPoint, b: CanvasPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getPieceEndpoints(
  piece: PreviewPiece,
  trackLength: number,
  trackWidth: number
): [CanvasPoint, CanvasPoint] {
  const centreX = (piece.x / 100) * trackLength;
  const centreY = (piece.y / 100) * trackWidth;

  if (piece.type === "yellow-marker" || piece.type === "red-marker" || isDot(piece.type)) {
    const centre = { x: centreX, y: centreY };
    return [centre, centre];
  }

  const angle = (piece.rotation * Math.PI) / 180;
  const halfLength = Number(piece.length) / 2;

  return [
    {
      x: centreX - Math.cos(angle) * halfLength,
      y: centreY - Math.sin(angle) * halfLength,
    },
    {
      x: centreX + Math.cos(angle) * halfLength,
      y: centreY + Math.sin(angle) * halfLength,
    },
  ];
}

function getRequiredEndpoints(
  piece: PreviewPiece,
  trackLength: number,
  trackWidth: number
): CanvasPoint[] {
  if (piece.type === "yellow-marker" || piece.type === "red-marker" || isFlexType(piece.type) || isFlat(piece.type)) {
    return [];
  }

  const [start, end] = getPieceEndpoints(piece, trackLength, trackWidth);
  return piece.type === "oval" ? [start] : [start, end];
}

function findConnectionNodes(
  pieces: PreviewPiece[],
  trackLength: number,
  trackWidth: number
): ConnectionNode[] {
  const tolerance = 0.35;

  const endpoints: ConnectionEndpoint[] = pieces.flatMap((piece) =>
    getRequiredEndpoints(piece, trackLength, trackWidth).map((endpoint) => ({
      instanceId: piece.instanceId,
      piece,
      endpoint,
    }))
  );

  const nodes: ConnectionNode[] = [];

  for (const current of endpoints) {
    const existing = nodes.find((node) =>
      node.endpoints.some(
        (item) =>
          item.instanceId !== current.instanceId &&
          distanceBetween(item.endpoint, current.endpoint) <= tolerance
      )
    );

    if (!existing) {
      nodes.push({
        endpoints: [current],
        point: { ...current.endpoint },
      });
      continue;
    }

    existing.endpoints.push(current);
    existing.point = {
      x:
        existing.endpoints.reduce(
          (sum, item) => sum + item.endpoint.x,
          0
        ) / existing.endpoints.length,
      y:
        existing.endpoints.reduce(
          (sum, item) => sum + item.endpoint.y,
          0
        ) / existing.endpoints.length,
    };
  }

  return nodes.filter(
    (node) =>
      new Set(node.endpoints.map((item) => item.instanceId)).size >= 2
  );
}

function getConnectionDirection(
  item: ConnectionEndpoint,
  trackLength: number,
  trackWidth: number
): CanvasPoint {
  if (item.piece.type === "arc") {
    const [a, b] = pieceEnds(item.piece, trackLength, trackWidth);
    return arcInward(a, b, item.piece.bend ?? 0, distanceBetween(item.endpoint, b) < distanceBetween(item.endpoint, a));
  }
  const centre = {
    x: (item.piece.x / 100) * trackLength,
    y: (item.piece.y / 100) * trackWidth,
  };

  const dx = centre.x - item.endpoint.x;
  const dy = centre.y - item.endpoint.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) return { x: 0, y: 0 };

  return { x: dx / length, y: dy / length };
}

function angleBetweenDirections(a: CanvasPoint, b: CanvasPoint) {
  const lengthA = Math.hypot(a.x, a.y);
  const lengthB = Math.hypot(b.x, b.y);

  if (lengthA === 0 || lengthB === 0) return 0;

  const cosine = Math.max(
    -1,
    Math.min(
      1,
      (a.x * b.x + a.y * b.y) / (lengthA * lengthB)
    )
  );

  return Math.acos(cosine) * (180 / Math.PI);
}

function calculateConnectorRequirements(
  pieces: PreviewPiece[],
  trackLength: number,
  trackWidth: number
) {
  const requirements = {
    tPiece: 0,
    fortyFive: 0,
    straightJoin: 0,
  };

  for (const node of findConnectionNodes(
    pieces,
    trackLength,
    trackWidth
  )) {
    const uniquePieces = Array.from(
      new Map(
        node.endpoints.map((item) => [item.instanceId, item])
      ).values()
    );

    if (uniquePieces.length === 3) {
      requirements.tPiece += 1;
      continue;
    }

    if (uniquePieces.length !== 2) continue;

    const angle = angleBetweenDirections(
      getConnectionDirection(
        uniquePieces[0],
        trackLength,
        trackWidth
      ),
      getConnectionDirection(
        uniquePieces[1],
        trackLength,
        trackWidth
      )
    );

    if (Math.abs(angle - 180) <= 10) {
      requirements.straightJoin += 1;
    } else if (Math.abs(angle - 135) <= 10) {
      requirements.fortyFive += 1;
    }
  }

  return requirements;
}

function calculatePickingList(
  pieces: PreviewPiece[],
  trackLength: number,
  trackWidth: number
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
    const length = Number(piece.length);

    if (
      piece.type === "straight" &&
      Number.isFinite(length) &&
      length > 0
    ) {
      straightLengths.set(
        length,
        (straightLengths.get(length) ?? 0) + 1
      );
    } else if (
      piece.type === "oval" &&
      Number.isFinite(length) &&
      length > 0
    ) {
      ovalLengths.set(
        length,
        (ovalLengths.get(length) ?? 0) + 1
      );
    } else if (piece.type === "arc") {
      curveLengths.set(pieceLength(piece), (curveLengths.get(pieceLength(piece)) ?? 0) + 1);
    } else if (piece.type === "flex") {
      flexLengths.set(piece.length, (flexLengths.get(piece.length) ?? 0) + 1);
    } else if (piece.type === "tape") {
      tape += piece.length;
    } else if (piece.type === "orange-tape") {
      orangeTape += piece.length;
    } else if (isLow(piece.type)) {
      if (Number.isFinite(length) && length > 0) lowLengths.set(length, (lowLengths.get(length) ?? 0) + 1);
    } else if (isDot(piece.type)) {
      addDots(dotLabel(piece.type, length), 1);
    } else if (isDots(piece.type)) {
      addDots(dotLabel(piece.type, CURVE_DOT), flexDots(piece, trackLength, trackWidth).length);
    } else if (piece.type === "yellow-marker") {
      yellowMarker += 1;
    } else if (piece.type === "red-marker") {
      redMarker += 1;
    }
  }

  const connectors = calculateConnectorRequirements(
    pieces,
    trackLength,
    trackWidth
  );

  const rows: PickingListRow[] = [];

  Array.from(straightLengths.entries())
    .sort(([a], [b]) => a - b)
    .forEach(([length, quantity]) =>
      rows.push({
        key: `straight-${length}`,
        label: `${formatLength(length)} Straight`,
        quantity,
      })
    );

  Array.from(ovalLengths.entries())
    .sort(([a], [b]) => a - b)
    .forEach(([length, quantity]) =>
      rows.push({
        key: `oval-${length}`,
        label: `${formatLength(length)} (W)`,
        quantity,
      })
    );

  Array.from(lowLengths.entries())
    .sort(([a], [b]) => a - b)
    .forEach(([length, quantity]) => rows.push({ key: `low-straight-${length}`, label: `${formatLength(length)} White straight (low)`, quantity }));

  Array.from(curveLengths.entries())
    .sort(([a], [b]) => a - b)
    .forEach(([length, quantity]) => rows.push({ key: `arc-${length}`, label: `${formatLength(length)} Curve`, quantity }));

  Array.from(flexLengths.entries())
    .sort(([a], [b]) => a - b)
    .forEach(([length, quantity]) => rows.push({ key: `flex-${length}`, label: `${formatLength(length)} Flexible`, quantity }));
  if (tape > 0) rows.push({ key: "tape", label: `${formatLength(Math.round(tape * 10) / 10)} Masking tape`, quantity: 1 });
  if (orangeTape > 0) rows.push({ key: "orange-tape", label: `${formatLength(Math.round(orangeTape * 10) / 10)} Orange tape`, quantity: 1 });

  for (const type of ["orange-dot", "green-dot"]) {
    for (const size of [0.25, 0.3]) {
      const label = dotLabel(type, size);
      const quantity = botDots.get(label) ?? 0;
      if (quantity > 0) rows.push({ key: `${type}-${size}`, label, quantity });
    }
  }

  if (yellowMarker > 0) {
    rows.push({
      key: "yellow-marker",
      label: "Yellow Marker",
      quantity: yellowMarker,
    });
  }

  if (redMarker > 0) {
    rows.push({
      key: "red-marker",
      label: "Red Marker",
      quantity: redMarker,
    });
  }

  if (connectors.tPiece > 0) {
    rows.push({
      key: "t-piece",
      label: "T-Piece",
      quantity: connectors.tPiece,
    });
  }

  if (connectors.fortyFive > 0) {
    rows.push({
      key: "forty-five",
      label: "45°",
      quantity: connectors.fortyFive,
    });
  }

  if (connectors.straightJoin > 0) {
    rows.push({
      key: "straight-join",
      label: "Straight Join",
      quantity: connectors.straightJoin,
    });
  }

  return rows;
}

function pickingRowSortKey(row: PickingListRow): [number, number] {
  if (row.key.startsWith("straight-")) {
    return [
      0,
      Number(row.key.replace("straight-", "")),
    ];
  }

  if (row.key.startsWith("oval-")) {
    return [
      1,
      Number(row.key.replace("oval-", "")),
    ];
  }

  if (row.key.startsWith("low-straight-")) return [1.4, Number(row.key.replace("low-straight-", ""))];
  if (row.key.startsWith("orange-dot-")) return [1.91, Number(row.key.replace("orange-dot-", ""))];
  if (row.key.startsWith("green-dot-")) return [1.92, Number(row.key.replace("green-dot-", ""))];
  if (row.key.startsWith("arc-")) return [1.5, Number(row.key.replace("arc-", ""))];

  const order: Record<string, number> = {
    "yellow-marker": 2,
    "red-marker": 3,
    "t-piece": 4,
    "forty-five": 5,
    "straight-join": 6,
  };

  return [order[row.key] ?? 99, 0];
}

function exportPickingListsToExcel(
  selectedTracks: TrackDesign[]
) {
  const trackLists = selectedTracks.map((track) => {
    const pieces = Array.isArray(track.placedPieces)
      ? (track.placedPieces as PreviewPiece[])
      : [];

    return {
      track,
      rows: calculatePickingList(
        pieces,
        Number(track.trackLength) || 12,
        Number(track.trackWidth) || 8
      ),
    };
  });

  const rowsByKey = new Map<string, PickingListRow>();

  for (const { rows } of trackLists) {
    for (const row of rows) {
      if (!rowsByKey.has(row.key)) {
        rowsByKey.set(row.key, row);
      }
    }
  }

  const orderedRows = Array.from(rowsByKey.values()).sort(
    (a, b) => {
      const aKey = pickingRowSortKey(a);
      const bKey = pickingRowSortKey(b);
      return (
        aKey[0] - bKey[0] ||
        aKey[1] - bKey[1]
      );
    }
  );

  const worksheetData: Array<Array<string | number>> = [
    [
      "Track Piece",
      ...trackLists.map(
        ({ track }) => track.name || "Untitled Track"
      ),
    ],
    ...orderedRows.map((row) => [
      row.label,
      ...trackLists.map(
        ({ rows }) =>
          rows.find(
            (item) => item.key === row.key
          )?.quantity ?? 0
      ),
    ]),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(
    worksheetData
  );

  worksheet["!cols"] = [
    { wch: 24 },
    ...trackLists.map(() => ({ wch: 18 })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    "Picking Lists"
  );

  XLSX.writeFile(
    workbook,
    `track-picking-lists-${new Date()
      .toISOString()
      .slice(0, 10)}.xlsx`
  );
}

function TrackPreview({ track }: { track: TrackDesign }) {
  const pieces = Array.isArray(track.placedPieces)
    ? (track.placedPieces as PreviewPiece[])
    : [];

  const trackLength = Number(track.trackLength) || 12;
  const trackWidth = Number(track.trackWidth) || 8;


  return (
    <div className="track-preview">
      <div
        className="track-preview-grid"
        style={{
          "--track-aspect-ratio": `${trackLength} / ${trackWidth}`,
        } as React.CSSProperties}
      >
        <svg
          viewBox={`0 0 ${trackLength} ${trackWidth}`}
          preserveAspectRatio="xMidYMid meet"
          className="track-preview-svg"
        >
          {pieces.map((piece) => {
            if (isDot(piece.type) || isDots(piece.type)) {
              return <FlatPieceShape key={piece.instanceId} piece={piece} trackLength={trackLength} trackWidth={trackWidth} />;
            }

            if (piece.type === "arc" || isFlexType(piece.type)) {
              return (
                <polyline
                  key={piece.instanceId}
                  points={piecePath(piece, trackLength, trackWidth).map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  className="track-preview-svg-piece"
                  style={piece.type === "flex" ? { stroke: "#dc2626" } : piece.type === "tape" ? { stroke: "#d8a900" } : piece.type === "orange-tape" ? { stroke: "#ea580c" } : undefined}
                />
              );
            }

            const centreX = (piece.x / 100) * trackLength;
            const centreY = (piece.y / 100) * trackWidth;

            const angle = (piece.rotation * Math.PI) / 180;
            const halfLength = Number(piece.length) / 2;

            const x1 = centreX - Math.cos(angle) * halfLength;
            const y1 = centreY - Math.sin(angle) * halfLength;
            const x2 = centreX + Math.cos(angle) * halfLength;
            const y2 = centreY + Math.sin(angle) * halfLength;

            return (
              <g key={piece.instanceId}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className={
                    piece.type === "oval"
                      ? "track-preview-svg-oval"
                      : "track-preview-svg-piece"
                  }
                />

                {piece.type === "oval" && (
                  <>
                    <circle
                      cx={x1}
                      cy={y1}
                      r="0.12"
                      className="track-preview-svg-oval-end"
                    />
                    <circle
                      cx={x2}
                      cy={y2}
                      r="0.12"
                      className="track-preview-svg-oval-end"
                    />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export default function AccountPage() {
  const [user, setUser] = useState<User | null>(null);
  const [tracks, setTracks] = useState<TrackDesign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sortOrder, setSortOrder] = useState<"name-asc" | "name-desc" | "recent">("recent");
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);

  // IMPORTANT: export mode is deliberately false on every fresh page load.
  const [exportMode, setExportMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let unsubscribeTracks: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);

      if (unsubscribeTracks) {
        unsubscribeTracks();
        unsubscribeTracks = undefined;
      }

      if (!currentUser) {
        setTracks([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      const tracksQuery = query(
        collection(db, "trackDesigns"),
        where("ownerId", "==", currentUser.uid),
        orderBy("updatedAt", "desc")
      );

      unsubscribeTracks = onSnapshot(
        tracksQuery,
        (snapshot) => {
          const savedTracks = snapshot.docs.map((trackDoc) => ({
            id: trackDoc.id,
            ...(trackDoc.data() as Omit<TrackDesign, "id">),
          }));

          setTracks(savedTracks);
          setSelectedTrackIds((current) => {
            const availableIds = new Set(
              savedTracks.map((track) => track.id)
            );
            return new Set(
              Array.from(current).filter((id) =>
                availableIds.has(id)
              )
            );
          });
          setLoading(false);
        },
        (snapshotError) => {
          console.error(snapshotError);
          setError(
            snapshotError.message ||
              "Unable to load your saved tracks."
          );
          setLoading(false);
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeTracks) unsubscribeTracks();
    };
  }, []);

  function formatDate(timestamp?: { toDate?: () => Date }) {
    if (!timestamp?.toDate) return "Just saved";

    return timestamp.toDate().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  const sortedTracks = useMemo(() => {
    return [...tracks].sort((a, b) => {
      if (sortOrder === "recent") {
        const aTime = a.updatedAt?.toDate?.()?.getTime() ?? a.createdAt?.toDate?.()?.getTime() ?? 0;
        const bTime = b.updatedAt?.toDate?.()?.getTime() ?? b.createdAt?.toDate?.()?.getTime() ?? 0;
        return bTime - aTime;
      }

      const comparison = (a.name || "Untitled Track").localeCompare(
        b.name || "Untitled Track",
        "en",
        { numeric: true, sensitivity: "base" }
      );
      return sortOrder === "name-asc" ? comparison : -comparison;
    });
  }, [tracks, sortOrder]);

  const selectedTracks = useMemo(
    () =>
      tracks.filter((track) =>
        selectedTrackIds.has(track.id)
      ),
    [tracks, selectedTrackIds]
  );

  const allTracksSelected =
    tracks.length > 0 &&
    selectedTrackIds.size === tracks.length;

  function enterExportMode() {
    setError("");
    setSelectedTrackIds(new Set());
    setExportMode(true);
  }

  function exitExportMode() {
    if (exporting) return;
    setSelectedTrackIds(new Set());
    setExportMode(false);
    setError("");
  }

  function toggleTrackSelection(trackId: string) {
    setSelectedTrackIds((current) => {
      const next = new Set(current);

      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }

      return next;
    });
  }

  function toggleSelectAllTracks() {
    setSelectedTrackIds(
      allTracksSelected
        ? new Set()
        : new Set(tracks.map((track) => track.id))
    );
  }

  function handleExcelExport() {
    if (
      selectedTracks.length === 0 ||
      exporting
    ) {
      return;
    }

    setExporting(true);
    setError("");

    try {
      exportPickingListsToExcel(selectedTracks);
      setSelectedTrackIds(new Set());
      setExportMode(false);
    } catch (exportError) {
      console.error(exportError);
      setError(
        "Unable to export the selected picking lists. Please try again."
      );
    } finally {
      setExporting(false);
    }
  }

  async function deleteTrack(
    trackId: string,
    trackName: string
  ) {
    if (!user) return;

    const confirmed = window.confirm(
      `Are you sure you want to delete "${trackName}"? This cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingTrackId(trackId);
    setError("");

    try {
      await deleteDoc(
        doc(db, "trackDesigns", trackId)
      );

      setSelectedTrackIds((current) => {
        const next = new Set(current);
        next.delete(trackId);
        return next;
      });
    } catch (deleteError) {
      console.error(deleteError);
      setError(
        "Unable to delete this track. Please try again."
      );
    } finally {
      setDeletingTrackId(null);
    }
  }

  if (!loading && !user) {
    return (
      <main className="tracks-page">
        <section className="tracks-empty">
          <p className="eyebrow">MY TRACKS</p>
          <h1>You&apos;re not signed in.</h1>
          <p>
            Login or create an account to save and view
            your track designs.
          </p>

          <div className="hero-actions">
            <Link
              href="/login"
              className="primary-button"
            >
              Login
            </Link>
            <Link
              href="/register"
              className="secondary-button"
            >
              Create account
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="tracks-page">
      <div className="tracks-page-header">
        <div>
          <p className="eyebrow">MY TRACKS</p>
          <h1>Your track designs</h1>

          {user && (
            <p>
              Signed in as <strong>{user.displayName || "Racer"}</strong>
            </p>
          )}
        </div>

        <div className="tracks-header-actions">
          {!exportMode && (
            <button
              type="button"
              className="tracks-export-button"
              onClick={enterExportMode}
              disabled={
                tracks.length === 0 ||
                exporting
              }
            >
              Export picking lists
            </button>
          )}

          <Link
            href="/designer"
            className="tracks-primary-button"
          >
            + New Track
          </Link>
        </div>
      </div>

      {exportMode && tracks.length > 0 && (
        <div className="tracks-selection-toolbar">
          <div className="tracks-selection-toolbar-copy">
            <strong>Export picking lists</strong>
            <span>
              Select the tracks you want to include
              in the Excel spreadsheet.
            </span>
          </div>

          <div className="tracks-selection-actions">
            <span className="tracks-selection-count">
              {selectedTracks.length} of {tracks.length} selected
            </span>

            <button
              type="button"
              className="tracks-secondary-button"
              onClick={toggleSelectAllTracks}
              disabled={exporting}
            >
              {allTracksSelected
                ? "Clear selection"
                : "Select all"}
            </button>

            <button
              type="button"
              className="tracks-export-button"
              onClick={handleExcelExport}
              disabled={
                selectedTracks.length === 0 ||
                exporting
              }
            >
              {exporting
                ? "Exporting..."
                : `Export selected${
                    selectedTracks.length
                      ? ` (${selectedTracks.length})`
                      : ""
                  }`}
            </button>

            <button
              type="button"
              className="tracks-cancel-button"
              onClick={exitExportMode}
              disabled={exporting}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading && (
        <div className="tracks-empty">
          <p>Loading your saved tracks...</p>
        </div>
      )}

      {!loading && error && (
        <div className="tracks-empty">
          <h2>Unable to load tracks</h2>
          <p>{error}</p>
        </div>
      )}

      {!loading &&
        !error &&
        tracks.length === 0 && (
          <div className="tracks-empty">
            <h2>No tracks yet</h2>
            <p>
              Your saved RC track layouts will appear
              here.
            </p>
            <Link
              href="/designer"
              className="tracks-primary-button"
            >
              Create your first track
            </Link>
          </div>
        )}

      {!loading &&
        !error &&
        tracks.length > 0 && (
          <>
            <div className="tracks-list-tools">
              <label className="tracks-sort-control">
                <span>Sort tracks</span>
                <select
                  value={sortOrder}
                  onChange={(event) =>
                    setSortOrder(event.target.value as "name-asc" | "name-desc" | "recent")
                  }
                  aria-label="Sort my tracks"
                >
                  <option value="recent">Most recent</option>
                  <option value="name-asc">Name (A–Z)</option>
                  <option value="name-desc">Name (Z–A)</option>
                </select>
              </label>
              <span className="tracks-sort-count">{tracks.length} {tracks.length === 1 ? "track" : "tracks"}</span>
            </div>
            <div className="saved-tracks-grid">
            {sortedTracks.map((track) => (
              <article
                className={`saved-track-card ${
                  exportMode &&
                  selectedTrackIds.has(track.id)
                    ? "saved-track-card-selected"
                    : ""
                }`}
                key={track.id}
              >
                {exportMode && (
                  <label className="saved-track-select-control">
                    <input
                      type="checkbox"
                      checked={selectedTrackIds.has(
                        track.id
                      )}
                      onChange={() =>
                        toggleTrackSelection(
                          track.id
                        )
                      }
                      aria-label={`Select ${track.name} for Excel export`}
                    />
                    <span>Include in export</span>
                  </label>
                )}

                <TrackPreview track={track} />

                <div className="saved-track-card-header">
                  <div>
                    {track.officialClubTrack === true && (
                      <span className="public-track-official-badge">OFFICIAL TRACK{track.officialClubName ? ` · ${track.officialClubName}` : ""}</span>
                    )}
                    <h2>{track.name}</h2>
                    <p>
                      Saved{" "}
                      {formatDate(
                        track.updatedAt ??
                          track.createdAt
                      )}
                    </p>
                  </div>

                  <span className="saved-track-piece-count">
                    {track.placedPieces?.length ?? 0} pieces
                  </span>
                </div>

                <div className="saved-track-details">
                  <div>
                    <span>Track size</span>
                    <strong>
                      {track.trackLength}m ×{" "}
                      {track.trackWidth}m
                    </strong>
                  </div>

                  <div>
                    <span>Rostrum</span>
                    <strong>
                      {track.rostrum
                        ? track.rostrum
                            .charAt(0)
                            .toUpperCase() +
                          track.rostrum.slice(1)
                        : "Not set"}
                    </strong>
                  </div>
                </div>

                <div className="saved-track-card-footer">
                  <a
                    href={`/designer?track=${encodeURIComponent(track.id)}`}
                    className="saved-track-open-button"
                  >
                    Open track
                  </a>

                  <button
                    type="button"
                    className="saved-track-delete-button"
                    onClick={() =>
                      deleteTrack(
                        track.id,
                        track.name
                      )
                    }
                    disabled={
                      deletingTrackId ===
                      track.id
                    }
                  >
                    {deletingTrackId ===
                    track.id
                      ? "Deleting..."
                      : "Delete"}
                  </button>
                </div>
              </article>
            ))}
            </div>
          </>
        )}
    </main>
  );
}
