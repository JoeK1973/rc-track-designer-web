"use client";

// Said once, on the sim's main menu, to anyone whose setups had their gears
// moved for the new motors (moveOldGears in carSetup.ts). The game's is in welcome.gd.

import { useEffect, useState } from "react";
import { SPEED_CLASSES, type SpeedClass } from "@/components/drive/carPhysics";
import { gearsNews, gearsNewsSeen, moveOldGears, type GearsNews } from "@/components/drive/carSetup";
import styles from "@/components/drive/TrackDriveSim.module.css";

const ratio = (fdr: number) => String(Math.round(fdr * 100) / 100).replace(/^(\d+)$/, "$1.0");

export default function GearsNotice() {
  const [news, setNews] = useState<GearsNews | null>(null);
  useEffect(() => {
    moveOldGears();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- (only this browser knows, so not while the page is being built)
    setNews(gearsNews());
  }, []);
  if (!news) return null;
  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal} role="dialog" aria-label="New motors, new gears" style={{ textAlign: "left" }}>
        <div className={styles.modalHeader}>
          <h2>New motors, new gears</h2>
        </div>
        <p>The electric cars now have real motors, which need different gearing. These setups have been moved to suit:</p>
        <ul>
          {(Object.keys(SPEED_CLASSES) as SpeedClass[])
            .filter((cls) => news[cls])
            .map((cls) => (
              <li key={cls}>
                {SPEED_CLASSES[cls].label}: final drive ratio {ratio(news[cls]!.to)}, was {ratio(news[cls]!.from)}
              </li>
            ))}
        </ul>
        <p className={styles.modalHint}>
          Nothing else in them has changed. Gearing you chose yourself is as you left it, unless it&apos;s lower than the car can have now. Setups you&apos;ve
          saved by name haven&apos;t been touched, so they may need new gears when you use them: they&apos;re on the setup sheet.
        </p>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            gearsNewsSeen();
            setNews(null);
          }}
        >
          OK
        </button>
      </div>
    </div>
  );
}
