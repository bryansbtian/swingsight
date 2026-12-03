import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, RefreshCw, Trash2 } from 'lucide-react';
import type { AnalysisResult, Shot } from '../../shared/contracts';
import { api, getShot, messageOf } from '../lib/api';
import { Badge, Button, Empty, ErrorNotice, Loading, PageTitle } from './ui';

const connections = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
];
function Overlay({
  result,
  time,
  pose,
  ball,
}: {
  result: AnalysisResult;
  time: number;
  pose: boolean;
  ball: boolean;
}) {
  let frame = result.pose.frames[0];
  for (const current of result.pose.frames) {
    if (current.time > time) {
      break;
    }
    frame = current;
  }
  const points = result.ball.points.filter((point) => point.time <= time);
  return (
    <svg
      className="video-overlay"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {pose &&
        frame &&
        connections.map(([a, b], index) => {
          const start = frame?.points[a ?? 0];
          const end = frame?.points[b ?? 0];
          if (!start || !end || Math.min(start.visibility, end.visibility) < 0.6) {
            return null;
          }
          return (
            <line
              key={index}
              x1={start.x * 1000}
              y1={start.y * 1000}
              x2={end.x * 1000}
              y2={end.y * 1000}
              stroke="#b7f0c2"
              strokeWidth="4"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      {pose &&
        frame?.points.map((point, index) => {
          if (point.visibility < 0.6 || index < 11) {
            return null;
          }
          return (
            <circle key={index} cx={point.x * 1000} cy={point.y * 1000} r="5" fill="#e2ffc5" />
          );
        })}
      {ball && result.ball.status === 'tracked' && (
        <polyline
          points={points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ')}
          fill="none"
          stroke="#ffd889"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
function number(value: number | null, digits = 1) {
  if (value === null) {
    return 'Unavailable';
  }
  return value.toFixed(digits);
}
export function Viewer({
  id,
  onBack,
  onDeleted,
}: {
  id: string;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const [shot, setShot] = useState<Shot | null>(null);
  const [error, setError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [url, setUrl] = useState('');
  const [annotatedUrl, setAnnotatedUrl] = useState('');
  const [time, setTime] = useState(0);
  const [pose, setPose] = useState(true);
  const [ball, setBall] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [playbackRate, setPlaybackRate] = useState('1');
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (shot?.status !== 'completed' || !shot.videoAvailable) {
      return;
    }
    let active = true;
    async function refreshAnnotated() {
      try {
        const data = await api<{ url: string }>(`/shots/${id}/media?kind=annotated`);
        if (active) {
          setAnnotatedUrl(data.url);
        }
      } catch (failure) {
        if (active) {
          setMediaError(messageOf(failure));
        }
      }
    }
    void refreshAnnotated();
    const interval = setInterval(() => {
      void refreshAnnotated();
    }, 240000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [id, shot?.status, shot?.videoAvailable]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setShot(null);
    setUrl('');
    setError('');
    async function poll() {
      try {
        const data = await getShot(id);
        if (!active) {
          return;
        }
        setShot(data.shot);
        setError('');
        if (['queued', 'processing'].includes(data.shot.status)) {
          timer = setTimeout(() => {
            void poll();
          }, 3000);
        }
      } catch (failure) {
        if (active) {
          setError(messageOf(failure));
          timer = setTimeout(() => {
            void poll();
          }, 10000);
        }
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id]);
  useEffect(() => {
    if (!shot?.videoAvailable) {
      return;
    }
    let active = true;
    async function refresh() {
      try {
        const data = await api<{ url: string }>(`/shots/${id}/media`);
        if (active) {
          const previousTime = video.current?.currentTime ?? 0;
          setUrl(data.url);
          setMediaError('');
          if (video.current) {
            video.current.onloadedmetadata = () => {
              if (video.current) {
                video.current.currentTime = previousTime;
              }
            };
          }
        }
      } catch (failure) {
        if (active) {
          setMediaError(messageOf(failure));
        }
      }
    }
    void refresh();
    const interval = setInterval(() => {
      void refresh();
    }, 240000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [id, shot?.videoAvailable]);
  useEffect(() => {
    let animation = 0;
    function tick() {
      if (video.current) {
        setTime(video.current.currentTime);
      }
      animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, []);
  async function action(kind: 'retry' | 'delete') {
    setBusy(true);
    setError('');
    try {
      if (kind === 'delete') {
        await api(`/shots/${id}`, { method: 'DELETE' });
        onDeleted();
        return;
      }
      await api(`/shots/${id}/retry`, { method: 'POST', body: '{}' });
      // A route remount restarts polling after a user explicitly retries a failed job.
      onDeleted();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  function seek(value: number) {
    if (video.current) {
      video.current.pause();
      video.current.currentTime = Math.max(0, value);
      setTime(value);
    }
  }
  if (!shot && error) {
    return <ErrorNotice message={error} />;
  }
  if (!shot) {
    return <Loading label="Loading Your Swing" />;
  }
  let badgeVariant: 'success' | 'warning' | 'neutral' = 'neutral';
  if (shot.status === 'completed') {
    badgeVariant = 'success';
  }
  if (shot.status === 'failed') {
    badgeVariant = 'warning';
  }
  const result = shot.result;
  return (
    <>
      <button className="text-link back-link text-label" onClick={onBack}>
        <ArrowLeft size={15} />
        Back To Your Shots
      </button>
      <PageTitle
        eyebrow="Every Swing Tells A Story"
        title={`${shot.clubName} Analysis`}
        action={<Badge variant={badgeVariant}>{shot.stage}</Badge>}
      >
        {new Date(shot.createdAt).toLocaleString()}
      </PageTitle>
      {error && <ErrorNotice message={error} />}
      {['queued', 'processing'].includes(shot.status) && (
        <div className="processing-banner" role="status">
          <span className="spinner" />
          <div>
            <h2 className="text-title">{shot.stage}</h2>
            <p className="text-body text-ink-subtle">
              Your video is saved. Analysis runs in the background, so you can leave this page and
              return later.
            </p>
            {shot.error && <p className="text-caption">{shot.error}</p>}
          </div>
        </div>
      )}
      {shot.status === 'failed' && (
        <div className="failure-banner">
          <ErrorNotice message={shot.error ?? 'Analysis could not complete.'} />
          <Button
            tone="secondary"
            disabled={busy || !shot.videoAvailable}
            onClick={() => {
              void action('retry');
            }}
          >
            <RefreshCw size={16} />
            Retry Analysis
          </Button>
        </div>
      )}
      <div className="analysis-layout">
        <section className="card player-card">
          <div className="card-heading">
            <h2 className="text-title">Swing Playback</h2>
            {result && <Badge>{Math.round(result.video.fps)} FPS</Badge>}
          </div>
          {url && (
            <div className="video-stage">
              <video
                ref={video}
                src={url}
                controls
                playsInline
                onError={() =>
                  setMediaError(
                    'Your browser cannot play this codec. Try downloading the annotated MP4 when analysis completes.',
                  )
                }
                onLoadedMetadata={() => {
                  if (video.current) {
                    video.current.playbackRate = Number(playbackRate);
                  }
                }}
              />
              {result && <Overlay result={result} time={time} pose={pose} ball={ball} />}
            </div>
          )}
          {!shot.videoAvailable && (
            <Empty title="Video Retention Period Ended">
              Your measurements remain available. The original video is no longer stored.
            </Empty>
          )}
          {mediaError && <ErrorNotice message={mediaError} />}
          {result && url && (
            <div className="playback-tools">
              <div className="frame-controls">
                <button
                  className="icon-button control-md control-icon"
                  aria-label="Previous Frame"
                  onClick={() => seek(time - 1 / result.video.fps)}
                >
                  <ChevronLeft size={18} />
                </button>
                <span className="text-caption">{time.toFixed(2)}s</span>
                <button
                  className="icon-button control-md control-icon"
                  aria-label="Next Frame"
                  onClick={() => seek(time + 1 / result.video.fps)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <label className="text-caption">
                Playback Speed
                <select
                  aria-label="Playback Speed"
                  className="control-md"
                  value={playbackRate}
                  onChange={(event) => {
                    setPlaybackRate(event.target.value);
                    if (video.current) {
                      video.current.playbackRate = Number(event.target.value);
                    }
                  }}
                >
                  <option value="0.25">0.25×</option>
                  <option value="0.5">0.5×</option>
                  <option value="1">1×</option>
                </select>
              </label>
              <label className="check-label text-caption">
                <input
                  type="checkbox"
                  checked={pose}
                  onChange={(event) => setPose(event.target.checked)}
                />
                Pose
              </label>
              <label className="check-label text-caption">
                <input
                  type="checkbox"
                  checked={ball}
                  onChange={(event) => setBall(event.target.checked)}
                />
                Ball Track
              </label>
            </div>
          )}
          {result && result.phases.length > 0 && (
            <div className="phase-list">
              {result.phases.map((phase) => (
                <button
                  className="phase-button control-lg text-caption"
                  key={phase.name}
                  onClick={() => seek(phase.time)}
                >
                  <span>{phase.name}</span>
                  <span>{phase.time.toFixed(2)}s</span>
                </button>
              ))}
            </div>
          )}
          {result && (
            <p className="player-footnote text-caption text-ink-subtle">
              Phase timestamps are heuristic estimates. Frame stepping seeks by source FPS and may
              vary by browser codec.
            </p>
          )}
        </section>
        <aside className="metrics-sidebar">
          <section className="card carry-card">
            <p className="eyebrow text-caption">Estimated Carry</p>
            {result?.prediction.status === 'available' && (
              <>
                <div className="carry-value text-title">
                  {number(result.prediction.carryYards, 0)}
                  <span className="text-label">Yards</span>
                </div>
                {result.prediction.interval && (
                  <p className="text-label">
                    {Math.round(result.prediction.interval.lower)}–
                    {Math.round(result.prediction.interval.upper)} Yards ·{' '}
                    {Math.round(result.prediction.interval.coverage * 100)}% Nominal Interval
                  </p>
                )}
              </>
            )}
            {result?.prediction.status !== 'available' && (
              <>
                <div className="unavailable-value text-title">Not Available Yet</div>
                <Badge variant="warning">No Carry Estimate</Badge>
              </>
            )}
            <p className="text-body text-ink-subtle">
              {result?.prediction.reason ??
                'Available measurements will appear after processing. Carry requires an evaluated model and sufficient footage.'}
            </p>
            {result?.prediction.modelVersion && (
              <p className="text-caption">Model: {result.prediction.modelVersion}</p>
            )}
          </section>
          {result && (
            <section className="card metrics-card">
              <h2 className="text-title">Swing Measurements</h2>
              <dl>
                {[
                  ['Swing Tempo', number(result.measurements.tempo) + ' : 1'],
                  ['Backswing', number(result.measurements.backswingSeconds, 2) + ' s'],
                  ['Downswing', number(result.measurements.downswingSeconds, 2) + ' s'],
                  ['Pose Coverage', `${Math.round(result.pose.coverage * 100)}%`],
                  ['Left Elbow Angle', number(result.measurements.leadElbowAngle, 0) + '°'],
                ].map(([label, value]) => {
                  let display = value;
                  if (value?.startsWith('Unavailable')) {
                    display = 'Unavailable';
                  }
                  return (
                    <div key={label}>
                      <dt className="text-label text-ink-subtle">{label}</dt>
                      <dd className="text-label">{display}</dd>
                    </div>
                  );
                })}
              </dl>
              <p className="text-caption text-ink-subtle">
                2D image-plane measurements. These are not calibrated 3D biomechanics.
              </p>
            </section>
          )}
        </aside>
      </div>
      {result && (
        <section className="card quality-card">
          <div>
            <h2 className="text-title">Tracking And Footage Quality</h2>
            <Badge>
              {result.ball.status
                .replaceAll('_', ' ')
                .replace(/\b\w/g, (letter) => letter.toUpperCase())}
            </Badge>
          </div>
          <p className="text-body text-ink-subtle">{result.ball.reason}</p>
          {result.ball.status === 'tracked' && (
            <p className="text-label">
              Track Continuity Score: {result.ball.confidence.toFixed(2)} · Image-Plane Direction:{' '}
              {number(result.ball.imagePlaneAngleDegrees, 0)}°
            </p>
          )}
          <ul className="text-caption text-ink-subtle">
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="analysis-actions">
        {result && shot.videoAvailable && annotatedUrl && (
          <a
            className="button button-secondary control-lg rounded-control text-label"
            href={annotatedUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Download size={16} />
            Open Annotated MP4
          </a>
        )}
        {!confirmDelete && (
          <Button tone="secondary" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={16} />
            Delete Shot
          </Button>
        )}
        {confirmDelete && (
          <div className="delete-confirm">
            <span className="text-caption">Permanently Delete This Shot And Video?</span>
            <Button
              tone="danger"
              disabled={busy}
              onClick={() => {
                void action('delete');
              }}
            >
              Delete Permanently
            </Button>
            <Button tone="secondary" onClick={() => setConfirmDelete(false)}>
              Keep Shot
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
