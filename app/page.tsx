import Link from "next/link";
import "./home.css";

export default function Home() {
  return (
    <main className="home-page">
      <div className="hp-backdrop" aria-hidden="true" />

      <section className="hp-hero">
        <div className="hp-kicker">PLAN • BUILD • SAVE</div>
        <h1>
          Design your perfect <span className="hp-accent">RC track.</span>
        </h1>
        <p className="hp-lead">
          Create, experiment with and save RC racing track layouts using the
          exact track pieces available at your club — on a 1&nbsp;metre grid,
          with smart piece labels.
        </p>

        <div className="hp-ctas">
          <Link href="/designer" className="hp-btn hp-btn-primary">
            Create a Track
          </Link>
          <Link href="/tracks" className="hp-btn hp-btn-ghost">
            View My Tracks
          </Link>
        </div>

        <div className="hp-preview" aria-label="Track preview">
          <svg viewBox="0 0 640 260" role="img" aria-hidden="true">
            <defs>
              <linearGradient id="hp-track-glow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffb35c" />
                <stop offset="100%" stopColor="#f26b00" />
              </linearGradient>
            </defs>
            <rect x="4" y="4" width="632" height="252" rx="22" fill="#17181b" stroke="rgba(255,255,255,.09)" />
            {/* 1m grid */}
            <g stroke="rgba(255,255,255,.05)">
              {Array.from({ length: 15 }, (_, i) => (
                <line key={`v${i}`} x1={4 + (i + 1) * 39.5} y1="8" x2={4 + (i + 1) * 39.5} y2="252" />
              ))}
              {Array.from({ length: 6 }, (_, i) => (
                <line key={`h${i}`} x1="8" y1={4 + (i + 1) * 36} x2="632" y2={4 + (i + 1) * 36} />
              ))}
            </g>
            {/* track outline */}
            <path
              d="M170 205 h300 a58 58 0 0 0 0-116 h-300 a58 58 0 0 0 0 116 z"
              fill="none"
              stroke="url(#hp-track-glow)"
              strokeWidth="14"
              strokeLinecap="round"
            />
            <path
              d="M170 205 h300 a58 58 0 0 0 0-116 h-300 a58 58 0 0 0 0 116 z"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2"
              strokeDasharray="10 14"
              opacity=".7"
            />
            {/* start/finish */}
            <rect x="292" y="196" width="56" height="18" rx="3" fill="#e8e8e8" />
            <g fill="#17181b">
              <rect x="292" y="196" width="14" height="9" />
              <rect x="320" y="196" width="14" height="9" />
              <rect x="306" y="205" width="14" height="9" />
            </g>
          </svg>
        </div>
      </section>

      <section className="hp-cards">
        <div className="hp-card">
          <div className="hp-card-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff8a1e" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M9 3v18" />
            </svg>
          </div>
          <h3>Set your dimensions</h3>
          <p>Define the exact size of your track area and lay pieces out on a precise 1&nbsp;metre grid.</p>
        </div>

        <div className="hp-card">
          <div className="hp-card-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff8a1e" strokeWidth="2">
              <path d="M4 17l6-6-6-6M12 17h8" />
            </svg>
          </div>
          <h3>Use your club&apos;s pieces</h3>
          <p>Create named track-piece sets with the straight and oval-end lengths your club actually owns.</p>
        </div>

        <div className="hp-card">
          <div className="hp-card-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff8a1e" strokeWidth="2">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <path d="M17 21v-8H7v8M7 3v5h8" />
            </svg>
          </div>
          <h3>Save every layout</h3>
          <p>Come back and edit your designs whenever you like — or publish them as official club tracks.</p>
        </div>
      </section>

      <section className="hp-strip">
        <div className="hp-strip-inner">
          <svg width="240" height="130" viewBox="0 0 240 130" aria-hidden="true">
            <rect x="1" y="1" width="238" height="128" rx="14" fill="#17181b" stroke="rgba(255,255,255,.09)" />
            <path d="M60 100 h120 a28 28 0 0 0 0-56 h-120 a28 28 0 0 0 0 56 z" fill="none" stroke="#ff8a1e" strokeWidth="7" strokeLinecap="round" />
            <path d="M60 100 h120 a28 28 0 0 0 0-56 h-120 a28 28 0 0 0 0 56 z" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="8 10" />
            <rect x="104" y="93" width="26" height="14" rx="2" fill="#e8e8e8" />
            <g fill="#17181b">
              <rect x="104" y="93" width="6.5" height="7" />
              <rect x="117" y="93" width="6.5" height="7" />
              <rect x="110.5" y="100" width="6.5" height="7" />
            </g>
          </svg>
          <div>
            <h4>Built for club nights</h4>
            <p>
              Position rostrums, rotate pieces at 45°, and get smart piece-length
              labels as you build. Publish your layout as an official track so
              members can race the same circuit.
            </p>
          </div>
        </div>
      </section>

      <footer className="hp-footer">
        <span>© {new Date().getFullYear()} RC Track Designer</span>
        <Link href="/public-tracks">Browse public tracks</Link>
      </footer>
    </main>
  );
}