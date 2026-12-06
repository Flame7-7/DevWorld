import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Point } from '../shared/world.ts';
import { artHeight, artWidth } from './art.ts';

const minZoom = .75;
const maxZoom = 2;
const zoomStep = .25;
const centered = { x: 0, y: 0 };
const initialCamera = { zoom: 1, offset: centered };
type Camera = typeof initialCamera;

function keepRoomInView(camera: Camera, viewport: HTMLDivElement) {
  const { clientWidth: width, clientHeight: height } = viewport;
  const artworkWidth = Math.min(width, height * 1.52) * camera.zoom;
  const artworkHeight = artworkWidth * artHeight / artWidth;
  const limit = (screen: number, art: number) => Math.abs(screen - art) / 2 + Math.min(screen, art) * .3;
  const bound = (offset: number, max: number) => Math.max(-max, Math.min(max, offset));
  const x = bound(camera.offset.x, limit(width, artworkWidth));
  const y = bound(camera.offset.y, limit(height, artworkHeight));
  return x === camera.offset.x && y === camera.offset.y ? camera : { ...camera, offset: { x, y } };
}

function zoomToward(camera: Camera, target: number, anchor: Point, viewport: HTMLDivElement) {
  const zoom = Math.max(minZoom, Math.min(maxZoom, target));
  if (zoom === camera.zoom) return camera;
  const ratio = zoom / camera.zoom;
  return keepRoomInView({ zoom, offset: {
    x: anchor.x + (camera.offset.x - anchor.x) * ratio,
    y: anchor.y + (camera.offset.y - anchor.y) * ratio,
  } }, viewport);
}

export function useRoomViewport() {
  const roomView = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; origin: Point; offset: Point } | undefined>(undefined);
  const [camera, setCamera] = useState(initialCamera);
  const { zoom, offset } = camera;
  const [fullscreen, setFullscreen] = useState<'native' | 'expanded' | null>(null);

  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    function wheel(event: WheelEvent) {
      if (!node || !event.deltaY || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const box = node.getBoundingClientRect();
      const anchor = { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 };
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
      const scale = Math.exp(-Math.max(-180, Math.min(180, pixels)) * .0018);
      setCamera(current => zoomToward(current, current.zoom * scale, anchor, node));
    }
    const observer = new ResizeObserver(() => setCamera(current => keepRoomInView(current, node)));
    observer.observe(node);
    node.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      node.removeEventListener('wheel', wheel);
    };
  }, []);

  useEffect(() => {
    function syncFullscreen() {
      const native = document.fullscreenElement === roomView.current;
      setFullscreen(current => native ? 'native' : current === 'native' ? null : current);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (fullscreen !== 'expanded') return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
        setFullscreen(null);
        stage.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [fullscreen]);

  function changeZoom(delta: -1 | 0 | 1, focusStage: boolean) {
    const node = viewport.current;
    if (!delta) setCamera(initialCamera);
    else if (node) setCamera(current => zoomToward(current, current.zoom + delta * zoomStep, centered, node));
    if (focusStage) stage.current?.focus({ preventScroll: true });
  }

  async function toggleFullscreen() {
    const node = roomView.current;
    if (!node) return;
    if (document.fullscreenElement === node) await document.exitFullscreen().catch(() => {});
    else if (fullscreen === 'expanded') setFullscreen(null);
    else if (document.fullscreenEnabled && node.requestFullscreen) {
      try { await node.requestFullscreen(); }
      catch { setFullscreen('expanded'); }
    } else setFullscreen('expanded');
    stage.current?.focus({ preventScroll: true });
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (drag.current || (event.pointerType !== 'mouse' && zoom <= 1) || event.button !== 0 ||
        (event.target as Element).closest('button, a')) return;
    const node = event.currentTarget;
    drag.current = { id: event.pointerId, origin: { x: event.clientX, y: event.clientY }, offset };
    node.setPointerCapture(event.pointerId);
    stage.current?.focus({ preventScroll: true });
  }

  function movePan(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    const node = event.currentTarget;
    const next = { x: active.offset.x + event.clientX - active.origin.x, y: active.offset.y + event.clientY - active.origin.y };
    setCamera(current => keepRoomInView({ ...current, offset: next }, node));
  }

  return { roomView, stage, viewport, zoom, offset, fullscreen, canZoomIn: zoom < maxZoom, canZoomOut: zoom > minZoom,
    changeZoom, toggleFullscreen, startPan, movePan, stopPan: () => { drag.current = undefined; } };
}
