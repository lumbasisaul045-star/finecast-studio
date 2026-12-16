import React, { useEffect, useState } from 'react';

interface TopLoadingBarProps {
  active: boolean;
}

export const TopLoadingBar: React.FC<TopLoadingBarProps> = ({ active }) => {
  const [visible, setVisible] = useState(false);
  const [widthPct, setWidthPct] = useState(0);

  useEffect(() => {
    let trickleTimer: number | null = null;
    let finishTimer: number | null = null;

    if (active) {
      setVisible(true);
      setWidthPct(28);
      trickleTimer = window.setInterval(() => {
        setWidthPct((prev) => {
          if (prev >= 88) return prev;
          return Math.min(88, prev + (88 - prev) * 0.25);
        });
      }, 120);
    } else if (visible) {
      setWidthPct(100);
      finishTimer = window.setTimeout(() => {
        setVisible(false);
        setWidthPct(0);
      }, 220);
    }

    return () => {
      if (trickleTimer !== null) window.clearInterval(trickleTimer);
      if (finishTimer !== null) window.clearTimeout(finishTimer);
    };
  }, [active, visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[100] h-[2.5px] bg-transparent pointer-events-none"
    >
      <div
        className="h-full bg-[#1D63DC] shadow-[0_0_8px_rgba(29,99,220,0.45)] transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${widthPct}%`,
          opacity: widthPct >= 100 ? 0.65 : 1,
        }}
      />
    </div>
  );
};
