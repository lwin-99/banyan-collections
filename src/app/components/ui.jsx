import * as LucideIcons from 'lucide-react';

export function Icon({ n, size = 18, className = '', sw = 2 }) {
  const Comp = LucideIcons[n] || LucideIcons.Circle;
  return <Comp size={size} strokeWidth={sw} className={className} aria-hidden="true" />;
}

/* ---------- UI Atoms ---------- */
export const Pill = ({ s }) => <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_STYLE[s]}`}>{s}</span>;

export function Btn({ children, onClick, kind = 'ghost', icon, className = '', type = 'button', disabled }) {
  const k = {
    primary: 'bg-forest text-white hover:bg-sage',
    ghost: 'bg-white text-ink border border-[#CBD3CE] hover:bg-inset',
    danger: 'bg-coralt text-coral hover:bg-[#F6DCDC]',
  }[kind];
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[44px] px-3.5 rounded-xl font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition disabled:opacity-50 ${k} ${className}`}
    >
      {icon && <Icon n={icon} size={17} />}
      {children}
    </button>
  );
}

export function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#111C17]/40 backdrop-blur-sm" onClick={onClose}>
      <div
        className="sheet-enter w-full md:max-w-lg max-h-[92%] overflow-y-auto bg-white border border-line rounded-t-2xl md:rounded-2xl shadow-paper p-4 safe-b"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-serif text-[22px] font-semibold text-forest">{title}</h3>
          <button onClick={onClose} className="w-11 h-11 rounded-xl bg-inset grid place-items-center" aria-label="Close">
            <Icon n="X" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }) => (
  <label className="block mb-3">
    <span className="block text-[13px] text-muted mb-1">{label}</span>
    {children}
  </label>
);

export const Section = ({ title, right, children, className = '' }) => (
  <section className={`bg-card border border-line rounded-xl shadow-card p-4 ${className}`}>
    <div className="flex items-center justify-between gap-2 mb-3">
      <h2 className="font-semibold text-[15px]">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

