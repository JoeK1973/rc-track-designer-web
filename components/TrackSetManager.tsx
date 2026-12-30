"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import { formatLength, normaliseLength } from "@/lib/formatLength";
import { dotSize, isDot, type DotType } from "@/lib/floorPiece";
import {
  ensureUserProfile,
  canPublishOfficialTrackSet,
} from "@/lib/userProfile";
import type { UserRole } from "@/lib/userProfile";
import BotDot from "@/components/BotDot";

type TrackPiece = {
  id: string;
  type: "straight" | "oval" | "low-straight" | DotType | "yellow-marker" | "red-marker" | "forty-five" | "ninety-degree-join" | "t-piece" | "straight-join";
  length: number;
  quantity?: number;
};

type TrackVisibility = "private" | "public";

type TrackSet = {
  id: string;
  name: string;
  description?: string;
  pieces: TrackPiece[];
  ownerId: string;
  visibility?: TrackVisibility;
  officialClubTrackSet?: boolean;
  officialClubTrackSetBy?: string;
  officialClubTrackSetAt?: unknown;
  createdAt?: { seconds?: number } | null;
};

function inventoryPieceKey(piece: Pick<TrackPiece, "type" | "length">) {
  if (piece.type === "yellow-marker" || piece.type === "red-marker" || piece.type === "forty-five" || piece.type === "ninety-degree-join" || piece.type === "t-piece" || piece.type === "straight-join") {
    return piece.type;
  }
  if (isDot(piece.type)) return `${piece.type}-${dotSize(piece.length)}`;

  return `${piece.type}-${Math.round(Number(piece.length) * 1000) / 1000}`;
}

function groupInventoryPieces(source: TrackPiece[]): TrackPiece[] {
  const grouped = new Map<string, TrackPiece>();

  for (const piece of source) {
    const key = inventoryPieceKey(piece);
    const existing = grouped.get(key);
    const quantity = piece.quantity === undefined ? 1 : Number(piece.quantity);

    if (!existing) {
      grouped.set(key, {
        id: piece.id || crypto.randomUUID(),
        type: piece.type,
        length: Number(piece.length) || 0,
        quantity: Number.isFinite(quantity) && quantity >= 0 ? Math.floor(quantity) : 1,
      });
      continue;
    }

    const existingQuantity = Number(existing.quantity ?? 1);
    const safeQuantity = Number.isFinite(quantity) && quantity >= 0 ? Math.floor(quantity) : 1;

    if (existingQuantity === 0 || safeQuantity === 0) {
      existing.quantity = 0;
    } else {
      existing.quantity = existingQuantity + safeQuantity;
    }
  }

  return Array.from(grouped.values());
}

function inventoryItemCount(source: TrackPiece[]) {
  let total = 0;
  for (const piece of source) {
    const quantity = piece.quantity === undefined ? 1 : Number(piece.quantity);
    if (quantity === 0) return "Unlimited";
    total += Number.isFinite(quantity) && quantity >= 0 ? quantity : 1;
  }
  return String(total);
}

function formatInventoryQuantity(quantity?: number) {
  const value = quantity === undefined ? 1 : Number(quantity);
  return value === 0 ? "Unlimited" : String(value);
}

function sortInventoryPieces(a: TrackPiece, b: TrackPiece) {
  const typeOrder: Record<TrackPiece["type"], number> = {
    straight: 0,
    oval: 1,
    "low-straight": 1.2,
    "orange-dot": 1.4,
    "green-dot": 1.6,
    "yellow-marker": 2,
    "red-marker": 3,
    "forty-five": 4,
    "t-piece": 5,
    "straight-join": 6,
    "ninety-degree-join": 7,
  };

  const typeDifference = typeOrder[a.type] - typeOrder[b.type];
  if (typeDifference !== 0) return typeDifference;

  return Number(b.length || 0) - Number(a.length || 0);
}

type TrackSetManagerProps = {
  mode?: "list" | "editor";
  trackSetId?: string;
};

export default function TrackSetManager({ mode = "list", trackSetId }: TrackSetManagerProps) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [trackSets, setTrackSets] = useState<TrackSet[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editingTrackSetId, setEditingTrackSetId] = useState<string | null>(null);
  const [pieceType, setPieceType] = useState<TrackPiece["type"]>("straight");
  const [length, setLength] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [pieces, setPieces] = useState<TrackPiece[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [trackSetSearch, setTrackSetSearch] = useState("");
  const [visibility, setVisibility] = useState<TrackVisibility>("private");
  const [role, setRole] = useState<UserRole>("user");
  const [officialClubTrackSet, setOfficialClubTrackSet] = useState(false);

  useEffect(() => {
    let unsubscribeSets: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (currentUser) {
        try {
          const profile = await ensureUserProfile(currentUser);
          setRole(profile.role);
        } catch (error) {
          console.error("Unable to load user role:", error);
          setRole("user");
        }
      } else {
        setRole("user");
        setOfficialClubTrackSet(false);
      }

      if (unsubscribeSets) {
        unsubscribeSets();
        unsubscribeSets = undefined;
      }

      if (!currentUser) {
        setTrackSets([]);
        setLoading(false);
        return;
      }

      setLoading(true);

      const trackSetsQuery = query(
        collection(db, "trackSets"),
        where("ownerId", "==", currentUser.uid)
      );

      unsubscribeSets = onSnapshot(
        trackSetsQuery,
        (snapshot) => {
          const sets = snapshot.docs.map((item) => ({
            id: item.id,
            ...(item.data() as Omit<TrackSet, "id">),
          }));

          sets.sort((a, b) => {
            const aTime = a.createdAt?.seconds ?? 0;
            const bTime = b.createdAt?.seconds ?? 0;
            return bTime - aTime;
          });

          setTrackSets(sets);
          setLoading(false);
        },
        (error) => {
          console.error("Track set loading error:", error);
          setMessage(`Unable to load your track sets: ${error.message}`);
          setLoading(false);
        }
      );

    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeSets) unsubscribeSets();
    };
  }, []);

  function addPiece() {
    const isMarker = pieceType === "yellow-marker" || pieceType === "red-marker";
    const isConnectorType = pieceType === "forty-five" || pieceType === "ninety-degree-join" || pieceType === "t-piece" || pieceType === "straight-join";
    const value = isDot(pieceType) ? dotSize(Number(length)) : normaliseLength(length);
    const parsedQuantity = Number(quantity);

    if (!isMarker && !isConnectorType && (!value || value <= 0)) {
      setMessage("Enter a valid track length greater than zero.");
      return;
    }

    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 0) {
      setMessage("Enter a whole-number quantity of 0 or more. Use 0 for unlimited.");
      return;
    }

    const pieceLength = isMarker || isConnectorType ? 0 : (value ?? 0);

    setPieces((current) => {
      const existingIndex = current.findIndex(
        (piece) =>
          inventoryPieceKey(piece) ===
          inventoryPieceKey({
            type: pieceType,
            length: pieceLength,
          })
      );

      if (existingIndex === -1) {
        return [
          ...current,
          {
            id: crypto.randomUUID(),
            type: pieceType,
            length: pieceLength,
            quantity: parsedQuantity,
          },
        ];
      }

      const next = current.map((piece) => ({ ...piece }));
      const existing = next[existingIndex];
      const existingQuantity = existing.quantity === undefined ? 1 : Number(existing.quantity);

      existing.quantity =
        existingQuantity === 0 || parsedQuantity === 0
          ? 0
          : existingQuantity + parsedQuantity;

      return next;
    });

    setLength(isDot(pieceType) ? length : "");
    setQuantity("1");
    setMessage("");
  }

  function choosePieceType(type: TrackPiece["type"]) {
    // (a dot's "length" is how wide it is: one of two sizes)
    if (isDot(type)) setLength(isDot(pieceType) ? length : "0.25");
    else if (isDot(pieceType)) setLength("");
    setPieceType(type);
  }

  function updatePieceQuantity(id: string, value: string) {
    if (!/^\d*$/.test(value)) return;

    const parsed = value === "" ? 0 : Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) return;

    setPieces((current) =>
      current.map((piece) =>
        piece.id === id ? { ...piece, quantity: parsed } : piece
      )
    );
  }

  function removePiece(id: string) {
    setPieces((current) => current.filter((piece) => piece.id !== id));
  }

const canPublishOfficial = canPublishOfficialTrackSet(role);

  function resetEditor() {
    setEditingTrackSetId(null);
    setName("");
    setDescription("");
    setPieces([]);
    setPieceType("straight");
    setLength("");
    setQuantity("1");
    setVisibility("private");
    setOfficialClubTrackSet(false);
    setMessage("");
  }

  function beginEditTrackSet(trackSet: TrackSet) {
    setEditingTrackSetId(trackSet.id);
    setName(trackSet.name);
    setDescription(trackSet.description ?? "");
    setPieces(groupInventoryPieces(trackSet.pieces));
    setPieceType("straight");
    setLength("");
    setQuantity("1");
    setVisibility(trackSet.visibility ?? "private");
    setOfficialClubTrackSet(trackSet.officialClubTrackSet === true);
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    if (mode !== "editor" || !trackSetId || loading) return;

    const target = trackSets.find((trackSet) => trackSet.id === trackSetId);
    if (target) {
      beginEditTrackSet(target);
    } else if (trackSets.length > 0) {
      setMessage("That track set could not be found.");
    }
  }, [mode, trackSetId, loading, trackSets]);

  async function saveTrackSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!user) {
      setMessage("Please log in before managing a track set.");
      return;
    }

    if (!name.trim()) {
      setMessage("Give your track set a name.");
      return;
    }

    if (pieces.length === 0) {
      setMessage("Add at least one track piece.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const existingTrackSet = editingTrackSetId
        ? trackSets.find((trackSet) => trackSet.id === editingTrackSetId)
        : undefined;
      const officialValue = canPublishOfficial
        ? officialClubTrackSet
        : existingTrackSet?.officialClubTrackSet === true;
      const nextVisibility = officialValue ? "public" : visibility;

      const trackSetData = {
        name: name.trim(),
        description: description.trim(),
        ownerId: user.uid,
        pieces: groupInventoryPieces(pieces).map(({ id, type, length, quantity }) => ({
          id,
          type,
          length,
          quantity: quantity === undefined ? 1 : quantity,
        })),
        visibility: nextVisibility,
        officialClubTrackSet: officialValue,
        ...(officialValue
          ? {
              officialClubTrackSetBy: canPublishOfficial
                ? user.uid
                : existingTrackSet?.officialClubTrackSetBy ?? user.uid,
              officialClubTrackSetAt: serverTimestamp(),
            }
          : {
              officialClubTrackSetBy: null,
              officialClubTrackSetAt: null,
            }),
      };

      if (editingTrackSetId) {
        await updateDoc(doc(db, "trackSets", editingTrackSetId), trackSetData);
        setMessage(`"${name.trim()}" updated.`);
      } else {
        await addDoc(collection(db, "trackSets"), {
          ...trackSetData,
          createdAt: serverTimestamp(),
        });
        setMessage("Track set saved.");
      }

      setEditingTrackSetId(null);
      setName("");
      setDescription("");
      setPieces([]);
      setPieceType("straight");
      setLength("");
      setVisibility("private");
      setOfficialClubTrackSet(false);

      if (mode === "editor") {
        router.push("/track-sets");
      }
    } catch (error) {
      console.error(error);
      setMessage(
        error instanceof Error
          ? `Unable to ${editingTrackSetId ? "update" : "save"} the track set: ${error.message}`
          : `Unable to ${editingTrackSetId ? "update" : "save"} the track set. Please try again.`
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteTrackSet(id: string) {
    if (!confirm("Delete this track set?")) return;

    try {
      await deleteDoc(doc(db, "trackSets", id));
    } catch (error) {
      console.error(error);
      setMessage(
        error instanceof Error
          ? `Unable to delete the track set: ${error.message}`
          : "Unable to delete the track set."
      );
    }
  }


  async function changeTrackSetVisibility(
    trackSet: TrackSet,
    nextVisibility: TrackVisibility
  ) {
    if ((trackSet.visibility ?? "private") === nextVisibility) return;

    if (trackSet.officialClubTrackSet === true && nextVisibility === "private") {
      setMessage("Official club track sets must remain public.");
      return;
    }

    try {
      await updateDoc(doc(db, "trackSets", trackSet.id), {
        visibility: nextVisibility,
      });
      setMessage(
        nextVisibility === "public"
          ? `"${trackSet.name}" is now public.`
          : `"${trackSet.name}" is now private.`
      );
    } catch (error) {
      console.error(error);
      setMessage(
        error instanceof Error
          ? `Unable to change visibility: ${error.message}`
          : "Unable to change track set visibility."
      );
    }
  }


  const filteredTrackSets = trackSets.filter((trackSet) => {
    const term = trackSetSearch.trim().toLowerCase();
    if (!term) return true;

    return (
      trackSet.name.toLowerCase().includes(term) ||
      (trackSet.description ?? "").toLowerCase().includes(term)
    );
  });

  if (!loading && !user) {
    return (
      <div className="track-set-manager-v2 track-sets-login">
        <h2>Login required</h2>
        <p>Please log in to create and manage your club track sets.</p>
      </div>
    );
  }

  const pieceLabel = (type: TrackPiece["type"]) => {
    if (type === "straight") return "Straight";
    if (type === "oval") return "Oval end";
    if (type === "low-straight") return "White straight (low)";
    if (type === "orange-dot") return "Orange bot dot";
    if (type === "green-dot") return "Green bot dot";
    if (type === "yellow-marker") return "Yellow marker";
    if (type === "red-marker") return "Red marker";
    if (type === "forty-five") return "45° Join";
    if (type === "ninety-degree-join") return "90° Join";
    if (type === "t-piece") return "T-Piece";
    return "Straight Join";
  };

  const isMarker = (type: TrackPiece["type"]) =>
    type === "yellow-marker" || type === "red-marker";

  const isConnector = (type: TrackPiece["type"]) =>
    type === "forty-five" || type === "ninety-degree-join" || type === "t-piece" || type === "straight-join";

  const pieceSize = (piece: TrackPiece) =>
    isMarker(piece.type) || isConnector(piece.type) ? "—" : isDot(piece.type) ? `${Math.round(dotSize(piece.length) * 1000)} mm` : formatLength(piece.length);

  const pieceSymbol = (piece: TrackPiece) => {
    if (piece.type === "straight") return <span className="inventory-symbol inventory-symbol-straight" aria-hidden="true" />;
    if (piece.type === "oval") return <span className="inventory-symbol inventory-symbol-oval" aria-hidden="true" />;
    if (piece.type === "low-straight") return <span className="inventory-symbol inventory-symbol-low" aria-hidden="true" />;
    if (isDot(piece.type)) return <span className="inventory-symbol inventory-symbol-dot" aria-hidden="true"><BotDot type={piece.type} size={dotSize(piece.length) > 0.275 ? 26 : 22} /></span>;
    if (isMarker(piece.type)) return <span className={`inventory-symbol inventory-symbol-marker inventory-symbol-${piece.type}`} aria-hidden="true" />;
    return <span className={`inventory-symbol inventory-symbol-connector inventory-symbol-${piece.type}`} aria-hidden="true">+</span>;
  };

  const renderInventoryTable = (source: TrackPiece[]) => {
    const sorted = [...source].sort(sortInventoryPieces);
    const straight = sorted.filter((piece) => piece.type === "straight");
    const oval = sorted.filter((piece) => piece.type === "oval");
    const low = sorted.filter((piece) => piece.type === "low-straight");
    const dots = sorted.filter((piece) => isDot(piece.type));
    const markers = sorted.filter((piece) => isMarker(piece.type));
    const connectors = sorted.filter((piece) => isConnector(piece.type));

    const renderRow = (piece: TrackPiece) => (
      <div className="inventory-table-row" key={piece.id}>
        <div className="inventory-piece-name">
          {pieceSymbol(piece)}
          <span>{pieceLabel(piece.type)}</span>
        </div>
        <div className="inventory-piece-length">
          {pieceSize(piece)}
        </div>
        <div className="inventory-piece-qty">
          {formatInventoryQuantity(piece.quantity)}
        </div>
      </div>
    );

    const renderGroup = (title: string, items: TrackPiece[]) =>
      items.length > 0 ? (
        <div className="inventory-table-group" key={title}>
          <div className="inventory-table-group-title">{title}</div>
          {items.map(renderRow)}
        </div>
      ) : null;

    return (
      <div className="inventory-table">
        <div className="inventory-table-header">
          <span>Piece</span>
          <span>Length</span>
          <span>Qty</span>
        </div>
        {renderGroup("Straight pieces", straight)}
        {renderGroup("Oval ends", oval)}
        {renderGroup("White straights (low)", low)}
        {renderGroup("Bot dots", dots)}
        {renderGroup("Markers", markers)}
        {renderGroup("Calculated connectors", connectors)}
      </div>
    );
  };

  const renderEditor = () => (
    <section className="track-set-editor track-set-editor-page">
      <div className="track-set-manager-heading">
        <p className="eyebrow">TRACK PIECE INVENTORY</p>
        <h2>{editingTrackSetId ? "Edit track set" : "Create a track set"}</h2>
        <p className="section-intro">
          Define the physical pieces available in this track set.
        </p>
      </div>

      <form onSubmit={saveTrackSet} className="track-set-form">
        <label>
          Track set name
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Frome RCCC Track Set" maxLength={80} />
        </label>

        <label>
          Description
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Main carpet track set used for club meetings" maxLength={240} rows={3} />
        </label>

        <fieldset className="track-set-visibility-picker">
          <legend>Who can view this track set?</legend>
          <div className="track-set-visibility-options">
            <button type="button" className={visibility === "private" ? "active" : ""} onClick={() => setVisibility("private")} disabled={officialClubTrackSet}>
              <span aria-hidden="true">🔒</span> Private
            </button>
            <button type="button" className={visibility === "public" ? "active" : ""} onClick={() => setVisibility("public")}>
              <span aria-hidden="true">🌐</span> Public
            </button>
            <span className="track-set-visibility-help">Public track sets can be viewed and copied by other signed-in users. Private track sets are only available to you.</span>
          </div>
        </fieldset>

        {canPublishOfficial && (
          <fieldset className="track-set-official-picker">
            <legend>Club publishing</legend>
            <label className="track-set-official-option">
              <input type="checkbox" checked={officialClubTrackSet} onChange={(event) => { const checked = event.target.checked; setOfficialClubTrackSet(checked); if (checked) setVisibility("public"); }} />
              <span>Official club track set</span>
            </label>
            <p>Mark this inventory as an official club track set. Official club track sets are always public.</p>
          </fieldset>
        )}

        <div className="piece-entry-heading"><h3>Track piece inventory</h3></div>
        <div className="piece-entry">
          <label>
            Piece type
            <select value={pieceType} onChange={(event) => choosePieceType(event.target.value as TrackPiece["type"])}>
              <option value="straight">Straight line</option>
              <option value="oval">Straight line with oval end</option>
              <option value="low-straight">White straight (low)</option>
              <option value="orange-dot">Orange bot dot</option>
              <option value="green-dot">Green bot dot</option>
              <option value="yellow-marker">Yellow marker</option>
              <option value="red-marker">Red marker</option>
              <option value="forty-five">45° Join</option>
              <option value="ninety-degree-join">90° Join</option>
              <option value="t-piece">T-Piece</option>
              <option value="straight-join">Straight Join</option>
            </select>
          </label>
          {isDot(pieceType) ? <label>
            Size
            <select value={length} onChange={(event) => setLength(event.target.value)}>
              <option value="0.25">250 mm</option>
              <option value="0.3">300 mm</option>
            </select>
          </label> : <label>
            Length (m)
            <input value={length} onChange={(event) => setLength(event.target.value)} placeholder={pieceType === "yellow-marker" || pieceType === "red-marker" || pieceType === "forty-five" || pieceType === "ninety-degree-join" || pieceType === "t-piece" || pieceType === "straight-join" ? "Not required" : "e.g. 0.825"} inputMode="decimal" disabled={pieceType === "yellow-marker" || pieceType === "red-marker" || pieceType === "forty-five" || pieceType === "ninety-degree-join" || pieceType === "t-piece" || pieceType === "straight-join"} />
          </label>}
          <label>
            Quantity
            <input value={quantity} onChange={(event) => setQuantity(event.target.value)} placeholder="e.g. 4" inputMode="numeric" min="0" step="1" type="number" />
            <span className="track-set-field-help">0 = unlimited</span>
          </label>
          <button type="button" className="secondary-button add-piece-button" onClick={addPiece}>Add / update</button>
        </div>

        {pieces.length > 0 && (
          <div className="piece-list">
            {[...pieces].sort(sortInventoryPieces).map((piece) => (
              <div className="piece-row" key={piece.id}>
                <div className="piece-row-name">{pieceSymbol(piece)}<span>{pieceLabel(piece.type)}</span></div>
                <strong>{pieceSize(piece)}</strong>
                <label className="piece-quantity-control">
                  <span>Qty</span>
                  <input type="number" min="0" step="1" value={piece.quantity === undefined ? 1 : piece.quantity} onChange={(event) => updatePieceQuantity(piece.id, event.target.value)} aria-label={`Quantity for ${piece.type} ${piece.length}`} />
                </label>
                <button type="button" onClick={() => removePiece(piece.id)} aria-label={`Remove ${pieceLabel(piece.type)} ${piece.type === "yellow-marker" || piece.type === "red-marker" ? "" : formatLength(piece.length)}`}>×</button>
              </div>
            ))}
          </div>
        )}

        {message && <p className="track-set-message">{message}</p>}
        <div className="track-set-form-actions">
          <button className="primary-button" disabled={saving}>{saving ? (editingTrackSetId ? "Updating..." : "Saving...") : (editingTrackSetId ? "Update track set" : "Create track set")}</button>
          <button type="button" className="secondary-button" onClick={() => router.push("/track-sets")} disabled={saving}>Cancel</button>
        </div>
      </form>
    </section>
  );

  const renderList = () => (
    <section className="saved-track-sets track-set-list-page">
      <div className="saved-track-sets-heading">
        <div className="saved-track-sets-title">
          <p className="eyebrow">YOUR INVENTORY</p>
          <h2>Your Track Sets</h2>
        </div>
        <div className="track-set-list-controls">
          <label className="track-set-search">
            <span aria-hidden="true">⌕</span>
            <input value={trackSetSearch} onChange={(event) => setTrackSetSearch(event.target.value)} placeholder="Search track sets..." aria-label="Search track sets" />
          </label>
          <span className="track-set-count">{filteredTrackSets.length} {filteredTrackSets.length === 1 ? "track set" : "track sets"}</span>
        </div>
      </div>

      {loading ? <p className="section-intro">Loading your track sets...</p> : filteredTrackSets.length === 0 ? (
        <div className="empty-track-sets">
          <p>{trackSets.length === 0 ? "No track sets created yet." : "No track sets match your search."}</p>
          <span>{trackSets.length === 0 ? "Create a track set to define the physical inventory available to you." : "Try a different name or description."}</span>
        </div>
      ) : (
        <div className="track-set-inventory-list">
          <div className="track-set-inventory-header">
            <span>Name</span><span>Description</span><span>Track pieces</span><span>Markers</span><span>Visibility</span><span>Actions</span>
          </div>
          {filteredTrackSets.map((trackSet) => {
            const isPublic = trackSet.visibility === "public";
            const physicalPieces = trackSet.pieces.filter((piece) => piece.type === "straight" || piece.type === "oval" || piece.type === "low-straight");
            const markers = trackSet.pieces.filter((piece) => isDot(piece.type) || piece.type === "yellow-marker" || piece.type === "red-marker");
            const pieceCount = inventoryItemCount(physicalPieces);
            const markerCount = markers.reduce((total, piece) => total + (piece.quantity === 0 ? 0 : Number(piece.quantity ?? 1)), 0);
            const hasUnlimitedMarkers = markers.some((piece) => Number(piece.quantity ?? 1) === 0);
            return (
              <article className="track-set-inventory-row" key={trackSet.id}>
                <div className="track-set-inventory-name"><strong>{trackSet.name}</strong>{trackSet.officialClubTrackSet === true && <span className="track-set-official-badge">Official club</span>}</div>
                <div className="track-set-inventory-description">{trackSet.description || "—"}</div>
                <div>{pieceCount}</div>
                <div>{hasUnlimitedMarkers ? "Unlimited" : markerCount}</div>
                <div><span className={`track-set-visibility-badge ${isPublic ? "public" : "private"}`}>{isPublic ? "🌐 Public" : "🔒 Private"}</span></div>
                <div className="track-set-inventory-actions">
                  <button type="button" className="secondary-button" onClick={() => router.push(`/track-sets/${trackSet.id}/edit`)}>View / Edit</button>
                  <button type="button" className="danger-action" onClick={() => deleteTrackSet(trackSet.id)}>Delete</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className={`track-set-manager-v2 ${mode === "list" ? "track-set-manager-list-mode" : ""}`}>
      {mode === "editor" ? renderEditor() : (
        <>
          {renderList()}
          <section className="track-set-help-panel">
            <strong>Need help?</strong>
            <span>Track sets are collections of physical straight, oval-end, bot dot and marker pieces that you can use when designing tracks.</span>
          </section>
        </>
      )}
    </div>
  );
}
