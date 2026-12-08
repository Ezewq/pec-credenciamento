import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface ScannerModalProps {
  open: boolean;
  onScanToken: (token: string) => Promise<string>;
  onClose: () => void;
}

export function ScannerModal({ open, onScanToken, onClose }: ScannerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onScanRef = useRef(onScanToken);
  onScanRef.current = onScanToken;

  const [status, setStatus] = useState('Abrindo câmera…');

  const readImageSource = (
    source: CanvasImageSource,
    width: number,
    height: number
  ): string | null => {
    if (!width || !height) return null;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    const scale = Math.min(1, 1000 / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return (
      jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'dontInvert',
      })?.data ?? null
    );
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }

    if (!dialog.open) dialog.showModal();
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const startCamera = async () => {
      setStatus('Abrindo câmera…');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            'Para usar a câmera no celular, abra o endereço HTTPS confiável do evento.'
          );
        }
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        });
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        if (videoRef.current) {
          videoRef.current.srcObject = media;
          await videoRef.current.play();
        }
        setStatus('Aponte para o QR do convite.');

        let lastCode = '';
        let lastSeen = 0;

        const tick = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            const code = readImageSource(video, video.videoWidth, video.videoHeight);
            if (code) {
              const repeat = code === lastCode && Date.now() - lastSeen < 1100;
              lastCode = code;
              lastSeen = Date.now();
              if (!repeat) {
                const msg = await onScanRef.current(code);
                if (!cancelled) setStatus(msg);
                lastSeen = Date.now();
              }
            }
          }
          if (!cancelled) {
            timerId = window.setTimeout(tick, 180);
          }
        };
        void tick();
      } catch (err) {
        if (!cancelled) {
          const e = err as { name?: string; message?: string };
          setStatus(
            e.name === 'NotAllowedError'
              ? 'Câmera sem permissão. Autorize o acesso ou selecione uma imagem do QR.'
              : e.message || 'Câmera indisponível neste aparelho.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      stream?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  return (
    <dialog
      id="scanner"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>Ler QR Code</h2>
      <video muted playsInline id="camera" ref={videoRef} />
      <p id="read-status" role="status">
        {status}
      </p>
      <label className="file-label">
        Ler imagem do QR
        <input
          type="file"
          id="scan-file"
          accept="image/*"
          onChange={async (e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            const url = URL.createObjectURL(file);
            try {
              const im = new Image();
              im.src = url;
              await im.decode();
              const code = readImageSource(im, im.naturalWidth, im.naturalHeight);
              if (!code) throw new Error('QR não encontrado na imagem.');
              const msg = await onScanRef.current(code);
              setStatus(msg);
            } catch (err) {
              setStatus(err instanceof Error ? err.message : 'Erro ao ler imagem.');
            } finally {
              URL.revokeObjectURL(url);
              input.value = '';
            }
          }}
        />
      </label>
      <button type="button" data-close="scanner" onClick={onClose}>
        Fechar leitor
      </button>
    </dialog>
  );
}
