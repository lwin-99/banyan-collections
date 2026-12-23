import { useState, useEffect, useRef } from 'react';
import { today, thb } from '../shared.js';

export function FlowChart({ flow }) {
  const ref = useRef(null);
  const [W, setW] = useState(340);
  const [hv, setHv] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const H = 210,
    m = { l: 46, r: 8, t: 16, b: 26 };
  const months = flow.map((_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (flow.length - 1 - i), 1);
    return d.toLocaleDateString('en-GB', { month: 'short' });
  });
  const max = Math.max(...flow.flatMap((f) => [f.in, f.out]), 1) * 1.1;
  const top = Math.ceil(max / 500000) * 500000 || 1000000;
  const iw = W - m.l - m.r,
    ih = H - m.t - m.b,
    gw = iw / flow.length,
    bw = Math.min(20, gw * 0.3);
  const y = (v) => m.t + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  const h = hv != null && flow[hv];
  const hx = hv != null ? Math.min(Math.max(m.l + gw * hv + gw / 2 - 80, 0), W - 160) : 0;
  return (
    <div ref={ref} className="w-full relative" onMouseLeave={() => setHv(null)}>
      <svg width={W} height={H} role="img" aria-label="Monthly cash inflows versus AP outflows">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#E2E6E3" />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#54635C">
              {t ? `${t / 1e6}M` : '0'}
            </text>
          </g>
        ))}
        {flow.map((f, i) => {
          const cx = m.l + gw * i + gw / 2;
          const cur = i === flow.length - 1;
          return (
            <g key={i} onMouseEnter={() => setHv(i)} onClick={() => setHv(hv === i ? null : i)} style={{ cursor: 'pointer' }}>
              <rect x={m.l + gw * i} y={m.t} width={gw} height={ih} fill={hv === i ? '#EFF2F0' : 'transparent'} />
              <rect x={cx - bw - 2} y={y(f.in)} width={bw} height={ih + m.t - y(f.in)} rx="3" fill="#1B6B4A" opacity={cur ? 0.55 : 1} />
              <rect x={cx + 2} y={y(f.out)} width={bw} height={ih + m.t - y(f.out)} rx="3" fill="#C24D4D" opacity={cur ? 0.55 : 1} />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill={cur ? '#111C17' : '#54635C'} fontWeight={cur ? 600 : 400}>
                {months[i]}
                {cur ? ' (MTD)' : ''}
              </text>
            </g>
          );
        })}
      </svg>
      {h && (
        <div
          className="absolute top-1 pointer-events-none bg-white border border-line rounded-lg shadow-paper px-3 py-2 text-[12px] w-[160px]"
          style={{ left: hx }}
        >
          <div className="font-semibold text-ink mb-0.5">
            {months[hv]}
            {hv === flow.length - 1 ? ' (MTD)' : ''}
          </div>
          <div className="flex justify-between">
            <span className="text-ink2">In</span>
            <span className="num text-mint font-semibold">{thb(h.in)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink2">Out</span>
            <span className="num text-coral font-semibold">{thb(h.out)}</span>
          </div>
          <div className="flex justify-between border-t border-line mt-1 pt-1">
            <span className="text-ink2">Net</span>
            <span className={`num font-semibold ${h.in - h.out >= 0 ? 'text-mint' : 'text-coral'}`}>
              {(h.in - h.out >= 0 ? '+' : '') + thb(h.in - h.out)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
