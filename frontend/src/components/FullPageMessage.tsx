type Props = {
  title: string;
  message?: string;
  busy?: boolean;
  action?: { label: string; onClick: () => void };
};

export function FullPageMessage({ title, message, busy, action }: Props) {
  return (
    <main className="full-page-message" aria-busy={busy || undefined}>
      <h1>{title}</h1>
      {message && <p>{message}</p>}
      {action && (
        <button type="button" className="button" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </main>
  );
}
