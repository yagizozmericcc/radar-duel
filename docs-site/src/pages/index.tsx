import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './index.module.css';

const FEATURES = [
  {img: 'placement.jpg', title: 'Hide your fleet', body: 'Three bases and a decoy, encrypted in your browser. The chain only ever stores ciphertext.', to: '/docs/play/quick-start'},
  {img: 'game.jpg', title: 'Sonar, torpedo, dive', body: 'The contract answers every move under FHE: sonar answers only for you, torpedo results verified by the Zama KMS.', to: '/docs/play/rules'},
  {img: 'spectate-live.jpg', title: 'Watch any game', body: 'Follow a match live with no wallet. Spectators see every shot and never a hidden fleet.', to: '/docs/fhe/spectators'},
  {img: 'audit.jpg', title: 'Prove it was fair', body: 'When a game ends, both fleets are revealed and every torpedo is replayed in your browser.', to: '/docs/fhe/fair-play'},
];

const STATS = [
  ['36', 'encrypted cells per sea'],
  ['0', 'positions the contract ever sees'],
  ['~1 s', 'blocks on Polygon Amoy'],
  ['11', 'contract tests'],
];

export default function Home() {
  const shot = (f: string) => useBaseUrl(`/img/screens/${f}`);
  return (
    <Layout title="Encrypted naval strategy" description="Radar Duel: a hidden-fleet duel refereed onchain with Zama FHE.">
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <div className={styles.eyebrow}>
            <span /> Zama Protocol · Confidential Gaming
          </div>
          <h1>
            Hide. Listen.
            <br />
            <em>Strike.</em>
          </h1>
          <p>
            A turn-based duel of hidden fleets. Positions, sonar readings and escapes stay <b>encrypted onchain</b>; the smart contract referees
            every shot without ever seeing the board.
          </p>
          <div className={styles.actions}>
            <Link className={styles.primary} to="/docs">
              Read the docs
            </Link>
            <Link className={styles.ghost} href="https://radar-duel.yeo-studio.workers.dev">
              Play now ↗
            </Link>
          </div>
        </div>
        <div className={styles.heroShot}>
          <img src={shot('intro.jpg')} alt="Radar Duel landing page" />
        </div>
      </header>

      <section className={styles.stats}>
        {STATS.map(([n, l]) => (
          <div key={l}>
            <b>{n}</b>
            <span>{l}</span>
          </div>
        ))}
      </section>

      <main className={styles.features}>
        {FEATURES.map((f) => (
          <Link key={f.title} to={f.to} className={styles.feature}>
            <div className={styles.featureImg}>
              <img src={shot(f.img)} alt={f.title} loading="lazy" />
            </div>
            <h3>{f.title}</h3>
            <p>{f.body}</p>
          </Link>
        ))}
      </main>
    </Layout>
  );
}
