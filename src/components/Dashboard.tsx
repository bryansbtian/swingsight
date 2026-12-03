import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  CircleHelp,
  Flag,
  Plus,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { Analytics, ShotSummary, User } from '../../shared/contracts';
import { getAnalytics, getShots, messageOf } from '../lib/api';
import { Badge, Button, Empty, ErrorNotice, Loading, PageTitle, TextLink } from './ui';
import { ShotList } from './History';
import { Fairway } from './Landing';

export function Trends({ data }: { data: Analytics }) {
  const [selected, setSelected] = useState<number | null>(null);
  if (data.trends.length < 2) {
    return (
      <Empty title="Give Your Progress Some Time">
        Carry trends need predictions on at least two days. Predictions require an approved carry
        model and sufficient video measurements.
      </Empty>
    );
  }
  const values = data.trends.map((point) => point.averageCarry);
  const min = Math.max(0, Math.min(...values) - 15);
  const max = Math.max(...values) + 15;
  const points = data.trends.map((point, index) => ({
    x: 48 + (index / (data.trends.length - 1)) * 684,
    y: 180 - ((point.averageCarry - min) / (max - min)) * 140,
    point,
  }));
  return (
    <div className="trend-chart">
      <svg viewBox="0 0 780 230" role="img" aria-label="Daily Average Predicted Carry In Yards">
        <line x1="48" x2="732" y1="180" y2="180" stroke="#e2e5dc" />
        <line x1="48" x2="732" y1="110" y2="110" stroke="#e2e5dc" strokeDasharray="4 4" />
        <polyline
          fill="none"
          stroke="#367259"
          strokeWidth="3"
          points={points.map((point) => `${point.x},${point.y}`).join(' ')}
        />
        {points.map((point, index) => (
          <circle
            key={point.point.date}
            cx={point.x}
            cy={point.y}
            r="5"
            fill="#367259"
            tabIndex={0}
            role="button"
            aria-label={`${point.point.date}: ${point.point.averageCarry.toFixed(0)} yards`}
            onFocus={() => setSelected(index)}
            onMouseEnter={() => setSelected(index)}
            onClick={() => setSelected(index)}
          />
        ))}
        <text x="48" y="215">
          {data.trends[0]?.date}
        </text>
        <text x="732" y="215" textAnchor="end">
          {data.trends.at(-1)?.date}
        </text>
      </svg>
      {selected !== null && (
        <p className="text-caption">
          {data.trends[selected]?.date}: {data.trends[selected]?.averageCarry.toFixed(0)} Yards ·{' '}
          {data.trends[selected]?.count} Predictions
        </p>
      )}
      <p className="text-caption text-ink-subtle">
        Daily averages across all clubs. Changes in club selection can affect this trend.
      </p>
    </div>
  );
}
export function Dashboard({
  user,
  onUpload,
  onShot,
  onHistory,
  analyticsOnly = false,
}: {
  user: User;
  onUpload: () => void;
  onShot: (id: string) => void;
  onHistory: () => void;
  analyticsOnly?: boolean;
}) {
  const [stats, setStats] = useState<Analytics | null>(null);
  const [shots, setShots] = useState<ShotSummary[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([getAnalytics(), getShots()])
      .then(([data, history]) => {
        if (active) {
          setStats(data);
          setShots(history.shots.slice(0, 5));
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(messageOf(failure));
        }
      });
    return () => {
      active = false;
    };
  }, []);
  if (error) {
    return <ErrorNotice message={error} />;
  }
  if (!stats) {
    return <Loading />;
  }
  let title = `Welcome Back, ${user.name.split(' ')[0] ?? user.name}`;
  let description = 'A little more insight. A little better every session.';
  if (analyticsOnly) {
    title = 'Performance Overview';
    description = 'Build a picture of your practice with real measurements over time.';
  }
  let carry = 'Unavailable';
  let consistency = 'Unavailable';
  if (stats.averageCarry !== null) {
    carry = `${Math.round(stats.averageCarry)} Yds`;
  }
  if (stats.carryStdDev !== null) {
    consistency = `±${stats.carryStdDev.toFixed(1)} Yds`;
  }
  return (
    <>
      <PageTitle
        eyebrow="Your Game, In Focus"
        title={title}
        action={
          <Button onClick={onUpload}>
            <Plus size={17} />
            New Analysis
          </Button>
        }
      >
        {description}
      </PageTitle>
      {!analyticsOnly && (
        <section className="practice-hero">
          <div>
            <Badge>Make Today A Practice Day</Badge>
            <h2 className="text-title">
              Your Next Better Swing
              <br />
              Starts With A Closer Look.
            </h2>
            <p className="text-body">
              Capture your movement. Find your rhythm.
              <br />
              Keep making progress, one swing at a time.
            </p>
            <Button onClick={onUpload}>
              Analyze A Swing
              <ArrowRight size={17} />
            </Button>
          </div>
          <div className="practice-hero-art">
            <Fairway />
          </div>
        </section>
      )}
      <div className="stat-grid">
        {[
          {
            label: 'Analyzed Swings',
            value: String(stats.completedShots),
            note: `${stats.totalShots} Total Uploads`,
            icon: CheckCircle2,
          },
          {
            label: 'Practice Sessions',
            value: String(stats.sessions),
            note: 'One Session Per Practice Day',
            icon: Flag,
          },
          {
            label: 'Average Carry',
            value: carry,
            note: `${stats.predictedShots} Model Predictions`,
            icon: Target,
          },
          {
            label: 'Carry Consistency',
            value: consistency,
            note: 'Sample Standard Deviation',
            icon: TrendingUp,
          },
        ].map((stat) => (
          <section className="card stat-card" key={stat.label}>
            <div className="stat-label text-label text-ink-subtle">
              {stat.label}
              <stat.icon size={17} />
            </div>
            <div className="stat-value text-title">{stat.value}</div>
            <p className="text-caption text-ink-subtle">{stat.note}</p>
          </section>
        ))}
      </div>
      {analyticsOnly && (
        <div className="analytics-note text-body">
          <CircleHelp size={18} />
          <span>
            Carry statistics use only available predictions. The standard deviation combines clubs
            and is descriptive, not a prediction interval.
          </span>
        </div>
      )}
      <div className="dashboard-grid">
        <section className="card chart-card">
          <div className="card-heading">
            <div>
              <h2 className="text-title">Carry Over Time</h2>
              <p className="text-caption text-ink-subtle">Your Practice, In Perspective</p>
            </div>
            <Badge>Daily Average</Badge>
          </div>
          <Trends data={stats} />
        </section>
        <section className="card practice-tip">
          <span className="tip-icon">
            <Camera size={24} />
          </span>
          <p className="eyebrow text-caption">Better Footage. Better Insights.</p>
          <h2 className="text-title">Find Your Best Angle</h2>
          <p className="text-body text-ink-subtle">
            A steady camera, good light, and your full body in frame give your swing the attention
            it deserves.
          </p>
          <TextLink onClick={onUpload}>View Capture Guidance</TextLink>
          <div className="tip-footer text-caption">
            <span className="status-dot" />
            120 FPS Or Higher Recommended
          </div>
        </section>
      </div>
      {!analyticsOnly && (
        <section className="card recent-card">
          <div className="card-heading">
            <h2 className="text-title">Recent Swings</h2>
            <TextLink onClick={onHistory}>View All Shots</TextLink>
          </div>
          {shots.length > 0 && <ShotList shots={shots} onShot={onShot} />}{' '}
          {shots.length === 0 && (
            <Empty
              title="A Fresh Start For Your Game"
              action={
                <Button tone="secondary" onClick={onUpload}>
                  <Plus size={16} />
                  Analyze Your First Swing
                </Button>
              }
            >
              Your analyzed swings will live here. Upload a clip to start building your practice
              history.
            </Empty>
          )}
        </section>
      )}
    </>
  );
}
