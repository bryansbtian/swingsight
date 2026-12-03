import {
  ArrowRight,
  Check,
  Crosshair,
  Focus,
  MoveUpRight,
  Play,
  ShieldCheck,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { Badge, Button, Logo } from './ui';

export function Fairway() {
  return (
    <svg className="fairway-art" viewBox="0 0 660 440" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="field" x1="0" y1="0" x2="660" y2="440" gradientUnits="userSpaceOnUse">
          <stop stopColor="#315f49" />
          <stop offset="1" stopColor="#173e32" />
        </linearGradient>
        <radialGradient id="light">
          <stop stopColor="#7ba56c" stopOpacity=".5" />
          <stop offset="1" stopColor="#507657" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="660" height="440" fill="url(#field)" />
      <ellipse cx="410" cy="230" rx="350" ry="280" fill="url(#light)" />
      <g stroke="#92af88" strokeOpacity=".14">
        {Array.from({ length: 15 }, (_, index) => (
          <path
            key={index}
            d={`M${-200 + index * 43},440 Q${190 + index * 25},160 ${440 + index * 40},-30`}
          />
        ))}
      </g>
      <path
        d="M96 440C173 328 228 344 291 285C354 226 261 160 349 98C437 36 503 87 570-10"
        stroke="#9eb787"
        strokeWidth="80"
        strokeOpacity=".13"
      />
      <path
        d="M325 361C324 244 367 130 489 116"
        stroke="#d3e7a6"
        strokeWidth="2"
        strokeDasharray="5 7"
      />
      <path d="M325 361C333 195 389 49 489 116" stroke="#d8ecac" strokeWidth="3" />
      <circle cx="489" cy="116" r="6" fill="#d8ecac" />
      <circle cx="489" cy="116" r="16" stroke="#d8ecac" strokeOpacity=".3" />
      <circle cx="325" cy="361" r="8" fill="#fff" />
      <path d="M487 116V75L515 85L487 94" stroke="#d3e7a6" strokeWidth="2" />
      <g stroke="#e4eddb" strokeWidth="1.5" opacity=".45">
        <path d="M34 64V34H64M596 34H626V64M626 376V406H596M64 406H34V376" />
      </g>
    </svg>
  );
}
export function Landing({ onStart }: { onStart: () => void }) {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <Logo />
        <div className="landing-links">
          <a href="#how-it-works">How It Works</a>
          <a href="#built-for-practice">Built For Practice</a>
        </div>
        <Button tone="secondary" onClick={onStart}>
          Sign In
          <ArrowRight size={16} />
        </Button>
      </nav>
      <main>
        <section className="landing-hero">
          <div className="hero-copy">
            <Badge variant="success">
              <span className="status-dot" /> A New Perspective On Your Game
            </Badge>
            <h1 className="text-title">
              Your Swing.
              <br />
              <span>Our Vision.</span>
            </h1>
            <p className="text-body text-ink-subtle">
              Make every practice count. Turn your smartphone swing videos into a clearer picture of
              your movement, timing, and progress.
            </p>
            <div className="hero-actions">
              <Button onClick={onStart}>
                Start Your Practice
                <ArrowRight size={17} />
              </Button>
              <a
                className="button button-secondary control-lg rounded-control text-label"
                href="#how-it-works"
              >
                <Play size={15} />
                See How It Works
              </a>
            </div>
            <div className="hero-footnote text-caption">
              <ShieldCheck size={15} />
              Private By Default
              <span />
              No Extra Hardware
            </div>
          </div>
          <div className="hero-visual">
            <Fairway />
            <div className="visual-top text-caption">
              <span className="live-dot" /> See Your Game Differently
              <Focus size={19} />
            </div>
            <div className="visual-bottom">
              <span className="text-caption">A Clearer View Of Every Swing</span>
              <span className="text-label">
                One Camera. More Perspective.
                <MoveUpRight size={19} />
              </span>
            </div>
            <span className="illustration-label text-caption">
              Illustration · Not A Measured Flight
            </span>
          </div>
        </section>
        <section className="landing-proof text-label">
          <span>
            <Smartphone size={19} />
            Your Phone Is Your Starting Point
          </span>
          <span>
            <Crosshair size={19} />
            Measured Movement, Honest Insights
          </span>
          <span>
            <ShieldCheck size={19} />
            Your Practice Stays Yours
          </span>
        </section>
        <section className="landing-section" id="how-it-works">
          <p className="eyebrow text-caption">Less Setup. More Swings.</p>
          <h2 className="text-title">A Better Practice, In Three Steps</h2>
          <div className="feature-grid">
            {[
              {
                number: '01',
                icon: Smartphone,
                title: 'Set Up Your Shot',
                text: 'Choose your club. Place your phone on a steady support and keep your full body and ball in frame.',
              },
              {
                number: '02',
                icon: Focus,
                title: 'Capture Your Swing',
                text: 'Record a short clip or upload an MP4 or MOV. Select the ball to attempt image-plane tracking.',
              },
              {
                number: '03',
                icon: TrendingUp,
                title: 'Find Your Next Improvement',
                text: 'Review pose overlays, estimated swing phases, and tempo. Keep your practice history in one place.',
              },
            ].map((feature) => (
              <article key={feature.number} className="feature-card">
                <div>
                  <feature.icon size={23} />
                  <span className="text-caption">{feature.number}</span>
                </div>
                <h3 className="text-title">{feature.title}</h3>
                <p className="text-body text-ink-subtle">{feature.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="honesty-panel" id="built-for-practice">
          <div>
            <p className="eyebrow text-caption">Progress Built On Evidence</p>
            <h2 className="text-title">Useful Insights. Clear Limitations.</h2>
            <p className="text-body">
              One camera offers a valuable perspective on your swing. Carry estimation requires a
              model trained on real launch-monitor measurements. Until one is validated and
              deployed, we show your available swing measurements and leave carry blank.
            </p>
          </div>
          <ul className="text-label">
            <li>
              <Check size={17} />
              2D Motion And Timing Proxies
            </li>
            <li>
              <Check size={17} />
              Tracking Quality And Failure Reasons
            </li>
            <li>
              <Check size={17} />
              No Invented Distances Or Ball Speeds
            </li>
          </ul>
        </section>
      </main>
      <footer className="landing-footer">
        <Logo />
        <span className="text-caption text-ink-subtle">Your Swing. Our Vision.</span>
        <span className="text-caption text-ink-subtle">Built For Your Next Better Swing.</span>
      </footer>
    </div>
  );
}
