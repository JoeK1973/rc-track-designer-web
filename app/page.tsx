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
  "M131.4 24.3C137.0 24.3 142.6 24.4 148.2 24.3C153.8 24.2 159.3 24.0 164.9 24.0C170.5 24.0 176.0 24.1 181.6 24.1C187.2 24.2 192.8 24.3 198.4 24.3C204.0 24.3 209.5 24.3 215.1 24.3C220.7 24.3 226.3 24.2 231.9 24.5C237.5 24.8 243.1 25.2 248.6 26.0C254.1 26.8 259.6 27.9 264.9 29.4C270.2 30.9 275.6 32.8 280.6 35.2C285.6 37.6 290.6 40.5 295.1 43.7C299.6 47.0 303.9 50.6 307.6 54.7C311.3 58.8 314.6 63.4 317.4 68.2C320.2 73.0 322.4 78.2 324.3 83.4C326.2 88.6 327.5 94.1 328.5 99.6C329.5 105.1 330.1 110.7 330.4 116.2C330.6 121.8 330.5 127.4 330.0 132.9C329.5 138.4 328.7 144.0 327.4 149.4C326.1 154.8 324.4 160.2 322.1 165.2C319.8 170.2 317.0 175.2 313.5 179.5C310.0 183.8 305.7 187.7 301.2 190.8C296.7 194.0 291.5 196.5 286.3 198.4C281.1 200.3 275.6 201.6 270.1 202.4C264.6 203.2 258.9 203.6 253.4 203.5C247.8 203.4 241.8 203.4 236.8 201.6C231.8 199.8 225.2 196.7 223.3 192.5C221.4 188.3 222.9 181.3 225.1 176.7C227.3 172.1 232.5 168.4 236.7 164.7C240.8 161.0 245.8 158.2 250.0 154.6C254.2 151.0 258.4 147.2 262.0 143.0C265.6 138.8 269.2 134.2 271.4 129.2C273.6 124.2 275.5 118.3 275.1 113.1C274.7 107.9 272.5 101.2 268.9 98.1C265.2 95.0 258.4 94.2 253.2 94.6C248.0 95.0 242.8 99.0 237.5 100.5C232.2 102.0 226.6 104.2 221.3 103.8C216.0 103.4 210.9 100.1 205.7 98.2C200.5 96.3 195.4 92.7 190.1 92.2C184.8 91.8 178.4 92.8 174.1 95.5C169.8 98.2 166.4 103.7 164.1 108.6C161.8 113.5 161.0 119.3 160.1 124.8C159.2 130.3 159.2 135.9 158.6 141.4C158.0 146.9 157.7 152.5 156.4 157.9C155.1 163.3 153.1 168.7 150.6 173.6C148.1 178.5 145.0 183.3 141.4 187.5C137.8 191.7 133.5 195.5 129.0 198.7C124.5 201.9 119.6 204.7 114.5 206.9C109.4 209.1 103.9 210.9 98.5 211.9C93.1 212.9 87.4 213.6 81.9 213.1C76.4 212.6 70.6 211.4 65.6 209.2C60.6 206.9 55.6 203.6 52.1 199.6C48.6 195.6 45.5 190.0 44.6 184.9C43.8 179.8 44.4 173.1 47.0 168.8C49.6 164.5 55.2 161.1 60.2 159.1C65.2 157.1 71.4 158.0 76.8 156.9C82.2 155.8 88.2 155.4 92.8 152.7C97.4 150.0 101.6 145.5 104.2 140.8C106.8 136.1 107.8 130.2 108.2 124.7C108.6 119.2 108.1 113.4 106.8 108.1C105.5 102.8 103.5 97.0 100.3 92.8C97.0 88.5 92.2 84.6 87.3 82.6C82.4 80.6 76.3 81.3 70.8 80.8C65.3 80.3 59.1 81.6 54.2 79.7C49.4 77.8 43.8 73.8 41.7 69.3C39.6 64.8 40.1 58.0 41.7 53.0C43.3 48.0 47.3 43.2 51.2 39.5C55.1 35.8 60.3 32.8 65.3 30.5C70.3 28.2 75.8 26.8 81.2 25.7C86.6 24.6 92.3 24.4 97.9 24.2C103.5 24.0 109.1 24.3 114.7 24.3C120.3 24.3 125.8 24.3 131.4 24.3Z";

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
            <g transform="translate(222 24)">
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
        <Link href="/hall-request">Request your club&apos;s hall</Link>
        <Link href="/public-tracks">Browse public tracks</Link>
      </footer>
    </main>
  );
}