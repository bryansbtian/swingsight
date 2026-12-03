import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Check, Crosshair, FileVideo, Info, Square, UploadCloud, X } from 'lucide-react';
import type { Club, Roi } from '../../shared/contracts';
import { api, getClubs, messageOf } from '../lib/api';
import { Badge, Button, ErrorNotice, PageTitle } from './ui';

export function Upload({ onUploaded }: { onUploaded: (id: string) => void }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState('7-iron');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [roi, setRoi] = useState<Roi | null>(null);
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [validVideo, setValidVideo] = useState(false);
  const [previewUnsupported, setPreviewUnsupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [limits, setLimits] = useState({ maxUploadBytes: 104857600, retentionDays: 30 });
  const video = useRef<HTMLVideoElement>(null);
  const live = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef<XMLHttpRequest | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void getClubs()
      .then((data) => setClubs(data.clubs))
      .catch((failure: unknown) => setError(messageOf(failure)));
    void api<typeof limits>('/config')
      .then(setLimits)
      .catch((failure: unknown) => setError(messageOf(failure)));
    return () => {
      mounted.current = false;
      request.current?.abort();
      if (recorder.current?.state === 'recording') {
        recorder.current.stop();
      }
      stream.current?.getTracks().forEach((track) => track.stop());
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
  }, []);
  useEffect(() => {
    if (!file) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  function choose(next: File | undefined) {
    if (!next) {
      return;
    }
    setError('');
    setRoi(null);
    setValidVideo(false);
    setPreviewUnsupported(false);
    if (!/\.(mp4|mov)$/i.test(next.name)) {
      setError('Choose an MP4 or MOV file.');
      return;
    }
    if (next.size > limits.maxUploadBytes) {
      setError('This video exceeds the upload limit.');
      return;
    }
    setFile(next);
  }
  async function startRecording() {
    setError('');
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !globalThis.MediaRecorder ||
      !MediaRecorder.isTypeSupported('video/mp4')
    ) {
      setError(
        'This browser cannot record MP4 directly. Use your phone camera and upload an MP4 or MOV clip.',
      );
      return;
    }
    try {
      const captured = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 120 },
        },
        audio: false,
      });
      if (!mounted.current) {
        captured.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = captured;
      setRecording(true);
      if (live.current) {
        live.current.srcObject = captured;
        await live.current.play();
      }
      const chunks: Blob[] = [];
      const current = new MediaRecorder(captured, { mimeType: 'video/mp4' });
      recorder.current = current;
      current.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      current.onstop = () => {
        captured.getTracks().forEach((track) => track.stop());
        if (timer.current) {
          clearTimeout(timer.current);
        }
        if (mounted.current) {
          setRecording(false);
          choose(new File(chunks, 'swing.mp4', { type: 'video/mp4' }));
        }
      };
      current.onerror = () => {
        setError('Recording failed. Please upload a clip from your camera.');
        captured.getTracks().forEach((track) => track.stop());
        setRecording(false);
      };
      current.start();
      timer.current = setTimeout(() => {
        if (current.state === 'recording') {
          current.stop();
        }
      }, 19000);
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      setRecording(false);
      setError('Camera access was unavailable. Check permissions or upload a video.');
    }
  }
  function upload() {
    if (!file || !validVideo || busy) {
      return;
    }
    setBusy(true);
    setError('');
    setPercent(0);
    const data = new FormData();
    data.append('metadata', JSON.stringify({ clubId, roi }));
    data.append('video', file);
    const xhr = new XMLHttpRequest();
    request.current = xhr;
    xhr.open('POST', '/api/shots');
    xhr.setRequestHeader('X-SwingSight-Request', '1');
    xhr.timeout = 120000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        setPercent(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      setBusy(false);
      try {
        const result = JSON.parse(xhr.responseText) as { id?: string; error?: string };
        if (xhr.status === 202 && result.id) {
          onUploaded(result.id);
        } else {
          setError(result.error ?? 'Upload failed. Please try again.');
        }
      } catch {
        setError('The server returned an unexpected response. Please try again.');
      }
    };
    xhr.onerror = () => {
      setBusy(false);
      setError('Connection lost. Please retry your upload.');
    };
    xhr.ontimeout = () => {
      setBusy(false);
      setError('Upload timed out. Try a smaller clip.');
    };
    xhr.onabort = () => {
      if (mounted.current) {
        setBusy(false);
      }
    };
    xhr.send(data);
  }
  let selectionText = 'Select The Ball';
  if (roi) {
    selectionText = 'Ball Selected';
  }
  if (selecting) {
    selectionText = 'Tap The Ball In The Video';
  }
  return (
    <>
      <PageTitle eyebrow="A Fresh Perspective" title="Analyze Your Swing">
        One short video. A clearer view of your game.
      </PageTitle>
      <div className="upload-layout">
        <section className="card upload-card">
          <div className="card-heading">
            <h2 className="text-title">Your Swing Video</h2>
            <Badge>MP4 Or MOV</Badge>
          </div>
          <label className="field text-label">
            Golf Club
            <select
              className="control-lg"
              value={clubId}
              onChange={(event) => setClubId(event.target.value)}
              disabled={busy || recording}
            >
              {clubs.map((club) => (
                <option key={club.id} value={club.id}>
                  {club.name}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={input}
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov"
            hidden
            onChange={(event: ChangeEvent<HTMLInputElement>) => choose(event.target.files?.[0])}
          />
          {!file && !recording && (
            <div
              className="dropzone"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                choose(event.dataTransfer.files[0]);
              }}
            >
              <span className="empty-icon">
                <UploadCloud size={29} />
              </span>
              <h3 className="text-title">Bring Your Swing Into Focus</h3>
              <p className="text-body text-ink-subtle">
                Drag a video here, or choose one from your device.
              </p>
              <Button onClick={() => input.current?.click()}>
                <FileVideo size={17} />
                Choose A Video
              </Button>
              <span className="text-caption text-ink-subtle">
                1 To 20 Seconds · Up To {Math.round(limits.maxUploadBytes / 1048576)} MB
              </span>
            </div>
          )}
          <video ref={live} className="live-video" hidden={!recording} autoPlay playsInline muted />
          {file && !recording && (
            <div className="upload-preview">
              <div
                className="selectable-video"
                onClick={(event) => {
                  if (!selecting || !video.current || busy) {
                    return;
                  }
                  const rect = video.current.getBoundingClientRect();
                  setRoi({
                    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
                    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
                    radius: 0.04,
                  });
                  setSelecting(false);
                }}
              >
                <video
                  ref={video}
                  src={url}
                  controls={!selecting}
                  playsInline
                  onLoadedMetadata={(event) => {
                    const element = event.currentTarget;
                    if (
                      !Number.isFinite(element.duration) ||
                      element.duration < 1 ||
                      element.duration > 20
                    ) {
                      setValidVideo(false);
                      setError('Choose a video between 1 and 20 seconds long.');
                    } else {
                      setValidVideo(true);
                    }
                  }}
                  onError={() => {
                    setError(
                      'This browser cannot preview this codec. You can upload it for server analysis, or convert it to H.264 MP4 for a local preview.',
                    );
                    setPreviewUnsupported(true);
                    setValidVideo(true);
                  }}
                />
                {roi && (
                  <span
                    className="roi-marker"
                    style={{ left: `${roi.x * 100}%`, top: `${roi.y * 100}%` }}
                  >
                    <Crosshair size={24} />
                  </span>
                )}
              </div>
              <div className="file-details text-label">
                <FileVideo size={17} />
                <span>{file.name}</span>
                <button
                  className="icon-button control-md control-icon"
                  aria-label="Remove Video"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    setRoi(null);
                    if (input.current) {
                      input.current.value = '';
                    }
                  }}
                >
                  <X size={17} />
                </button>
              </div>
              <div className="roi-actions">
                <Button
                  tone="secondary"
                  disabled={!validVideo || busy || previewUnsupported}
                  onClick={() => {
                    if (video.current) {
                      video.current.pause();
                      video.current.currentTime = 0;
                    }
                    setSelecting(!selecting);
                  }}
                >
                  <Crosshair size={16} />
                  {selectionText}
                </Button>
                {roi && (
                  <button
                    className="text-link text-label"
                    disabled={busy}
                    onClick={() => setRoi(null)}
                  >
                    Clear Selection
                  </button>
                )}
              </div>
              <p className="text-caption text-ink-subtle">
                Optional: select the stationary ball in the first frame. Tracking may fail if the
                ball is small, blurred, or obscured.
              </p>
            </div>
          )}
          {error && <ErrorNotice message={error} />}
          {busy && (
            <div className="upload-progress" role="status">
              <div className="progress-bar">
                <span style={{ width: `${percent}%` }} />
              </div>
              <span className="text-caption">Uploading {percent}%</span>
            </div>
          )}
          <div className="upload-footer">
            {recording && (
              <Button tone="danger" onClick={() => recorder.current?.stop()}>
                <Square size={15} />
                Stop Recording
              </Button>
            )}
            {!recording && (
              <Button
                tone="secondary"
                disabled={busy}
                onClick={() => {
                  void startRecording();
                }}
              >
                <Camera size={17} />
                Record A Swing
              </Button>
            )}
            {file && !recording && (
              <Button disabled={!validVideo || busy || clubs.length === 0} onClick={upload}>
                <FocusIcon />
                {busy && 'Uploading'}
                {!busy && 'Analyze Swing'}
              </Button>
            )}
          </div>
        </section>
        <aside className="setup-guide">
          <div className="card guide-card">
            <span className="empty-icon">
              <Camera size={23} />
            </span>
            <h2 className="text-title">A Little Setup Goes A Long Way</h2>
            <p className="text-body text-ink-subtle">Good footage makes better measurements.</p>
            <ol>
              {[
                [
                  'Keep It Steady',
                  'Use a tripod or a stable surface. Keep the camera still for the entire swing.',
                ],
                [
                  'Give Yourself Room',
                  'Film face-on or down the line. Keep your full body, club, and ball visible.',
                ],
                [
                  'Let There Be Light',
                  'Choose bright, even light. Avoid facing the camera toward the sun.',
                ],
                [
                  'Capture The Details',
                  'Use 120 or 240 FPS when available. Include a moment before and after your swing.',
                ],
              ].map(([title, text], index) => (
                <li key={title}>
                  <span className="step-number text-label">{index + 1}</span>
                  <div>
                    <h3 className="text-label">{title}</h3>
                    <p className="text-body text-ink-subtle">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="privacy-card text-caption">
            <Check size={17} />
            <p>
              Your videos are private and retained for {limits.retentionDays} days. Delete any shot
              sooner from its analysis page. Videos are not used for training.
            </p>
          </div>
          <div className="info-line text-caption text-ink-subtle">
            <Info size={16} />
            One camera cannot measure spin or reconstruct full 3D ball flight.
          </div>
        </aside>
      </div>
    </>
  );
}
function FocusIcon() {
  return <Crosshair size={17} />;
}
