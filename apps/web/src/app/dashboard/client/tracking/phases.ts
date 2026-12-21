// Fases por las que pasa el vehículo en el taller (mismo orden que el CRM)
export const PHASES = [
  { key: 'INGRESANDO', label: 'Inicial', desc: 'Tu vehículo fue recibido en el taller' },
  { key: 'CHECK_INICIAL', label: 'Check Inicial', desc: 'El mecánico realiza la revisión y pedido de piezas' },
  { key: 'COTIZACION', label: 'Cotización', desc: 'El taller cotiza repuestos y servicios para tu aprobación' },
  { key: 'TRABAJANDO', label: 'Trabajando', desc: 'El mecánico está realizando las reparaciones' },
  { key: 'TERMINADO', label: 'Revisión', desc: 'Supervisión contable y preparación para pago y retiro' },
  { key: 'FINALIZADO', label: 'Finalizado', desc: 'Proceso completado y reporte guardado' },
];

export const PHASE_INDEX: Record<string, number> = PHASES.reduce(
  (acc, p, i) => ({ ...acc, [p.key]: i }),
  {} as Record<string, number>,
);

export const PHASE_META: Record<string, { label: string; color: string; bg: string }> = {
  INGRESANDO: { label: 'Inicial', color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/20' },
  CHECK_INICIAL: { label: 'Check', color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20' },
  COTIZACION: { label: 'Cotización', color: 'text-cyan-400', bg: 'bg-cyan-500/10 border-cyan-500/20' },
  TRABAJANDO: { label: 'Trabajando', color: 'text-purple-400', bg: 'bg-purple-500/10 border-purple-500/20' },
  TERMINADO: { label: 'Revisión', color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/20' },
  SALIDA: { label: 'Revisión', color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/20' },
  FINALIZADO: { label: 'Finalizado', color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
};

export function fmtFecha(iso: string): string {
  return new Date(iso).toLocaleString('es-BO', {
    timeZone: 'America/La_Paz',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
