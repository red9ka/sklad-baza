import { useAuth } from '../auth';
import { formatDateTime } from '../format';

function revisionText(revision: string | null | undefined): string {
  return revision ? revision : 'ревизия неизвестна';
}

/** Строка внизу админки: по ней видно, что запущено и не разъехались ли интерфейс и сервер. */
export function BuildInfo() {
  const { meta, timezone } = useAuth();
  const serverBuild = meta?.app.build;
  const serverRevision = serverBuild?.revision ?? null;
  const revisionMismatch =
    import.meta.env.PROD &&
    Boolean(serverRevision) &&
    Boolean(__APP_REVISION__) &&
    serverRevision !== __APP_REVISION__;

  return (
    <div className="build-info">
      {revisionMismatch ? (
        <p className="build-info-warn">
          Интерфейс и сервер разной сборки — перезапустите службу:{' '}
          <code>sudo systemctl restart sklad-baza</code>
        </p>
      ) : null}
      <p>
        Интерфейс: {__APP_VERSION__} · {revisionText(__APP_REVISION__)} · собран{' '}
        {formatDateTime(__APP_BUILT_AT__, timezone)}
      </p>
      <p>
        Сервер: {serverBuild?.version ?? '—'} · {revisionText(serverBuild?.revision ?? null)} · запущен{' '}
        {meta?.app.serverStartedAt ? formatDateTime(meta.app.serverStartedAt, timezone) : '—'}
      </p>
    </div>
  );
}
