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
  "M90 18C110.3 16.3 151.3 16.7 180 17C208.7 17.3 243.7 16.5 262 20C280.3 23.5 283.7 32.2 290 38C296.3 43.8 295.3 48.3 300 55C304.7 61.7 311.3 69.7 318 78C324.7 86.3 335.8 95.5 340 105C344.2 114.5 344.7 125.0 343 135C341.3 145.0 336.8 156.7 330 165C323.2 173.3 310.3 177.5 302 185C293.7 192.5 288.3 203.8 280 210C271.7 216.2 260.3 220.7 252 222C243.7 223.3 235.3 221.2 230 218C224.7 214.8 221.0 207.7 220 203C219.0 198.3 221.7 195.8 224 190C226.3 184.2 229.0 176.2 234 168C239.0 159.8 247.7 149.3 254 141C260.3 132.7 268.3 124.3 272 118C275.7 111.7 277.0 106.8 276 103C275.0 99.2 272.0 96.7 266 95C260.0 93.3 249.3 93.7 240 93C230.7 92.3 219.0 90.5 210 91C201.0 91.5 191.7 93.2 186 96C180.3 98.8 180.0 100.7 176 108C172.0 115.3 166.3 130.5 162 140C157.7 149.5 154.8 157.0 150 165C145.2 173.0 138.3 179.8 133 188C127.7 196.2 124.3 208.3 118 214C111.7 219.7 102.7 223.0 95 222C87.3 221.0 77.5 213.7 72 208C66.5 202.3 64.3 194.3 62 188C59.7 181.7 56.3 174.3 58 170C59.7 165.7 66.7 164.8 72 162C77.3 159.2 85.7 158.7 90 153C94.3 147.3 97.3 136.8 98 128C98.7 119.2 96.3 107.3 94 100C91.7 92.7 90.7 88.8 84 84C77.3 79.2 60.8 76.7 54 71C47.2 65.3 42.3 57.3 43 50C43.7 42.7 50.2 32.3 58 27C65.8 21.7 69.7 19.7 90 18Z";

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
            <g transform="translate(222 18)">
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