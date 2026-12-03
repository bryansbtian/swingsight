import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Filter, Plus, Video } from 'lucide-react';
import type { Club, ShotSummary, ShotPage } from '../../shared/contracts';
import { getClubs, getShots, messageOf } from '../lib/api';
import { Badge, Button, Empty, ErrorNotice, Loading, PageTitle } from './ui';

export function ShotList({
  shots,
  onShot,
}: {
  shots: ShotSummary[];
  onShot: (id: string) => void;
}) {
  return (
    <div className="shot-table">
      <div className="shot-table-header text-caption text-ink-subtle">
        <span>Club / Shot</span>
        <span>Recorded</span>
        <span>Status</span>
        <span>Carry</span>
        <span />
      </div>
      {shots.map((shot) => {
        let carry = 'Unavailable';
        let variant: 'neutral' | 'success' | 'warning' = 'neutral';
        if (shot.carryYards !== null) {
          carry = `${Math.round(shot.carryYards)} Yds`;
        }
        if (shot.status === 'completed') {
          variant = 'success';
        }
        if (shot.status === 'failed') {
          variant = 'warning';
        }
        let status = 'Queued';
        if (shot.status === 'completed') {
          status = 'Analyzed';
        }
        if (shot.status === 'processing') {
          status = 'Processing';
        }
        if (shot.status === 'failed') {
          status = 'Failed';
        }
        return (
          <button className="shot-row min-h-row-lg" onClick={() => onShot(shot.id)} key={shot.id}>
            <span className="shot-club text-label">
              <span className="shot-thumbnail">
                <Video size={18} />
              </span>
              <span>
                {shot.clubName}
                <small className="text-caption text-ink-subtle">Swing Analysis</small>
              </span>
            </span>
            <span className="text-label text-ink-subtle">
              {new Date(shot.createdAt).toLocaleDateString()}
            </span>
            <span>
              <Badge variant={variant}>{status}</Badge>
            </span>
            <span className="text-label">{carry}</span>
            <ArrowRight size={16} />
          </button>
        );
      })}
    </div>
  );
}
export function History({
  onShot,
  onUpload,
}: {
  onShot: (id: string) => void;
  onUpload: () => void;
}) {
  const [data, setData] = useState<ShotPage | null>(null);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [club, setClub] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  useEffect(() => {
    void getClubs()
      .then((value) => setClubs(value.clubs))
      .catch((failure: unknown) => setError(messageOf(failure)));
  }, []);
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    const query = new URLSearchParams({ page: String(page) });
    if (club) {
      query.set('club', club);
    }
    if (from) {
      query.set('from', from);
    }
    if (to) {
      query.set('to', to);
    }
    void getShots(`?${query}`)
      .then((value) => {
        if (active) {
          setData(value);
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
  }, [club, from, to, page]);
  return (
    <>
      <PageTitle
        eyebrow="Your Practice, All In One Place"
        title="Shot History"
        action={
          <Button onClick={onUpload}>
            <Plus size={17} />
            New Analysis
          </Button>
        }
      >
        Every session is a chance to see your game a little clearer.
      </PageTitle>
      <section className="card">
        <div className="filter-bar">
          <Filter size={17} />
          <label className="text-label">
            Club
            <select
              className="control-md"
              value={club}
              onChange={(event) => {
                setClub(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All Clubs</option>
              {clubs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-label">
            From
            <input
              className="control-md"
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="text-label">
            To
            <input
              className="control-md"
              type="date"
              min={from}
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <button
            className="text-link text-label"
            onClick={() => {
              setClub('');
              setFrom('');
              setTo('');
              setPage(1);
            }}
          >
            Reset Filters
          </button>
        </div>
        {error && <ErrorNotice message={error} />}
        {!data && !error && <Loading />}
        {data && data.shots.length === 0 && (
          <Empty
            title="Your Next Swing Starts The Story"
            action={
              <Button onClick={onUpload}>
                <Plus size={16} />
                Analyze A Swing
              </Button>
            }
          >
            Your saved shots will appear here. If you set filters, try a wider date range.
          </Empty>
        )}
        {data && data.shots.length > 0 && (
          <>
            <ShotList shots={data.shots} onShot={onShot} />
            <div className="pagination">
              <span className="text-caption text-ink-subtle">
                {data.total} Shots · Page {page}
              </span>
              <Button tone="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft size={16} />
                Previous
              </Button>
              <Button
                tone="secondary"
                disabled={page * 30 >= data.total}
                onClick={() => setPage(page + 1)}
              >
                Next
                <ChevronRight size={16} />
              </Button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
