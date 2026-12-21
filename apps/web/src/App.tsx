import {
  APP_NAME,
  APP_TAGLINE,
  EMERGENCY_NOTICE,
  INDEPENDENT_PLATFORM_NOTICE,
} from '@civicconnect/shared';

export function getShellSummary() {
  return {
    title: APP_NAME,
    tagline: APP_TAGLINE,
    disclosure: INDEPENDENT_PLATFORM_NOTICE,
    emergency: EMERGENCY_NOTICE,
  };
}

export function App() {
  const summary = getShellSummary();

  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        maxWidth: 680,
        margin: '3rem auto',
        padding: '0 1rem',
      }}
    >
      <h1>{summary.title}</h1>
      <p>
        <strong>{summary.tagline}</strong>
      </p>
      <p role="note">{summary.disclosure}</p>
      <p role="alert">{summary.emergency}</p>
    </main>
  );
}
