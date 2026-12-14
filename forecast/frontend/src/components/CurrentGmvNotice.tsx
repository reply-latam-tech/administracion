export default function CurrentGmvNotice({ error }: { error: 'session' | 'unavailable' | null }) {
  if (!error) return null;
  return (
    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      {error === 'session'
        ? 'Para ver la proyección diaria, cerrá sesión e ingresá con tu cuenta corporativa. Mientras tanto se muestra la estimación mensual guardada.'
        : 'La proyección diaria no está disponible en este momento. Se muestra el último dato disponible y la consulta se reintentará automáticamente.'}
    </p>
  );
}
