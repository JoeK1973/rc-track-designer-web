"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  deleteUser,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { beginRegistration, ensureUserProfile } from "@/lib/userProfile";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firestore";

/** Where to go after signing in: a same-site `?next=` path (e.g. a race invite), else the account page. */
function afterSignIn() {
  if (typeof window === "undefined") return "/account";
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/account";
}

type AuthFormProps = {
  mode: "login" | "register";
};

export default function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const isLogin = mode === "login";
  // Keep a race invite (?next=) when switching between login and register.
  const [nextQuery, setNextQuery] = useState("");
  useEffect(() => {
    const next = afterSignIn();
    setNextQuery(next === "/account" ? "" : `?next=${encodeURIComponent(next)}`);
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setResetMessage("");
    setLoading(true);

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const trimmedDisplayName = displayName.trim();
        const trimmedUsername = username.trim();
        const usernameKey = trimmedUsername.toLowerCase();

        if (!trimmedDisplayName) {
          setErrorMessage("Please enter your name.");
          setLoading(false);
          return;
        }

        if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(trimmedUsername)) {
          setErrorMessage(
            "Username must be 3–24 characters and use only letters, numbers, dots, underscores or hyphens."
          );
          setLoading(false);
          return;
        }

        // Hold back the header's own profile set-up until this form has
        // finished (see beginRegistration in lib/userProfile.ts).
        const finishRegistration = beginRegistration();
        let userCredential;
        try {
          userCredential = await createUserWithEmailAndPassword(
            auth,
            email.trim(),
            password
          );

          await updateProfile(userCredential.user, {
            displayName: trimmedDisplayName,
          });

          const usernameRef = doc(db, "usernames", usernameKey);
          const profileRef = doc(db, "profiles", userCredential.user.uid);
          let usernameCreatedByThisRegistration = false;

          try {
            // Claim the username before creating the profile. The Firestore
            // rules can then validate the profile against an already-existing
            // username document, avoiding transaction/getAfter permission
            // issues for new and existing accounts.
            const usernameSnapshot = await getDoc(usernameRef);

            if (usernameSnapshot.exists()) {
              throw new Error("That username is already taken. Please choose another one.");
            }

            await setDoc(usernameRef, {
              uid: userCredential.user.uid,
              username: trimmedUsername,
              usernameKey,
              createdAt: serverTimestamp(),
            });
            usernameCreatedByThisRegistration = true;

            const existingProfile = await getDoc(profileRef);
            if (existingProfile.exists()) {
              // A profile was made for this account already (e.g. by another
              // tab): only add the username, which the rules allow.
              await updateDoc(profileRef, { username: trimmedUsername, usernameKey });
            } else {
              await setDoc(profileRef, {
                email: userCredential.user.email ?? "",
                displayName: trimmedDisplayName,
                username: trimmedUsername,
                usernameKey,
                role: "user",
                createdAt: serverTimestamp(),
              });
            }
          } catch (profileError) {
            if (usernameCreatedByThisRegistration) {
              try {
                await deleteDoc(usernameRef);
              } catch {
                // Best-effort cleanup before removing the new auth account.
              }
            }
            try {
              await deleteUser(userCredential.user);
            } catch {
              // If cleanup is not possible, the useful error below is still shown.
            }
            if (profileError instanceof Error) throw profileError;
            throw new Error("Unable to create your user profile. Please try again.");
          }
        } finally {
          finishRegistration();
        }

        await ensureUserProfile(userCredential.user);
        await sendEmailVerification(userCredential.user);
      }

      router.push(afterSignIn());
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(error.message.replace("Firebase: ", ""));
      } else {
        setErrorMessage("Something went wrong. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    setErrorMessage("");
    setResetMessage("");
    setLoading(true);

    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);

      await ensureUserProfile(result.user);

      router.push(afterSignIn());
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(error.message.replace("Firebase: ", ""));
      } else {
        setErrorMessage("Unable to sign in with Google. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordReset() {
    setErrorMessage("");
    setResetMessage("");

    if (!email.trim()) {
      setErrorMessage(
        "Enter your email address first, then click Forgot password."
      );
      return;
    }

    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, email.trim());

      setResetMessage(
        "Password reset email sent. Please check your inbox."
      );
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(error.message.replace("Firebase: ", ""));
      } else {
        setErrorMessage(
          "Unable to send the password reset email. Please try again."
        );
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      {!isLogin && (
        <>
        <label>
          Your name
          <input
            type="text"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="e.g. Joe Keaveney"
            maxLength={100}
            autoComplete="name"
            required
          />
        </label>

        <label>
          Username
          <input
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value.replace(/\s/g, ""))}
            placeholder="e.g. JoeK"
            minLength={3}
            maxLength={24}
            autoComplete="username"
            required
          />
          <span className="auth-field-hint">This is the name other racers will see when you publish tracks or comment.</span>
        </label>
        </>
      )}

      <label>
        Email address
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          autoComplete={isLogin ? "email" : "email"}
          required
        />
      </label>

      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={isLogin ? "Your password" : "At least 6 characters"}
          minLength={6}
          autoComplete={isLogin ? "current-password" : "new-password"}
          required
        />
      </label>

      {isLogin && (
        <button
          type="button"
          className="forgot-password-button"
          onClick={handlePasswordReset}
          disabled={loading}
        >
          Forgot password?
        </button>
      )}

      {errorMessage && (
        <div className="auth-error" role="alert">
          {errorMessage}
        </div>
      )}

      {resetMessage && (
        <div className="auth-success" role="status">
          {resetMessage}
        </div>
      )}

      <button className="primary-button auth-submit" disabled={loading}>
        {loading
          ? "Please wait..."
          : isLogin
            ? "Login"
            : "Create account"}
      </button>

      <button
        type="button"
        className="secondary-button auth-submit"
        onClick={handleGoogleSignIn}
        disabled={loading}
      >
        Continue with Google
      </button>

      <p className="auth-switch">
        {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
        <Link href={(isLogin ? "/register" : "/login") + nextQuery}>
          {isLogin ? "Register" : "Login"}
        </Link>
      </p>
    </form>
  );
}
