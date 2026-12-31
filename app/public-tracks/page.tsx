"use client";

import { isFlexType } from "@/lib/flexPiece";
import { isDot, isDots, type FlatType } from "@/lib/floorPiece";
import FlatPieceShape from "@/components/FlatPieceShape";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  addDoc,
  getDoc,
  doc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";

import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { formatLength } from "@/lib/formatLength";
import { piecePath } from "@/lib/arcPiece";
import { ensureUserProfile } from "@/lib/userProfile";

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
  ownerName?: string;
  ownerUsername?: string;
  ownerEmail?: string;
  visibility?: "private" | "public";
  officialClubTrack?: boolean;
  officialClubId?: string | null;
  officialClubName?: string | null;
  trackLength: number;
  trackWidth: number;
  rostrum: string;
  rostrumHeight?: unknown;
  hall?: unknown;
  hallTurned?: boolean;
  hallMargins?: unknown;
  hallBoards?: unknown;
  pitTables?: unknown;
  viewPoints?: unknown;
  trackSetId: string;
  placedPieces: unknown[];
  createdAt?: { toDate?: () => Date };
  updatedAt?: { toDate?: () => Date };
};



function TrackPreview({ track }: { track: TrackDesign }) {
  const pieces = Array.isArray(track.placedPieces)
    ? (track.placedPieces as PreviewPiece[])
    : [];

  const trackLength = Number(track.trackLength) || 12;
  const trackWidth = Number(track.trackWidth) || 8;

  return (
    <div className="track-preview public-track-preview">
      <div
        className={`track-preview-rostrum track-preview-rostrum-${track.rostrum}`}
      >
        ROSTRUM
      </div>

      <div
        className="track-preview-grid"
        style={
          {
            "--track-aspect-ratio": `${trackLength} / ${trackWidth}`,
          } as React.CSSProperties
        }
      >
        <svg
          viewBox={`0 0 ${trackLength} ${trackWidth}`}
          preserveAspectRatio="xMidYMid meet"
          className="track-preview-svg"
        >
          <rect
            x="0"
            y="0"
            width={trackLength}
            height={trackWidth}
            fill="none"
            stroke="rgba(255, 255, 255, 0.5)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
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

            if (
              piece.type === "yellow-marker" ||
              piece.type === "red-marker"
            ) {
              return (
                <circle
                  key={piece.instanceId}
                  cx={centreX}
                  cy={centreY}
                  r="0.15"
                  className={
                    piece.type === "yellow-marker"
                      ? "track-preview-svg-yellow-marker"
                      : "track-preview-svg-red-marker"
                  }
                />
              );
            }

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

function formatDate(timestamp?: { toDate?: () => Date }) {
  if (!timestamp?.toDate) return "Just saved";

  return timestamp.toDate().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function PublicTracksPage() {
  const [user, setUser] = useState<User | null>(null);
  const [tracks, setTracks] = useState<TrackDesign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"name-asc" | "name-desc" | "recent">("recent");
  const [copyingTrackId, setCopyingTrackId] = useState<string | null>(null);
  const [userUsername, setUserUsername] = useState("");
  const [qrTrack, setQrTrack] = useState<TrackDesign | null>(null);
  const [copyMessage, setCopyMessage] = useState("");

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
        setUserUsername("");
        setLoading(false);
        return;
      }

      ensureUserProfile(currentUser)
        .then((profile) => {
          setUserUsername(String(profile.username ?? currentUser.displayName ?? "").trim());
        })
        .catch(() => setUserUsername(currentUser.displayName?.trim() || ""));

      setLoading(true);
      setError("");

      const publicTracksQuery = query(
        collection(db, "trackDesigns"),
        where("visibility", "==", "public")
      );

      unsubscribeTracks = onSnapshot(
        publicTracksQuery,
        (snapshot) => {
          const publicTracks = snapshot.docs
            .map((trackDoc) => ({
              id: trackDoc.id,
              ...(trackDoc.data() as Omit<TrackDesign, "id">),
            }))
            .sort((a, b) => {
              const aTime = a.updatedAt?.toDate?.()?.getTime() ?? 0;
              const bTime = b.updatedAt?.toDate?.()?.getTime() ?? 0;
              return bTime - aTime;
            });

          setTracks(publicTracks);
          setLoading(false);
        },
        (snapshotError) => {
          console.error(snapshotError);
          setError(
            snapshotError.message ||
              "Unable to load public track designs."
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

  const filteredTracks = useMemo(() => {
    const queryText = search.trim().toLowerCase();
    const matchingTracks = queryText
      ? tracks.filter((track) =>
          (track.name || "Untitled Track").toLowerCase().includes(queryText)
        )
      : tracks;

    return [...matchingTracks].sort((a, b) => {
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
  }, [tracks, search, sortOrder]);

  async function copyTrack(track: TrackDesign) {
    if (!user || copyingTrackId) return;

    setCopyingTrackId(track.id);
    setCopyMessage("");

    try {
      const copiedTrack = await addDoc(collection(db, "trackDesigns"), {
        ownerId: user.uid,
        ownerName: user.displayName || "",
        ownerUsername: userUsername || user.displayName || "Racer",
        name: `${track.name || "Untitled Track"} (Copy)`,
        trackLength: Number(track.trackLength) || 12,
        trackWidth: Number(track.trackWidth) || 8,
        rostrum: track.rostrum,
        ...(track.rostrumHeight ? { rostrumHeight: track.rostrumHeight } : {}),
        ...(track.hall ? { hall: track.hall } : {}),
        ...(track.hallTurned ? { hallTurned: true } : {}),
        ...(track.hallMargins ? { hallMargins: track.hallMargins } : {}),
        ...(track.hallBoards ? { hallBoards: track.hallBoards } : {}),
        ...(track.pitTables ? { pitTables: track.pitTables } : {}),
        ...(track.viewPoints ? { viewPoints: track.viewPoints } : {}),
        trackSetId: track.trackSetId,
        placedPieces: Array.isArray(track.placedPieces)
          ? track.placedPieces
          : [],
        visibility: "private",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setCopyMessage(`Copied “${track.name}” to your tracks.`);
      window.location.href = `/designer?track=${encodeURIComponent(
        copiedTrack.id
      )}`;
    } catch (copyError) {
      console.error(copyError);
      setError("Unable to copy this track. Please try again.");
      setCopyingTrackId(null);
    }
  }


  if (!loading && !user) {
    return (
      <main className="public-tracks-page">
        <section className="public-tracks-login">
          <p className="eyebrow">PUBLIC TRACKS</p>
          <h1>Browse community track designs</h1>
          <p>
            Sign in to view public track layouts and make copies for your own
            collection.
          </p>
          <div className="hero-actions">
            <Link href="/login" className="primary-button">
              Login
            </Link>
            <Link href="/register" className="secondary-button">
              Create account
            </Link>
          </div>
        </section>
      </main>
    );
  }

  function getPublicTrackUrl(track: TrackDesign) {
    return `${window.location.origin}/designer?track=${encodeURIComponent(track.id)}`;
  }

  function getQrUrl(value: string) {
    return `https://quickchart.io/qr?text=${encodeURIComponent(value)}&size=320&margin=2`;
  }

  return (
    <main className="public-tracks-page">
      <div className="public-tracks-header">
        <div>
          <p className="eyebrow">PUBLIC TRACKS</p>
          <h1>Community track designs</h1>
          <p>
            Browse layouts other racers have chosen to share. Open any track
            to inspect it in the designer, or make your own private copy.
          </p>
        </div>

        <Link href="/designer" className="public-tracks-new-button">
          + New Track
        </Link>
      </div>

      {tracks.length > 0 && (
        <div className="public-tracks-tools">
          <label className="public-tracks-search">
            <span>Search public tracks</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by track name"
            />
          </label>
          <label className="public-tracks-sort">
            <span>Sort tracks</span>
            <select
              value={sortOrder}
              onChange={(event) =>
                setSortOrder(event.target.value as "name-asc" | "name-desc" | "recent")
              }
              aria-label="Sort public tracks"
            >
              <option value="recent">Most recent</option>
              <option value="name-asc">Name (A–Z)</option>
              <option value="name-desc">Name (Z–A)</option>
            </select>
          </label>
          <span className="public-tracks-count">
            {filteredTracks.length} of {tracks.length} tracks
          </span>
        </div>
      )}

      {copyMessage && (
        <p className="public-tracks-message">{copyMessage}</p>
      )}

      {loading && (
        <section className="public-tracks-empty">
          <p>Loading public track designs...</p>
        </section>
      )}

      {!loading && error && (
        <section className="public-tracks-empty">
          <h2>Unable to load public tracks</h2>
          <p>{error}</p>
        </section>
      )}

      {!loading && !error && tracks.length === 0 && (
        <section className="public-tracks-empty">
          <h2>No public tracks yet</h2>
          <p>
            When racers publish track designs, they will appear here.
          </p>
        </section>
      )}

      {!loading &&
        !error &&
        tracks.length > 0 &&
        filteredTracks.length === 0 && (
          <section className="public-tracks-empty">
            <h2>No matching tracks</h2>
            <p>Try a different track name.</p>
          </section>
        )}

      {!loading && !error && filteredTracks.length > 0 && (
        <div className="public-tracks-grid">
          {filteredTracks.map((track) => (
            <article className="public-track-card" key={track.id}>
              <TrackPreview track={track} />

              <div className="public-track-card-header">
                <div>
                  <div className="public-track-card-badges">
                    <span className="public-track-badge">PUBLIC</span>
                    {track.officialClubTrack === true && (
                      <span className="public-track-official-badge">OFFICIAL TRACK{track.officialClubName ? ` · ${track.officialClubName}` : ""}</span>
                    )}
                  </div>
                  <h2>{track.name || "Untitled Track"}</h2>
                  <p>Updated {formatDate(track.updatedAt ?? track.createdAt)}</p>
                  <p className="public-track-owner">Created by <strong>{track.ownerUsername || track.ownerName || "Racer"}</strong></p>
                </div>
                <span className="saved-track-piece-count">
                  {track.placedPieces?.length ?? 0} pieces
                </span>
              </div>

              <div className="public-track-details">
                <div>
                  <span>Track size</span>
                  <strong>
                    {track.trackLength}m × {track.trackWidth}m
                  </strong>
                </div>
                <div>
                  <span>Rostrum</span>
                  <strong>
                    {track.rostrum
                      ? track.rostrum.charAt(0).toUpperCase() +
                        track.rostrum.slice(1)
                      : "Not set"}
                  </strong>
                </div>
              </div>

              <div className="public-track-card-footer">
                <Link
                  href={`/designer?track=${encodeURIComponent(track.id)}`}
                  className="public-track-view-button"
                >
                  View track
                </Link>
                <button
                  type="button"
                  className="public-track-qr-button"
                  onClick={() => setQrTrack(track)}
                >
                  QR
                </button>
                <button
                  type="button"
                  className="public-track-copy-button"
                  onClick={() => copyTrack(track)}
                  disabled={copyingTrackId !== null}
                >
                  {copyingTrackId === track.id ? "Copying..." : "Make a Copy"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}


      {qrTrack && (
        <div className="qr-share-backdrop" role="presentation" onClick={() => setQrTrack(null)}>
          <section className="qr-share-modal" role="dialog" aria-modal="true" aria-labelledby="public-track-qr-title" onClick={(event) => event.stopPropagation()}>
            <div className="qr-share-modal-header">
              <div>
                <p className="eyebrow">SHARE TRACK</p>
                <h2 id="public-track-qr-title">{qrTrack.name || "Untitled Track"}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setQrTrack(null)} aria-label="Close QR code">×</button>
            </div>
            <img className="qr-share-image" src={getQrUrl(getPublicTrackUrl(qrTrack))} alt={`QR code for ${qrTrack.name || "Untitled Track"}`} />
            <p className="qr-share-caption">Scan this code to open the public track.</p>
            <button type="button" className="secondary-button" onClick={() => navigator.clipboard?.writeText(getPublicTrackUrl(qrTrack))}>Copy link</button>
          </section>
        </div>
      )}
    </main>
  );
}
