export function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="chooser-pager">
      <button
        type="button"
        className="btn"
        disabled={page <= 0}
        onClick={() => onChange(page - 1)}
        aria-label="Предыдущая страница"
      >
        ←
      </button>
      <span className="muted small">
        {page + 1} из {totalPages}
      </span>
      <button
        type="button"
        className="btn"
        disabled={page >= totalPages - 1}
        onClick={() => onChange(page + 1)}
        aria-label="Следующая страница"
      >
        →
      </button>
    </div>
  );
}
