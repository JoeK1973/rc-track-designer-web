import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "@/lib/firestore";
import { auth } from "@/lib/firebase";

/**
 * While the register form is setting up a brand-new account, other code that
 * reacts to the sign-in (the header, mainly) must not create a profile of its
 * own: that one would have no username, the register form's save would then be
 * refused as an edit, and the failed sign-up left an orphan profile behind.
 * ensureUserProfile() waits for this to settle first.
 */
let registrationInProgress: Promise<void> | null = null;

/** Call before creating the account; call the returned function when done (success or failure). */
export function beginRegistration(): () => void {
  let finish: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  registrationInProgress = pending;
  return () => {
    if (registrationInProgress === pending) registrationInProgress = null;
    finish();
  };
}

export type UserRole = "user" | "clubRep" | "admin";

export type UserProfile = {
  email: string;
  displayName: string;
  username?: string;
  usernameKey?: string;
  role: UserRole;
  clubId?: string | null;
  createdAt?: unknown;
};

/**
 * Ensures every authenticated user has a Firestore profile.
 * New profiles are always created with the least-privileged role: user.
 * Existing roles are never overwritten.
 *
 * If a profile already exists but its displayName is blank, and Firebase
 * now has a displayName, synchronise that name into Firestore.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  if (registrationInProgress) {
    await registrationInProgress;
    // A failed sign-up deletes its account; never create a profile for it.
    if (auth.currentUser?.uid !== user.uid) {
      throw new Error("This sign-in is no longer active.");
    }
  }

  const profileRef = doc(db, "profiles", user.uid);
  const snapshot = await getDoc(profileRef);

  const firebaseDisplayName = user.displayName?.trim() ?? "";

  if (snapshot.exists()) {
    const existingProfile = snapshot.data() as UserProfile;

    if (!existingProfile.displayName?.trim() && firebaseDisplayName) {
      // Best effort: the Firestore rules only let users change their username,
      // so this can be refused. Never let that stop the profile loading.
      try {
        await updateDoc(profileRef, {
          displayName: firebaseDisplayName,
        });
      } catch {
        return existingProfile;
      }

      return {
        ...existingProfile,
        displayName: firebaseDisplayName,
      };
    }

    return existingProfile;
  }

  const profile: UserProfile = {
    email: user.email ?? "",
    displayName: firebaseDisplayName,
    role: "user",
    createdAt: serverTimestamp(),
  };

  await setDoc(profileRef, profile);
  return profile;
}

/**
 * Centralised role permissions.
 *
 * These helpers are for UI/business rules only.
 * Firestore security rules remain the actual security boundary.
 */
export function canManageUsers(
  role: UserRole | null | undefined
): boolean {
  return role === "admin";
}

export function canPublishOfficialTrackSet(
  role: UserRole | null | undefined
): boolean {
  return role === "clubRep" || role === "admin";
}

export function canManageOwnTrackSet(
  role: UserRole | null | undefined
): boolean {
  return role === "user" || role === "clubRep" || role === "admin";
}

export function isClubRepOrAdmin(
  role: UserRole | null | undefined
): boolean {
  return role === "clubRep" || role === "admin";
}
