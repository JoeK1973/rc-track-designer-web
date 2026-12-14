import Link from "next/link";
import "./home.css";

// Home page hero: a real club layout (barrier pieces) with its clockwise racing line.
const HP_BARRIERS = [
  "57,65 70,50 285,50 305,70 305,170 287,188 230,188",
  "8,120 82,120",
  "82,90 82,148",
  "60,175 73,188 122,188 133,177 133,50",
  "222,50 222,85",
  "182,103 182,228",
  "182,148 237,148 262,122 262,103",
];

const HP_JOINTS: [number, number][] = [
  [57, 65], [70, 50], [222, 50], [285, 50], [305, 70], [305, 170], [287, 188], [230, 188], [82, 90], [82, 148], [60, 175], [73, 188], [122, 188], [133, 177], [222, 85], [182, 103], [182, 148], [182, 228], [237, 148], [262, 122], [262, 103],
];

const HP_LINE =
  "M50 27C75.0 23.8 135.3 26.5 180 27C224.7 27.5 292.0 24.5 318 30C344.0 35.5 332.8 40.0 336 60C339.2 80.0 338.3 125.7 337 150C335.7 174.3 340.8 195.5 328 206C315.2 216.5 279.7 212.8 260 213C240.3 213.2 219.3 211.5 210 207C200.7 202.5 201.5 192.5 204 186C206.5 179.5 214.3 171.3 225 168C235.7 164.7 257.7 169.0 268 166C278.3 163.0 283.8 159.3 287 150C290.2 140.7 288.8 120.0 287 110C285.2 100.0 283.8 92.5 276 90C268.2 87.5 252.7 94.5 240 95C227.3 95.5 212.5 94.2 200 93C187.5 91.8 172.3 85.2 165 88C157.7 90.8 157.3 94.7 156 110C154.7 125.3 158.7 164.2 157 180C155.3 195.8 153.8 199.7 146 205C138.2 210.3 124.3 211.0 110 212C95.7 213.0 71.3 213.5 60 211C48.7 208.5 44.7 203.2 42 197C39.3 190.8 40.7 179.5 44 174C47.3 168.5 53.0 165.7 62 164C71.0 162.3 90.0 168.0 98 164C106.0 160.0 108.3 151.5 110 140C111.7 128.5 110.7 105.5 108 95C105.3 84.5 101.7 79.8 94 77C86.3 74.2 71.0 79.8 62 78C53.0 76.2 45.3 71.3 40 66C34.7 60.7 28.3 52.5 30 46C31.7 39.5 25.0 30.2 50 27Z";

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
          <svg viewBox="0 4 360 232" role="img" aria-label="Club track layout with a clockwise racing line">
            <defs>
              <linearGradient id="hp-line" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ffb35c" />
                <stop offset="100%" stopColor="#f26b00" />
              </linearGradient>
              <pattern id="hp-grid" width="21.875" height="22.2" patternUnits="userSpaceOnUse" x="5" y="10">
                <path d="M21.875 0V22.2M0 22.2H21.875" fill="none" stroke="rgba(255,255,255,.045)" strokeWidth="0.6" />
              </pattern>
            </defs>

            {/* hall floor + 1m grid */}
            <rect x="5" y="10" width="350" height="222" rx="10" fill="#17181b" stroke="rgba(255,255,255,.09)" />
            <rect x="5" y="10" width="350" height="222" rx="10" fill="url(#hp-grid)" />

            {/* racing line */}
            <path d={HP_LINE} fill="none" stroke="#ff8a1e" strokeWidth="7" strokeLinejoin="round" opacity=".12" />
            <path d={HP_LINE} fill="none" stroke="url(#hp-line)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />

            {/* track barriers */}
            <g fill="none" strokeLinecap="round" strokeLinejoin="round">
              {HP_BARRIERS.map((pts) => (
                <polyline key={`s${pts}`} points={pts} stroke="rgba(0,0,0,.55)" strokeWidth="4.6" transform="translate(0 1.2)" />
              ))}
              {HP_BARRIERS.map((pts) => (
                <polyline key={pts} points={pts} stroke="#f4f4f5" strokeWidth="2.6" />
              ))}
            </g>
            <g fill="#f4f4f5" stroke="#17181b" strokeWidth="0.8">
              {HP_JOINTS.map(([x, y]) => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r="2.1" />
              ))}
            </g>

            {/* start / finish line across the top straight */}
            <g transform="translate(110 11)">
              {Array.from({ length: 13 }, (_, row) =>
                [0, 1].map((col) => (
                  <rect key={`${row}-${col}`} x={col * 3} y={row * 3} width="3" height="3" fill={(row + col) % 2 ? "#17181b" : "#e8e8e8"} />
                ))
              )}
            </g>

            {/* clockwise direction arrow */}
            <g transform="translate(232 27)">
              <circle r="7" fill="#17181b" stroke="#ff8a1e" strokeWidth="1.4" />
              <path d="M-2.6 -3.6 L2.8 0 L-2.6 3.6" fill="none" stroke="#ff8a1e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {/* a car lapping the racing line */}
            <g className="hp-car">
              <rect x="-4.5" y="-2.4" width="9" height="4.8" rx="1.4" fill="#ffb35c" stroke="#17181b" strokeWidth="0.6" />
              <animateMotion dur="16s" repeatCount="indefinite" rotate="auto" path={HP_LINE} />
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