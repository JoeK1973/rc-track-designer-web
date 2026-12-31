"use client";

// The invite page (/race?room=CODE): sign in if needed, load the room's track,
// then open the simulator and join the room.

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { loadRoom, normaliseRoomCode, type RoomInfo } from "@/lib/online/room";
import { roomName } from "@/lib/online/roomList";
import { GAME_URL, needsTheGame, outdoorName } from "@/lib/online/outdoorRoom";
import TrackDriveSim from "@/components/drive/TrackDriveSim";
import { normaliseHall } from "@/lib/hallKind";
import { normaliseMargins } from "@/lib/hallMargins";
import { normaliseBoards } from "@/lib/hallBoards";
import { normaliseRostrumHeight } from "@/lib/rostrumStand";
import { normalisePitTables } from "@/lib/pitTables";
import { normaliseViewPoints } from "@/lib/viewPoints";
import { cleanGrid, cleanStartLine, type DriveDirectionArrow, type DrivePiece, type RostrumSide } from "@/components/drive/trackGeometry";

export default function RaceRoom({ room }: { room: string }) {
  const router = useRouter();
  const code = normaliseRoomCode(room);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user || !code) return;
    let cancelled = false;
    loadRoom(code)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded) setInfo(loaded);
        else setError("That room has closed.");
      })
      .catch((reason) => {
        if (!cancelled) setError(`Couldn't open the room: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [user, code]);

  const outdoors = info ? outdoorName(info.track) : null;

  if (info && code && !outdoors) {
    return (
      <TrackDriveSim
        pieces={info.track.pieces as DrivePiece[]}
        trackLength={info.track.trackLength}
        trackWidth={info.track.trackWidth}
        rostrum={info.track.rostrum as RostrumSide}
        rostrumHeight={normaliseRostrumHeight(info.track.rostrumHeight)}
        hall={normaliseHall(info.track.hall)}
        hallTurned={info.track.hallTurned === true}
        hallMargins={normaliseMargins(info.track.hallMargins)}
        hallBoards={normaliseBoards(info.track.hallBoards)}
        pitTables={normalisePitTables(info.track.pitTables)}
        viewPoints={normaliseViewPoints(info.track.viewPoints)}
        directionArrow={info.track.directionArrow as DriveDirectionArrow | null}
        startLine={cleanStartLine(info.track.startLine)}
        gridPositions={cleanGrid(info.track.gridPositions)}
        trackName={info.track.name}
        joinRoom={code}
        joinTrack={JSON.stringify(info.track)}
        closeLabel="Main menu"
        onClose={() => router.push("/sim")}
      />
    );
  }

  let body: React.ReactNode;
  if (!code) body = <p className="auth-intro">This invite link is missing its room code.</p>;
  else if (user === undefined) body = <p className="auth-intro">Checking you&apos;re signed in…</p>;
  else if (!user)
    body = (
      <>
        <p className="auth-intro">Sign in to join the room. You&apos;ll come straight back here.</p>
        <p>
          <Link className="primary-button" href={`/login?next=${encodeURIComponent(`/race?room=${code}`)}`}>
            Sign in
          </Link>{" "}
          <Link href={`/register?next=${encodeURIComponent(`/race?room=${code}`)}`}>Create an account</Link>
        </p>
      </>
    );
  else if (outdoors)
    body = (
      <>
        <p className="auth-intro">{needsTheGame(outdoors)}</p>
        <p>
          <a className="primary-button" href={GAME_URL} target="_blank" rel="noreferrer">
            Get the game
          </a>{" "}
          <Link className="secondary-button" href="/sim">
            Main menu
          </Link>
        </p>
      </>
    );
  else if (error)
    body = (
      <>
        <p className="auth-intro">{error}</p>
        <p>
          <Link className="primary-button" href="/sim">
            Main menu
          </Link>
        </p>
      </>
    );
  else body = <p className="auth-intro">Opening the room…</p>;

  return (
    <main>
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">ONLINE RACE</p>
          <h1>{info ? roomName(info.hostName) : "Online race"}</h1>
          {body}
        </div>
      </section>
    </main>
  );
}
