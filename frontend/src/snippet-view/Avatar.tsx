/** Initials avatar. The AI reviewer gets a distinct style. */
export function Avatar({ name, ai = false }: { name: string; ai?: boolean }) {
  const initials = ai
    ? 'AI'
    : name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('');
  return (
    <span className={`avatar${ai ? ' avatar-ai' : ''}`} aria-hidden="true">
      {initials || '?'}
    </span>
  );
}
