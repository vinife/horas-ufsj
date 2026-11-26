"use client";

import * as React from "react";

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
const ZOOM_STEP = 0.25;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 24;
const TAP_MAX_MS = 250;
const TAP_MOVE_SLOP = 10;

type Point = { x: number; y: number };
type View = { scale: number; x: number; y: number };

type Gesture =
  | { kind: "pan"; pointerId: number; start: Point; origin: View }
  | { kind: "pinch"; startDist: number; startMid: Point; origin: View };

const IDENTITY: View = { scale: MIN_SCALE, x: 0, y: 0 };

const clampScale = (scale: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/**
 * Zoom e arraste por gestos sobre um frame (`overflow-hidden`) cujo conteúdo
 * recebe `transform: translate(x, y) scale(scale)` com origem no centro.
 *
 * - 1 dedo/mouse com zoom ativo: arrasta.
 * - 2 dedos: pinça; o ponto entre os dedos fica parado sob eles.
 * - Toque duplo / duplo clique: 100% ↔ 250% no ponto tocado.
 * - Ctrl+roda (inclui pinça de trackpad): zoom no cursor.
 *
 * Em 100% o frame usa `touch-action: pan-y`, então a página/diálogo ainda rola
 * com o dedo sobre o arquivo; com zoom ativo, `none` (o gesto é todo nosso).
 */
export function useZoomPan(frameRef: React.RefObject<HTMLElement | null>) {
  const [view, setView] = React.useState<View>(IDENTITY);
  const [isGesturing, setIsGesturing] = React.useState(false);

  // Espelho síncrono do estado: os handlers leem daqui para não depender de
  // closures antigas no meio de um gesto.
  const viewRef = React.useRef<View>(IDENTITY);
  const pointersRef = React.useRef(new Map<number, Point>());
  const gestureRef = React.useRef<Gesture | null>(null);
  const tapRef = React.useRef<{ at: number; point: Point; moved: boolean } | null>(
    null,
  );
  const lastTapRef = React.useRef<{ at: number; point: Point } | null>(null);

  /** Ponto da tela → coordenadas relativas ao centro do frame. */
  const toLocal = React.useCallback(
    (point: Point): Point => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: point.x - rect.left - rect.width / 2,
        y: point.y - rect.top - rect.height / 2,
      };
    },
    [frameRef],
  );

  const commit = React.useCallback(
    (next: View) => {
      const scale = clampScale(next.scale);
      const rect = frameRef.current?.getBoundingClientRect();
      let resolved: View;

      if (!rect || scale <= MIN_SCALE) {
        resolved = IDENTITY;
      } else {
        const maxX = (rect.width * (scale - 1)) / 2;
        const maxY = (rect.height * (scale - 1)) / 2;
        resolved = {
          scale,
          x: Math.min(maxX, Math.max(-maxX, next.x)),
          y: Math.min(maxY, Math.max(-maxY, next.y)),
        };
      }

      viewRef.current = resolved;
      setView(resolved);
    },
    [frameRef],
  );

  /** Muda a escala mantendo `focal` (relativo ao centro) parado na tela. */
  const zoomAt = React.useCallback(
    (nextScale: number, focal: Point) => {
      const current = viewRef.current;
      const scale = clampScale(nextScale);
      const ratio = scale / current.scale;
      commit({
        scale,
        x: focal.x - ratio * (focal.x - current.x),
        y: focal.y - ratio * (focal.y - current.y),
      });
    },
    [commit],
  );

  const reset = React.useCallback(() => {
    pointersRef.current.clear();
    gestureRef.current = null;
    tapRef.current = null;
    lastTapRef.current = null;
    setIsGesturing(false);
    commit(IDENTITY);
  }, [commit]);

  const zoomIn = React.useCallback(
    () => zoomAt(viewRef.current.scale + ZOOM_STEP, { x: 0, y: 0 }),
    [zoomAt],
  );
  const zoomOut = React.useCallback(
    () => zoomAt(viewRef.current.scale - ZOOM_STEP, { x: 0, y: 0 }),
    [zoomAt],
  );

  const toggleZoomAt = React.useCallback(
    (clientPoint: Point) => {
      if (viewRef.current.scale > MIN_SCALE) {
        commit(IDENTITY);
      } else {
        zoomAt(DOUBLE_TAP_SCALE, toLocal(clientPoint));
      }
    },
    [commit, toLocal, zoomAt],
  );

  const startPinch = () => {
    const [a, b] = [...pointersRef.current.values()];
    gestureRef.current = {
      kind: "pinch",
      startDist: Math.max(distance(a, b), 1),
      startMid: toLocal(midpoint(a, b)),
      origin: viewRef.current,
    };
    setIsGesturing(true);
  };

  const startPanOrIdle = (pointerId: number, point: Point) => {
    gestureRef.current =
      viewRef.current.scale > MIN_SCALE
        ? { kind: "pan", pointerId, start: point, origin: viewRef.current }
        : null;
  };

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (pointersRef.current.size >= 2) return;

    const point = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, point);

    if (pointersRef.current.size === 1) {
      tapRef.current = { at: event.timeStamp, point, moved: false };
      startPanOrIdle(event.pointerId, point);
    } else {
      tapRef.current = null;
      lastTapRef.current = null;
      startPinch();
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) return;

    const point = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, point);

    const tap = tapRef.current;
    if (tap && !tap.moved && distance(point, tap.point) > TAP_MOVE_SLOP) {
      tap.moved = true;
    }

    const gesture = gestureRef.current;
    if (gesture?.kind === "pinch" && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const scale = clampScale(
        (gesture.origin.scale * distance(a, b)) / gesture.startDist,
      );
      const mid = toLocal(midpoint(a, b));
      // Ponto do conteúdo que estava sob os dedos no início continua sob eles
      // (pinça e arraste com dois dedos ao mesmo tempo).
      const contentX = (gesture.startMid.x - gesture.origin.x) / gesture.origin.scale;
      const contentY = (gesture.startMid.y - gesture.origin.y) / gesture.origin.scale;
      commit({ scale, x: mid.x - scale * contentX, y: mid.y - scale * contentY });
    } else if (gesture?.kind === "pan" && gesture.pointerId === event.pointerId) {
      if (tap?.moved) setIsGesturing(true);
      commit({
        scale: gesture.origin.scale,
        x: gesture.origin.x + point.x - gesture.start.x,
        y: gesture.origin.y + point.y - gesture.start.y,
      });
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) return;

    const point = { x: event.clientX, y: event.clientY };
    const tap = tapRef.current;
    const wasTap =
      tap !== null &&
      !tap.moved &&
      pointers.size === 1 &&
      event.timeStamp - tap.at < TAP_MAX_MS;

    pointers.delete(event.pointerId);

    if (pointers.size === 1) {
      // Saiu um dedo da pinça: segue arrastando com o que ficou.
      const [[id, remaining]] = [...pointers.entries()];
      startPanOrIdle(id, remaining);
    } else if (pointers.size === 0) {
      gestureRef.current = null;
      tapRef.current = null;
      setIsGesturing(false);
    }

    if (!wasTap) return;

    const last = lastTapRef.current;
    if (
      last &&
      event.timeStamp - last.at < DOUBLE_TAP_MS &&
      distance(point, last.point) < DOUBLE_TAP_SLOP
    ) {
      lastTapRef.current = null;
      toggleZoomAt(point);
    } else {
      lastTapRef.current = { at: event.timeStamp, point };
    }
  };

  const onPointerCancel = (event: React.PointerEvent<HTMLElement>) => {
    pointersRef.current.delete(event.pointerId);
    tapRef.current = null;
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      setIsGesturing(false);
    }
  };

  React.useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    // Precisa ser nativo e não-passivo para o preventDefault segurar o zoom
    // da página inteira.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const delta = Math.max(-30, Math.min(30, event.deltaY));
      zoomAt(
        viewRef.current.scale * Math.exp(-delta * 0.01),
        toLocal({ x: event.clientX, y: event.clientY }),
      );
    };
    // Safari (iOS/macOS) dispara gesture* para pinça e daria zoom na página.
    const preventGesture = (event: Event) => event.preventDefault();

    frame.addEventListener("wheel", onWheel, { passive: false });
    frame.addEventListener("gesturestart", preventGesture);
    frame.addEventListener("gesturechange", preventGesture);
    return () => {
      frame.removeEventListener("wheel", onWheel);
      frame.removeEventListener("gesturestart", preventGesture);
      frame.removeEventListener("gesturechange", preventGesture);
    };
  }, [frameRef, toLocal, zoomAt]);

  const isZoomed = view.scale > MIN_SCALE;

  return {
    scale: view.scale,
    isZoomed,
    isGesturing,
    zoomIn,
    zoomOut,
    reset,
    frameProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      style: {
        touchAction: isZoomed ? "none" : "pan-y",
        cursor: isZoomed ? (isGesturing ? "grabbing" : "grab") : "default",
      } satisfies React.CSSProperties,
    },
    contentStyle: {
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
      transition: isGesturing ? "none" : "transform 150ms ease-out",
      willChange: "transform",
    } satisfies React.CSSProperties,
  };
}
