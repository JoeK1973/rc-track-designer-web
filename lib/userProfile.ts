import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "@/lib/firestore";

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
  const profileRef = doc(db, "profiles", user.uid);
  const snapshot = await getDoc(profileRef);

  const firebaseDisplayName = user.displayName?.trim() ?? "";

  if (snapshot.exists()) {
    const existingProfile = snapshot.data() as UserProfile;

    if (!existingProfile.displayName?.trim() && firebaseDisplayName) {
      await updateDoc(profileRef, {
        displayName: firebaseDisplayName,
      });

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
