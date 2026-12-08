'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../../../../../lib/api';
import {
  History,
  RefreshCw,
  Timer,
  Package,
  Edit2,
  Car,
  Search,
  Download,
  Building2,
  ChevronDown,
  ChevronUp,
  Wrench,
  Fuel,
  FileText,
  Globe,
} from 'lucide-react';
import { VehicleHistoryRecord } from '../types';

interface HistorialTabProps {
  canEditHours: boolean;
  onOpenHistoryReport?: (html: string) => void;
}

const STAGE_LABELS: Record<string, string> = {
  INGRESANDO: 'Inicial',
  CHECK_INICIAL: 'Check',
  COTIZACION: 'Cotización',
  TRABAJANDO: 'Trabajando',
  TERMINADO: 'Revisión',
  FINALIZADO: 'Finalizado',
};

export default function HistorialTab({ canEditHours, onOpenHistoryReport }: HistorialTabProps) {
  const [histTab, setHistTab] = useState<'plates' | 'hours' | 'movements'>('plates');
  const [plateSearch, setPlateSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine'>('all');
  const [vehicleHistory, setVehicleHistory] = useState<VehicleHistoryRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingPdfId, setLoadingPdfId] = useState<string | null>(null);

  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');
  const [mechanicHours, setMechanicHours] = useState<any[]>([]);
  const [invMovements, setInvMovements] = useState<any[]>([]);
  const [histLoading, setHistLoading] = useState(false);

  const loadHistorial = useCallback(async () => {
    setHistLoading(true);
    try {
      const [v, h, m] = await Promise.all([
        api.get('/workshops/me/vehicle-history', {
          params: {
            q: plateSearch.trim() || undefined,
            scope: scopeFilter,
          },
        }),
        api.get('/workshops/me/mechanic-hours', {
          params: { from: histFrom || undefined, to: histTo || undefined },
        }),
        api.get('/workshops/me/inventory-movements'),
      ]);
      setVehicleHistory(v.data || []);
      setMechanicHours(h.data || []);
      setInvMovements(m.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setHistLoading(false);
    }
  }, [plateSearch, scopeFilter, histFrom, histTo]);

  useEffect(() => {
    loadHistorial();
  }, [loadHistorial]);

  const handleOpenSavedPdf = async (record: VehicleHistoryRecord) => {
    setLoadingPdfId(record.id);
    try {
      const res = await api.get(`/workshops/me/vehicle-history/${record.id}/report`);
      if (onOpenHistoryReport) {
        onOpenHistoryReport(res.data);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo cargar el reporte PDF guardado.');
    } finally {
      setLoadingPdfId(null);
    }
  };

  const handleEditMechanicHour = async (row: any) => {
    const input = prompt(
      `Horas reales para ${row.nombre} en ${row.marca} ${row.modelo}:`,
      row.horasReales ?? '',
    );
    if (input === null) return;
    const horas = parseFloat(input);
    if (isNaN(horas) || horas < 0) {
      alert('Horas inválidas.');
      return;
    }
    try {
      await api.patch(
        `/workshops/me/jobs/${row.jobId}/worklogs/${row.worklogKey}`,
        { horasReales: horas },
      );
      await loadHistorial();
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo editar.');
    }
  };

  const uniquePlatesCount = useMemo(() => {
    return new Set(vehicleHistory.map((r) => r.placaNormalizada)).size;
  }, [vehicleHistory]);

  return (
    <div className="p-5 bg-zinc-900 border border-zinc-800 rounded-2xl">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-5">
        <div>
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-brand-400" />
            <h3 className="font-bold text-zinc-100">Historial Universal por Placa y Taller</h3>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Trazabilidad permanente de vehículos que pasaron por tu taller u otros talleres de la red, con sus reportes PDF guardados.
          </p>
        </div>

        {histTab === 'hours' ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label className="text-[10px] text-zinc-500 font-bold uppercase">Desde</label>
              <input
                type="date"
                value={histFrom}
                onChange={(e) => setHistFrom(e.target.value)}
                className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-[10px] text-zinc-500 font-bold uppercase">Hasta</label>
              <input
                type="date"
                value={histTo}
                onChange={(e) => setHistTo(e.target.value)}
                className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
              />
            </div>
            <button
              onClick={loadHistorial}
              className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Filtrar
            </button>
          </div>
        ) : (
          <button
            onClick={loadHistorial}
            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-lg flex items-center gap-1.5 self-start md:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4 pb-3 border-b border-zinc-800">
        <button
          onClick={() => setHistTab('plates')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
            histTab === 'plates'
              ? 'bg-brand-500/15 border border-brand-500/40 text-brand-300'
              : 'bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Car className="w-3.5 h-3.5" /> Historial por Placa ({vehicleHistory.length})
        </button>
        <button
          onClick={() => setHistTab('hours')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
            histTab === 'hours'
              ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
              : 'bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Timer className="w-3.5 h-3.5" /> Horas de mecánicos
        </button>
        <button
          onClick={() => setHistTab('movements')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
            histTab === 'movements'
              ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
              : 'bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Package className="w-3.5 h-3.5" /> Movimientos de inventario
        </button>
      </div>

      {histTab === 'plates' && (
        <div className="space-y-4 mb-5">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={plateSearch}
                onChange={(e) => setPlateSearch(e.target.value)}
                placeholder="Buscar por placa (ej: ABC-123), marca, modelo, taller o cliente..."
                className="w-full pl-10 pr-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl focus:outline-none focus:border-brand-500 text-zinc-100 text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                  scopeFilter === 'all'
                    ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                <Globe className="w-3.5 h-3.5" /> Universal (Todos los talleres)
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('mine')}
                className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                  scopeFilter === 'mine'
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Solo mi taller
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl">
              <p className="text-[10px] text-zinc-500 font-bold uppercase">Reportes guardados</p>
              <p className="text-xl font-extrabold text-zinc-100 mt-0.5">{vehicleHistory.length}</p>
            </div>
            <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl">
              <p className="text-[10px] text-zinc-500 font-bold uppercase">Vehículos (Placas únicas)</p>
              <p className="text-xl font-extrabold text-zinc-100 mt-0.5">{uniquePlatesCount}</p>
            </div>
            <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl col-span-2 sm:col-span-1">
              <p className="text-[10px] text-zinc-500 font-bold uppercase">Alcance</p>
              <p className="text-sm font-bold text-cyan-400 mt-1">
                {scopeFilter === 'all' ? 'Red Universal' : 'Mi Taller'}
              </p>
            </div>
          </div>
        </div>
      )}

      {histLoading ? (
        <div className="flex items-center justify-center py-10">
          <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : histTab === 'plates' ? (
        vehicleHistory.length === 0 ? (
          <div className="p-10 bg-zinc-950 border border-zinc-800 border-dashed rounded-2xl text-center">
            <Car className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
            <p className="text-sm font-semibold text-zinc-300">
              No hay registros en el historial universal
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Cuando un vehículo llegue a Finalizado o salga del CRM, su PDF y trazabilidad completa aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 pr-3 font-bold">Placa</th>
                  <th className="py-2.5 pr-3 font-bold">Vehículo & Km</th>
                  <th className="py-2.5 pr-3 font-bold">Taller</th>
                  <th className="py-2.5 pr-3 font-bold">Arreglos / Problema</th>
                  <th className="py-2.5 pr-3 font-bold text-right">Total (BCB)</th>
                  <th className="py-2.5 pr-3 font-bold">Fecha</th>
                  <th className="py-2.5 font-bold text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {vehicleHistory.map((rec) => {
                  const isExpanded = expandedId === rec.id;
                  const piezas = rec.piezasUsadas || [];
                  const trabajos = rec.trabajosRealizados || [];
                  const logs = rec.trazabilidadLogs || [];
                  return (
                    <React.Fragment key={rec.id}>
                      <tr className="border-b border-zinc-800/60 hover:bg-zinc-950/60 transition-colors">
                        <td className="py-3 pr-3 align-top">
                          <span className="px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono font-bold text-amber-300">
                            {rec.placa || 'SIN PLACA'}
                          </span>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <p className="font-bold text-zinc-100 text-xs">
                            {rec.marca} {rec.modelo}{' '}
                            <span className="text-zinc-500 font-normal">{rec.anio}</span>
                          </p>
                          <div className="flex items-center gap-2 text-[10px] text-zinc-500 mt-0.5">
                            {rec.kilometraje != null && (
                              <span className="flex items-center gap-0.5 font-mono">
                                <Fuel className="w-2.5 h-2.5" /> {rec.kilometraje.toLocaleString()} km
                              </span>
                            )}
                            <span>· {rec.clienteNombre}</span>
                          </div>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              rec.isOwnWorkshop
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                            }`}
                          >
                            <Building2 className="w-2.5 h-2.5" />
                            {rec.isOwnWorkshop ? 'Tu taller' : rec.workshopNombre}
                          </span>
                        </td>
                        <td className="py-3 pr-3 align-top max-w-xs">
                          <p className="text-xs text-zinc-300 line-clamp-2">
                            {rec.descripcionTrabajo || rec.diagnosticoMecanico || rec.problema}
                          </p>
                          <p className="text-[10px] text-zinc-500 mt-0.5">
                            {trabajos.length} servicio(s) · {piezas.length} pieza(s)/insumo(s)
                          </p>
                        </td>
                        <td className="py-3 pr-3 align-top text-right font-mono">
                          {rec.totalUsd != null ? (
                            <>
                              <p className="text-xs font-bold text-brand-400">
                                ${Number(rec.totalUsd).toFixed(2)}
                              </p>
                              {rec.totalBob != null && (
                                <p className="text-[10px] text-emerald-400">
                                  Bs. {Number(rec.totalBob).toFixed(2)}
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="py-3 pr-3 align-top text-xs text-zinc-400">
                          {new Date(rec.fechaFinalizado).toLocaleDateString('es-BO', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td className="py-3 align-top text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenSavedPdf(rec)}
                              disabled={loadingPdfId === rec.id}
                              className="px-2.5 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold rounded-lg flex items-center gap-1 disabled:opacity-50"
                              title="Ver / Descargar Reporte Bento PDF"
                            >
                              <Download className="w-3 h-3" />
                              {loadingPdfId === rec.id ? '...' : 'PDF'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : rec.id)}
                              className="px-2.5 py-1.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[11px] font-semibold rounded-lg flex items-center gap-1"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3 h-3" /> Ocultar
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3 h-3" /> Trazabilidad
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-zinc-950/90 border-b border-zinc-800">
                          <td colSpan={7} className="p-4">
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                              <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                                <p className="text-[10px] font-bold uppercase text-zinc-500 flex items-center gap-1">
                                  <FileText className="w-3 h-3 text-amber-400" /> Detalle Técnico
                                </p>
                                <p className="text-xs text-zinc-300">
                                  <strong className="text-zinc-400">Problema reportado:</strong>{' '}
                                  {rec.problema}
                                </p>
                                {rec.diagnosticoMecanico && (
                                  <p className="text-xs text-zinc-300">
                                    <strong className="text-zinc-400">Check / Diagnóstico:</strong>{' '}
                                    {rec.diagnosticoMecanico}
                                  </p>
                                )}
                                {rec.descripcionTrabajo && (
                                  <p className="text-xs text-zinc-300">
                                    <strong className="text-zinc-400">Trabajo realizado:</strong>{' '}
                                    {rec.descripcionTrabajo}
                                  </p>
                                )}
                                {rec.conclusionesEntrega && (
                                  <p className="text-xs text-zinc-300">
                                    <strong className="text-zinc-400">Conclusiones:</strong>{' '}
                                    {rec.conclusionesEntrega}
                                  </p>
                                )}
                                {rec.mecanicos && rec.mecanicos.length > 0 && (
                                  <p className="text-[11px] text-zinc-400">
                                    <strong>Mecánicos:</strong> {rec.mecanicos.join(', ')}
                                  </p>
                                )}
                              </div>

                              <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                                <p className="text-[10px] font-bold uppercase text-zinc-500 flex items-center gap-1">
                                  <Wrench className="w-3 h-3 text-brand-400" /> Cambios, Piezas y Servicios
                                </p>
                                {trabajos.length > 0 && (
                                  <div className="space-y-1">
                                    {trabajos.map((t, idx) => (
                                      <div
                                        key={idx}
                                        className="flex justify-between text-xs text-zinc-300"
                                      >
                                        <span>• {t.nombre}</span>
                                        <span className="font-mono">${Number(t.precio || 0).toFixed(2)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {piezas.length > 0 ? (
                                  <div className="space-y-1 pt-1 border-t border-zinc-800">
                                    {piezas.map((p, idx) => (
                                      <div
                                        key={idx}
                                        className="flex justify-between text-xs text-zinc-400"
                                      >
                                        <span>
                                          {p.cantidad}x {p.nombre}{' '}
                                          <span className="text-[10px] text-zinc-500">
                                            ({p.esInsumo ? 'Insumo' : 'Repuesto'})
                                          </span>
                                        </span>
                                        <span className="font-mono">
                                          ${Number(p.total || 0).toFixed(2)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-xs text-zinc-500">Sin piezas registradas.</p>
                                )}
                              </div>

                              <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                                <p className="text-[10px] font-bold uppercase text-zinc-500 flex items-center gap-1">
                                  <History className="w-3 h-3 text-cyan-400" /> Trazabilidad de Etapas
                                </p>
                                {logs.length === 0 ? (
                                  <p className="text-xs text-zinc-500">Sin historial de pasos.</p>
                                ) : (
                                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                                    {logs.map((l, idx) => (
                                      <div
                                        key={idx}
                                        className="text-[11px] p-2 bg-zinc-950 border border-zinc-800 rounded-lg"
                                      >
                                        <div className="flex justify-between gap-2">
                                          <span className="font-bold text-zinc-200">
                                            {STAGE_LABELS[l.estado] || l.estado}
                                          </span>
                                          <span className="text-[10px] text-zinc-500">
                                            {new Date(l.createdAt).toLocaleString('es-BO', {
                                              day: '2-digit',
                                              month: 'short',
                                              hour: '2-digit',
                                              minute: '2-digit',
                                            })}
                                          </span>
                                        </div>
                                        {l.firmaUsuarioNombre && (
                                          <p className="text-[10px] text-zinc-400">
                                            {l.firmaUsuarioNombre} ({l.firmaUsuarioRol || 'Taller'})
                                          </p>
                                        )}
                                        {l.observaciones && (
                                          <p className="text-[10px] text-zinc-500 mt-0.5">
                                            {l.observaciones}
                                          </p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : histTab === 'hours' ? (
        (() => {
          const totalHours = mechanicHours.reduce((s, r) => s + (r.horasReales ?? 0), 0);
          const totalJobs = new Set(mechanicHours.map((r) => r.jobId)).size;
          const byMechanic: Record<string, number> = {};
          mechanicHours.forEach((r) => {
            byMechanic[r.nombre || 'Sin asignar'] =
              (byMechanic[r.nombre || 'Sin asignar'] || 0) + (r.horasReales ?? 0);
          });
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl">
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Horas totales</p>
                  <p className="text-2xl font-extrabold text-zinc-100 mt-1">{totalHours.toFixed(2)} h</p>
                </div>
                <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl">
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Vehículos atendidos</p>
                  <p className="text-2xl font-extrabold text-zinc-100 mt-1">{totalJobs}</p>
                </div>
                <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl">
                  <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Mecánicos activos</p>
                  <p className="text-2xl font-extrabold text-zinc-100 mt-1">{Object.keys(byMechanic).length}</p>
                </div>
              </div>
              {Object.entries(byMechanic).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(byMechanic).map(([nombre, h]) => (
                    <div key={nombre} className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-xs">
                      <span className="text-zinc-300 font-semibold">{nombre}</span>
                      <span className="text-zinc-500 ml-2">{h.toFixed(2)} h</span>
                    </div>
                  ))}
                </div>
              )}
              {mechanicHours.length === 0 ? (
                <p className="text-sm text-zinc-500 text-center py-6">
                  Sin registros de horas en el rango seleccionado.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-800 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                        <th className="py-2 pr-3 font-bold">Mecánico</th>
                        <th className="py-2 pr-3 font-bold">Vehículo</th>
                        <th className="py-2 pr-3 font-bold">Cliente</th>
                        <th className="py-2 pr-3 font-bold">Inicio</th>
                        <th className="py-2 pr-3 font-bold">Fin</th>
                        <th className="py-2 pr-3 font-bold text-right">Horas</th>
                        <th className="py-2 font-bold">Editar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mechanicHours.map((r, i) => (
                        <tr key={i} className="border-b border-zinc-800/60 hover:bg-zinc-900/50">
                          <td className="py-2.5 pr-3 text-zinc-200 font-semibold">{r.nombre || '-'}</td>
                          <td className="py-2.5 pr-3 text-zinc-300">
                            {r.marca} {r.modelo}
                            {r.placa ? ` (${r.placa})` : ''}
                          </td>
                          <td className="py-2.5 pr-3 text-zinc-500">{r.clienteNombre || '-'}</td>
                          <td className="py-2.5 pr-3 text-zinc-400 text-xs">
                            {r.inicio
                              ? new Date(r.inicio).toLocaleString('es-BO', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className="py-2.5 pr-3 text-zinc-400 text-xs">
                            {r.fin
                              ? new Date(r.fin).toLocaleString('es-BO', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold text-zinc-200">
                            {r.horasReales != null ? `${r.horasReales} h` : '-'}
                          </td>
                          <td className="py-2.5">
                            {canEditHours ? (
                              <button
                                onClick={() => handleEditMechanicHour(r)}
                                className="px-2 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-bold rounded-lg flex items-center gap-1"
                              >
                                <Edit2 className="w-3 h-3" /> Editar
                              </button>
                            ) : (
                              <span className="text-[10px] text-zinc-600">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        (() => {
          const byItem: Record<string, { cant: number; jobs: number }> = {};
          invMovements.forEach((mv: any) => {
            const k = mv.nombre || mv.pieza || 'Sin nombre';
            byItem[k] = byItem[k] || { cant: 0, jobs: 0 };
            byItem[k].cant += mv.cantidad;
            byItem[k].jobs += 1;
          });
          return (
            <div className="space-y-4">
              {Object.entries(byItem).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(byItem).map(([nombre, v]) => (
                    <div key={nombre} className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-xs">
                      <span className="text-zinc-300 font-semibold">{nombre}</span>
                      <span className="text-zinc-500 ml-2">
                        {v.cant} uds · {v.jobs} órdenes
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {invMovements.length === 0 ? (
                <p className="text-sm text-zinc-500 text-center py-6">
                  Sin movimientos de inventario registrados.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-800 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                        <th className="py-2 pr-3 font-bold">Pieza</th>
                        <th className="py-2 pr-3 font-bold">Cant.</th>
                        <th className="py-2 pr-3 font-bold">Vehículo</th>
                        <th className="py-2 pr-3 font-bold">Cliente</th>
                        <th className="py-2 pr-3 font-bold">Salida</th>
                        <th className="py-2 font-bold">Usado por</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invMovements.map((mv: any, i) => (
                        <tr key={i} className="border-b border-zinc-800/60 hover:bg-zinc-900/50">
                          <td className="py-2.5 pr-3 text-zinc-200 font-semibold">{mv.nombre || mv.pieza}</td>
                          <td className="py-2.5 pr-3 text-zinc-300">{mv.cantidad}</td>
                          <td className="py-2.5 pr-3 text-zinc-400 text-xs">
                            {mv.vehiculo || `${mv.marca || ''} ${mv.modelo || ''}`}
                          </td>
                          <td className="py-2.5 pr-3 text-zinc-500 text-xs">
                            {mv.clienteNombre || mv.cliente || '-'}
                          </td>
                          <td className="py-2.5 pr-3 text-zinc-400 text-xs">
                            {mv.yaUsadoEn || mv.fecha
                              ? new Date(mv.yaUsadoEn || mv.fecha).toLocaleString('es-BO', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className="py-2.5 text-zinc-400 text-xs">
                            {mv.usadoPorNombre || mv.mecanico || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()
      )}
    </div>
  );
}
