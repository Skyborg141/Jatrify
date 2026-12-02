// Side-view illustrations for each Jatrify ride type.
const Wheel = ({ x, y = 66, r = 11 }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill="#0f1012" />
    <circle cx={x} cy={y} r={r * 0.52} fill="#3a3b41" />
    <circle cx={x} cy={y} r={r * 0.18} fill="#9a9aa3" />
  </g>
);
const Shadow = ({ cx = 100, w = 78 }) => <ellipse cx={cx} cy="79" rx={w} ry="4.5" fill="#000" opacity=".35" />;

function Moto() {
  return (
    <svg viewBox="0 0 200 90" role="img" aria-label="Motorbike">
      <Shadow w={62} />
      <Wheel x={58} y={64} r={14} />
      <Wheel x={146} y={64} r={14} />
      <path d="M58 64 78 44h34l12 20" fill="none" stroke="#2b2c31" strokeWidth="5" strokeLinecap="round" />
      <path d="M76 40c6-8 22-10 36-8l10 10c-12 4-30 6-46-2Z" fill="#f5c542" />
      <path d="M104 33h24l6 8-16 4Z" fill="#e0a91e" />
      <path d="M124 30l14-12" stroke="#2b2c31" strokeWidth="4" strokeLinecap="round" />
      <path d="M134 18h10" stroke="#2b2c31" strokeWidth="4" strokeLinecap="round" />
      <path d="M134 42l12 22" stroke="#2b2c31" strokeWidth="4" strokeLinecap="round" />
      <circle cx="141" cy="30" r="4" fill="#fff6d6" />
      <path d="M86 32c2-10 18-12 24-4" fill="none" stroke="#1d1e22" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

function Cng() {
  return (
    <svg viewBox="0 0 200 90" role="img" aria-label="CNG auto-rickshaw">
      <Shadow w={70} />
      <path d="M46 62V34c0-12 8-20 20-20h56c14 0 24 8 30 22l12 26Z" fill="#1f9d55" />
      <path d="M52 16h80c10 0 18 5 22 13H50c-2-8 0-13 2-13Z" fill="#17803f" />
      <path d="M58 34h34v22H58z" fill="#1d1e22" opacity=".85" />
      <path d="M100 34h28l12 22h-40z" fill="#1d1e22" opacity=".85" />
      <path d="M46 56h118v8H46z" fill="#f5c542" />
      <path d="M150 40l18 20" stroke="#17803f" strokeWidth="6" strokeLinecap="round" />
      <circle cx="166" cy="50" r="4" fill="#fff6d6" />
      <Wheel x={66} y={66} r={11} />
      <Wheel x={150} y={66} r={11} />
    </svg>
  );
}

function Sedan({ body, roof, trim, glass = "#1b1d22", label }) {
  return (
    <svg viewBox="0 0 200 90" role="img" aria-label={label}>
      <Shadow w={80} />
      <path d="M22 62c-2-10 2-18 12-21l26-6 20-14c4-3 9-4 14-4h30c6 0 11 2 15 6l16 14 22 5c8 2 12 8 12 15v5H22Z" fill={body} />
      <path d="M82 24h38c4 0 8 1 11 4l13 12H66l12-12c1-2 2-4 4-4Z" fill={glass} />
      <path d="M104 24v16" stroke={roof} strokeWidth="4" />
      <path d="M22 54h166" stroke={trim} strokeWidth="3" opacity=".9" />
      <path d="M176 48h10" stroke="#fff6d6" strokeWidth="4" strokeLinecap="round" />
      <path d="M22 50h8" stroke="#e23b3b" strokeWidth="4" strokeLinecap="round" />
      <Wheel x={56} y={64} r={13} />
      <Wheel x={152} y={64} r={13} />
    </svg>
  );
}

function Van() {
  return (
    <svg viewBox="0 0 200 90" role="img" aria-label="Minivan">
      <Shadow w={82} />
      <path d="M20 62V30c0-9 6-15 15-15h94c8 0 14 3 19 9l20 20c8 2 12 8 12 14v4H20Z" fill="#c9cdd3" />
      <path d="M30 22h28v20H30zM64 22h30v20H64zM100 22h28c5 0 9 2 12 6l12 14h-52z" fill="#1b1d22" />
      <path d="M20 52h160" stroke="#f5c542" strokeWidth="3" />
      <path d="M170 50h10" stroke="#fff6d6" strokeWidth="4" strokeLinecap="round" />
      <Wheel x={52} y={64} r={13} />
      <Wheel x={150} y={64} r={13} />
    </svg>
  );
}

export default function VehicleArt({ type }) {
  switch (type) {
    case "moto": return <Moto />;
    case "cng": return <Cng />;
    case "premier": return <Sedan body="#3a3c44" roof="#3a3c44" trim="#f5c542" glass="#111216" label="Premium sedan" />;
    case "xl": return <Van />;
    default: return <Sedan body="#f1f1ef" roof="#f1f1ef" trim="#f5c542" label="Car" />;
  }
}
