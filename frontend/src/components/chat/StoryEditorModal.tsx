import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Crop,
  Eraser,
  Palette,
  Redo2,
  RotateCw,
  Smile,
  Sun,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  Check,
  Scissors,
} from 'lucide-react';
import { uploadFileWithProgress, api } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../common/UI';
import type { StoryPrivacy } from '../../types';

const FILTERS = [
  { id: 'none', label: 'Normal', css: 'none' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.45) contrast(1.1)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(18deg) saturate(1.1) contrast(1.05)' },
  { id: 'bw', label: 'B&W', css: 'grayscale(1) contrast(1.15)' },
  { id: 'fade', label: 'Fade', css: 'contrast(0.85) brightness(1.08) saturate(0.8)' },
  { id: 'dramatic', label: 'Drama', css: 'contrast(1.32) brightness(0.94) saturate(1.1)' },
];

const CROPS = [
  { id: 'orig', label: 'Free', ratio: null as number | null },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '1:1', label: '1:1', ratio: 1 },
];

const BRUSH_COLORS = ['#ffffff', '#000000', '#3b82f6', '#ef4444', '#22c55e', '#facc15', '#ec4899', '#a855f7'];
const STICKER_EMOJIS = ['🔥', '❤️', '😂', '✨', '🎉', '😎', '💯', '🚀', '🌟', '🎵', '🥰', '👏'];

interface OverlayItem {
  id: string;
  kind: 'text' | 'emoji';
  value: string;
  x: number; // 0..1 relative
  y: number; // 0..1 relative
  color: string;
  size: number;
  align: 'left' | 'center' | 'right';
  bg: boolean;
}

interface Stroke {
  color: string;
  size: number;
  points: { x: number; y: number }[];
}

interface Snapshot {
  rotation: number;
  zoom: number;
  brightness: number;
  filterId: string;
  cropId: string;
  overlays: OverlayItem[];
  strokes: Stroke[];
}

export function StoryEditorModal({
  open,
  file,
  onClose,
  onPublished,
}: {
  open: boolean;
  file: File | null;
  onClose: () => void;
  onPublished: () => void;
}) {
  const toast = useAppStore((s) => s.toast);
  const isVideo = Boolean(file?.type.startsWith('video/'));

  const [objectUrl, setObjectUrl] = useState<string>('');
  const [tool, setTool] = useState<'filter' | 'crop' | 'text' | 'emoji' | 'draw' | 'trim'>('filter');
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [brightness, setBrightness] = useState(100);
  const [filterId, setFilterId] = useState('none');
  const [cropId, setCropId] = useState('9:16');
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [redoStack, setRedoStack] = useState<Snapshot[]>([]);

  const [brushColor, setBrushColor] = useState('#ffffff');
  const [brushSize, setBrushSize] = useState(5);
  const [textDraft, setTextDraft] = useState('');
  const [textColor, setTextColor] = useState('#ffffff');
  const [textSize, setTextSize] = useState(28);
  const [textBg, setTextBg] = useState(true);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center');

  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<StoryPrivacy>('EVERYONE');
  const [publishing, setPublishing] = useState(false);

  // Video trim state
  const [videoDuration, setVideoDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef<boolean>(false);
  const currentStrokeRef = useRef<Stroke | null>(null);
  const dragOverlayIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !file) return;
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setRotation(0);
    setZoom(1);
    setBrightness(100);
    setFilterId('none');
    setCropId('9:16');
    setOverlays([]);
    setStrokes([]);
    setHistory([]);
    setRedoStack([]);
    setCaption('');
    setTool(file.type.startsWith('video/') ? 'trim' : 'filter');

    if (!file.type.startsWith('video/')) {
      const img = new Image();
      img.onload = () => {
        imgRef.current = img;
        drawCanvas(img, { rotation: 0, zoom: 1, brightness: 100, filterId: 'none', cropId: '9:16', overlays: [], strokes: [] });
      };
      img.src = url;
    }

    return () => {
      URL.revokeObjectURL(url);
      imgRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, file]);

  const currentSnapshot = (): Snapshot => ({
    rotation,
    zoom,
    brightness,
    filterId,
    cropId,
    overlays: overlays.map((o) => ({ ...o })),
    strokes: strokes.map((s) => ({ ...s, points: [...s.points] })),
  });

  const pushHistory = () => {
    setHistory((h) => [...h.slice(-20), currentSnapshot()]);
    setRedoStack([]);
  };

  const applySnapshot = (snap: Snapshot) => {
    setRotation(snap.rotation);
    setZoom(snap.zoom);
    setBrightness(snap.brightness);
    setFilterId(snap.filterId);
    setCropId(snap.cropId);
    setOverlays(snap.overlays);
    setStrokes(snap.strokes);
  };

  const undo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setRedoStack((r) => [...r, currentSnapshot()]);
    setHistory((h) => h.slice(0, -1));
    applySnapshot(prev);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, currentSnapshot()]);
    setRedoStack((r) => r.slice(0, -1));
    applySnapshot(next);
  };

  const drawCanvas = (img: HTMLImageElement, snap: Snapshot) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const crop = CROPS.find((c) => c.id === snap.cropId);
    const outW = 720;
    const outH = crop?.ratio ? Math.round(outW / crop.ratio) : Math.min(1280, Math.round(outW * (img.naturalHeight / img.naturalWidth)));
    canvas.width = outW;
    canvas.height = Math.max(400, Math.min(1280, outH));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const filterDef = FILTERS.find((f) => f.id === snap.filterId)?.css ?? 'none';
    const combinedFilter = `brightness(${snap.brightness}%) ${filterDef === 'none' ? '' : filterDef}`.trim();

    ctx.save();
    ctx.filter = combinedFilter;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((snap.rotation * Math.PI) / 180);

    const rot90 = snap.rotation % 180 !== 0;
    const srcW = rot90 ? img.naturalHeight : img.naturalWidth;
    const srcH = rot90 ? img.naturalWidth : img.naturalHeight;
    const coverScale = Math.max(canvas.width / srcW, canvas.height / srcH) * snap.zoom;
    const dw = img.naturalWidth * coverScale;
    const dh = img.naturalHeight * coverScale;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    // Draw brush strokes
    for (const s of snap.strokes) {
      if (s.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.size * (canvas.width / 360);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * canvas.width, s.points[0].y * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw text & emoji overlays
    for (const o of snap.overlays) {
      ctx.save();
      const px = o.x * canvas.width;
      const py = o.y * canvas.height;
      const fontSize = o.size * (canvas.width / 360);
      ctx.font = o.kind === 'emoji' ? `${fontSize * 1.4}px sans-serif` : `700 ${fontSize}px Inter, system-ui, sans-serif`;
      ctx.textAlign = o.align;
      ctx.textBaseline = 'middle';

      if (o.kind === 'text' && o.bg) {
        const metrics = ctx.measureText(o.value);
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.25;
        const bx = o.align === 'center' ? px - metrics.width / 2 - padX : o.align === 'right' ? px - metrics.width - padX : px - padX;
        ctx.fillStyle = 'rgba(0,0,0,0.62)';
        ctx.beginPath();
        ctx.roundRect(bx, py - fontSize / 2 - padY, metrics.width + padX * 2, fontSize + padY * 2, 14);
        ctx.fill();
      }
      ctx.fillStyle = o.color;
      ctx.fillText(o.value, px, py);
      ctx.restore();
    }
  };

  useEffect(() => {
    if (!open || isVideo || !imgRef.current) return;
    drawCanvas(imgRef.current, { rotation, zoom, brightness, filterId, cropId, overlays, strokes });
  }, [open, isVideo, rotation, zoom, brightness, filterId, cropId, overlays, strokes]);

  const relativePoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = relativePoint(e);
    if (tool === 'draw') {
      pushHistory();
      drawingRef.current = true;
      currentStrokeRef.current = { color: brushColor, size: brushSize, points: [pt] };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    // Check if dragging an overlay
    const hit = [...overlays].reverse().find((o) => Math.hypot(o.x - pt.x, o.y - pt.y) < 0.14);
    if (hit) {
      pushHistory();
      dragOverlayIdRef.current = hit.id;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = relativePoint(e);
    if (drawingRef.current && currentStrokeRef.current) {
      currentStrokeRef.current.points.push(pt);
      const tempStrokes = [...strokes, currentStrokeRef.current];
      if (imgRef.current) {
        drawCanvas(imgRef.current, { rotation, zoom, brightness, filterId, cropId, overlays, strokes: tempStrokes });
      }
      return;
    }
    if (dragOverlayIdRef.current) {
      const id = dragOverlayIdRef.current;
      setOverlays((prev) => prev.map((o) => (o.id === id ? { ...o, x: pt.x, y: pt.y } : o)));
    }
  };

  const onCanvasPointerUp = () => {
    if (drawingRef.current && currentStrokeRef.current) {
      const finished = currentStrokeRef.current;
      setStrokes((prev) => [...prev, finished]);
      currentStrokeRef.current = null;
      drawingRef.current = false;
    }
    dragOverlayIdRef.current = null;
  };

  const addTextOverlay = () => {
    if (!textDraft.trim()) return;
    pushHistory();
    setOverlays((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).slice(2),
        kind: 'text',
        value: textDraft.trim(),
        x: 0.5,
        y: 0.5,
        color: textColor,
        size: textSize,
        align: textAlign,
        bg: textBg,
      },
    ]);
    setTextDraft('');
  };

  const addEmojiOverlay = (emoji: string) => {
    pushHistory();
    setOverlays((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).slice(2),
        kind: 'emoji',
        value: emoji,
        x: 0.5,
        y: 0.45,
        color: '#ffffff',
        size: 36,
        align: 'center',
        bg: false,
      },
    ]);
  };

  const handlePublish = async () => {
    if (!file) return;
    setPublishing(true);
    try {
      let uploadFile = file;
      if (!isVideo && canvasRef.current) {
        // Export edited image as a separate JPEG file — never overwrites original
        const blob = await new Promise<Blob | null>((resolve) =>
          canvasRef.current!.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
        );
        if (blob) {
          uploadFile = new File([blob], `story-${Date.now()}.jpg`, { type: 'image/jpeg' });
        }
      }

      const uploaded = await uploadFileWithProgress(uploadFile, 'stories');
      const finalCaption = isVideo && trimEnd > trimStart && videoDuration > 0
        ? caption.trim()
        : caption.trim();

      await api('/stories', {
        method: 'POST',
        body: JSON.stringify({
          type: isVideo ? 'VIDEO' : 'IMAGE',
          mediaUrl: uploaded.url,
          content: finalCaption || undefined,
          privacy,
        }),
      });
      toast({ title: 'Story published!', description: 'Visible for 24 hours across all devices.', tone: 'success' });
      onPublished();
      onClose();
    } catch (err) {
      toast({ title: 'Failed to publish story', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setPublishing(false);
    }
  };

  if (!open || !file) return null;

  return (
    <div className="fixed inset-0 z-[105] bg-black/95 text-white flex flex-col">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <button onClick={onClose} className="p-2 rounded-xl hover:bg-white/10 cursor-pointer" aria-label="Close editor">
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-1.5">
          {!isVideo && (
            <>
              <button onClick={undo} disabled={!history.length} className="p-2 rounded-xl hover:bg-white/10 disabled:opacity-30 cursor-pointer" title="Undo">
                <Undo2 className="w-4 h-4" />
              </button>
              <button onClick={redo} disabled={!redoStack.length} className="p-2 rounded-xl hover:bg-white/10 disabled:opacity-30 cursor-pointer" title="Redo">
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  pushHistory();
                  setRotation((r) => (r + 90) % 360);
                }}
                className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                title="Rotate 90°"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
        <Button size="sm" onClick={handlePublish} loading={publishing}>
          <Check className="w-4 h-4" /> Publish
        </Button>
      </div>

      {/* Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden relative">
        {isVideo ? (
          <div className="relative max-h-full max-w-sm rounded-2xl overflow-hidden bg-black border border-white/15">
            <video
              src={objectUrl}
              controls
              playsInline
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration || 0;
                setVideoDuration(d);
                setTrimStart(0);
                setTrimEnd(d);
              }}
              className="max-h-[58vh] w-auto"
            />
            {overlays.map((o) => (
              <div
                key={o.id}
                style={{
                  left: `${o.x * 100}%`,
                  top: `${o.y * 100}%`,
                  color: o.color,
                  fontSize: o.size,
                  background: o.kind === 'text' && o.bg ? 'rgba(0,0,0,0.6)' : 'transparent',
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg font-bold pointer-events-none"
              >
                {o.value}
              </div>
            ))}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            className="max-h-full max-w-full rounded-2xl shadow-2xl border border-white/15 touch-none cursor-crosshair"
          />
        )}
      </div>

      {/* Tool Controls */}
      <div className="border-t border-white/10 bg-[#0b101b] p-3 space-y-2.5">
        {/* Active tool options */}
        {!isVideo && tool === 'filter' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => {
                    pushHistory();
                    setFilterId(f.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap cursor-pointer border ${
                    filterId === f.id ? 'bg-blue-600 border-blue-400 text-white' : 'border-white/15 bg-white/5 text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-xs">
              <Sun className="w-4 h-4 text-amber-400 shrink-0" />
              <input type="range" min={50} max={160} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="flex-1 accent-blue-500" />
              <span className="w-10 text-right tabular-nums">{brightness}%</span>
            </div>
          </div>
        )}

        {!isVideo && tool === 'crop' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              {CROPS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    pushHistory();
                    setCropId(c.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs cursor-pointer border ${
                    cropId === c.id ? 'bg-blue-600 border-blue-400 text-white' : 'border-white/15 bg-white/5'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <ZoomOut className="w-4 h-4 text-slate-400" />
              <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-blue-500" />
              <ZoomIn className="w-4 h-4 text-slate-400" />
              <span className="w-10 text-right">{zoom.toFixed(1)}x</span>
            </div>
          </div>
        )}

        {tool === 'text' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="Type overlay text (drag on canvas to reposition)..."
                className="flex-1 rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs outline-none"
              />
              <Button size="sm" onClick={addTextOverlay}>Add</Button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {BRUSH_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setTextColor(c)}
                  style={{ background: c }}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 ${textColor === c ? 'border-blue-400 scale-110' : 'border-white/20'}`}
                />
              ))}
              <input type="range" min={16} max={56} value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="w-24 accent-blue-500" />
              <button onClick={() => setTextBg((v) => !v)} className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${textBg ? 'bg-white text-black' : 'border-white/20'}`}>BG</button>
              <button onClick={() => setTextAlign((a) => (a === 'center' ? 'left' : a === 'left' ? 'right' : 'center'))} className="px-2 py-1 rounded text-[11px] border border-white/20 cursor-pointer capitalize">{textAlign}</button>
            </div>
          </div>
        )}

        {tool === 'emoji' && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {STICKER_EMOJIS.map((em) => (
              <button key={em} onClick={() => addEmojiOverlay(em)} className="text-2xl p-1.5 rounded-xl hover:bg-white/10 cursor-pointer">
                {em}
              </button>
            ))}
          </div>
        )}

        {!isVideo && tool === 'draw' && (
          <div className="flex items-center gap-2 flex-wrap">
            {BRUSH_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setBrushColor(c)}
                style={{ background: c }}
                className={`w-6 h-6 rounded-full cursor-pointer border-2 ${brushColor === c ? 'border-blue-400 scale-110' : 'border-white/20'}`}
              />
            ))}
            <input type="range" min={2} max={20} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-24 accent-blue-500" />
            <button onClick={() => { pushHistory(); setStrokes([]); }} className="px-2.5 py-1 rounded-lg bg-white/10 text-xs flex items-center gap-1 cursor-pointer">
              <Eraser className="w-3.5 h-3.5" /> Clear ink
            </button>
          </div>
        )}

        {isVideo && tool === 'trim' && videoDuration > 0 && (
          <div className="flex items-center gap-3 text-xs">
            <Scissors className="w-4 h-4 text-blue-400" />
            <span>Start: {trimStart.toFixed(1)}s</span>
            <input type="range" min={0} max={videoDuration} step={0.1} value={trimStart} onChange={(e) => setTrimStart(Math.min(Number(e.target.value), trimEnd - 0.5))} className="flex-1 accent-blue-500" />
            <span>End: {trimEnd.toFixed(1)}s</span>
            <input type="range" min={0} max={videoDuration} step={0.1} value={trimEnd} onChange={(e) => setTrimEnd(Math.max(Number(e.target.value), trimStart + 0.5))} className="flex-1 accent-blue-500" />
          </div>
        )}

        {/* Caption & Privacy */}
        <div className="flex items-center gap-2">
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption..."
            className="flex-1 rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs outline-none"
          />
          <select
            value={privacy}
            onChange={(e) => setPrivacy(e.target.value as StoryPrivacy)}
            className="rounded-xl bg-slate-900 border border-white/15 px-2.5 py-1.5 text-xs outline-none"
          >
            <option value="EVERYONE">Everyone</option>
            <option value="CONTACTS">Contacts</option>
            <option value="SELECTED">Selected</option>
            <option value="EXCLUDE">Hide some</option>
          </select>
        </div>

        {/* Bottom Tool Selector */}
        <div className="flex items-center justify-around pt-1">
          {!isVideo && (
            <>
              <button onClick={() => setTool('filter')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'filter' ? 'text-blue-400' : 'text-slate-400'}`}>
                <Palette className="w-4 h-4" /> Filters
              </button>
              <button onClick={() => setTool('crop')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'crop' ? 'text-blue-400' : 'text-slate-400'}`}>
                <Crop className="w-4 h-4" /> Crop
              </button>
              <button onClick={() => setTool('draw')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'draw' ? 'text-blue-400' : 'text-slate-400'}`}>
                <Brush className="w-4 h-4" /> Draw
              </button>
            </>
          )}
          {isVideo && (
            <button onClick={() => setTool('trim')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'trim' ? 'text-blue-400' : 'text-slate-400'}`}>
              <Scissors className="w-4 h-4" /> Trim
            </button>
          )}
          <button onClick={() => setTool('text')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'text' ? 'text-blue-400' : 'text-slate-400'}`}>
            <Type className="w-4 h-4" /> Text
          </button>
          <button onClick={() => setTool('emoji')} className={`flex flex-col items-center gap-0.5 text-[10px] cursor-pointer ${tool === 'emoji' ? 'text-blue-400' : 'text-slate-400'}`}>
            <Smile className="w-4 h-4" /> Stickers
          </button>
        </div>
      </div>
    </div>
  );
}
