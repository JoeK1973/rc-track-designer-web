import Link from "next/link";

export default function Home() {
  return (
    <main>

      <section className="hero">
        <div className="hero-content">
          <p className="eyebrow">PLAN • BUILD • SAVE</p>
          <h1>Design your perfect RC track.</h1>
          <p className="hero-text">
            Create, experiment with and save RC racing track layouts using
            the track pieces available at your club.
          </p>

          <div className="hero-actions">
            <Link href="/designer" className="primary-button">Create a Track</Link>
            <Link href="/tracks" className="secondary-button">View My Tracks</Link>
          </div>
        </div>

        <div className="track-preview" aria-label="Track preview">
          <div className="preview-grid">
            <div className="track-line line-a" />
            <div className="track-line line-b" />
            <div className="track-line line-c" />
            <div className="track-line line-d" />
            <div className="track-line line-e" />
            <div className="track-label">YOUR TRACK</div>
          </div>
        </div>
      </section>

      <section className="feature-strip">
        <div>
          <strong>Set your dimensions</strong>
          <span>Define the exact size of your track area.</span>
        </div>
        <div>
          <strong>Use your club&apos;s pieces</strong>
          <span>Create named track sets with your available lengths.</span>
        </div>
        <div>
          <strong>Save every layout</strong>
          <span>Come back and edit your designs whenever you like.</span>
        </div>
      </section>
    </main>
  );
}
