import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Check, Move } from 'lucide-react';
import { loadOrder, mergeOrder, moveKey, saveOrder } from '../lib/dashboardOrder';

// ড্যাশবোর্ড আইকন মোবাইল অ্যাপের মতো সাজানো (2026-12-22):
// আইকনে লম্বা চাপ দিলে নাড়াচাড়া মোড চালু হয় (আইকন কাঁপতে থাকে),
// তারপর ধরে টেনে যেখানে বসাবেন সেখানেই থাকবে। সাজানো ক্রম
// localStorage-এ সংরক্ষিত — পরের বার খুললেও একই সাজানো। সাধারণ
// চাপে আগের মতোই পেজ খুলবে; সাজানোর মোডে চাপে পেজ খুলবে না,
// "সম্পন্ন" চাপলে মোড বন্ধ। দুই মোডের ড্যাশবোর্ডেই এই গ্রিড।

export interface DraggableIconItem {
  key: string;
  content: ReactNode;
}

interface PressInfo {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  el: HTMLElement;
  dragging: boolean;
}

export default function DraggableIconGrid({ storageKey, items, className }: {
  storageKey: string;
  items: DraggableIconItem[];
  className?: string;
}) {
  const itemKeys = items.map(i => i.key);
  const [order, setOrder] = useState<string[]>(() => loadOrder(storageKey, itemKeys));
  const [arranging, setArranging] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragDelta, setDragDelta] = useState({ x: 0, y: 0 });

  const orderRef = useRef(order);
  orderRef.current = order;
  const gridRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<PressInfo | null>(null);
  const timerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);
  const keysSignature = itemKeys.join('|');
  const prevSignatureRef = useRef(keysSignature);

  // আইকন যোগ/বাদ হলে (যেমন অ্যাপ অ্যাক্সেস দেখানো-লুকানো) ক্রম
  // মিলিয়ে নেওয়া হয় — সাজানো আগেরটাই থাকে, নতুনটা শেষে আসে।
  useEffect(() => {
    if (prevSignatureRef.current === keysSignature) return;
    prevSignatureRef.current = keysSignature;
    setOrder(prev => mergeOrder(prev, keysSignature ? keysSignature.split('|') : []));
  }, [keysSignature]);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const clearTimer = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const beginDrag = (press: PressInfo) => {
    press.dragging = true;
    setDragKey(press.key);
    setDragDelta({ x: 0, y: 0 });
    try { press.el.setPointerCapture(press.pointerId); } catch { /* ধরা না গেলেও টানা চলবে */ }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>, key: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const press: PressInfo = {
      key,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      el: e.currentTarget,
      dragging: false,
    };
    pressRef.current = press;
    if (arranging) {
      beginDrag(press);
      return;
    }
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (pressRef.current !== press) return;
      setArranging(true);
      try { navigator.vibrate?.(30); } catch { /* কম্পন না হলেও চলবে */ }
      beginDrag(press);
    }, 450);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (!press.dragging) {
      // লম্বা চাপের আগেই আঙুল সরে গেলে স্ক্রল — সাজানো চালু হবে না।
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) > 12) {
        clearTimer();
        pressRef.current = null;
      }
      return;
    }
    e.preventDefault();
    const delta = { x: e.clientX - press.startX, y: e.clientY - press.startY };
    setDragDelta(delta);

    const under = document.elementFromPoint(e.clientX, e.clientY);
    const hoverEl = under?.closest<HTMLElement>('[data-drag-key]');
    const hoverKey = hoverEl?.dataset.dragKey;
    if (!hoverEl || !hoverKey || hoverKey === press.key) return;
    if (!gridRef.current?.contains(hoverEl)) return;
    // আইকনের মাঝের অংশে পৌঁছলেই জায়গা বদল — কিনারায় কাঁপাকাঁপি নয়।
    const hoverRect = hoverEl.getBoundingClientRect();
    const innerX = hoverRect.width * 0.2;
    const innerY = hoverRect.height * 0.2;
    if (
      e.clientX < hoverRect.left + innerX || e.clientX > hoverRect.right - innerX
      || e.clientY < hoverRect.top + innerY || e.clientY > hoverRect.bottom - innerY
    ) return;

    const dragRect = press.el.getBoundingClientRect();
    const layoutLeft = dragRect.left - delta.x;
    const layoutTop = dragRect.top - delta.y;
    setOrder(prev => moveKey(prev, press.key, hoverKey));
    // স্লট বদলে গেছে — টানার শুরুর হিসাব নতুন স্লট অনুযায়ী মিলিয়ে
    // দেওয়া হয়, যাতে আইকন আঙুলের নিচেই থাকে, লাফ না দেয়।
    press.startX += hoverRect.left - layoutLeft;
    press.startY += hoverRect.top - layoutTop;
    setDragDelta({ x: e.clientX - press.startX, y: e.clientY - press.startY });
  };

  const endPress = (e: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    clearTimer();
    if (!press || press.pointerId !== e.pointerId) return;
    pressRef.current = null;
    if (press.dragging) {
      saveOrder(storageKey, orderRef.current);
      suppressClickUntilRef.current = Date.now() + 400;
      setDragKey(null);
      setDragDelta({ x: 0, y: 0 });
    }
  };

  const byKey = new Map(items.map(i => [i.key, i]));

  return (
    <>
      <style>{'@keyframes dashIconJiggle { from { transform: rotate(-1.3deg); } to { transform: rotate(1.3deg); } }'}</style>
      {arranging && (
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-da-depotBlue">
            <Move size={13} /> আইকন ধরে টেনে সাজান
          </span>
          <button
            onClick={() => setArranging(false)}
            className="flex items-center gap-1 bg-da-depotNavy text-white text-[11px] font-bold px-3 py-1.5 rounded-full active:scale-95 transition"
          >
            <Check size={13} /> সম্পন্ন
          </button>
        </div>
      )}
      <div
        ref={gridRef}
        className={className}
        onContextMenu={e => e.preventDefault()}
        onClickCapture={e => {
          // সাজানোর মোডে বা টানা শেষের চাপে পেজ খুলবে না।
          if (arranging || Date.now() < suppressClickUntilRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {order.map((key, index) => {
          const item = byKey.get(key);
          if (!item) return null;
          const dragging = dragKey === key;
          return (
            <div
              key={key}
              data-drag-key={key}
              onPointerDown={e => onPointerDown(e, key)}
              onPointerMove={onPointerMove}
              onPointerUp={endPress}
              onPointerCancel={endPress}
              className="relative select-none"
              style={{
                touchAction: arranging ? 'none' : 'manipulation',
                WebkitTouchCallout: 'none',
                zIndex: dragging ? 30 : undefined,
                pointerEvents: dragging ? 'none' : undefined,
                transform: dragging ? `translate(${dragDelta.x}px, ${dragDelta.y}px) scale(1.08)` : undefined,
                filter: dragging ? 'drop-shadow(0 10px 16px rgba(10,37,64,0.35))' : undefined,
              }}
            >
              <div
                style={arranging && !dragging
                  ? { animation: `dashIconJiggle 0.18s ease-in-out ${index % 2 ? '0.09s' : '0s'} infinite alternate` }
                  : undefined}
              >
                {item.content}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
