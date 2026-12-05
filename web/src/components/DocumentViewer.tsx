import { useRef, useState } from "react";
import { FitIcon, MinusIcon, PlusIcon } from "./Icons";

/** Image viewer with zoom (wheel, buttons) and drag-to-pan; PDFs open in an iframe. */
export default function DocumentViewer({ url, name }: { url: string | null; name: string | null }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  if (!url) {
    return <div className="flex h-full min-h-[240px] items-center justify-center rounded-2xl bg-stone-100 text-sm text-ink-faint">No file (entered manually)</div>;
  }
  const isPdf = (name ?? url).toLowerCase().endsWith(".pdf");
  if (isPdf) {
    return <iframe src={url} title={name ?? "Receipt"} className="h-[70vh] min-h-[420px] w-full rounded-2xl border border-stone-200 bg-white" />;
  }

  const clamp = (z: number) => Math.min(5, Math.max(0.5, z));
  const fit = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-stone-200 bg-stone-100">
      <div
        className="flex h-[70vh] min-h-[420px] cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        onWheel={(e) => setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 0.9)))}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
        }}
        onPointerMove={(e) => {
          if (!drag.current || pinch.current) return;
          setPan({ x: drag.current.px + (e.clientX - drag.current.x), y: drag.current.py + (e.clientY - drag.current.y) });
        }}
        onPointerUp={() => (drag.current = null)}
        onTouchMove={(e) => {
          if (e.touches.length !== 2) return;
          const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
          if (!pinch.current) pinch.current = { dist: d, zoom };
          else setZoom(clamp(pinch.current.zoom * (d / pinch.current.dist)));
        }}
        onTouchEnd={() => (pinch.current = null)}
      >
        <img
          src={url}
          alt={name ?? "Receipt"}
          draggable={false}
          className="max-h-full max-w-full select-none object-contain transition-transform duration-75"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        />
      </div>
      <div className="absolute bottom-3 right-3 flex gap-1 rounded-xl bg-white/95 p-1 shadow-card">
        <button type="button" className="rounded-lg p-2 hover:bg-stone-100" onClick={() => setZoom((z) => clamp(z * 1.25))} aria-label="Zoom in">
          <PlusIcon className="h-4 w-4" />
        </button>
        <button type="button" className="rounded-lg p-2 hover:bg-stone-100" onClick={() => setZoom((z) => clamp(z / 1.25))} aria-label="Zoom out">
          <MinusIcon className="h-4 w-4" />
        </button>
        <button type="button" className="rounded-lg p-2 hover:bg-stone-100" onClick={fit} aria-label="Fit to screen">
          <FitIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
