'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../../../lib/api';
import VoiceDictationButton from '../../../../../components/VoiceDictationButton';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  DollarSign,
  Download,
  Edit2,
  FileText,
  Fuel,
  History,
  Image as ImageIcon,
  Loader2,
  Package,
  PenTool,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Tag,
  Timer,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import {
  CostAudit,
  EMPTY_FORM,
  FUEL_LEVELS,
  JobFormData,
  JobLog,
  PartNeed,
  STATUS_FLOW,
  STATUS_META,
  ServicioRealizado,
  TRABAJOS_TIPOS,
  Worklog,
  WorkshopJob,
  calcJobTotals,
} from '../types';
import {
  CostAdjustmentModal,
  SignatureModal,
  WhatsAppPaymentPreviewModal,
} from './JobSubModals';

interface JobDetailModalProps {
  job: WorkshopJob | null;
  user: any;
  workTags: string[];
  exchangeRate: number;
  isMechanic: boolean;
  isWorkshopAdmin: boolean;
  canApproveMaterials: boolean;
  canDeliverMaterials: boolean;
  canAdjustCost: boolean;
  onClose: () => void;
  onJobUpdated: (jobId: string, patch: Partial<WorkshopJob>) => void;
  onWorkTagsUpdated: (tags: string[]) => void;
  onOpenStatusModal: (job: WorkshopJob) => void;
  onOpenEdit: (job: WorkshopJob) => void;
  onOpenReport: (jobId: string) => void;
  onArchive?: (jobId: string) => Promise<void> | void;
}

export default function JobDetailModal({
  job,
  user,
  workTags,
  exchangeRate,
  isMechanic,
  isWorkshopAdmin,
  canAdjustCost,
  onClose,
  onJobUpdated,
  onWorkTagsUpdated,
  onOpenStatusModal,
  onOpenEdit,
  onOpenReport,
  onArchive,
}: JobDetailModalProps) {
  const [detailJob, setDetailJob] = useState<WorkshopJob | null>(job);
  const [detailLogs, setDetailLogs] = useState<JobLog[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [kmInput, setKmInput] = useState('');
  const [savingKm, setSavingKm] = useState(false);
  const [kmError, setKmError] = useState<string | null>(null);

  const [partNeeds, setPartNeeds] = useState<PartNeed[]>([]);
  const [partSearch, setPartSearch] = useState('');
  const [newPartQty, setNewPartQty] = useState('1');
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);

  const [uploading, setUploading] = useState(false);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [sigTarget, setSigTarget] = useState<'salida' | 'ingreso'>('salida');

  const [tipoTrabajoSel, setTipoTrabajoSel] = useState<string[]>([]);
  const [tipoTrabajoOtro, setTipoTrabajoOtro] = useState('');
  const [serviciosRealizados, setServiciosRealizados] = useState<ServicioRealizado[]>([]);
  const [teamUsers, setTeamUsers] = useState<any[]>([]);
  const [assignUserId, setAssignUserId] = useState('');
  const [precioServicioInput, setPrecioServicioInput] = useState('');
  const [precioManoObraInput, setPrecioManoObraInput] = useState('');
  const [horasFinalesInput, setHorasFinalesInput] = useState('');
  const [fechaPagoInput, setFechaPagoInput] = useState('');
  const [partEdits, setPartEdits] = useState<
    Record<string, { nombre?: string; cantidad?: string; precioUnitario?: string }>
  >({});
  const [showAdminPrevEdit, setShowAdminPrevEdit] = useState(false);
  const [adminEditForm, setAdminEditForm] = useState<JobFormData>(EMPTY_FORM);
  const [savingAdminDatos, setSavingAdminDatos] = useState(false);
  const [customPartName, setCustomPartName] = useState('');
  const [customPartQty, setCustomPartQty] = useState('1');
  const [customPartPrice, setCustomPartPrice] = useState('');
  const [customPartEsInsumo, setCustomPartEsInsumo] = useState(false);
  const [savingDetail, setSavingDetail] = useState(false);

  const [diagnosticoInput, setDiagnosticoInput] = useState('');
  const [savingDiagnostico, setSavingDiagnostico] = useState(false);
  const [descripcionTrabajoInput, setDescripcionTrabajoInput] = useState('');
  const [savingTrabajoDesc, setSavingTrabajoDesc] = useState(false);
  const [conclusionesInput, setConclusionesInput] = useState('');
  const [savingConclusiones, setSavingConclusiones] = useState(false);

  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [confirmingQuote, setConfirmingQuote] = useState(false);
  const [usingPartId, setUsingPartId] = useState<string | null>(null);

  const [addingServicioId, setAddingServicioId] = useState('');
  const [catalogServices, setCatalogServices] = useState<any[]>([]);
  const [reviewChecklist, setReviewChecklist] = useState<Record<string, boolean>>({
    Servicio: false,
    'Mano de obra': false,
    'Repuestos e insumos': false,
  });
  const [savingChecklist, setSavingChecklist] = useState(false);

  const [costModalOpen, setCostModalOpen] = useState(false);
  const [costJustification, setCostJustification] = useState('');
  const [editDescuentoTipo, setEditDescuentoTipo] = useState<'NINGUNO' | 'PORCENTAJE' | 'FIJO'>('NINGUNO');
  const [editDescuentoValor, setEditDescuentoValor] = useState('0');
  const [editAplicaIva, setEditAplicaIva] = useState(false);
  const [editPrecioServicio, setEditPrecioServicio] = useState('');
  const [costAudits, setCostAudits] = useState<CostAudit[]>([]);
  const [savingCost, setSavingCost] = useState(false);

  // Modal Vista Previa WhatsApp Contable (Etapa 5 - Revisión Supervisor)
  const [waPreviewOpen, setWaPreviewOpen] = useState(false);
  const [waPreviewLoading, setWaPreviewLoading] = useState(false);
  const [waPreviewSending, setWaPreviewSending] = useState(false);
  const [waPreviewPhone, setWaPreviewPhone] = useState('');
  const [waPreviewMsg, setWaPreviewMsg] = useState('');
  const [waPreviewTotals, setWaPreviewTotals] = useState({ usd: 0, bob: 0, rate: 6.96 });

  const canEditAccounting = isWorkshopAdmin || canAdjustCost;

  const syncDetailStates = (data: WorkshopJob) => {
    setDetailJob(data);
    setDetailLogs(data.logs || []);
    setPartNeeds(data.partNeeds || []);
    setTipoTrabajoSel(data.tipoTrabajo?.categorias || []);
    setTipoTrabajoOtro(data.tipoTrabajo?.otro || '');
    setServiciosRealizados(data.serviciosRealizados || []);
    setPrecioServicioInput(data.precioServicio != null ? String(data.precioServicio) : '');
    setPrecioManoObraInput(data.precioManoObra != null ? String(data.precioManoObra) : '');
    setHorasFinalesInput(data.horasTrabajadasFinal != null ? String(data.horasTrabajadasFinal) : '');
    setFechaPagoInput(data.fechaPagoHoras ? String(data.fechaPagoHoras).substring(0, 10) : '');
    setDiagnosticoInput(data.diagnosticoMecanico || '');
    setDescripcionTrabajoInput(data.descripcionTrabajo || '');
    setConclusionesInput(data.conclusionesEntrega || '');
    const cps = data.checkpoints || [];
    const getCp = (name: string) => !!cps.find((c) => c.servicio === name)?.checked;
    setReviewChecklist({
      Servicio: getCp('Servicio'),
      'Mano de obra': getCp('Mano de obra'),
      'Repuestos e insumos': getCp('Repuestos e insumos'),
    });
    setPartEdits({});
    setKmInput(data.kilometraje != null ? String(data.kilometraje) : '');
    setKmError(null);
    setAdminEditForm({
      marca: data.marca || '',
      modelo: data.modelo || '',
      anio: String(data.anio || ''),
      placa: data.placa || '',
      kilometraje: data.kilometraje != null ? String(data.kilometraje) : '',
      problema: data.problema || '',
      clienteNombre: data.clienteNombre || '',
      clienteTelefono: data.clienteTelefono || '',
    });
  };

  useEffect(() => {
    if (!job) {
      setDetailJob(null);
      return;
    }
    let cancelled = false;
    setDetailJob(job);
    setLoadingDetail(true);
    setShowAdminPrevEdit(false);
    setWaPreviewOpen(false);

    (async () => {
      try {
        const res = await api.get(`/workshops/me/jobs/${job.id}`);
        if (!cancelled) syncDetailStates(res.data);

        api
          .get('/workshops/me/inventory')
          .then((r) => {
            if (!cancelled) setInventoryItems(r.data || []);
          })
          .catch(() => {});

        if (!isMechanic) {
          api
            .get('/workshops/me/users')
            .then((r) => {
              if (!cancelled) {
                setTeamUsers(
                  (r.data || []).filter(
                    (u: any) =>
                      ['MECANICO', 'JEFE_MECANICO'].includes(u.role) && u.status !== 'INACTIVE',
                  ),
                );
              }
            })
            .catch(() => {});
          api
            .get('/workshops/me/services')
            .then((r) => {
              if (!cancelled) setCatalogServices(r.data || []);
            })
            .catch(() => {});
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [job, isMechanic]);

  const allWorkTags = useMemo(() => {
    const base = TRABAJOS_TIPOS.filter((t) => t !== 'Otro');
    const extras = workTags.filter((t) => !base.some((b) => b.toLowerCase() === t.toLowerCase()));
    return [...base, ...extras];
  }, [workTags]);

  const totalsBreakdown = useMemo(
    () => calcJobTotals(detailJob, serviciosRealizados, partNeeds, exchangeRate),
    [detailJob, serviciosRealizados, partNeeds, exchangeRate],
  );

  if (!job || !detailJob) return null;

  const applyJobPatch = (patch: Partial<WorkshopJob>) => {
    setDetailJob((prev) => (prev ? { ...prev, ...patch } : prev));
    onJobUpdated(detailJob.id, patch);
  };

  const handleSaveKm = async () => {
    const parsed = parseInt(kmInput, 10);
    if (isNaN(parsed) || parsed < 0) {
      setKmError('Ingresa un kilometraje válido (número).');
      return;
    }
    setKmError(null);
    setSavingKm(true);
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { kilometraje: parsed });
      applyJobPatch({ kilometraje: parsed });
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
      setKmError(data?.message || 'No se pudo guardar el kilometraje.');
    } finally {
      setSavingKm(false);
    }
  };

  const handleSelectFuelLevel = async (level: string) => {
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, { nivelCombustible: level });
      applyJobPatch(res.data);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo registrar el nivel de combustible.');
    }
  };

  const saveDiagnostico = async (val?: string) => {
    const text = val !== undefined ? val : diagnosticoInput;
    if ((detailJob.diagnosticoMecanico || '') === text) return;
    setSavingDiagnostico(true);
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, { diagnosticoMecanico: text });
      applyJobPatch({ diagnosticoMecanico: res.data?.diagnosticoMecanico ?? text });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar la descripción.');
    } finally {
      setSavingDiagnostico(false);
    }
  };

  const saveDescripcionTrabajo = async (val?: string) => {
    const text = val !== undefined ? val : descripcionTrabajoInput;
    if ((detailJob.descripcionTrabajo || '') === text) return;
    setSavingTrabajoDesc(true);
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, { descripcionTrabajo: text });
      applyJobPatch({ descripcionTrabajo: res.data?.descripcionTrabajo ?? text });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar el detalle del trabajo.');
    } finally {
      setSavingTrabajoDesc(false);
    }
  };

  const saveConclusiones = async (val?: string) => {
    const text = val !== undefined ? val : conclusionesInput;
    if ((detailJob.conclusionesEntrega || '') === text) return;
    setSavingConclusiones(true);
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, { conclusionesEntrega: text });
      applyJobPatch(res.data);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudieron guardar las conclusiones.');
    } finally {
      setSavingConclusiones(false);
    }
  };

  // Etapa 3 (Cotización - Jefe Mecánico): Enviar cotización por WhatsApp
  const handleSendWhatsAppApproval = async () => {
    setSendingWhatsApp(true);
    try {
      const res = await api.post(`/workshops/me/jobs/${detailJob.id}/whatsapp-approval`, {
        appUrl: window.location.origin,
      });
      const { waMeUrl, whatsappUrl, token } = res.data;
      applyJobPatch({
        autorizacionEstado: 'PENDIENTE_APROBACION',
        autorizacionToken: token,
        cotizacionConfirmada: false,
        cotizacionConfirmadaPor: null,
        cotizacionConfirmadaEn: null,
      });
      const link = waMeUrl || whatsappUrl;
      if (link) {
        // Si el navegador bloquea la pestaña emergente (window.open tras un
        // await), navegamos en la misma pestaña para que el mensaje no se pierda.
        const opened = window.open(link, '_blank', 'noopener,noreferrer');
        if (!opened) window.location.href = link;
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo generar el enlace de WhatsApp.');
    } finally {
      setSendingWhatsApp(false);
    }
  };

  // Etapa 3 (Cotización - Jefe Mecánico): Viñeta de confirmación
  const handleToggleCotizacionConfirmada = async () => {
    const next = !(detailJob.cotizacionConfirmada || detailJob.autorizacionEstado === 'APROBADO');
    setConfirmingQuote(true);
    try {
      const res = await api.patch(`/workshops/me/jobs/${detailJob.id}/confirm-quote`, {
        confirmada: next,
      });
      applyJobPatch({
        cotizacionConfirmada: res.data.cotizacionConfirmada,
        cotizacionConfirmadaPor: res.data.cotizacionConfirmadaPor,
        cotizacionConfirmadaEn: res.data.cotizacionConfirmadaEn,
        autorizacionEstado: res.data.autorizacionEstado,
      });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo actualizar la confirmación.');
    } finally {
      setConfirmingQuote(false);
    }
  };

  // Etapa 5 (Revisión Supervisor): Abrir modal vista previa mensaje contable WhatsApp
  const handleOpenWhatsAppPaymentPreview = async () => {
    setWaPreviewLoading(true);
    try {
      const res = await api.get(`/workshops/me/jobs/${detailJob.id}/whatsapp-ready-preview`);
      setWaPreviewPhone(res.data.clienteTelefono || detailJob.clienteTelefono || '');
      setWaPreviewMsg(res.data.mensaje || '');
      setWaPreviewTotals({
        usd: Number(res.data.totalUsd) || totalsBreakdown.totalUsd,
        bob: Number(res.data.totalBob) || totalsBreakdown.totalBob,
        rate: Number(res.data.rateBcb) || totalsBreakdown.rate,
      });
      setWaPreviewOpen(true);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo preparar la vista previa del mensaje.');
    } finally {
      setWaPreviewLoading(false);
    }
  };

  const handleConfirmSendWhatsAppPayment = async () => {
    setWaPreviewSending(true);
    try {
      const res = await api.post(`/workshops/me/jobs/${detailJob.id}/whatsapp-ready`, {
        mensaje: waPreviewMsg,
        clienteTelefono: waPreviewPhone,
      });
      setWaPreviewOpen(false);
      const link = res.data?.waMeUrl || res.data?.whatsappUrl;
      if (link) window.open(link, '_blank');
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo enviar la notificación.');
    } finally {
      setWaPreviewSending(false);
    }
  };

  const openCostModal = async () => {
    setCostJustification('');
    setEditDescuentoTipo((detailJob.descuentoTipo as any) || 'NINGUNO');
    setEditDescuentoValor(detailJob.descuentoValor != null ? String(detailJob.descuentoValor) : '0');
    setEditAplicaIva(!!detailJob.aplicaIva);
    setEditPrecioServicio(detailJob.precioServicio != null ? String(detailJob.precioServicio) : '');
    setCostModalOpen(true);
    try {
      const res = await api.get(`/workshops/me/jobs/${detailJob.id}/cost-audits`);
      setCostAudits(res.data || []);
    } catch {}
  };

  const handleSaveCostAdjustment = async () => {
    if (!costJustification.trim()) {
      alert('La justificación es obligatoria para registrar la auditoría del cambio de costo.');
      return;
    }
    setSavingCost(true);
    try {
      const payload: any = {
        justificacion: costJustification.trim(),
        aplicaIva: editAplicaIva,
        porcentajeIva: 13,
      };
      if (editDescuentoTipo !== 'NINGUNO') {
        payload.descuentoTipo = editDescuentoTipo;
        payload.descuentoValor = parseFloat(editDescuentoValor) || 0;
      }
      if (editPrecioServicio.trim()) {
        payload.precioServicio = parseFloat(editPrecioServicio) || 0;
      }
      await api.patch(`/workshops/me/jobs/${detailJob.id}/cost`, payload);
      const res = await api.get(`/workshops/me/jobs/${detailJob.id}`);
      syncDetailStates(res.data);
      onJobUpdated(detailJob.id, res.data);
      setCostModalOpen(false);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar el ajuste de costo.');
    } finally {
      setSavingCost(false);
    }
  };

  const handleAddPartNeed = async (item: any) => {
    if (!item) return;
    try {
      const res = await api.post(`/workshops/me/jobs/${detailJob.id}/parts-needed`, {
        nombre: item.nombre,
        cantidad: Math.max(1, parseInt(newPartQty, 10) || 1),
        esInsumo: item.categoria === 'INSUMO',
        inventoryItemId: item.id,
      });
      const updated = [...partNeeds, res.data];
      setPartNeeds(updated);
      setNewPartQty('1');
      onJobUpdated(detailJob.id, { partNeeds: updated });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo agregar.');
    }
  };

  const handleUsePartNeed = async (pn: PartNeed) => {
    if (!pn.inventoryItemId || pn.yaUsado) return;
    setUsingPartId(pn.id);
    try {
      const res = await api.patch(`/workshops/me/jobs/${detailJob.id}/parts-needed/${pn.id}/use`);
      const updated = partNeeds.map((p) => (p.id === pn.id ? { ...p, ...res.data } : p));
      setPartNeeds(updated);
      onJobUpdated(detailJob.id, { partNeeds: updated });
      const invRes = await api.get('/workshops/me/inventory');
      setInventoryItems(invRes.data || []);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo descontar del inventario.');
    } finally {
      setUsingPartId(null);
    }
  };

  const handleRemovePartNeed = async (pnId: string) => {
    try {
      await api.delete(`/workshops/me/jobs/${detailJob.id}/parts-needed/${pnId}`);
      const updated = partNeeds.filter((p) => p.id !== pnId);
      setPartNeeds(updated);
      onJobUpdated(detailJob.id, { partNeeds: updated });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo quitar.');
    }
  };

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'imagenes' | 'imagenesTerminado' | 'imagenesIngreso' | 'diagnosticoImagenes',
    maxPhotos = 3,
  ) => {
    if (!e.target.files) return;
    const current = (detailJob[field] as string[]) || [];
    const remaining = Math.max(0, maxPhotos - current.length);
    if (remaining === 0) {
      alert(`Máximo ${maxPhotos} fotos en esta sección.`);
      return;
    }
    const selected = Array.from(e.target.files);
    const files = selected.slice(0, remaining);
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await api.post(`/workshops/me/jobs/${detailJob.id}/images`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        urls.push(res.data.url);
      }
      const updated = [...current, ...urls].slice(0, maxPhotos);
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { [field]: updated });
      applyJobPatch({ [field]: updated } as Partial<WorkshopJob>);
      if (selected.length > files.length) {
        alert(`Solo se guardaron ${files.length} foto(s): el máximo es ${maxPhotos}.`);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudieron subir las imágenes.');
    } finally {
      e.target.value = '';
      setUploading(false);
    }
  };

  const handleSingleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'fotoTablero',
  ) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post(`/workshops/me/jobs/${detailJob.id}/images`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const url = res.data.url;
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { [field]: url });
      applyJobPatch({ [field]: url } as Partial<WorkshopJob>);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo subir la foto.');
    } finally {
      e.target.value = '';
      setUploading(false);
    }
  };

  const handleRemoveImage = async (
    url: string,
    field: 'imagenes' | 'imagenesTerminado' | 'imagenesIngreso' | 'diagnosticoImagenes',
  ) => {
    const updated = ((detailJob[field] as string[]) || []).filter((u) => u !== url);
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { [field]: updated });
      applyJobPatch({ [field]: updated } as Partial<WorkshopJob>);
    } catch (err: any) {
      alert(err.response?.data?.message);
    }
  };

  const handleRemoveSingleImage = async (field: 'fotoTablero') => {
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { [field]: null });
      applyJobPatch({ [field]: null } as Partial<WorkshopJob>);
    } catch (err: any) {
      alert(err.response?.data?.message);
    }
  };

  const handleSaveSignature = async (dataUrl: string) => {
    const field = sigTarget === 'ingreso' ? 'firmaIngreso' : 'firmaDigital';
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { [field]: dataUrl });
      applyJobPatch({ [field]: dataUrl } as Partial<WorkshopJob>);
      setSignatureOpen(false);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar la firma.');
    }
  };

  const saveTipoTrabajo = async (sel: string[], otro: string) => {
    const nextOtro = otro.trim() || undefined;
    const prevSel = detailJob.tipoTrabajo?.categorias || [];
    const prevOtro = detailJob.tipoTrabajo?.otro || undefined;
    const sameSel = prevSel.length === sel.length && prevSel.every((v, i) => v === sel[i]);
    if (sameSel && prevOtro === nextOtro) return;
    const nextTipo = { categorias: sel, otro: nextOtro };
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { tipoTrabajo: nextTipo });
      applyJobPatch({ tipoTrabajo: nextTipo });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar el tipo de trabajo.');
    }
  };

  const toggleTipoTrabajo = (t: string) => {
    const next = tipoTrabajoSel.includes(t)
      ? tipoTrabajoSel.filter((x) => x !== t)
      : [...tipoTrabajoSel, t];
    setTipoTrabajoSel(next);
    saveTipoTrabajo(next, tipoTrabajoOtro);
  };

  const saveWorkTag = async () => {
    const nombre = tipoTrabajoOtro.trim();
    if (!nombre) {
      alert('Escriba el nombre del tipo de trabajo.');
      return;
    }
    try {
      const res = await api.post('/workshops/me/work-tags', { nombre });
      const tags: string[] = res.data?.trabajoTags || [];
      onWorkTagsUpdated(tags);
      const next = tipoTrabajoSel.includes(nombre)
        ? tipoTrabajoSel
        : [...tipoTrabajoSel.filter((t) => t !== 'Otro'), nombre];
      setTipoTrabajoSel(next);
      setTipoTrabajoOtro('');
      await saveTipoTrabajo(next, '');
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar el tag.');
    }
  };

  const persistServicios = async (list: ServicioRealizado[]) => {
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { serviciosRealizados: list });
      applyJobPatch({ serviciosRealizados: list });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudieron guardar los trabajos.');
    }
  };

  const addServicioRealizado = () => {
    setServiciosRealizados((prev) => [...prev, { id: `${Date.now()}`, nombre: '', precio: 0 }]);
  };

  const updateServicioRealizado = (id: string, patch: Partial<ServicioRealizado>) => {
    setServiciosRealizados((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const removeServicioRealizado = (id: string) => {
    const next = serviciosRealizados.filter((s) => s.id !== id);
    setServiciosRealizados(next);
    persistServicios(next);
  };

  const saveServicioRealizado = (id: string) => {
    const s = serviciosRealizados.find((x) => x.id === id);
    if (!s) return;
    const trimmedName = s.nombre.trim();
    const numPrice = Number(s.precio) || 0;
    const saved = (detailJob.serviciosRealizados || []).find((x) => x.id === id);
    if (!trimmedName) {
      if (!saved) return;
      alert('Escriba el nombre del trabajo realizado.');
      return;
    }
    if (saved && saved.nombre === trimmedName && (Number(saved.precio) || 0) === numPrice) return;
    persistServicios(
      serviciosRealizados.map((x) =>
        x.id === id ? { ...x, nombre: trimmedName, precio: numPrice } : x,
      ),
    );
  };

  const handleAddServicioFromCatalog = async (svc: any) => {
    setAddingServicioId(svc.id);
    try {
      const next = [
        ...serviciosRealizados,
        { id: `svc-${Date.now()}`, nombre: svc.nombre, precio: Number(svc.precioReferencial) || 0 },
      ];
      setServiciosRealizados(next);
      await persistServicios(next);
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo agregar el servicio del catálogo.');
    } finally {
      setAddingServicioId('');
    }
  };

  const handleAsignarMecanico = async () => {
    if (!assignUserId) return;
    const u = teamUsers.find((x: any) => x.id === assignUserId);
    if (!u) return;
    const wl: Worklog[] = (detailJob.mecanicosAsignados || []).slice();
    if (wl.some((w) => w.userId === assignUserId)) {
      alert('Ese mecánico ya está asignado.');
      return;
    }
    const entry: Worklog = {
      key: `${Date.now()}`,
      userId: u.id,
      nombre: u.name,
      inicio: null,
      fin: null,
      horasReales: null,
    };
    const next = [...wl, entry];
    setSavingDetail(true);
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { mecanicosAsignados: next });
      applyJobPatch({ mecanicosAsignados: next });
      setAssignUserId('');
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo asignar.');
    } finally {
      setSavingDetail(false);
    }
  };

  const handleRemoveMecanico = async (w: Worklog) => {
    if (w.inicio && !w.fin) {
      alert('Primero termina el trabajo en curso.');
      return;
    }
    const updated = (detailJob.mecanicosAsignados || []).filter((x) => x.key !== w.key);
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { mecanicosAsignados: updated });
      applyJobPatch({ mecanicosAsignados: updated });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo quitar.');
    }
  };

  const handleStartWork = async (w: Worklog) => {
    try {
      const res = await api.post(
        `/workshops/me/jobs/${detailJob.id}/work/start`,
        w.userId && !isMechanic ? { userId: w.userId } : {},
      );
      applyJobPatch({ mecanicosAsignados: res.data || [] });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo iniciar el trabajo.');
    }
  };

  const handleStopWork = async (w: Worklog) => {
    try {
      const res = await api.post(
        `/workshops/me/jobs/${detailJob.id}/work/stop`,
        w.userId && !isMechanic ? { userId: w.userId } : {},
      );
      applyJobPatch({ mecanicosAsignados: res.data || [] });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo terminar el trabajo.');
    }
  };

  const savePrecioServicio = async () => {
    const val = parseFloat(precioServicioInput);
    if (isNaN(val) || val < 0) {
      setPrecioServicioInput(detailJob.precioServicio != null ? String(detailJob.precioServicio) : '');
      return;
    }
    if (detailJob.precioServicio != null && Number(detailJob.precioServicio) === val) return;
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { precioServicio: val });
      applyJobPatch({ precioServicio: val });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se guardó.');
    }
  };

  const setPartFieldEdit = (
    id: string,
    field: 'nombre' | 'cantidad' | 'precioUnitario',
    value: string,
  ) => {
    setPartEdits((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };

  const clearPartFieldEdit = (id: string, field: 'nombre' | 'cantidad' | 'precioUnitario') => {
    setPartEdits((prev) => {
      const entry = { ...prev[id] };
      delete entry[field];
      if (Object.keys(entry).length === 0) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: entry };
    });
  };

  const handlePartFieldBlur = async (
    pn: PartNeed,
    field: 'nombre' | 'cantidad' | 'precioUnitario',
  ) => {
    const raw = partEdits[pn.id]?.[field];
    if (raw === undefined) return;

    const payload: Record<string, any> = {};
    const localPatch: Partial<PartNeed> = {};

    if (field === 'nombre') {
      const trimmed = raw.trim();
      if (!trimmed) {
        clearPartFieldEdit(pn.id, field);
        return;
      }
      if (trimmed === pn.nombre) return;
      payload.nombre = trimmed;
      localPatch.nombre = trimmed;
    } else if (field === 'cantidad') {
      const qty = parseInt(raw, 10);
      if (isNaN(qty) || qty < 1) {
        clearPartFieldEdit(pn.id, field);
        return;
      }
      if (qty === pn.cantidad) return;
      payload.cantidad = qty;
      localPatch.cantidad = qty;
    } else {
      const val = parseFloat(raw);
      if (isNaN(val) || val < 0) {
        clearPartFieldEdit(pn.id, field);
        return;
      }
      if (pn.precioUnitario != null && Number(pn.precioUnitario) === val) return;
      payload.precioUnitario = val;
      localPatch.precioUnitario = val;
    }

    const updatedParts = partNeeds.map((p) => (p.id === pn.id ? { ...p, ...localPatch } : p));
    setPartNeeds(updatedParts);
    try {
      await api.patch(`/workshops/me/jobs/${detailJob.id}/parts-needed/${pn.id}`, payload);
      onJobUpdated(detailJob.id, { partNeeds: updatedParts });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo actualizar la pieza/insumo.');
    }
  };

  const handleAddCustomPartNeed = async (withPrice = true) => {
    if (!customPartName.trim()) return;
    const qty = Math.max(1, parseInt(customPartQty, 10) || 1);
    const price =
      withPrice && customPartPrice.trim() !== '' ? parseFloat(customPartPrice) : undefined;
    if (price !== undefined && (isNaN(price) || price < 0)) {
      alert('Ingresa un precio unitario válido.');
      return;
    }
    try {
      const res = await api.post(`/workshops/me/jobs/${detailJob.id}/parts-needed`, {
        nombre: customPartName.trim(),
        cantidad: qty,
        esInsumo: customPartEsInsumo,
        ...(price !== undefined ? { precioUnitario: price } : {}),
      });
      const updatedParts = [...partNeeds, res.data];
      setPartNeeds(updatedParts);
      setCustomPartName('');
      setCustomPartQty('1');
      setCustomPartPrice('');
      onJobUpdated(detailJob.id, { partNeeds: updatedParts });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo agregar la pieza/insumo.');
    }
  };

  const saveAdminDatosBasicos = async () => {
    if (
      !adminEditForm.marca.trim() ||
      !adminEditForm.modelo.trim() ||
      !adminEditForm.clienteNombre.trim() ||
      !adminEditForm.problema.trim()
    ) {
      alert('Marca, modelo, cliente y problema son obligatorios.');
      return;
    }
    const anio = parseInt(adminEditForm.anio, 10);
    if (isNaN(anio) || anio < 1900) {
      alert('Ingresa un año válido.');
      return;
    }
    setSavingAdminDatos(true);
    try {
      const payload: Record<string, any> = {
        marca: adminEditForm.marca.trim(),
        modelo: adminEditForm.modelo.trim(),
        anio,
        placa: adminEditForm.placa.trim() || undefined,
        clienteNombre: adminEditForm.clienteNombre.trim(),
        clienteTelefono: adminEditForm.clienteTelefono.trim() || undefined,
        problema: adminEditForm.problema.trim(),
      };
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, payload);
      applyJobPatch(res.data);
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
      alert(data?.message || 'No se pudieron guardar los datos.');
    } finally {
      setSavingAdminDatos(false);
    }
  };

  const savePrecioManoObra = async () => {
    const val = parseFloat(precioManoObraInput);
    if (isNaN(val) || val < 0) {
      setPrecioManoObraInput(detailJob.precioManoObra != null ? String(detailJob.precioManoObra) : '');
      return;
    }
    if (detailJob.precioManoObra != null && Number(detailJob.precioManoObra) === val) return;
    try {
      await api.put(`/workshops/me/jobs/${detailJob.id}`, { precioManoObra: val });
      applyJobPatch({ precioManoObra: val });
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
      alert(data?.message || 'No se guardó la mano de obra.');
    }
  };

  const saveRegistroInternoHoras = async () => {
    if (!isWorkshopAdmin) return;
    const payload: any = {
      fechaPagoHoras: fechaPagoInput ? new Date(`${fechaPagoInput}T12:00:00`).toISOString() : null,
    };
    if (horasFinalesInput.trim() === '') {
      payload.horasTrabajadasFinal = null;
    } else {
      const horas = parseFloat(horasFinalesInput);
      if (isNaN(horas) || horas < 0) {
        alert('Ingresa unas horas válidas.');
        return;
      }
      payload.horasTrabajadasFinal = horas;
    }
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}`, payload);
      applyJobPatch(res.data);
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
      alert(data?.message || 'No se pudo guardar el registro interno de horas.');
    }
  };

  const renderServiciosEditor = (editable: boolean) => (
    <div className="mb-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h5 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5 text-brand-400" /> Servicios / Trabajos realizados
        </h5>
        {editable && (
          <button
            type="button"
            onClick={addServicioRealizado}
            className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-bold rounded-lg flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Agregar servicio
          </button>
        )}
      </div>
      {serviciosRealizados.length === 0 ? (
        <p className="text-[11px] text-zinc-500 mb-2">
          Agrega cada servicio con su precio, o define un precio único debajo.
        </p>
      ) : (
        <div className="space-y-2 mb-2">
          {serviciosRealizados.map((s) => (
            <div
              key={s.id}
              className="flex items-center gap-2 p-2.5 bg-zinc-900 border border-zinc-800 rounded-xl"
            >
              <input
                type="text"
                value={s.nombre}
                onChange={(e) => updateServicioRealizado(s.id, { nombre: e.target.value })}
                onBlur={() => saveServicioRealizado(s.id)}
                disabled={!editable}
                placeholder="Nombre del servicio"
                className="flex-1 min-w-0 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:border-brand-500 disabled:opacity-70"
              />
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-xs text-zinc-500 font-mono">$</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={s.precio || ''}
                  onChange={(e) =>
                    updateServicioRealizado(s.id, { precio: parseFloat(e.target.value) || 0 })
                  }
                  onBlur={() => saveServicioRealizado(s.id)}
                  disabled={!editable}
                  placeholder="0.00"
                  className="w-24 px-2 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-right focus:border-brand-500 disabled:opacity-70"
                />
              </div>
              {editable && (
                <button
                  type="button"
                  onClick={() => removeServicioRealizado(s.id)}
                  className="p-1 text-zinc-500 hover:text-red-400 transition-colors shrink-0"
                  title="Quitar"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {serviciosRealizados.length === 0 && (
        <div className="flex gap-2 items-end">
          <div className="space-y-1">
            <label className="text-[10px] text-zinc-500 font-bold uppercase">
              Precio único del servicio ($)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={precioServicioInput}
              onChange={(e) => setPrecioServicioInput(e.target.value)}
              onBlur={savePrecioServicio}
              placeholder="0.00"
              className="w-36 px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono focus:border-brand-500"
              disabled={!editable}
            />
          </div>
        </div>
      )}
    </div>
  );

  const renderPartesTabla = (editable: boolean, allowFullEdit = false, showStockBadges = false) =>
    partNeeds.length > 0 ? (
      <div className="overflow-x-auto mb-3">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
              <th className="py-2 pr-3 font-bold">Pieza / Insumo</th>
              <th className="py-2 pr-3 font-bold">Cant.</th>
              {showStockBadges && <th className="py-2 pr-3 font-bold">Existencia</th>}
              <th className="py-2 pr-3 font-bold text-right">Precio U. ($)</th>
              <th className="py-2 pr-3 font-bold text-right">Total ($)</th>
              {(allowFullEdit || showStockBadges) && <th className="py-2 font-bold text-right">Acción</th>}
            </tr>
          </thead>
          <tbody>
            {partNeeds.map((pn) => {
              const edit = partEdits[pn.id] || {};
              const curQty =
                edit.cantidad !== undefined ? parseInt(edit.cantidad, 10) || pn.cantidad : pn.cantidad;
              const fallbackInvPrice = pn.inventoryItem?.precioUnitario ?? 0;
              const curPrice =
                edit.precioUnitario !== undefined
                  ? parseFloat(edit.precioUnitario) || 0
                  : Number(pn.precioUnitario ?? fallbackInvPrice) || 0;
              const invStock = pn.inventoryItem?.stock ?? null;
              const hasEnoughStock = !!pn.inventoryItemId && invStock !== null && invStock >= pn.cantidad;

              return (
                <tr key={pn.id} className="border-b border-zinc-800/60">
                  <td className="py-2 pr-3 text-zinc-200">
                    {allowFullEdit ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={edit.nombre !== undefined ? edit.nombre : pn.nombre}
                          onChange={(e) => setPartFieldEdit(pn.id, 'nombre', e.target.value)}
                          onBlur={() => handlePartFieldBlur(pn, 'nombre')}
                          className="w-full min-w-[140px] px-2 py-1 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:border-brand-500"
                        />
                        {pn.esInsumo && (
                          <span className="text-[10px] text-purple-400 font-mono shrink-0">
                            (Insumo)
                          </span>
                        )}
                      </div>
                    ) : (
                      <>
                        {pn.nombre}{' '}
                        {pn.esInsumo && (
                          <span className="text-[10px] text-purple-400 font-mono">(Insumo)</span>
                        )}
                      </>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-zinc-300">
                    {allowFullEdit ? (
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={edit.cantidad !== undefined ? edit.cantidad : String(pn.cantidad)}
                        onChange={(e) => setPartFieldEdit(pn.id, 'cantidad', e.target.value)}
                        onBlur={() => handlePartFieldBlur(pn, 'cantidad')}
                        className="w-16 px-2 py-1 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-center focus:border-brand-500"
                      />
                    ) : (
                      pn.cantidad
                    )}
                  </td>
                  {showStockBadges && (
                    <td className="py-2 pr-3">
                      {pn.yaUsado ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                          <Check className="w-2.5 h-2.5" /> Descontado
                        </span>
                      ) : hasEnoughStock ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                          En stock ({invStock})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300">
                          {pn.inventoryItemId ? `Stock insuf. (${invStock})` : 'Sin existencia · Cotizar'}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="py-2 pr-3 text-right">
                    {editable ? (
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={
                          edit.precioUnitario !== undefined
                            ? edit.precioUnitario
                            : pn.precioUnitario != null
                              ? String(pn.precioUnitario)
                              : pn.inventoryItem?.precioUnitario != null
                                ? String(pn.inventoryItem.precioUnitario)
                                : ''
                        }
                        onChange={(e) => setPartFieldEdit(pn.id, 'precioUnitario', e.target.value)}
                        onBlur={() => handlePartFieldBlur(pn, 'precioUnitario')}
                        placeholder="0.00"
                        className="w-24 px-2 py-1 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-right focus:border-brand-500"
                      />
                    ) : (
                      <span className="font-mono text-zinc-300">
                        {curPrice > 0 ? `$${curPrice.toFixed(2)}` : '—'}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-zinc-300">
                    ${(curPrice * curQty).toFixed(2)}
                  </td>
                  {(allowFullEdit || showStockBadges) && (
                    <td className="py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        {showStockBadges && !pn.yaUsado && hasEnoughStock && (
                          <button
                            type="button"
                            onClick={() => handleUsePartNeed(pn)}
                            disabled={usingPartId === pn.id}
                            className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold rounded-lg disabled:opacity-50"
                            title="Reservar y descontar del inventario"
                          >
                            {usingPartId === pn.id ? '...' : 'Usar stock'}
                          </button>
                        )}
                        {allowFullEdit && (
                          <button
                            type="button"
                            onClick={() => handleRemovePartNeed(pn.id)}
                            className="p-1 text-zinc-500 hover:text-red-400 transition-colors"
                            title="Quitar pieza/insumo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="text-[11px] text-zinc-500 mb-3">Sin piezas/insumos registrados.</p>
    );

  const renderTotalesCompleto = () => (
    <div className="space-y-2 pt-3 border-t border-zinc-800">
      <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
        <span className="text-zinc-400">Servicios:</span>
        <span className="font-mono text-zinc-200 font-semibold">
          ${totalsBreakdown.baseServ.toFixed(2)}
        </span>
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
        <span className="text-zinc-400">Mano de obra:</span>
        <span className="font-mono text-zinc-200 font-semibold">
          ${totalsBreakdown.baseMO.toFixed(2)}
        </span>
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
        <span className="text-zinc-400">Repuestos / Insumos:</span>
        <span className="font-mono text-zinc-200 font-semibold">
          ${totalsBreakdown.baseRep.toFixed(2)}
        </span>
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2 text-xs pt-1 border-t border-zinc-800/60">
        <span className="text-zinc-300 font-semibold">Subtotal:</span>
        <span className="font-mono text-zinc-200 font-semibold">
          ${totalsBreakdown.subtotal.toFixed(2)}
        </span>
      </div>
      {totalsBreakdown.descMonto > 0 && (
        <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-amber-400">
          <span>
            Descuento (
            {detailJob.descuentoTipo === 'PORCENTAJE'
              ? `${detailJob.descuentoValor}%`
              : 'Monto fijo'}
            ):
          </span>
          <span className="font-mono font-semibold">-${totalsBreakdown.descMonto.toFixed(2)}</span>
        </div>
      )}
      {detailJob.aplicaIva && (
        <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-blue-400">
          <span>IVA (13%):</span>
          <span className="font-mono font-semibold">+${totalsBreakdown.ivaMonto.toFixed(2)}</span>
        </div>
      )}
      <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-zinc-800">
        <div>
          <p className="text-[10px] text-zinc-500 font-bold uppercase">Total a Pagar (USD)</p>
          <p className="text-xl font-extrabold text-brand-400">
            ${totalsBreakdown.totalUsd.toFixed(2)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-zinc-500 font-bold uppercase">
            Equivalente en Bolivianos (T.C. BCB {totalsBreakdown.rate.toFixed(2)} Bs/USD)
          </p>
          <p className="text-xl font-extrabold text-emerald-400">
            Bs. {totalsBreakdown.totalBob.toFixed(2)}
          </p>
        </div>
      </div>
    </div>
  );

  const renderHorasEditables = () => (
    <div className="mb-4">
      <h5 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5 mb-2">
        <Timer className="w-3.5 h-3.5 text-orange-400" /> Horas de mecánico (referencia interna)
      </h5>
      {(detailJob.mecanicosAsignados || []).length === 0 ? (
        <p className="text-[11px] text-zinc-500">Sin mecánicos asignados.</p>
      ) : (
        <div className="space-y-2">
          {(detailJob.mecanicosAsignados || []).map((w) => {
            const duracion =
              w.inicio && w.fin
                ? Math.round(
                    ((new Date(w.fin).getTime() - new Date(w.inicio).getTime()) / 3600000) * 100,
                  ) / 100
                : null;
            return (
              <div
                key={w.key}
                className="flex items-center gap-3 p-2.5 bg-zinc-900 border border-zinc-800 rounded-xl"
              >
                <div className="w-7 h-7 rounded-full bg-orange-500/10 border border-orange-500/20 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 text-orange-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-zinc-200 font-semibold truncate">{w.nombre}</p>
                  <p className="text-[10px] text-zinc-500">
                    {w.inicio
                      ? `Inicio: ${new Date(w.inicio).toLocaleString('es-BO', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Sin iniciar'}
                    {w.fin
                      ? ` · Fin: ${new Date(w.fin).toLocaleString('es-BO', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </p>
                </div>
                <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                  {duracion != null ? `${duracion} h` : w.inicio && !w.fin ? 'En curso' : '—'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-1.5">
        <label className="text-[10px] text-zinc-500 font-bold uppercase flex items-center gap-1">
          <DollarSign className="w-3 h-3 text-brand-400" /> Mano de obra para el cliente ($)
        </label>
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="number"
            min="0"
            step="0.01"
            value={precioManoObraInput}
            onChange={(e) => setPrecioManoObraInput(e.target.value)}
            onBlur={savePrecioManoObra}
            placeholder="0.00"
            disabled={!canEditAccounting && detailJob.estado === 'TERMINADO'}
            className="w-32 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono focus:border-brand-500 disabled:opacity-60"
          />
          <span className="text-[10px] text-zinc-500">
            Monto editable en USD (se convierte automáticamente a Bs. según BCB).
          </span>
        </div>
      </div>

      {isWorkshopAdmin && (
        <div className="mt-3 p-3 bg-zinc-950 border border-amber-500/30 rounded-xl space-y-2">
          <p className="text-[10px] text-amber-400 font-bold uppercase flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" /> Registro interno de pago · solo admin · no va al PDF
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-[10px] text-zinc-500 font-bold uppercase">
                Horas trabajadas
              </label>
              <input
                type="number"
                min="0"
                step="0.25"
                value={horasFinalesInput}
                onChange={(e) => setHorasFinalesInput(e.target.value)}
                placeholder="0.00"
                className="w-28 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono focus:border-amber-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-zinc-500 font-bold uppercase">Fecha de pago</label>
              <input
                type="date"
                value={fechaPagoInput}
                onChange={(e) => setFechaPagoInput(e.target.value)}
                className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono focus:border-amber-500"
              />
            </div>
            <button
              type="button"
              onClick={saveRegistroInternoHoras}
              className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" /> Guardar
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const handleToggleReviewCheck = async (itemKey: string) => {
    const nextMap = { ...reviewChecklist, [itemKey]: !reviewChecklist[itemKey] };
    setReviewChecklist(nextMap);
    setSavingChecklist(true);
    try {
      const res = await api.put(`/workshops/me/jobs/${detailJob.id}/checkpoints`, {
        checkpoints: ['Servicio', 'Mano de obra', 'Repuestos e insumos'].map((k) => ({
          servicio: k,
          checked: !!nextMap[k],
        })),
      });
      applyJobPatch({ checkpoints: res.data || [] });
    } catch (err: any) {
      alert(err.response?.data?.message || 'No se pudo guardar el check list de revisión.');
    } finally {
      setSavingChecklist(false);
    }
  };

  const asignados = detailJob.mecanicosAsignados || [];
  const canMechanicAdvanceHere =
    isMechanic && (detailJob.estado === 'CHECK_INICIAL' || detailJob.estado === 'TRABAJANDO');

  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-4xl bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl relative p-6 max-h-[92vh] overflow-y-auto">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 hover:bg-zinc-800 rounded-xl text-zinc-400 transition-colors z-10"
          >
            <X className="w-5 h-5" />
          </button>

          {loadingDetail ? (
            <div className="flex items-center justify-center py-12">
              <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <>
              {/* Cabecera */}
              <div className="mb-4">
                <div className="flex items-center gap-2.5 mb-3 flex-wrap">
                  {(() => {
                    const meta = STATUS_META[detailJob.estado] || STATUS_META.INGRESANDO;
                    const Icon = meta.icon;
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold uppercase tracking-wider ${meta.bg} ${meta.color}`}
                      >
                        <Icon className="w-4 h-4" />
                        {meta.label}
                      </span>
                    );
                  })()}
                  {(detailJob.cotizacionConfirmada || detailJob.autorizacionEstado === 'APROBADO') && (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-xs font-bold uppercase tracking-wider bg-emerald-500/10 border-emerald-500/30 text-emerald-400">
                      <ShieldCheck className="w-4 h-4" /> Cotización Confirmada
                    </span>
                  )}
                  {!isMechanic && (
                    <button
                      onClick={() => onOpenReport(detailJob.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-lg transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF Bento
                    </button>
                  )}
                </div>
                <h3 className="text-2xl font-bold text-zinc-100">
                  {detailJob.marca} {detailJob.modelo} {detailJob.anio}
                </h3>
                <div className="flex flex-wrap gap-3 mt-2 text-sm text-zinc-400">
                  {detailJob.placa && (
                    <span className="font-mono bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800 text-amber-300 font-bold">
                      Placa: {detailJob.placa}
                    </span>
                  )}
                  {detailJob.kilometraje && (
                    <span className="flex items-center gap-1 font-mono">
                      <Fuel className="w-3.5 h-3.5 text-zinc-500" />
                      {detailJob.kilometraje.toLocaleString()} km
                    </span>
                  )}
                  {detailJob.nivelCombustible && (
                    <span className="flex items-center gap-1 text-amber-400 font-mono">
                      ⛽ Nivel: {detailJob.nivelCombustible}
                    </span>
                  )}
                </div>
              </div>

              {/* Stepper de 6 Etapas */}
              <div className="flex items-center gap-1 mb-6 overflow-x-auto pb-1">
                {STATUS_FLOW.map((s, i) => {
                  const meta = STATUS_META[s];
                  const Icon = meta.icon;
                  const idxCur = STATUS_FLOW.indexOf(detailJob.estado);
                  const done = STATUS_FLOW.indexOf(s) < idxCur;
                  const cur = s === detailJob.estado;
                  return (
                    <React.Fragment key={s}>
                      {i > 0 && (
                        <div
                          className={`h-px w-4 shrink-0 ${done || cur ? 'bg-brand-500' : 'bg-zinc-800'}`}
                        />
                      )}
                      <div
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                          cur
                            ? `${meta.bg} ${meta.color}`
                            : done
                              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-600'
                        }`}
                      >
                        {done ? <Check className="w-3 h-3" /> : <Icon className="w-3 h-3" />}
                        <span className="hidden sm:inline">{meta.label}</span>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Info Cliente y Problema Reportado */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl">
                  <div className="flex items-center gap-2 mb-1.5">
                    <User className="w-4 h-4 text-zinc-500" />
                    <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">
                      Cliente
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-zinc-200">{detailJob.clienteNombre}</p>
                  {!isMechanic && detailJob.clienteTelefono && (
                    <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-brand-400" /> {detailJob.clienteTelefono}
                    </p>
                  )}
                </div>
                <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl">
                  <div className="flex items-center gap-2 mb-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">
                      Lo que reportó el cliente (Inicial)
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300">{detailJob.problema}</p>
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 1: INICIAL (INGRESANDO)                       */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'INGRESANDO' && (
                <div className="p-4 bg-zinc-950 border border-blue-500/20 rounded-2xl mb-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-500/10 border border-blue-500/30 text-[11px] font-extrabold text-blue-400">
                      1
                    </span>
                    <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                      <Camera className="w-4 h-4 text-blue-400" /> Inicial — Recepción y Derivación a Mecánico
                    </h4>
                  </div>

                  {/* Kilometraje */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-zinc-300 block">
                        Kilometraje al ingresar <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={kmInput}
                        onChange={(e) => setKmInput(e.target.value)}
                        placeholder="125000"
                        className="w-44 px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 text-xs font-mono focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveKm}
                      disabled={savingKm || !kmInput.trim()}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                    >
                      {savingKm ? 'Guardando...' : 'Guardar Km'}
                    </button>
                    {kmError && <span className="text-xs text-red-400">{kmError}</span>}
                  </div>

                  {/* Combustible */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                        <Fuel className="w-4 h-4 text-amber-400" /> Nivel de Combustible al dejarlo{' '}
                        <span className="text-red-400">*</span>
                      </label>
                      {detailJob.combustibleRegistradoPor && (
                        <span className="text-[10px] text-zinc-500">
                          Por {detailJob.combustibleRegistradoPor}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {FUEL_LEVELS.map((fl) => {
                        const isSelected = detailJob.nivelCombustible === fl.key;
                        return (
                          <button
                            key={fl.key}
                            type="button"
                            onClick={() => handleSelectFuelLevel(fl.key)}
                            className={`py-2.5 px-1 text-center rounded-xl border text-xs font-bold transition-all ${
                              isSelected
                                ? `${fl.color} ring-2 ring-amber-400/50 shadow-lg`
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                            }`}
                          >
                            {fl.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Foto del Panel / Tablero */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-blue-400" /> Foto del Panel / Tablero
                      </label>
                      {detailJob.fotoTablero && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSingleImage('fotoTablero')}
                          className="text-[10px] text-red-400 hover:text-red-300"
                        >
                          Eliminar foto
                        </button>
                      )}
                    </div>
                    {detailJob.fotoTablero ? (
                      <div className="flex items-center gap-4">
                        <img
                          src={detailJob.fotoTablero}
                          alt="Panel del vehículo"
                          className="w-36 h-24 object-cover rounded-xl border border-zinc-700"
                        />
                        <p className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Foto del panel guardada
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-2">
                          <Camera className="w-4 h-4" />
                          <span>Tomar foto del panel</span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => handleSingleImageUpload(e, 'fotoTablero')}
                            disabled={uploading}
                          />
                        </label>
                        <label className="px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold rounded-xl cursor-pointer flex items-center gap-2 border border-zinc-700">
                          <ImageIcon className="w-4 h-4 text-blue-400" />
                          <span>Subir de galería</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleSingleImageUpload(e, 'fotoTablero')}
                            disabled={uploading}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Derivación al Mecánico (Jefe Mecánico / Admin) */}
                  <div className="p-3 bg-zinc-900 border border-blue-500/20 rounded-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                        <Wrench className="w-4 h-4 text-brand-400" /> Derivar a Mecánico (Jefe Mecánico){' '}
                        <span className="text-red-400">*</span>
                      </label>
                      {asignados.length === 0 && (
                        <span className="text-[11px] text-amber-400 font-semibold">
                          Escoge un mecánico para pasarlo a Check
                        </span>
                      )}
                    </div>
                    {asignados.length > 0 && (
                      <div className="space-y-2">
                        {asignados.map((w) => (
                          <div
                            key={w.key}
                            className="flex items-center justify-between p-2.5 bg-zinc-950 border border-zinc-800 rounded-xl"
                          >
                            <div className="flex items-center gap-2">
                              <User className="w-4 h-4 text-brand-400" />
                              <span className="text-xs font-bold text-zinc-100">{w.nombre}</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-500/10 text-brand-400 border border-brand-500/20">
                                Asignado
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveMecanico(w)}
                              className="p-1 text-zinc-500 hover:text-red-400"
                              title="Quitar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2 items-end">
                      <select
                        value={assignUserId}
                        onChange={(e) => setAssignUserId(e.target.value)}
                        className="flex-1 px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 text-xs focus:outline-none focus:border-blue-500"
                      >
                        <option value="">Seleccionar mecánico...</option>
                        {teamUsers.map((u: any) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAsignarMecanico}
                        disabled={!assignUserId || savingDetail}
                        className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shrink-0 disabled:opacity-40 flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Asignar
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 2: CHECK INICIAL (MECÁNICO)                   */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'CHECK_INICIAL' && (
                <div className="p-4 bg-zinc-950 border border-amber-500/20 rounded-2xl mb-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/10 border border-amber-500/30 text-[11px] font-extrabold text-amber-400">
                      2
                    </span>
                    <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-amber-400" /> Check Inicial — Diagnóstico y Pedido de Repuestos
                    </h4>
                  </div>

                  {detailJob.fotoTablero && (
                    <div className="flex items-center gap-3 p-3 bg-zinc-900 border border-zinc-800 rounded-xl">
                      <img
                        src={detailJob.fotoTablero}
                        alt="Panel"
                        className="w-20 h-14 object-cover rounded-lg border border-zinc-700"
                      />
                      <div className="text-xs text-zinc-400">
                        <p className="font-semibold text-zinc-200">Panel registrado al ingresar</p>
                        <p>Km: {detailJob.kilometraje?.toLocaleString() || '—'} · Combustible: {detailJob.nivelCombustible || '—'}</p>
                      </div>
                    </div>
                  )}

                  {/* Descripción del problema por el mecánico (con micrófono grande) */}
                  <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-2xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-sm font-bold text-zinc-200 flex items-center gap-1.5">
                        <Wrench className="w-4 h-4 text-amber-400" /> Descripción del problema (Check Inicial)
                      </label>
                      <VoiceDictationButton
                        size="lg"
                        label="Dictar por voz"
                        onTranscript={(text) => {
                          const next = (diagnosticoInput ? diagnosticoInput + ' ' : '') + text;
                          setDiagnosticoInput(next);
                          saveDiagnostico(next);
                        }}
                        title="Dictar check inicial por voz"
                      />
                    </div>
                    <textarea
                      value={diagnosticoInput}
                      onChange={(e) => setDiagnosticoInput(e.target.value)}
                      onBlur={() => saveDiagnostico()}
                      rows={3}
                      placeholder="Describe qué falla encontraste al revisar según lo que dijo el cliente..."
                      className="w-full px-3 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 text-sm focus:outline-none focus:border-amber-500 resize-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => saveDiagnostico()}
                        disabled={savingDiagnostico}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" /> {savingDiagnostico ? 'Guardando...' : 'Guardar descripción'}
                      </button>
                    </div>
                  </div>

                  {/* Pedido de piezas e insumos (Inventario + Repuesto que no existe) */}
                  <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-2xl space-y-4">
                    <div>
                      <h5 className="text-sm font-bold text-zinc-200 flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-amber-400" /> Pedido de Piezas e Insumos
                      </h5>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Agrega insumos/repuestos del inventario o pide cualquier repuesto nuevo para que el Jefe Mecánico lo cotice.
                      </p>
                    </div>

                    {/* Opción A: Del inventario (sin mostrar precios al mecánico) */}
                    <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
                      <p className="text-[10px] text-zinc-400 font-bold uppercase">
                        1. Seleccionar del inventario del taller
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={partSearch}
                          onChange={(e) => setPartSearch(e.target.value)}
                          className="flex-1 min-w-[200px] px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-100 text-xs"
                        >
                          <option value="">-- Seleccionar insumo o repuesto --</option>
                          {inventoryItems.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.nombre} ({inv.categoria} · Stock: {inv.stock} {inv.unidad || ''})
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="1"
                          value={newPartQty}
                          onChange={(e) => setNewPartQty(e.target.value)}
                          className="w-20 px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-100 text-xs font-mono text-center"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const item = inventoryItems.find((i: any) => i.id === partSearch);
                            if (item) {
                              handleAddPartNeed(item);
                              setPartSearch('');
                            }
                          }}
                          disabled={!partSearch}
                          className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <Plus className="w-4 h-4" /> Pedir del Inventario
                        </button>
                      </div>
                    </div>

                    {/* Opción B: Repuesto que no existe en inventario */}
                    <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
                      <p className="text-[10px] text-zinc-400 font-bold uppercase">
                        2. Si no existe en inventario, pide cualquier repuesto aquí
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={customPartName}
                          onChange={(e) => setCustomPartName(e.target.value)}
                          placeholder="Ej: Bomba de agua, Pastillas delanteras..."
                          className="flex-1 min-w-[200px] px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-100 text-xs"
                        />
                        <input
                          type="number"
                          min="1"
                          value={customPartQty}
                          onChange={(e) => setCustomPartQty(e.target.value)}
                          className="w-20 px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-100 text-xs font-mono text-center"
                        />
                        <label className="flex items-center gap-1.5 text-xs text-zinc-300 px-2">
                          <input
                            type="checkbox"
                            checked={customPartEsInsumo}
                            onChange={(e) => setCustomPartEsInsumo(e.target.checked)}
                            className="rounded border-zinc-700 bg-zinc-900"
                          />
                          Es insumo
                        </label>
                        <button
                          type="button"
                          onClick={() => handleAddCustomPartNeed(false)}
                          disabled={!customPartName.trim()}
                          className="px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <Plus className="w-4 h-4" /> Pedir Repuesto
                        </button>
                      </div>
                    </div>

                    {/* Lista de piezas pedidas (sin precios para el mecánico) */}
                    {partNeeds.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-bold uppercase text-zinc-500">
                          Piezas e insumos pedidos ({partNeeds.length})
                        </p>
                        {partNeeds.map((pn) => (
                          <div
                            key={pn.id}
                            className="flex items-center justify-between gap-2 p-2.5 bg-zinc-950 border border-zinc-800 rounded-xl"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-zinc-100">
                                {pn.cantidad}x {pn.nombre}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                                {pn.esInsumo ? 'Insumo' : 'Repuesto'}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                  pn.inventoryItemId
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                    : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                                }`}
                              >
                                {pn.inventoryItemId ? 'De inventario' : 'Por cotizar (externo)'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemovePartNeed(pn.id)}
                              className="p-1 text-zinc-500 hover:text-red-400"
                              title="Quitar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 3: COTIZACIÓN (JEFE MECÁNICO)                 */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'COTIZACION' && (
                <div className="p-4 bg-zinc-950 border border-cyan-500/20 rounded-2xl mb-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-[11px] font-extrabold text-cyan-400">
                      3
                    </span>
                    <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-cyan-400" /> Cotización — Verificación de Existencias y Confirmación
                    </h4>
                  </div>

                  {/* Diagnóstico del mecánico en Check */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl">
                    <p className="text-[10px] font-bold uppercase text-zinc-500 mb-1">
                      Descripción del Check Inicial (Mecánico)
                    </p>
                    <p className="text-xs text-zinc-200">
                      {detailJob.diagnosticoMecanico || 'Sin descripción registrada en Check Inicial.'}
                    </p>
                  </div>

                  {/* Verificación de existencias y cotización de repuestos/insumos */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h5 className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-cyan-400" /> Verificación de Repuestos e Insumos
                      </h5>
                      <span className="text-[10px] text-zinc-400">
                        Lo que hay en stock puedes descontarlo; lo que falta, cotízalo poniendo su precio.
                      </span>
                    </div>

                    {renderPartesTabla(true, true, true)}

                    {/* Agregar ítem de inventario o repuesto cotizado extra */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-zinc-800">
                      <div className="flex items-center gap-2">
                        <select
                          value={partSearch}
                          onChange={(e) => setPartSearch(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                        >
                          <option value="">+ Agregar de inventario...</option>
                          {inventoryItems.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.nombre} (Stock: {inv.stock}) - ${Number(inv.precioUnitario || 0).toFixed(2)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const item = inventoryItems.find((i: any) => i.id === partSearch);
                            if (item) {
                              handleAddPartNeed(item);
                              setPartSearch('');
                            }
                          }}
                          disabled={!partSearch}
                          className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold rounded-lg disabled:opacity-40"
                        >
                          Agregar
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={customPartName}
                          onChange={(e) => setCustomPartName(e.target.value)}
                          placeholder="Cotizar repuesto externo..."
                          className="flex-1 px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={customPartPrice}
                          onChange={(e) => setCustomPartPrice(e.target.value)}
                          placeholder="$ U."
                          className="w-20 px-2 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-right"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddCustomPartNeed(true)}
                          disabled={!customPartName.trim()}
                          className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold rounded-lg disabled:opacity-40"
                        >
                          + Cotizar
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Servicios y Mano de obra estimada */}
                  <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-3">
                    {catalogServices.length > 0 && (
                      <div>
                        <p className="text-[10px] font-bold uppercase text-zinc-500 mb-2 flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-cyan-400" /> Agregar rápido del catálogo de servicios
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {catalogServices.slice(0, 8).map((svc) => (
                            <button
                              key={svc.id}
                              type="button"
                              onClick={() => handleAddServicioFromCatalog(svc)}
                              disabled={!!addingServicioId}
                              className="px-2.5 py-1 bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-[11px] text-zinc-300 flex items-center gap-1"
                            >
                              <Plus className="w-3 h-3 text-cyan-400" /> {svc.nombre}{' '}
                              <span className="font-mono text-emerald-400">
                                ${Number(svc.precioReferencial || 0).toFixed(2)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {renderServiciosEditor(true)}
                    <div className="flex items-center gap-3 flex-wrap pt-2 border-t border-zinc-800">
                      <label className="text-xs font-bold text-zinc-300">Mano de obra ($ USD):</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={precioManoObraInput}
                        onChange={(e) => setPrecioManoObraInput(e.target.value)}
                        onBlur={savePrecioManoObra}
                        placeholder="0.00"
                        className="w-32 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono"
                      />
                    </div>
                    {renderTotalesCompleto()}
                  </div>

                  {/* Enviar cotización por WhatsApp + Viñeta de confirmación del Jefe Mecánico */}
                  <div className="p-4 bg-zinc-900 border border-cyan-500/30 rounded-xl space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-zinc-100">
                          1. Enviar Cotización al Cliente por WhatsApp
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          Se enviará el detalle de diagnóstico, servicios, repuestos cotizados y total en USD / Bs. (BCB).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSendWhatsAppApproval}
                        disabled={sendingWhatsApp || !detailJob.clienteTelefono}
                        title={
                          !detailJob.clienteTelefono
                            ? 'El cliente no tiene teléfono registrado'
                            : 'Enviar cotización por WhatsApp'
                        }
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-2 shrink-0 disabled:opacity-50"
                      >
                        {sendingWhatsApp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>
                          {detailJob.autorizacionEstado === 'PENDIENTE_APROBACION'
                            ? 'Reenviar Cotización WhatsApp'
                            : 'Enviar Cotización por WhatsApp'}
                        </span>
                      </button>
                    </div>

                    <div className="pt-3 border-t border-zinc-800">
                      <label
                        onClick={() => !confirmingQuote && handleToggleCotizacionConfirmada()}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                          detailJob.cotizacionConfirmada || detailJob.autorizacionEstado === 'APROBADO'
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-950 border-zinc-700 hover:border-cyan-500/50 text-zinc-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={!!(detailJob.cotizacionConfirmada || detailJob.autorizacionEstado === 'APROBADO')}
                          onChange={() => {}}
                          disabled={confirmingQuote}
                          className="w-5 h-5 rounded border-zinc-600 text-emerald-500 focus:ring-emerald-500"
                        />
                        <div className="flex-1">
                          <p className="text-sm font-bold">
                            Cotización confirmada por el cliente
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            {detailJob.cotizacionConfirmadaPor
                              ? `Confirmada por: ${detailJob.cotizacionConfirmadaPor}`
                              : 'Marca esta viñeta cuando el cliente confirme para habilitar el paso a Trabajando.'}
                          </p>
                        </div>
                        {confirmingQuote && <Loader2 className="w-4 h-4 animate-spin" />}
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 4: TRABAJANDO (MECÁNICO — MANOS SUCIAS UX)    */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'TRABAJANDO' && (
                <div className="p-4 bg-zinc-950 border border-purple-500/20 rounded-2xl mb-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-purple-500/10 border border-purple-500/30 text-[11px] font-extrabold text-purple-400">
                      4
                    </span>
                    <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-purple-400" /> Trabajando — Trazabilidad y Evidencia Fotográfica
                    </h4>
                  </div>

                  {/* Control rápido Empezar / Terminar por mecánico */}
                  {asignados.length > 0 && (
                    <div className="space-y-2">
                      {asignados.map((w) => {
                        const active = !!w.inicio && !w.fin;
                        const isMine = w.userId === user?.id;
                        const canOperate = isMechanic ? isMine : true;
                        return (
                          <div
                            key={w.key}
                            className="flex flex-wrap items-center justify-between gap-3 p-3 bg-zinc-900 border border-zinc-800 rounded-2xl"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                                <User className="w-4 h-4 text-purple-400" />
                              </div>
                              <div>
                                <p className="text-sm font-bold text-zinc-100">{w.nombre}</p>
                                <p className="text-[11px] text-zinc-500">
                                  {active
                                    ? 'En curso ahora'
                                    : w.fin
                                      ? `Finalizado (${w.horasReales ?? 0} h)`
                                      : 'Listo para iniciar'}
                                </p>
                              </div>
                            </div>
                            {canOperate && !w.inicio && (
                              <button
                                type="button"
                                onClick={() => handleStartWork(w)}
                                className="px-5 py-3 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold rounded-2xl flex items-center gap-2"
                              >
                                <Play className="w-4 h-4" /> Empezar Trabajo
                              </button>
                            )}
                            {canOperate && active && (
                              <button
                                type="button"
                                onClick={() => handleStopWork(w)}
                                className="px-5 py-3 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-2xl flex items-center gap-2"
                              >
                                <Square className="w-4 h-4" /> Pausar / Terminar Reloj
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Descripción del trabajo con micrófono grande */}
                  <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-2xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-sm font-bold text-zinc-100 block">
                          Descripción del trabajo realizado (Trazabilidad)
                        </label>
                        <p className="text-[11px] text-zinc-500">
                          Toca el micrófono para dictar sin ensuciar la pantalla; se transcribe y guarda automáticamente.
                        </p>
                      </div>
                      <VoiceDictationButton
                        size="lg"
                        label="Dictar trabajo por voz"
                        onTranscript={(text) => {
                          const next =
                            (descripcionTrabajoInput ? descripcionTrabajoInput + ' ' : '') + text;
                          setDescripcionTrabajoInput(next);
                          saveDescripcionTrabajo(next);
                        }}
                        title="Dictar trabajo realizado"
                      />
                    </div>
                    <textarea
                      value={descripcionTrabajoInput}
                      onChange={(e) => setDescripcionTrabajoInput(e.target.value)}
                      onBlur={() => saveDescripcionTrabajo()}
                      rows={3}
                      placeholder="Detalla qué cambios, ajustes o reparaciones se realizaron..."
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-100 text-sm focus:outline-none focus:border-purple-500 resize-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => saveDescripcionTrabajo()}
                        disabled={savingTrabajoDesc}
                        className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                      >
                        <Save className="w-4 h-4" /> {savingTrabajoDesc ? 'Guardando...' : 'Guardar descripción'}
                      </button>
                    </div>
                  </div>

                  {/* 3 Fotos del Problema + 3 Fotos del Problema Solucionado (Botones grandes) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* 3 fotos del problema */}
                    <div className="p-4 bg-zinc-900 border border-amber-500/20 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                          1. Fotos del Problema ({(detailJob.diagnosticoImagenes || []).length}/3)
                        </h5>
                        {uploading && <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
                      </div>
                      {(detailJob.diagnosticoImagenes || []).length < 3 && (
                        <div className="flex flex-col gap-2">
                          <label className="w-full py-3.5 px-4 bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold rounded-2xl cursor-pointer flex items-center justify-center gap-2 shadow-lg">
                            <Camera className="w-5 h-5" />
                            <span>Sacar Foto del Problema</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => handleImageUpload(e, 'diagnosticoImagenes', 3)}
                              disabled={uploading}
                            />
                          </label>
                          <label className="w-full py-2.5 px-4 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-2 border border-zinc-700">
                            <ImageIcon className="w-4 h-4" />
                            <span>Subir de galería</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="hidden"
                              onChange={(e) => handleImageUpload(e, 'diagnosticoImagenes', 3)}
                              disabled={uploading}
                            />
                          </label>
                        </div>
                      )}
                      {(detailJob.diagnosticoImagenes || []).length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {(detailJob.diagnosticoImagenes || []).map((url, i) => (
                            <div key={i} className="relative group">
                              <img
                                src={url}
                                alt={`Problema ${i + 1}`}
                                className="w-full h-24 object-cover rounded-xl border border-zinc-800"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveImage(url, 'diagnosticoImagenes')}
                                className="absolute top-1 right-1 w-6 h-6 bg-red-600 rounded-full text-white text-xs font-bold flex items-center justify-center shadow"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3 fotos del problema solucionado */}
                    <div className="p-4 bg-zinc-900 border border-emerald-500/20 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                          2. Fotos Solucionado ({(detailJob.imagenesTerminado || []).length}/3)
                        </h5>
                        {uploading && <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
                      </div>
                      {(detailJob.imagenesTerminado || []).length < 3 && (
                        <div className="flex flex-col gap-2">
                          <label className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-2xl cursor-pointer flex items-center justify-center gap-2 shadow-lg">
                            <Camera className="w-5 h-5" />
                            <span>Sacar Foto Solucionado</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => handleImageUpload(e, 'imagenesTerminado', 3)}
                              disabled={uploading}
                            />
                          </label>
                          <label className="w-full py-2.5 px-4 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-2 border border-zinc-700">
                            <ImageIcon className="w-4 h-4" />
                            <span>Subir de galería</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="hidden"
                              onChange={(e) => handleImageUpload(e, 'imagenesTerminado', 3)}
                              disabled={uploading}
                            />
                          </label>
                        </div>
                      )}
                      {(detailJob.imagenesTerminado || []).length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {(detailJob.imagenesTerminado || []).map((url, i) => (
                            <div key={i} className="relative group">
                              <img
                                src={url}
                                alt={`Solucionado ${i + 1}`}
                                className="w-full h-24 object-cover rounded-xl border border-zinc-800"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveImage(url, 'imagenesTerminado')}
                                className="absolute top-1 right-1 w-6 h-6 bg-red-600 rounded-full text-white text-xs font-bold flex items-center justify-center shadow"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 5: REVISIÓN SUPERVISOR / CONTABILIDAD         */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'TERMINADO' && (
                <div className="p-4 bg-zinc-950 border border-orange-500/20 rounded-2xl mb-6 space-y-5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-500/10 border border-orange-500/30 text-[11px] font-extrabold text-orange-400">
                        5
                      </span>
                      <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-orange-400" /> Revisión Supervisor y Contabilidad
                      </h4>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {canEditAccounting && (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowAdminPrevEdit((v) => !v)}
                            className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold rounded-xl flex items-center gap-1.5"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-amber-400" />
                            {showAdminPrevEdit ? 'Ocultar datos del auto' : 'Editar datos previos'}
                          </button>
                          <button
                            type="button"
                            onClick={openCostModal}
                            className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold rounded-xl flex items-center gap-1.5"
                          >
                            <DollarSign className="w-3.5 h-3.5 text-brand-400" /> Descuento e IVA
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Resumen técnico del mecánico (solo lectura rápida + fotos) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-zinc-900 border border-zinc-800 rounded-xl">
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase text-zinc-500">
                        Trabajo realizado y diagnóstico
                      </p>
                      <p className="text-xs text-zinc-300">
                        <strong>Check:</strong> {detailJob.diagnosticoMecanico || '—'}
                      </p>
                      <p className="text-xs text-zinc-300">
                        <strong>Trazabilidad:</strong> {detailJob.descripcionTrabajo || '—'}
                      </p>
                    </div>
                    <div className="flex gap-2 flex-wrap items-center">
                      {(detailJob.diagnosticoImagenes || []).map((url, i) => (
                        <img
                          key={`p-${i}`}
                          src={url}
                          alt="Problema"
                          className="w-14 h-14 object-cover rounded-lg border border-amber-500/40"
                          title="Foto del problema"
                        />
                      ))}
                      {(detailJob.imagenesTerminado || []).map((url, i) => (
                        <img
                          key={`s-${i}`}
                          src={url}
                          alt="Solucionado"
                          className="w-14 h-14 object-cover rounded-lg border border-emerald-500/40"
                          title="Foto solucionado"
                        />
                      ))}
                    </div>
                  </div>

                  {/* Panel expandible para editar datos previos */}
                  {canEditAccounting && showAdminPrevEdit && (
                    <div className="p-4 bg-zinc-900 border border-amber-500/30 rounded-xl space-y-4">
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold text-zinc-400">Vehículo y Cliente</p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={adminEditForm.marca}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, marca: e.target.value }))
                            }
                            placeholder="Marca"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                          />
                          <input
                            type="text"
                            value={adminEditForm.modelo}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, modelo: e.target.value }))
                            }
                            placeholder="Modelo"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                          />
                          <input
                            type="number"
                            min="1900"
                            value={adminEditForm.anio}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, anio: e.target.value }))
                            }
                            placeholder="Año"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono"
                          />
                          <input
                            type="text"
                            value={adminEditForm.placa}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, placa: e.target.value }))
                            }
                            placeholder="Placa"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono uppercase"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={adminEditForm.clienteNombre}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, clienteNombre: e.target.value }))
                            }
                            placeholder="Cliente"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                          />
                          <input
                            type="tel"
                            value={adminEditForm.clienteTelefono}
                            onChange={(e) =>
                              setAdminEditForm((f) => ({ ...f, clienteTelefono: e.target.value }))
                            }
                            placeholder="Teléfono"
                            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={adminEditForm.problema}
                          onChange={(e) =>
                            setAdminEditForm((f) => ({ ...f, problema: e.target.value }))
                          }
                          placeholder="Problema reportado"
                          className="w-full px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs resize-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={saveAdminDatosBasicos}
                            disabled={savingAdminDatos}
                            className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-lg flex items-center gap-1 disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />{' '}
                            {savingAdminDatos ? 'Guardando...' : 'Guardar vehículo/cliente'}
                          </button>
                        </div>
                      </div>
                      <div className="pt-3 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex items-end gap-2">
                          <div className="space-y-1">
                            <label className="text-[10px] text-zinc-500 font-bold uppercase">
                              Kilometraje
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={kmInput}
                              onChange={(e) => setKmInput(e.target.value)}
                              className="w-32 px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleSaveKm}
                            disabled={savingKm}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg"
                          >
                            Guardar Km
                          </button>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-zinc-500 font-bold uppercase">
                            Combustible
                          </label>
                          <div className="grid grid-cols-5 gap-1">
                            {FUEL_LEVELS.map((fl) => (
                              <button
                                key={fl.key}
                                type="button"
                                onClick={() => handleSelectFuelLevel(fl.key)}
                                className={`py-1.5 px-1 rounded-lg border text-[10px] font-bold ${
                                  detailJob.nivelCombustible === fl.key
                                    ? `${fl.color} ring-1 ring-amber-400`
                                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                                }`}
                              >
                                {fl.key}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tipo de trabajo tags */}
                  <div className="space-y-2">
                    <label className="text-[10px] text-zinc-500 font-bold uppercase block">
                      Etiquetas de Tipo de Trabajo
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {allWorkTags.map((t) => {
                        const on = tipoTrabajoSel.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => toggleTipoTrabajo(t)}
                            disabled={!canEditAccounting}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                              on
                                ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                            }`}
                          >
                            {workTags.some((w) => w.toLowerCase() === t.toLowerCase()) && (
                              <Tag className="w-2.5 h-2.5" />
                            )}
                            {t}
                          </button>
                        );
                      })}
                      {canEditAccounting && (
                        <div className="inline-flex items-center gap-1">
                          <input
                            value={tipoTrabajoOtro}
                            onChange={(e) => setTipoTrabajoOtro(e.target.value)}
                            placeholder="+ Otro tag"
                            className="w-28 px-2 py-1 bg-zinc-900 border border-zinc-800 rounded-lg text-[11px] text-zinc-100"
                          />
                          {tipoTrabajoOtro.trim() && (
                            <button
                              type="button"
                              onClick={saveWorkTag}
                              className="px-2 py-1 bg-amber-600 text-white text-[10px] font-bold rounded-lg"
                            >
                              Guardar
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Contabilidad 100% editable */}
                  {renderServiciosEditor(canEditAccounting)}
                  {renderHorasEditables()}

                  <div>
                    <h5 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5 mb-2">
                      <Package className="w-3.5 h-3.5 text-amber-400" /> Repuestos e Insumos (todos los precios editables)
                    </h5>
                    {renderPartesTabla(canEditAccounting, canEditAccounting)}
                    {canEditAccounting && (
                      <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl space-y-2">
                        <p className="text-[10px] text-zinc-500 font-bold uppercase">
                          Agregar pieza o insumo adicional
                        </p>
                        <div className="flex flex-wrap items-end gap-2">
                          <input
                            type="text"
                            value={customPartName}
                            onChange={(e) => setCustomPartName(e.target.value)}
                            placeholder="Nombre de pieza o insumo"
                            className="flex-1 min-w-[160px] px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs"
                          />
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={customPartQty}
                            onChange={(e) => setCustomPartQty(e.target.value)}
                            placeholder="Cant."
                            className="w-16 px-2 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-center"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={customPartPrice}
                            onChange={(e) => setCustomPartPrice(e.target.value)}
                            placeholder="Precio U. ($)"
                            className="w-28 px-2 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono text-right"
                          />
                          <label className="flex items-center gap-1.5 text-xs text-zinc-400 px-2 py-1.5">
                            <input
                              type="checkbox"
                              checked={customPartEsInsumo}
                              onChange={(e) => setCustomPartEsInsumo(e.target.checked)}
                              className="rounded border-zinc-700 bg-zinc-950"
                            />
                            Insumo
                          </label>
                          <button
                            type="button"
                            onClick={() => handleAddCustomPartNeed(true)}
                            disabled={!customPartName.trim()}
                            className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-lg flex items-center gap-1 disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" /> Agregar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {renderTotalesCompleto()}

                  {/* Check List de Revisión del Supervisor */}
                  <div className="p-4 bg-zinc-900 border border-orange-500/30 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-orange-300 flex items-center gap-1.5">
                        <ClipboardList className="w-4 h-4 text-orange-400" /> Check List de Revisión Contable (Supervisor)
                      </p>
                      {savingChecklist && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />}
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Verifica y marca cada punto después de revisar que los precios y cantidades estén correctos:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(['Servicio', 'Mano de obra', 'Repuestos e insumos'] as const).map((item) => {
                        const checked = !!reviewChecklist[item];
                        return (
                          <label
                            key={item}
                            onClick={() => !savingChecklist && canEditAccounting && handleToggleReviewCheck(item)}
                            className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                              checked
                                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                                : 'bg-zinc-950 border-zinc-800 hover:border-orange-500/40 text-zinc-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {}}
                              disabled={!canEditAccounting || savingChecklist}
                              className="w-4 h-4 rounded border-zinc-600 text-emerald-500 focus:ring-emerald-500"
                            />
                            <span className="text-xs font-bold">{item}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mensaje WhatsApp Contable con Vista Previa Modal */}
                  <div className="p-4 bg-emerald-950/20 border border-emerald-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-emerald-300">
                        Notificar al cliente para pago y recojo (WhatsApp)
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Antes de enviar, verás una ventana previa con toda la información contable en USD y Bs. (BCB).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenWhatsAppPaymentPreview}
                      disabled={waPreviewLoading}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-2 shrink-0 disabled:opacity-50"
                    >
                      {waPreviewLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>Revisar y Enviar WhatsApp</span>
                    </button>
                  </div>

                  {/* Conclusiones y Firma de salida */}
                  <div className="pt-3 border-t border-zinc-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                        <ClipboardList className="w-4 h-4 text-emerald-400" /> Conclusiones y Recomendaciones (opcional)
                      </label>
                      <div className="flex items-center gap-2">
                        <VoiceDictationButton
                          onTranscript={(text) => {
                            const next = (conclusionesInput ? conclusionesInput + ' ' : '') + text;
                            setConclusionesInput(next);
                            saveConclusiones(next);
                          }}
                          title="Dictar conclusiones por voz"
                        />
                        <button
                          type="button"
                          onClick={() => saveConclusiones()}
                          disabled={savingConclusiones}
                          className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-bold rounded-lg flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" /> Guardar
                        </button>
                      </div>
                    </div>
                    <textarea
                      value={conclusionesInput}
                      onChange={(e) => setConclusionesInput(e.target.value)}
                      onBlur={() => saveConclusiones()}
                      rows={2}
                      placeholder="Recomendaciones para el cliente..."
                      className="w-full px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-100 text-xs focus:outline-none focus:border-brand-500 resize-none"
                    />
                  </div>

                  <div className="pt-3 border-t border-zinc-800 flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <p className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                        <PenTool className="w-3.5 h-3.5 text-orange-400" /> Firma de conformidad del cliente (opcional)
                      </p>
                    </div>
                    {detailJob.firmaDigital ? (
                      <div className="flex items-center gap-3">
                        <img
                          src={detailJob.firmaDigital}
                          alt="Firma cliente"
                          className="h-12 bg-white rounded-lg p-1 border border-zinc-700"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setSigTarget('salida');
                            setSignatureOpen(true);
                          }}
                          className="text-xs text-zinc-400 underline"
                        >
                          Cambiar firma
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSigTarget('salida');
                          setSignatureOpen(true);
                        }}
                        className="px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold rounded-xl flex items-center gap-2 border border-zinc-700"
                      >
                        <PenTool className="w-3.5 h-3.5 text-orange-400" /> Capturar firma táctil
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════ */}
              {/* ETAPA 6: FINALIZADO                                 */}
              {/* ═══════════════════════════════════════════════════ */}
              {detailJob.estado === 'FINALIZADO' && (
                <div className="p-4 bg-zinc-950 border border-emerald-500/20 rounded-2xl mb-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-extrabold text-emerald-400">
                      6
                    </span>
                    <h4 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Finalizado — Guardado en Historial Universal
                    </h4>
                  </div>

                  {renderTotalesCompleto()}

                  {detailJob.firmaDigital && (
                    <div className="pt-3 border-t border-zinc-800">
                      <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">
                        Firma del cliente
                      </p>
                      <img
                        src={detailJob.firmaDigital}
                        alt="Firma cliente"
                        className="h-16 bg-white rounded-lg p-1 border border-zinc-700"
                      />
                    </div>
                  )}

                  {conclusionesInput && (
                    <div className="pt-3 border-t border-zinc-800">
                      <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">
                        Conclusiones de observaciones
                      </p>
                      <p className="text-xs text-zinc-300">{conclusionesInput}</p>
                    </div>
                  )}

                  <div className="pt-3 border-t border-zinc-800 flex justify-end gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenReport(detailJob.id)}
                      className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl flex items-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5" /> Descargar Reporte Bento (PDF)
                    </button>
                    {onArchive && (
                      <button
                        type="button"
                        onClick={() => onArchive(detailJob.id)}
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl flex items-center gap-2"
                      >
                        <Archive className="w-3.5 h-3.5" /> Sacar del CRM (Historial)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Trazabilidad / Historial de estados */}
              <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-2xl mb-6">
                <h4 className="text-sm font-bold text-zinc-300 flex items-center gap-2 mb-4">
                  <History className="w-4 h-4 text-zinc-500" /> Trazabilidad de estados
                </h4>
                {detailLogs.length === 0 ? (
                  <p className="text-xs text-zinc-500">No hay registros de transiciones.</p>
                ) : (
                  <div className="space-y-3">
                    {detailLogs.map((log) => {
                      const logMeta = STATUS_META[log.estado] || STATUS_META.INGRESANDO;
                      const LogIcon = logMeta.icon;
                      return (
                        <div key={log.id} className="flex items-start gap-3">
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${logMeta.bg} border`}
                          >
                            <LogIcon className={`w-4 h-4 ${logMeta.color}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`text-xs font-bold ${logMeta.color}`}>
                                {logMeta.label}
                              </span>
                              <span className="text-[10px] text-zinc-600">
                                {new Date(log.createdAt).toLocaleString('es-BO', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            {log.firmaUsuarioNombre && (
                              <div className="flex items-center gap-1.5 mt-1">
                                <User className="w-3 h-3 text-zinc-600" />
                                <span className="text-[10px] text-zinc-500">
                                  Firmado por{' '}
                                  <span className="font-semibold text-zinc-400">
                                    {log.firmaUsuarioNombre}
                                  </span>
                                  {log.firmaUsuarioRol && (
                                    <span className="px-1.5 py-0.5 bg-zinc-800 rounded-full text-zinc-500 ml-1">
                                      {log.firmaUsuarioRol}
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                            {log.observaciones && (
                              <p className="text-xs text-zinc-500 mt-0.5">{log.observaciones}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Pie de acciones */}
              <div className="mt-6 pt-4 border-t border-zinc-800 flex justify-end gap-3 flex-wrap">
                {!isMechanic && detailJob.estado === 'FINALIZADO' && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenStatusModal(detailJob);
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm rounded-xl transition-colors flex items-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" /> Reabrir vehículo
                  </button>
                )}

                {(!isMechanic || canMechanicAdvanceHere) &&
                  STATUS_META[detailJob.estado]?.next &&
                  (() => {
                    const missingInicial =
                      detailJob.estado === 'INGRESANDO' &&
                      (!detailJob.kilometraje ||
                        !detailJob.nivelCombustible ||
                        (detailJob.mecanicosAsignados || []).length === 0);
                    const missingConfirm =
                      detailJob.estado === 'COTIZACION' &&
                      !detailJob.cotizacionConfirmada &&
                      detailJob.autorizacionEstado !== 'APROBADO';
                    const blocked = missingInicial || missingConfirm;
                    const nextKey = STATUS_META[detailJob.estado].next!;
                    const nextLabel =
                      detailJob.estado === 'CHECK_INICIAL'
                        ? 'Pasar a Jefe Mecánico (Cotización)'
                        : detailJob.estado === 'TRABAJANDO'
                          ? 'Terminar y Pasar a Supervisor (Revisión)'
                          : `Avanzar a ${STATUS_META[nextKey].label}`;
                    return (
                      <button
                        onClick={() => {
                          onClose();
                          onOpenStatusModal(detailJob);
                        }}
                        disabled={blocked}
                        title={
                          missingInicial
                            ? 'Registra kilometraje, combustible y asigna un mecánico'
                            : missingConfirm
                              ? 'Marca la viñeta de cotización confirmada por el cliente'
                              : undefined
                        }
                        className={`px-5 py-3 bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm rounded-xl transition-colors flex items-center gap-2 ${
                          blocked ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      >
                        <span>{nextLabel}</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    );
                  })()}

                {!isMechanic && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenEdit(detailJob);
                    }}
                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-sm rounded-xl transition-colors flex items-center gap-2"
                  >
                    <Edit2 className="w-4 h-4" /> Editar datos
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <CostAdjustmentModal
        open={costModalOpen}
        editPrecioServicio={editPrecioServicio}
        editDescuentoTipo={editDescuentoTipo}
        editDescuentoValor={editDescuentoValor}
        editAplicaIva={editAplicaIva}
        costJustification={costJustification}
        costAudits={costAudits}
        savingCost={savingCost}
        onPrecioChange={setEditPrecioServicio}
        onDescuentoTipoChange={setEditDescuentoTipo}
        onDescuentoValorChange={setEditDescuentoValor}
        onAplicaIvaChange={setEditAplicaIva}
        onJustificationChange={setCostJustification}
        onClose={() => setCostModalOpen(false)}
        onSave={handleSaveCostAdjustment}
      />
      <SignatureModal
        open={signatureOpen}
        sigTarget={sigTarget}
        job={detailJob}
        onClose={() => setSignatureOpen(false)}
        onSave={handleSaveSignature}
      />
      <WhatsAppPaymentPreviewModal
        open={waPreviewOpen}
        telefono={waPreviewPhone}
        mensaje={waPreviewMsg}
        totalUsd={waPreviewTotals.usd}
        totalBob={waPreviewTotals.bob}
        rateBcb={waPreviewTotals.rate}
        sending={waPreviewSending}
        onTelefonoChange={setWaPreviewPhone}
        onMensajeChange={setWaPreviewMsg}
        onClose={() => setWaPreviewOpen(false)}
        onConfirmSend={handleConfirmSendWhatsAppPayment}
      />
    </>
  );
}
