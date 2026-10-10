const PALETTE = ['#E31B23', '#F5A524', '#22C55E', '#3B82F6', '#8B5CF6', '#EC4899'];

function colorForName(name: string) {
  const hash = name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return PALETTE[hash % PALETTE.length];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-pill font-semibold text-white"
      style={{ width: size, height: size, backgroundColor: colorForName(name), fontSize: size * 0.38 }}
    >
      {initials(name) || '?'}
    </div>
  );
}
