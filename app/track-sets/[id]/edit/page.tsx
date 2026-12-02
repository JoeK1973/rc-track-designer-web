"use client";

import { useParams } from "next/navigation";
import TrackSetManager from "@/components/TrackSetManager";

export default function EditTrackSetPage() {
  const params = useParams<{ id: string }>();

  return (
    <main>
      <section className="track-sets-page">
        <div className="page-heading track-sets-page-heading">
          <p className="eyebrow">TRACK SETS</p>
          <h1>Edit Track Set</h1>
          <p>Update the physical track-piece inventory in this track set.</p>
        </div>
        <TrackSetManager mode="editor" trackSetId={params.id} />
      </section>
    </main>
  );
}
