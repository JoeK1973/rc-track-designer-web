"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { auth } from "@/lib/firebase";
import { ensureUserProfile } from "@/lib/userProfile";
import type { UserRole } from "@/lib/userProfile";

export default function Header() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<UserRole | null>(null);
  const [username, setUsername] = useState("");
  const [usernamePromptOpen, setUsernamePromptOpen] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [usernameSaving, setUsernameSaving] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (!currentUser) {
        setRole(null);
        setUsername("");
        setUsernamePromptOpen(false);
        setUsernameDraft("");
        setUsernameError("");
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const profile = await ensureUserProfile(currentUser);
        setRole(profile.role);
        const profileUsername = profile.username?.trim() || "";
        setUsername(profileUsername || currentUser.displayName?.trim() || "Racer");
        if (!profileUsername) {
          setUsernameDraft("");
          setUsernameError("");
          setUsernamePromptOpen(true);
        } else {
          setUsernamePromptOpen(false);
        }
      } catch (error) {
        console.error("Unable to initialise user profile:", error);
        setRole(null);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  async function handleUsernameSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || usernameSaving) return;

    const trimmedUsername = usernameDraft.trim();
    const usernameKey = trimmedUsername.toLowerCase();

    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(trimmedUsername)) {
      setUsernameError(
        "Username must be 3–24 characters and use only letters, numbers, dots, underscores or hyphens."
      );
      return;
    }

    setUsernameSaving(true);
    setUsernameError("");

    try {
      const usernameRef = doc(db, "usernames", usernameKey);
      const profileRef = doc(db, "profiles", user.uid);

      // Claim the username first. A username document can only be created
      // by its owner, so this also prevents two users claiming the same name.
      const usernameSnapshot = await getDoc(usernameRef);
      if (usernameSnapshot.exists() && usernameSnapshot.data().uid !== user.uid) {
        throw new Error("That username is already taken. Please choose another one.");
      }

      if (!usernameSnapshot.exists()) {
        await setDoc(usernameRef, {
          uid: user.uid,
          username: trimmedUsername,
          usernameKey,
          createdAt: serverTimestamp(),
        });
      }

      // Update the profile after the claim exists. This deliberately avoids
      // a getAfter() transaction dependency, making the flow reliable for
      // existing accounts as well as newly registered users.
      await updateDoc(profileRef, {
        username: trimmedUsername,
        usernameKey,
      });

      setUsername(trimmedUsername);
      setUsernamePromptOpen(false);
    } catch (error) {
      setUsernameError(
        error instanceof Error
          ? error.message
          : "Unable to save your username. Please try again."
      );
    } finally {
      setUsernameSaving(false);
    }
  }

  async function handleLogout() {
    await signOut(auth);
  }

  const roleLabel =
    role === "admin" ? "Admin" : role === "clubRep" ? "Club Rep" : null;

  return (
    <>
    <header className="site-header">
      <Link href="/" className="brand" aria-label="RC Track Designer home">
        <svg className="brand-logo" width="52" height="36" viewBox="0 0 52 36" aria-hidden="true">
          <defs>
            <linearGradient id="brand-logo-track" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffb35c" />
              <stop offset="100%" stopColor="#f26b00" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="50" height="34" rx="9" fill="#17181b" stroke="rgba(255,255,255,.14)" />
          <path d="M17 27h18a9 9 0 0 0 0-18H17a9 9 0 0 0 0 18z" fill="none" stroke="url(#brand-logo-track)" strokeWidth="4.5" />
          <path d="M17 27h18a9 9 0 0 0 0-18H17a9 9 0 0 0 0 18z" fill="none" stroke="#fff" strokeWidth="0.9" strokeDasharray="2.5 3.5" opacity="0.75" />
          <rect x="22" y="24.6" width="8" height="4.8" fill="#e8e8e8" />
          <g fill="#17181b">
            <rect x="22" y="24.6" width="2" height="2.4" />
            <rect x="26" y="24.6" width="2" height="2.4" />
            <rect x="24" y="27" width="2" height="2.4" />
            <rect x="28" y="27" width="2" height="2.4" />
          </g>
        </svg>
        <span className="brand-wordmark">
          <span className="brand-wordmark-main"><span>RC</span> Track</span>
          <span className="brand-wordmark-sub">DESIGNER</span>
        </span>
      </Link>

      <nav className="header-actions">
        <Link href="/designer" className="nav-button">Designer</Link>

        <div className="nav-dropdown">
          <Link
            href="/track-sets"
            className="nav-button nav-dropdown-trigger"
            aria-haspopup="true"
          >
            Track Sets <span className="nav-dropdown-chevron" aria-hidden="true">⌄</span>
          </Link>
          <div className="nav-dropdown-menu" role="menu">
            <Link href="/track-sets" className="nav-dropdown-item" role="menuitem">
              My Track Sets
            </Link>
            <Link href="/public-track-sets" className="nav-dropdown-item" role="menuitem">
              Public Track Sets
            </Link>
          </div>
        </div>

        <div className="nav-dropdown">
          <Link
            href="/tracks"
            className="nav-button nav-dropdown-trigger"
            aria-haspopup="true"
          >
            Tracks <span className="nav-dropdown-chevron" aria-hidden="true">⌄</span>
          </Link>
          <div className="nav-dropdown-menu" role="menu">
            <Link href="/account" className="nav-dropdown-item" role="menuitem">
              My Tracks
            </Link>
            <Link href="/public-tracks" className="nav-dropdown-item" role="menuitem">
              Public Tracks
            </Link>
          </div>
        </div>

        <Link href="/sim" className="nav-button">
          Sim
        </Link>

        <Link href="/results" className="nav-button">
          Results
        </Link>

        {loading ? (
          <span className="auth-loading">Loading...</span>
        ) : user ? (
          <>
            {/* Admins already get the Admin nav link, so only club reps need the badge. */}
            {roleLabel && role !== "admin" && (
              <span
                className={`header-role-badge header-role-badge-${role}`}
                title={`Your account role: ${roleLabel}`}
              >
                {roleLabel}
              </span>
            )}

            {role === "admin" && (
              <Link href="/admin" className="nav-button admin-nav-button">
                Admin
              </Link>
            )}

            <span className="user-email">{username || user.displayName || "Racer"}</span>
            <button className="login-button" onClick={handleLogout}>Logout</button>
          </>
        ) : (
          <Link href="/login" className="login-button">Login</Link>
        )}
      </nav>
    </header>

      {usernamePromptOpen && (
        <div className="username-setup-backdrop" role="presentation">
          <section className="username-setup-modal" role="dialog" aria-modal="true" aria-labelledby="username-setup-title">
            <p className="eyebrow">ONE QUICK STEP</p>
            <h2 id="username-setup-title">Choose your username</h2>
            <p>
              Your username is what other racers will see when you publish a track or leave a comment. Your email address will not be shown publicly.
            </p>
            <form onSubmit={handleUsernameSubmit} className="username-setup-form">
              <label>
                Username
                <input
                  type="text"
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value.replace(/\s/g, ""))}
                  placeholder="e.g. JoeK"
                  minLength={3}
                  maxLength={24}
                  autoComplete="username"
                  autoFocus
                  required
                />
              </label>
              <span className="auth-field-hint">3–24 characters: letters, numbers, dots, underscores or hyphens.</span>
              {usernameError && <div className="auth-error" role="alert">{usernameError}</div>}
              <button type="submit" className="primary-button" disabled={usernameSaving}>
                {usernameSaving ? "Saving…" : "Save username"}
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
