"use client";

import { useEffect } from "react";

export default function TracksPage() {
  useEffect(() => {
    window.location.replace("/account");
  }, []);

  return (
    <main className="tracks-page">
      <section className="tracks-empty">
        <p>Opening your account...</p>
      </section>
    </main>
  );
}
