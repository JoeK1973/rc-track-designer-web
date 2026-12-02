import TrackSetManager from "@/components/TrackSetManager";

export default function CreateTrackSetPage() {
  return (
    <main>
      <section className="track-sets-page">
        <div className="page-heading track-sets-page-heading">
          <p className="eyebrow">TRACK SETS</p>
          <h1>Create Track Set</h1>
          <p>Create a new physical track-piece inventory for use in the Track Designer.</p>
        </div>
        <TrackSetManager mode="editor" />
      </section>
    </main>
  );
}
