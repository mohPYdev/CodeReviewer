/** Initials avatar. The AI reviewer and the static analysis tool get distinct styles. */
export function Avatar({ name, ai = false, tool = false }: { name: string; ai?: boolean; tool?: boolean }) {
  const initials = ai
    ? 'AI'
    : tool
      ? 'SG'
      : name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('');
  return (
    <span className={`avatar${ai ? ' avatar-ai' : ''}${tool ? ' avatar-tool' : ''}`} aria-hidden="true">
      {initials || '?'}
    </span>
  );
}
