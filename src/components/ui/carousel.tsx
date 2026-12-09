"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Carrossel horizontal: cada filho é um slide (3 por vez em tela larga, 2 em média, 1 e meio no celular).
 * Setas nas laterais, arraste com o mouse e rolagem por toque. As setas só aparecem quando há mais slides.
 */
export function Carousel({ children, className }: { children: React.ReactNode[]; className?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, startX: 0, startScroll: 0, moved: false });
  const [edge, setEdge] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    update();
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update, children.length]);

  const raf = useRef(0);

  /** Desliza até `target` com aceleração/desaceleração suaves (sem o salto do snap do navegador). */
  function slideTo(target: number) {
    const el = track.current;
    if (!el) return;
    cancelAnimationFrame(raf.current);
    const from = el.scrollLeft;
    const dist = target - from;
    if (Math.abs(dist) < 1) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 0 : 520;
    el.style.scrollSnapType = "none";
    const t0 = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const tick = (now: number) => {
      const t = duration ? Math.min(1, (now - t0) / duration) : 1;
      el.scrollLeft = from + dist * ease(t);
      if (t < 1) raf.current = requestAnimationFrame(tick);
      else el.style.scrollSnapType = "";
    };
    raf.current = requestAnimationFrame(tick);
  }

  function go(dir: 1 | -1) {
    const el = track.current;
    if (!el) return;
    const slide = el.firstElementChild as HTMLElement | null;
    const step = slide ? slide.offsetWidth + 16 : el.clientWidth;
    const max = el.scrollWidth - el.clientWidth;
    // Parte da posição de destino da animação em curso, se houver, para cliques seguidos somarem.
    slideTo(Math.max(0, Math.min(max, Math.round(el.scrollLeft / step) * step + dir * step)));
  }

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  /** Ao soltar, encaixa suavemente no slide mais próximo. */
  function endDrag() {
    const el = track.current;
    const d = drag.current;
    if (!d.active || !el) return;
    d.active = false;
    if (!d.moved) return;
    const slide = el.firstElementChild as HTMLElement | null;
    const step = slide ? slide.offsetWidth + 16 : el.clientWidth;
    const max = el.scrollWidth - el.clientWidth;
    slideTo(Math.max(0, Math.min(max, Math.round(el.scrollLeft / step) * step)));
  }

  return (
    <div className={cn("relative", className)}>
      <div
        ref={track}
        onScroll={update}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse") return;
          const el = track.current;
          if (!el) return;
          cancelAnimationFrame(raf.current);
          drag.current = { active: true, startX: e.clientX, startScroll: el.scrollLeft, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const el = track.current;
          if (!d.active || !el) return;
          const dx = e.clientX - d.startX;
          if (Math.abs(dx) > 5) d.moved = true;
          if (d.moved) {
            el.style.scrollSnapType = "none";
            el.scrollLeft = d.startScroll - dx;
          }
        }}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={(e) => {
          // Depois de arrastar, não deixa o clique cair em botões do slide.
          if (drag.current.moved) {
            e.stopPropagation();
            e.preventDefault();
            drag.current.moved = false;
          }
        }}
        className="flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children.map((child, i) => (
          <div key={i} className="lift w-[82%] shrink-0 snap-start sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]">
            {child}
          </div>
        ))}
      </div>
      {edge.left && (
        <button
          type="button"
          aria-label="Anterior"
          onClick={() => go(-1)}
          className="absolute -left-3 top-24 z-10 flex h-9 w-9 items-center justify-center rounded-full border bg-card shadow-md hover:bg-accent"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      {edge.right && (
        <button
          type="button"
          aria-label="Próximo"
          onClick={() => go(1)}
          className="absolute -right-3 top-24 z-10 flex h-9 w-9 items-center justify-center rounded-full border bg-card shadow-md hover:bg-accent"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
