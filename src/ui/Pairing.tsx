import { useEffect, useRef, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';
import { exportRawKey } from '../data/crypto';
import { pairingPayload, parsePairing } from '../data/backup';
import { WORKER_URL } from '../data/sync';
import type { Store } from '../data/store';
import { t } from '../strings';

/** The iPhone side: the key as a QR code, on request, for 60 seconds, never saved as an image. */
export function ShowPairingQR({ store, onClose }: { store: Store; onClose: () => void }) {
  const [payload, setPayload] = useState('');
  const [left, setLeft] = useState(60);
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    let alive = true;
    exportRawKey(store.keys.dataKey).then((raw) => { if (alive) setPayload(pairingPayload(WORKER_URL, raw)); raw.fill(0); });
    const tick = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => { alive = false; clearInterval(tick); setPayload(''); };
  }, []);
  useEffect(() => { if (left <= 0) onClose(); }, [left]);

  let cells: boolean[][] = [];
  if (payload) {
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    const n = qr.getModuleCount();
    cells = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
  }
  const n = cells.length;

  return (
    <div class="full forest" role="dialog" aria-modal="true" aria-label={t.devices.qrTitle}>
      <div class="full-inner" style={{ alignItems: 'stretch' }}>
        <h1>{t.devices.qrTitle}</h1>
        <p style={{ fontSize: '16px' }}>{t.devices.qrSteps}</p>
        <div style={{ background: '#fff', borderRadius: '24px', padding: '18px', alignSelf: 'center', width: 'min(84vw, 340px)' }}>
          {n > 0 && (
            <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} width="100%" role="img" aria-label="Pairing code" shape-rendering="crispEdges">
              {cells.flatMap((row, r) => row.map((d, c) => d ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#1B1A19" /> : null))}
            </svg>
          )}
        </div>
        <p style={{ fontSize: '15px', textAlign: 'center' }}>{t.devices.qrClosesIn(Math.max(0, left))}</p>
        <p style={{ fontSize: '15px' }}>{t.devices.qrWarning}</p>
        {showText
          ? <p style={{ fontSize: '13px', fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all', background: 'rgba(255,255,255,0.1)', padding: '10px', borderRadius: '12px', userSelect: 'all' }}>{payload}</p>
          : <button class="ghost" onClick={() => setShowText(true)}>{t.devices.showCode}</button>}
        <div class="spacer" />
        <button class="callbtn pink" style={{ alignItems: 'center', border: 0 }} onClick={onClose}>{t.devices.done}</button>
      </div>
    </div>
  );
}

/** The iPad side: scan with the camera (jsQR), or paste the code. */
export function ScanPairing({ onCode, onCancel, busy, message }: {
  onCode: (raw: Uint8Array) => void; onCancel: () => void; busy: boolean; message?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [camErr, setCamErr] = useState(false);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const doneRef = useRef(false);

  const tryCode = (s: string) => {
    try {
      const raw = parsePairing(s, WORKER_URL);
      doneRef.current = true;
      onCode(raw);
    } catch (e) { setErr((e as Error).message); }
  };

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        timer = setInterval(() => {
          if (doneRef.current || !v.videoWidth) return;
          const c = canvas.current!;
          c.width = v.videoWidth; c.height = v.videoHeight;
          const ctx = c.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0);
          const img = ctx.getImageData(0, 0, c.width, c.height);
          const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (hit?.data) tryCode(hit.data);
        }, 250);
      } catch { setCamErr(true); }
    })();
    return () => { clearInterval(timer); stream?.getTracks().forEach((tr) => tr.stop()); };
  }, []);

  return (
    <div class="full forest" role="dialog" aria-modal="true" aria-label={t.devices.scanTitle}>
      <div class="full-inner">
        <h1>{t.devices.scanTitle}</h1>
        <p style={{ fontSize: '16px' }}>{t.devices.scanSteps}</p>
        {camErr
          ? <p style={{ fontSize: '16px' }}>{t.devices.scanNoCamera}</p>
          : <video ref={video} playsInline muted style={{ width: '100%', borderRadius: '24px', background: '#000', aspectRatio: '1', objectFit: 'cover' }} />}
        <canvas ref={canvas} style={{ display: 'none' }} />
        {(busy || message) && <p role="status" style={{ fontSize: '17px' }}>{busy ? t.devices.pairing : message}</p>}
        {err && <p role="alert" style={{ fontSize: '16px', color: '#FFE3F3' }}>{err}</p>}
        <label style={{ fontSize: '16px', fontWeight: 700 }} for="pcode">{t.devices.scanPaste}</label>
        <textarea id="pcode" class="textarea" style={{ minHeight: '80px', color: 'var(--white)', borderColor: 'rgba(255,255,255,0.7)' }}
          value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
        <button class="ghost" disabled={!text.trim() || busy} onClick={() => tryCode(text)}>{t.devices.scanPasteBtn}</button>
        <div class="spacer" />
        <button class="ghost" onClick={onCancel}>{t.devices.scanCancel}</button>
      </div>
    </div>
  );
}
