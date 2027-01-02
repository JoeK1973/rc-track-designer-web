"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  doc,
  type Timestamp,
} from "firebase/firestore";
import HallRequestsAdmin from "@/components/HallRequestsAdmin";
import TestReportsAdmin from "@/components/TestReportsAdmin";
import { auth } from "@/lib/firebase";
import { db } from "@/lib/firestore";
import {
  ensureUserProfile,
  canManageUsers,
  type UserProfile,
  type UserRole,
} from "@/lib/userProfile";

type AdminProfile = UserProfile & {
  id: string;
  createdAt?: Timestamp | null;
};

type Club = {
  id: string;
  name: string;
  createdAt?: Timestamp | null;
};

const roleLabels: Record<UserRole, string> = {
  user: "User",
  clubRep: "Club Rep",
  admin: "Admin",
};

function formatDate(value: Timestamp | null | undefined) {
  if (!value) return "—";
  try {
    return value.toDate().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

// (for the server that keeps the hall requests)
const adminToken = async () => (await auth.currentUser?.getIdToken()) ?? "";

export default function AdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(null);
  const [profiles, setProfiles] = useState<AdminProfile[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [search, setSearch] = useState("");
  const [newClubName, setNewClubName] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingClubs, setLoadingClubs] = useState(false);
  const [savingClub, setSavingClub] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setErrorMessage("");
      setSuccessMessage("");

      if (!currentUser) {
        setCurrentProfile(null);
        setProfiles([]);
        setClubs([]);
        setLoading(false);
        return;
      }

      try {
        const profile = await ensureUserProfile(currentUser);
        setCurrentProfile(profile);

        if (profile.role === "admin") {
          await Promise.all([loadProfiles(), loadClubs()]);
        }
      } catch (error) {
        console.error(error);
        setErrorMessage("Unable to load the admin area. Please try again.");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  async function loadProfiles() {
    setLoadingUsers(true);
    try {
      const profilesQuery = query(
        collection(db, "profiles"),
        orderBy("email", "asc")
      );
      const snapshot = await getDocs(profilesQuery);
      setProfiles(
        snapshot.docs.map((profileDoc) => ({
          id: profileDoc.id,
          ...(profileDoc.data() as Omit<AdminProfile, "id">),
        }))
      );
    } catch (error) {
      console.error(error);
      setErrorMessage(
        "Unable to load users. Check that the Firestore rules are deployed."
      );
    } finally {
      setLoadingUsers(false);
    }
  }

  async function loadClubs() {
    setLoadingClubs(true);
    try {
      const snapshot = await getDocs(collection(db, "clubs"));
      const loaded = snapshot.docs
        .map((clubDoc) => ({
          id: clubDoc.id,
          ...(clubDoc.data() as Omit<Club, "id">),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setClubs(loaded);
    } catch (error) {
      console.error(error);
      setErrorMessage(
        "Unable to load clubs. Check that the Firestore rules are deployed."
      );
    } finally {
      setLoadingClubs(false);
    }
  }

  async function createClub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || currentProfile?.role !== "admin") return;

    const name = newClubName.trim();
    if (!name) return;

    setSavingClub(true);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const duplicate = clubs.some(
        (club) => club.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        setErrorMessage("A club with that name already exists.");
        return;
      }

      const clubRef = await addDoc(collection(db, "clubs"), {
        name,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });

      setClubs((current) =>
        [...current, { id: clubRef.id, name }].sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
      setNewClubName("");
      setSuccessMessage(`Club “${name}” created.`);
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to create the club.");
    } finally {
      setSavingClub(false);
    }
  }

  async function changeRole(profile: AdminProfile, role: UserRole) {
    if (!user || currentProfile?.role !== "admin") return;
    if (profile.id === user.uid || profile.role === role) return;

    setUpdatingId(profile.id);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const updates: Record<string, unknown> = {
        role,
        updatedAt: serverTimestamp(),
      };
      if (role !== "clubRep") updates.clubId = null;

      await updateDoc(doc(db, "profiles", profile.id), updates);

      setProfiles((current) =>
        current.map((item) =>
          item.id === profile.id
            ? { ...item, role, ...(role !== "clubRep" ? { clubId: null } : {}) }
            : item
        )
      );
      setSuccessMessage(
        `${profile.email || profile.displayName || "User"} is now ${roleLabels[role]}.`
      );
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to change this user's role.");
    } finally {
      setUpdatingId(null);
    }
  }

  async function changeClub(profile: AdminProfile, clubId: string) {
    if (!user || currentProfile?.role !== "admin" || profile.role !== "clubRep") return;

    setUpdatingId(profile.id);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      await updateDoc(doc(db, "profiles", profile.id), {
        clubId: clubId || null,
        updatedAt: serverTimestamp(),
      });

      setProfiles((current) =>
        current.map((item) =>
          item.id === profile.id ? { ...item, clubId: clubId || null } : item
        )
      );

      const clubName = clubs.find((club) => club.id === clubId)?.name;
      setSuccessMessage(
        `${profile.email || profile.displayName || "User"} is assigned to ${clubName || "no club"}.`
      );
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to assign this club representative.");
    } finally {
      setUpdatingId(null);
    }
  }

  const clubById = useMemo(
    () => new Map(clubs.map((club) => [club.id, club.name])),
    [clubs]
  );

  const filteredProfiles = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return profiles;

    return profiles.filter((profile) =>
      [
        profile.displayName,
        profile.email,
        roleLabels[profile.role],
        profile.clubId ? clubById.get(profile.clubId) : "",
      ]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(term))
    );
  }, [profiles, search, clubById]);

  if (loading) {
    return <main className="admin-page"><div className="admin-loading">Loading admin area…</div></main>;
  }

  if (!user) {
    return (
      <main className="admin-page">
        <section className="admin-card admin-access-card">
          <p className="admin-eyebrow">ADMIN</p>
          <h1>Sign in required</h1>
          <p>You need to be signed in to access the admin area.</p>
        </section>
      </main>
    );
  }

  if (!canManageUsers(currentProfile?.role)) {
    return (
      <main className="admin-page">
        <section className="admin-card admin-access-card">
          <p className="admin-eyebrow">ADMIN</p>
          <h1>Access denied</h1>
          <p>Your account does not have administrator permissions.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-heading">
          <div>
            <p className="admin-eyebrow">ADMIN</p>
            <h1>User & club management</h1>
            <p>Manage user roles, create clubs and assign each Club Rep to one club.</p>
          </div>
          <div className="admin-summary">
            <strong>{profiles.length}</strong>
            <span>registered profiles</span>
          </div>
        </header>

        {errorMessage && <div className="admin-alert admin-alert-error" role="alert">{errorMessage}</div>}
        {successMessage && <div className="admin-alert admin-alert-success" role="status">{successMessage}</div>}

        <TestReportsAdmin getToken={adminToken} />

        <HallRequestsAdmin getToken={adminToken} />

        <section className="admin-card">
          <div className="admin-card-toolbar">
            <div>
              <h2>Clubs</h2>
              <p>Create the clubs that Club Reps can be assigned to.</p>
            </div>
          </div>

          <form className="admin-club-form" onSubmit={createClub}>
            <input
              value={newClubName}
              onChange={(event) => setNewClubName(event.target.value)}
              placeholder="Club name"
              maxLength={120}
              aria-label="New club name"
            />
            <button type="submit" className="admin-primary-button" disabled={savingClub || !newClubName.trim()}>
              {savingClub ? "Creating…" : "Create Club"}
            </button>
          </form>

          <div className="admin-club-list">
            {loadingClubs ? <span>Loading clubs…</span> : clubs.length === 0 ? <span>No clubs created yet.</span> : clubs.map((club) => (
              <span className="admin-club-pill" key={club.id}>{club.name}</span>
            ))}
          </div>
        </section>

        <section className="admin-card">
          <div className="admin-card-toolbar">
            <div>
              <h2>Users</h2>
              <p>Assign User, Club Rep or Admin roles. A Club Rep can belong to exactly one club.</p>
            </div>
            <div className="admin-search-wrap">
              <span aria-hidden="true">⌕</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search users…" aria-label="Search users" />
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>User</th><th>Username</th><th>Email</th><th>Role</th><th>Club</th><th>Created</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {loadingUsers ? (
                  <tr><td colSpan={7} className="admin-table-message">Loading users…</td></tr>
                ) : filteredProfiles.length === 0 ? (
                  <tr><td colSpan={7} className="admin-table-message">{profiles.length === 0 ? "No user profiles found." : "No users match your search."}</td></tr>
                ) : filteredProfiles.map((profile) => {
                  const isCurrentUser = profile.id === user.uid;
                  const isUpdating = updatingId === profile.id;
                  return (
                    <tr key={profile.id}>
                      <td><div className="admin-user-name">{profile.displayName || "Unnamed user"}{isCurrentUser && <span className="admin-you">You</span>}</div></td>
                      <td className="admin-email-cell">{profile.username || "—"}</td>
                      <td className="admin-email-cell">{profile.email || "—"}</td>
                      <td><span className={`admin-role-badge admin-role-${profile.role}`}>{roleLabels[profile.role]}</span></td>
                      <td className="admin-club-cell">
                        {profile.role === "clubRep" ? (
                          <select
                            value={profile.clubId ?? ""}
                            onChange={(event) => changeClub(profile, event.target.value)}
                            disabled={isUpdating || clubs.length === 0}
                            aria-label={`Club for ${profile.email || profile.displayName || "user"}`}
                          >
                            <option value="">Unassigned</option>
                            {clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
                          </select>
                        ) : <span className="admin-no-club">—</span>}
                      </td>
                      <td className="admin-date-cell">{formatDate(profile.createdAt)}</td>
                      <td className="admin-role-cell">
                        <select value={profile.role} onChange={(event) => changeRole(profile, event.target.value as UserRole)} disabled={isCurrentUser || isUpdating} aria-label={`Role for ${profile.email || profile.displayName || "user"}`}>
                          <option value="user">User</option>
                          <option value="clubRep">Club Rep</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="admin-note">A Club Rep without an assigned club cannot mark a track as an official track. Your own role cannot be changed from this page.</p>
        </section>
      </div>
    </main>
  );
}
