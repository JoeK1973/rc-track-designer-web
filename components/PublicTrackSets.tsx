"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";

import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { formatLength } from "@/lib/formatLength";
import { dotSize, isDot, type DotType } from "@/lib/floorPiece";
import BotDot from "@/components/BotDot";

type TrackPiece = {
  id: string;
  type: "straight" | "oval" | "low-straight" | DotType | "yellow-marker" | "red-marker" | "forty-five" | "ninety-degree-join" | "t-piece" | "straight-join";
  length: number;
  quantity?: number;
};

type TrackSet = {
  id: string;
  name: string;
  description?: string;
  pieces: TrackPiece[];
  ownerId: string;
  ownerName?: string;
  ownerUsername?: string;
  ownerEmail?: string;
  visibility?: "private" | "public";
  officialClubTrackSet?: boolean;
  officialClubTrackSetBy?: string;
  officialClubTrackSetAt?: unknown;
  createdAt?: { seconds?: number } | null;
  updatedAt?: { seconds?: number } | null;
};

type SortOption = "newest" | "oldest" | "official-first" | "name-asc" | "name-desc";

function getTimestamp(trackSet: TrackSet) {
  return trackSet.updatedAt?.seconds ?? trackSet.createdAt?.seconds ?? 0;
}

function getCreator(trackSet: TrackSet) {
  return trackSet.ownerUsername || trackSet.ownerName || "Track set owner";
}

function getPieceSummary(pieces: TrackPiece[]) {
  const grouped = new Map<
    string,
    { type: TrackPiece["type"]; length: number; quantity: number; unlimited: boolean }
  >();

  for (const piece of pieces) {
    const key = `${piece.type}:${piece.length}`;
    const pieceQuantity = piece.quantity === undefined ? 1 : Number(piece.quantity);
    const unlimited = pieceQuantity === 0;

    const existing = grouped.get(key);
    if (existing) {
      if (existing.unlimited || unlimited) {
        existing.unlimited = true;
        existing.quantity = 0;
      } else {
        existing.quantity += Number.isFinite(pieceQuantity) ? Math.max(0, Math.floor(pieceQuantity)) : 1;
      }
    } else {
      grouped.set(key, {
        type: piece.type,
        length: piece.length,
        quantity: unlimited ? 0 : Number.isFinite(pieceQuantity) ? Math.max(0, Math.floor(pieceQuantity)) : 1,
        unlimited,
      });
    }
  }

  const typeOrder: Record<TrackPiece["type"], number> = {
    straight: 0,
    oval: 1,
    "low-straight": 1.2,
    "orange-dot": 1.4,
    "green-dot": 1.6,
    "red-marker": 2,
    "yellow-marker": 3,
    "forty-five": 4,
    "ninety-degree-join": 5,
    "t-piece": 6,
    "straight-join": 7,
  };

  return Array.from(grouped.values()).sort((a, b) => {
    const categoryDifference = typeOrder[a.type] - typeOrder[b.type];
    if (categoryDifference !== 0) return categoryDifference;

    // Lengths are shown longest first within straight and oval pieces, and the bigger dots first.
    if (a.type === "straight" || a.type === "oval" || a.type === "low-straight" || isDot(a.type)) {
      return b.length - a.length;
    }

    return 0;
  });
}

function getInventoryTotal(pieces: TrackPiece[]) {
  let total = 0;
  for (const piece of pieces) {
    const quantity = piece.quantity === undefined ? 1 : Number(piece.quantity);
    if (quantity === 0) return "Unlimited";
    total += Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 1;
  }
  return String(total);
}

export default function PublicTrackSets() {
  const [user, setUser] = useState<User | null>(null);
  const [trackSets, setTrackSets] = useState<TrackSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortOption>("newest");
  const [officialOnly, setOfficialOnly] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [qrTrackSet, setQrTrackSet] = useState<TrackSet | null>(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);

      if (!currentUser) {
        setTrackSets([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setMessage("");

      const publicTrackSetsQuery = query(
        collection(db, "trackSets"),
        where("visibility", "==", "public")
      );

      const unsubscribeSets = onSnapshot(
        publicTrackSetsQuery,
        (snapshot) => {
          const sets = snapshot.docs.map((item) => ({
            id: item.id,
            ...(item.data() as Omit<TrackSet, "id">),
          }));

          setTrackSets(sets);
          setLoading(false);
        },
        (error) => {
          console.error("Public track set loading error:", error);
          setMessage(`Unable to load public track sets: ${error.message}`);
          setLoading(false);
        }
      );

      return () => unsubscribeSets();
    });

    return () => unsubscribeAuth();
  }, []);

  const visibleTrackSets = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    const filtered = trackSets.filter((trackSet) => {
      if (officialOnly && trackSet.officialClubTrackSet !== true) return false;
      if (!searchText) return true;
      return (
        trackSet.name.toLowerCase().includes(searchText) ||
        (trackSet.description ?? "").toLowerCase().includes(searchText) ||
        getCreator(trackSet).toLowerCase().includes(searchText)
      );
    });

    return filtered.sort((a, b) => {
      if (sort === "oldest") return getTimestamp(a) - getTimestamp(b);
      if (sort === "official-first") {
        const officialDifference = Number(b.officialClubTrackSet === true) - Number(a.officialClubTrackSet === true);
        if (officialDifference !== 0) return officialDifference;
        return getTimestamp(b) - getTimestamp(a);
      }
      if (sort === "name-asc") return a.name.localeCompare(b.name);
      if (sort === "name-desc") return b.name.localeCompare(a.name);
      return getTimestamp(b) - getTimestamp(a);
    });
  }, [officialOnly, search, sort, trackSets]);

  async function copyTrackSet(trackSet: TrackSet) {
    if (!user || copyingId) return;

    setCopyingId(trackSet.id);
    setMessage("");

    try {
      await addDoc(collection(db, "trackSets"), {
        name: `${trackSet.name} (Copy)`,
        description: trackSet.description ?? "",
        ownerId: user.uid,
        ownerName: user.displayName ?? "",
        ownerUsername: user.displayName ?? "",
        pieces: trackSet.pieces.map((piece) => ({
          id: crypto.randomUUID(),
          type: piece.type,
          length: piece.length,
          quantity: piece.quantity === undefined ? 1 : piece.quantity,
        })),
        visibility: "private",
        officialClubTrackSet: false,
        officialClubTrackSetBy: null,
        officialClubTrackSetAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setMessage(`Copied "${trackSet.name}" to My Track Sets.`);
    } catch (error) {
      console.error(error);
      setMessage(
        error instanceof Error
          ? `Unable to copy the track set: ${error.message}`
          : "Unable to copy the track set."
      );
    } finally {
      setCopyingId(null);
    }
  }

  if (!loading && !user) {
    return (
      <main className="public-track-sets-page">
        <section className="public-track-sets-login">
          <p className="eyebrow">PUBLIC TRACK SETS</p>
          <h1>Login required</h1>
          <p>Log in to browse public club track-piece inventories and copy one into your own track sets.</p>
          <div className="hero-actions">
            <Link href="/login" className="primary-button">Log in</Link>
            <Link href="/" className="secondary-button">Back home</Link>
          </div>
        </section>
      </main>
    );
  }

  function getPublicTrackSetUrl(trackSet: TrackSet) {
    return `${window.location.origin}/public-track-sets?trackSet=${encodeURIComponent(trackSet.id)}`;
  }

  function getQrUrl(value: string) {
    return `https://quickchart.io/qr?text=${encodeURIComponent(value)}&size=320&margin=2`;
  }

  return (
    <main className="public-track-sets-page">
      <section className="public-track-sets-header">
        <div>
          <p className="eyebrow">PUBLIC TRACK SETS</p>
          <h1>Discover public track sets</h1>
          <p>
            Browse track sets made public by other users. Search by name, description or creator, highlight official club sets, and copy any public set into My Track Sets.
          </p>
        </div>
        <div className="public-track-sets-header-actions">
          <Link href="/track-sets" className="secondary-button">My Track Sets</Link>
        </div>
      </section>

      <section className="public-track-sets-tools" aria-label="Public track set filters">
        <label className="public-track-sets-search">
          <span>Search</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, description or creator"
          />
        </label>

        <label className="public-track-sets-sort">
          <span>Sort</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortOption)}>
            <option value="newest">Newest first</option>
            <option value="official-first">Official club first</option>
            <option value="oldest">Oldest first</option>
            <option value="name-asc">Name A–Z</option>
            <option value="name-desc">Name Z–A</option>
          </select>
        </label>

        <label className="public-track-sets-filter">
          <span>Show</span>
          <select value={officialOnly ? "official" : "all"} onChange={(event) => setOfficialOnly(event.target.value === "official")}>
            <option value="all">All public sets</option>
            <option value="official">Official club sets</option>
          </select>
        </label>

        <div className="public-track-sets-count">
          {visibleTrackSets.length} result{visibleTrackSets.length === 1 ? "" : "s"}
        </div>
      </section>

      {message && <p className="public-track-sets-message">{message}</p>}

      {loading ? (
        <section className="public-track-sets-empty">
          <h2>Loading public track sets...</h2>
        </section>
      ) : visibleTrackSets.length === 0 ? (
        <section className="public-track-sets-empty">
          <h2>{trackSets.length === 0 ? "No public track sets yet" : "No matching track sets"}</h2>
          <p>
            {trackSets.length === 0
              ? "When users publish track sets, they will appear here."
              : "Try a different search term or sorting option."}
          </p>
        </section>
      ) : (
        <section className="public-track-sets-grid">
          {visibleTrackSets.map((trackSet) => {
            const summary = getPieceSummary(trackSet.pieces ?? []);

            return (
              <article className="public-track-set-card" key={trackSet.id}>
                <div className="public-track-set-card-header">
                  <div>
                    <h2>{trackSet.name}</h2>
                    <p className="public-track-set-owner">Created by {getCreator(trackSet)}</p>
                  </div>
                  <div className="public-track-set-badges">
                    <span className="public-track-set-badge">PUBLIC</span>
                    {trackSet.officialClubTrackSet === true && (
                      <span className="public-track-set-official-badge">OFFICIAL CLUB</span>
                    )}
                  </div>
                </div>

                {trackSet.description && (
                  <p className="public-track-set-description">{trackSet.description}</p>
                )}

                <div className="public-track-set-summary">
                  <strong>{getInventoryTotal(trackSet.pieces ?? [])} inventory pieces</strong>
                  <span>Inventory</span>
                </div>

                <div className="public-track-set-pieces">
                  {summary.map((item) => (
                    <div className="public-track-set-piece-row" key={`${item.type}:${item.length}`}>
                      <span className={`piece-symbol ${item.type}`}>
                        {item.type === "straight"
                          ? "━"
                          : item.type === "oval"
                            ? "━◯"
                            : item.type === "low-straight"
                            ? <span style={{ display: "inline-block", width: 28, height: 8, background: "rgba(255,255,255,.3)", border: "1.5px solid #f4f4f5" }} />
                            : isDot(item.type)
                            ? <BotDot type={item.type} size={18} />
                            : item.type === "yellow-marker"
                              ? "Y"
                              : item.type === "red-marker"
                                ? "R"
                                : "+"}
                      </span>
                      <span>
                        {item.type === "straight"
                          ? "Straight"
                          : item.type === "oval"
                            ? "Oval end"
                            : item.type === "low-straight"
                            ? "White straight (low)"
                            : isDot(item.type)
                            ? item.type === "green-dot" ? "Green bot dot" : "Orange bot dot"
                            : item.type === "yellow-marker"
                              ? "Yellow marker"
                              : item.type === "red-marker"
                                ? "Red marker"
                                : item.type === "forty-five"
                                  ? "45° Join"
                                  : item.type === "ninety-degree-join"
                                    ? "90° Join"
                                  : item.type === "t-piece"
                                    ? "T-Piece"
                                    : "Straight Join"}
                      </span>
                      <strong>
                        {item.type === "yellow-marker" || item.type === "red-marker" || item.type === "forty-five" || item.type === "ninety-degree-join" || item.type === "t-piece" || item.type === "straight-join"
                          ? "—"
                          : isDot(item.type)
                          ? `${Math.round(dotSize(item.length) * 1000)} mm`
                          : formatLength(item.length)}
                      </strong>
                      <span>× {item.unlimited ? "Unlimited" : item.quantity}</span>
                    </div>
                  ))}
                </div>

                <div className="public-track-set-card-footer public-track-set-card-footer-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setQrTrackSet(trackSet)}
                  >
                    QR Share
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => copyTrackSet(trackSet)}
                    disabled={copyingId !== null}
                  >
                    {copyingId === trackSet.id ? "Copying..." : "Make a Copy"}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {qrTrackSet && (
        <div className="qr-share-backdrop" role="presentation" onClick={() => setQrTrackSet(null)}>
          <section className="qr-share-modal" role="dialog" aria-modal="true" aria-labelledby="public-track-set-qr-title" onClick={(event) => event.stopPropagation()}>
            <div className="qr-share-modal-header">
              <div>
                <p className="eyebrow">SHARE TRACK SET</p>
                <h2 id="public-track-set-qr-title">{qrTrackSet.name}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setQrTrackSet(null)} aria-label="Close QR code">×</button>
            </div>
            <img className="qr-share-image" src={getQrUrl(getPublicTrackSetUrl(qrTrackSet))} alt={`QR code for ${qrTrackSet.name}`} />
            <p className="qr-share-caption">Scan this code to open the public track set.</p>
            <button type="button" className="secondary-button" onClick={() => navigator.clipboard?.writeText(getPublicTrackSetUrl(qrTrackSet))}>Copy link</button>
          </section>
        </div>
      )}
    </main>
  );
}
