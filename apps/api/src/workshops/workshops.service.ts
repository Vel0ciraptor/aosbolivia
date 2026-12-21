import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateWorkshopDto } from './dto/update-workshop.dto';
import {
  CreateWorkshopServiceDto,
  UpdateWorkshopServiceDto,
} from './dto/workshop-service.dto';
import {
  CreateWorkshopJobDto,
  UpdateWorkshopJobDto,
  UpdateJobStatusDto,
  UpdateCheckpointDto,
  BulkUpdateCheckpointsDto,
  CreatePartNeedDto,
  UpdatePartNeedDto,
  StartStopWorkDto,
  UpdateWorklogDto,
  UpdateCostDto,
  CreateMaterialRequestDto,
  ApproveMaterialRequestDto,
  DeliverMaterialRequestDto,
  CustomerApprovalDecisionDto,
  SendApprovalWhatsAppDto,
  SendPaymentWhatsAppDto,
} from './dto/workshop-job.dto';
import { ExchangeRateService } from './exchange-rate.service';
import { WhatsAppService } from './whatsapp.service';
import { ExcelImportService, InventoryPreviewItem, ServicePreviewItem } from './excel-import.service';
import {
  CreateWorkshopUserDto,
  UpdateWorkshopUserDto,
  ResetWorkshopUserPasswordDto,
} from './dto/workshop-user.dto';
import * as bcrypt from 'bcryptjs';
import { isEmail } from 'class-validator';
import { randomBytes } from 'crypto';
import { access, readFile, stat, unlink } from 'fs/promises';
import { basename, extname, join } from 'path';
import sharp from 'sharp';

const MECHANIC_ROLE = 'MECANICO';
const MECHANIC_EDITABLE_STATES = ['CHECK_INICIAL', 'TRABAJANDO'];

// Flujo de etapas del vehículo en el CRM.
const STATUS_FLOW = [
  'INGRESANDO',
  'CHECK_INICIAL',
  'COTIZACION',
  'TRABAJANDO',
  'TERMINADO',
  'FINALIZADO',
];

const MAX_JOB_IMAGES_BYTES = 50 * 1024 * 1024;
const UPLOAD_IMAGES_DIR = join(process.cwd(), 'uploads', 'workshop-images');
const UPLOAD_LOGOS_DIR = join(process.cwd(), 'uploads', 'logos');
const MAX_LOGO_BYTES = 300 * 1024; // 300 KB
const MAX_LOGO_DIMENSION = 300; // 300x300 px

const imageKey = (url: string) => basename(url.split('?')[0]);
// Las horas trabajadas (horasReales) solo las registra/corrige el Jefe Mecánico
// o el Administrador del taller (dueño, workshopUserRole undefined → isWorklogAdmin).
const WORKLOG_ADMIN_ROLES = ['JEFE_MECANICO'];
// Aprobación de pedidos de insumos/repuestos: Jefe Mecánico o Admin (dueño del taller).
const MATERIAL_APPROVER_ROLES = ['JEFE_MECANICO', 'WORKSHOP'];

// Fotos de vehículos: máximo 5 en ingreso y máximo 3 en problema / solucionado
const MAX_JOB_PHOTOS = 5;
const MAX_WORK_EVIDENCE_PHOTOS = 3;
const WEBP_MAX_WIDTH = 1600;
const WEBP_QUALITY = 80;
const NON_WEBP_EXT_RE = /\.(jpe?g|png|gif)$/i;

// Convierte una imagen existente a WebP (máx. 1600px de ancho), elimina el
// original JPG/PNG/GIF y devuelve la nueva URL. Si el archivo no existe o ya
// es WebP, devuelve la misma URL sin tocar nada.
async function convertImageFileToWebp(url: string): Promise<string> {
  if (!url || !NON_WEBP_EXT_RE.test(url)) return url;
  const oldKey = imageKey(url);
  if (!oldKey) return url;
  const oldPath = join(UPLOAD_IMAGES_DIR, oldKey);
  try {
    await access(oldPath);
  } catch {
    return url; // el archivo ya no existe en disco
  }
  const newKey = `${oldKey.replace(/\.[^.]+$/, '')}.webp`;
  const newPath = join(UPLOAD_IMAGES_DIR, newKey);
  try {
    await sharp(oldPath)
      .rotate() // respeta la orientación EXIF de las fotos de cámara
      .resize({ width: WEBP_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toFile(newPath);
    await unlink(oldPath); // se elimina el original JPG/PNG/GIF
  } catch {
    return url; // si falla la conversión, conserva el original
  }
  const idx = url.indexOf(oldKey);
  return idx >= 0 ? `${url.slice(0, idx)}${newKey}${url.slice(idx + oldKey.length)}` : url;
}

// Lee las dimensiones de PNG, JPEG, GIF o WEBP sin dependencias externas
function getImageDimensions(buf: Buffer): { width: number; height: number } | null {
  try {
    // PNG: firma + IHDR en offset 16
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // GIF
    if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    // WEBP (RIFF....WEBP)
    if (
      buf.length > 30 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      const fourcc = buf.toString('ascii', 12, 16);
      if (fourcc === 'VP8 ') {
        return {
          width: buf.readUInt16LE(26) & 0x3fff,
          height: buf.readUInt16LE(28) & 0x3fff,
        };
      }
      if (fourcc === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
        };
      }
      if (fourcc === 'VP8X') {
        return {
          width: buf.readUIntLE(24, 3) + 1,
          height: buf.readUIntLE(27, 3) + 1,
        };
      }
    }
    // JPEG: buscar marcador SOF0-SOF15
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = buf[i + 1];
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
          i += 2;
          continue;
        }
        const len = buf.readUInt16BE(i + 2);
        const isSof =
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc;
        if (isSof) {
          return {
            height: buf.readUInt16BE(i + 5),
            width: buf.readUInt16BE(i + 7),
          };
        }
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}

@Injectable()
export class WorkshopsService implements OnModuleInit {
  constructor(
    private prisma: PrismaService,
    private exchangeRateService: ExchangeRateService,
    private whatsAppService: WhatsAppService,
    private excelImportService: ExcelImportService,
  ) {}

  // Al arrancar, convierte las fotos antiguas JPG/PNG/GIF a WebP y elimina los originales.
  async onModuleInit() {
    this.migrateJobImagesToWebp().catch((err) =>
      console.warn('[workshop-images] Migración WebP fallida:', err?.message || err),
    );
  }

  async findAll() {
    return this.prisma.workshop.findMany({
      where: { estado: 'ACTIVE' },
      include: { services: true, _count: { select: { services: true } } },
    });
  }

  async findOne(id: string) {
    return this.prisma.workshop.findUnique({
      where: { id },
      include: { services: true },
    });
  }

  async findByUserId(userId: string) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { userId },
      include: { services: { orderBy: { createdAt: 'desc' } } },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');
    return workshop;
  }

  async findByWorkshopId(workshopId: string) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { id: workshopId },
      include: { services: { orderBy: { createdAt: 'desc' } } },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');
    return workshop;
  }

  async update(userId: string, dto: UpdateWorkshopDto) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { userId },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');
    return this.prisma.workshop.update({
      where: { userId },
      data: {
        ...dto,
        horario: dto.horario as any,
        trabajoTags: dto.trabajoTags as any,
      },
    });
  }

  // Tags personalizados de tipo de trabajo (CRM)
  async addWorkTag(workshopId: string, nombre: string) {
    const clean = (nombre || '').trim();
    if (!clean) throw new BadRequestException('El nombre del tag es obligatorio');
    const workshop = await this.prisma.workshop.findUnique({
      where: { id: workshopId },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');
    const tags = ((workshop.trabajoTags as string[]) || []).slice();
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      tags.push(clean);
    }
    const updated = await this.prisma.workshop.update({
      where: { id: workshopId },
      data: { trabajoTags: tags },
    });
    return { trabajoTags: (updated.trabajoTags as string[]) || [] };
  }

  async findNearby(lat: number, lng: number, radiusKm: number = 50) {
    const workshops = await this.prisma.workshop.findMany({
      where: { estado: 'ACTIVE' },
      include: { services: { take: 3 } },
    });
    return workshops
      .map((w) => ({
        ...w,
        distanciaKm: this.haversine(lat, lng, w.latitud, w.longitud),
      }))
      .filter((w) => w.distanciaKm <= radiusKm)
      .sort((a, b) => a.distanciaKm - b.distanciaKm);
  }

  async findServices(workshopId: string) {
    return this.prisma.workshopService.findMany({
      where: { workshopId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createService(workshopId: string, dto: CreateWorkshopServiceDto) {
    return this.prisma.workshopService.create({
      data: {
        workshopId,
        nombre: dto.nombre,
        descripcion: dto.descripcion,
        precioReferencial: dto.precioReferencial as any,
      },
    });
  }

  async updateService(
    workshopId: string,
    serviceId: string,
    dto: UpdateWorkshopServiceDto,
  ) {
    const service = await this.prisma.workshopService.findUnique({
      where: { id: serviceId },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    if (service.workshopId !== workshopId) {
      throw new ForbiddenException(
        'No tiene permiso para modificar este servicio',
      );
    }
    return this.prisma.workshopService.update({
      where: { id: serviceId },
      data: { ...dto, precioReferencial: dto.precioReferencial as any },
    });
  }

  async removeService(workshopId: string, serviceId: string) {
    const service = await this.prisma.workshopService.findUnique({
      where: { id: serviceId },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');
    if (service.workshopId !== workshopId) {
      throw new ForbiddenException(
        'No tiene permiso para eliminar este servicio',
      );
    }
    return this.prisma.workshopService.delete({ where: { id: serviceId } });
  }

  // ─────────────────────────────────────────────
  // CRM - Workshop Jobs
  // ─────────────────────────────────────────────

  async findJobs(
    workshopId: string,
    estado?: string,
    role?: string,
    userId?: string,
    includeArchived = false,
  ) {
    // Un usuario sin taller (p. ej. un CLIENT) no debe listar jobs: Prisma
    // ignora `undefined` en el where y devolvería TODOS los jobs del sistema.
    if (!workshopId) {
      throw new ForbiddenException('No tienes un taller asociado');
    }
    const where: any = { workshopId };
    if (!includeArchived) {
      where.archivedFromCrm = false;
    }
    if (estado) where.estado = estado;
    if (role === MECHANIC_ROLE) {
      if (!estado || !MECHANIC_EDITABLE_STATES.includes(estado)) {
        where.estado = { in: MECHANIC_EDITABLE_STATES };
      }
      if (userId) {
        where.mecanicosAsignados = { array_contains: [{ userId }] };
      }
    }
    const jobs = await this.prisma.workshopJob.findMany({
      where,
      include: {
        logs: { orderBy: { createdAt: 'desc' }, take: 1 },
        checkpoints: true,
        partNeeds: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (role === MECHANIC_ROLE) {
      return jobs.map((job) => ({
        id: job.id,
        marca: job.marca,
        modelo: job.modelo,
        anio: job.anio,
        placa: job.placa,
        kilometraje: job.kilometraje,
        nivelCombustible: job.nivelCombustible,
        fotoTablero: job.fotoTablero,
        problema: job.problema,
        diagnosticoMecanico: job.diagnosticoMecanico,
        diagnosticoImagenes: job.diagnosticoImagenes,
        descripcionTrabajo: job.descripcionTrabajo,
        imagenesTerminado: job.imagenesTerminado,
        clienteNombre: job.clienteNombre,
        estado: job.estado,
        fechaCita: job.fechaCita,
        mecanicosAsignados: job.mecanicosAsignados,
        createdAt: job.createdAt,
        logs: job.logs,
        partNeeds: (job.partNeeds || []).map((pn) => ({
          id: pn.id,
          nombre: pn.nombre,
          cantidad: pn.cantidad,
          esInsumo: pn.esInsumo,
          yaUsado: pn.yaUsado,
          inventoryItemId: pn.inventoryItemId,
        })),
      }));
    }

    return jobs;
  }

  async findJobById(workshopId: string, jobId: string, role?: string, userId?: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: {
        logs: { orderBy: { createdAt: 'desc' } },
        request: true,
        checkpoints: { orderBy: { servicio: 'asc' } },
        partNeeds: { include: { inventoryItem: true } },
      },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) {
      throw new ForbiddenException('No tiene permiso para ver este registro');
    }
    if (role === MECHANIC_ROLE) {
      if (!MECHANIC_EDITABLE_STATES.includes(job.estado)) {
        throw new ForbiddenException('No tiene permiso para ver este estado');
      }
      if (userId) {
        const asignados = (job.mecanicosAsignados as any[]) || [];
        if (!asignados.some((w) => w.userId === userId)) {
          throw new ForbiddenException('No tiene permiso para ver este trabajo');
        }
      }
      const mecanicosAsignados = (job.mecanicosAsignados as any[]) || [];
      return {
        id: job.id,
        marca: job.marca,
        modelo: job.modelo,
        anio: job.anio,
        placa: job.placa,
        kilometraje: job.kilometraje,
        nivelCombustible: job.nivelCombustible,
        fotoTablero: job.fotoTablero,
        problema: job.problema,
        diagnosticoMecanico: job.diagnosticoMecanico,
        diagnosticoImagenes: job.diagnosticoImagenes,
        descripcionTrabajo: job.descripcionTrabajo,
        imagenesTerminado: job.imagenesTerminado,
        clienteNombre: job.clienteNombre,
        estado: job.estado,
        createdAt: job.createdAt,
        mecanicosAsignados,
        logs: job.logs,
        checkpoints: job.checkpoints,
        partNeeds: (job.partNeeds || []).map((pn) => ({
          id: pn.id,
          nombre: pn.nombre,
          cantidad: pn.cantidad,
          esInsumo: pn.esInsumo,
          yaUsado: pn.yaUsado,
          inventoryItemId: pn.inventoryItemId,
          inventoryItem: pn.inventoryItem
            ? {
                id: pn.inventoryItem.id,
                nombre: pn.inventoryItem.nombre,
                stock: pn.inventoryItem.stock,
                unidad: pn.inventoryItem.unidad,
                categoria: pn.inventoryItem.categoria,
              }
            : null,
        })),
        clientWorkshopOnly: true,
      };
    }
    return job;
  }

  async createJob(workshopId: string, dto: CreateWorkshopJobDto) {
    const job = await this.prisma.workshopJob.create({
      data: {
        workshopId,
        marca: dto.marca,
        modelo: dto.modelo,
        anio: dto.anio,
        placa: dto.placa,
        kilometraje: dto.kilometraje,
        problema: dto.problema,
        clienteNombre: dto.clienteNombre,
        clienteTelefono: dto.clienteTelefono,
        requestId: dto.requestId,
        origen: dto.origen || 'DIRECTO',
        estado: 'INGRESANDO',
      },
    });

    await this.prisma.workshopJobLog.create({
      data: {
        jobId: job.id,
        estado: 'INGRESANDO',
        observaciones: 'Vehículo registrado en el taller',
      },
    });

    return job;
  }

  async createJobFromRequest(
    workshopId: string,
    requestId: string,
    fechaCita?: Date,
  ) {
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
      include: { vehicle: true, user: true },
    });
    if (!request) throw new NotFoundException('Solicitud no encontrada');

    const existing = await this.prisma.workshopJob.findFirst({
      where: { workshopId, requestId },
    });
    if (existing)
      throw new BadRequestException(
        'Esta solicitud ya tiene un registro en el CRM',
      );

    const aiParsed = request.aiParsed as any;
    const job = await this.prisma.workshopJob.create({
      data: {
        workshopId,
        requestId,
        marca: request.vehicle?.marca || aiParsed?.marca || 'No especificado',
        modelo:
          request.vehicle?.modelo || aiParsed?.modelo || 'No especificado',
        anio:
          request.vehicle?.anio || aiParsed?.anio || new Date().getFullYear(),
        placa: request.vehicle?.placa,
        problema: request.descripcion,
        clienteNombre: request.user.name,
        clienteTelefono: request.user.phone,
        estado: 'INGRESANDO',
        origen: 'DIRECTO',
        fechaCita: fechaCita ?? request.fechaCita ?? null,
      },
    });

    await this.prisma.workshopJobLog.create({
      data: {
        jobId: job.id,
        estado: 'INGRESANDO',
        observaciones: `Creado desde solicitud: ${request.titulo}`,
      },
    });

    return job;
  }

  async updateJob(
    workshopId: string,
    jobId: string,
    dto: UpdateWorkshopJobDto,
    actor?: { id: string; name?: string; role?: string },
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) {
      throw new ForbiddenException(
        'No tiene permiso para modificar este registro',
      );
    }

    const data: any = {
      ...dto,
      imagenes: dto.imagenes as any,
      imagenesIngreso: dto.imagenesIngreso as any,
      imagenesTerminado: dto.imagenesTerminado as any,
      tipoTrabajo: dto.tipoTrabajo as any,
      serviciosRealizados: dto.serviciosRealizados as any,
      diagnosticoImagenes: dto.diagnosticoImagenes as any,
    };

    // Horas trabajadas y fecha de pago: exclusivo del administrador del taller
    // (dueño → workshopUserRole undefined). Nunca se envía al PDF del cliente.
    if (dto.horasTrabajadasFinal !== undefined || dto.fechaPagoHoras !== undefined) {
      if (actor?.role) {
        throw new ForbiddenException(
          'Solo el administrador del taller puede registrar las horas trabajadas y su fecha de pago.',
        );
      }
    }
    if (dto.fechaPagoHoras !== undefined && dto.fechaPagoHoras !== null) {
      const fecha = new Date(dto.fechaPagoHoras);
      if (isNaN(fecha.getTime())) {
        throw new BadRequestException('Fecha de pago inválida.');
      }
      data.fechaPagoHoras = fecha;
    }

    // El mecánico edita solo campos de su etapa:
    // - CHECK_INICIAL: diagnosticoMecanico
    // - TRABAJANDO: descripcionTrabajo, diagnosticoImagenes (3), imagenesTerminado (3)
    if (actor?.role === MECHANIC_ROLE) {
      const allowedKeys =
        job.estado === 'CHECK_INICIAL'
          ? ['diagnosticoMecanico']
          : job.estado === 'TRABAJANDO'
            ? ['descripcionTrabajo', 'diagnosticoImagenes', 'imagenesTerminado']
            : [];
      const extra = Object.keys(data).filter(
        (k) => data[k] !== undefined && !allowedKeys.includes(k),
      );
      if (extra.length > 0) {
        throw new ForbiddenException(
          'Un mecánico solo puede actualizar la descripción o las fotos de su etapa actual',
        );
      }
    }

    // Límite de fotos: 3 del problema (diagnosticoImagenes) y 3 solucionado (imagenesTerminado); 5 en ingreso
    if (Array.isArray(data.imagenesTerminado)) {
      data.imagenesTerminado = (data.imagenesTerminado as string[]).slice(0, MAX_WORK_EVIDENCE_PHOTOS);
    }
    if (Array.isArray(data.imagenes)) {
      data.imagenes = (data.imagenes as string[]).slice(0, MAX_JOB_PHOTOS);
    }
    if (Array.isArray(data.imagenesIngreso)) {
      data.imagenesIngreso = (data.imagenesIngreso as string[]).slice(0, MAX_JOB_PHOTOS);
    }
    if (Array.isArray(data.diagnosticoImagenes)) {
      data.diagnosticoImagenes = (data.diagnosticoImagenes as string[]).slice(0, MAX_WORK_EVIDENCE_PHOTOS);
    }

    // Si se modifica o registra el nivel de combustible, registrar quién y cuándo
    if (dto.nivelCombustible && dto.nivelCombustible !== job.nivelCombustible) {
      data.nivelCombustible = dto.nivelCombustible;
      data.combustibleRegistradoPor = actor?.name || actor?.id || 'Recepción';
      data.combustibleRegistradoEn = new Date();
    }

    return this.prisma.workshopJob.update({
      where: { id: jobId },
      data,
    });
  }

  async updateJobStatus(
    workshopId: string,
    jobId: string,
    dto: UpdateJobStatusDto,
    signer: {
      userId: string;
      userName: string;
      userRole: string;
      userType: string;
    },
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) {
      throw new ForbiddenException(
        'No tiene permiso para modificar este registro',
      );
    }

    // El mecánico asignado puede avanzar:
    // - CHECK_INICIAL → COTIZACION (al terminar el check inicial)
    // - TRABAJANDO → TERMINADO (al terminar la reparación)
    if (signer.userRole === MECHANIC_ROLE) {
      const mechanicCanAdvance =
        (job.estado === 'CHECK_INICIAL' && dto.estado === 'COTIZACION') ||
        (job.estado === 'TRABAJANDO' && dto.estado === 'TERMINADO');
      if (!mechanicCanAdvance) {
        throw new ForbiddenException(
          'Como mecánico solo puedes avanzar de Check Inicial a Cotización o de Trabajando a Revisión.',
        );
      }
      const asignados = (job.mecanicosAsignados as any[]) || [];
      if (!asignados.some((w) => w.userId === signer.userId)) {
        throw new ForbiddenException('No estás asignado a este vehículo');
      }
    }

    // Etapa 1 (Inicial → Check): requiere kilometraje, combustible y mecánico asignado
    if (job.estado === 'INGRESANDO' && dto.estado === 'CHECK_INICIAL') {
      if (!job.kilometraje) {
        throw new BadRequestException(
          'Primero ingresa el kilometraje del vehículo',
        );
      }
      if (!job.nivelCombustible) {
        throw new BadRequestException(
          'Primero registra el nivel de combustible del vehículo',
        );
      }
      const asignados = (job.mecanicosAsignados as any[]) || [];
      if (asignados.length === 0) {
        throw new BadRequestException(
          'Primero asigna un mecánico responsable al vehículo antes de pasar a Check',
        );
      }
    }

    // Etapa 3 (Cotización → Trabajando): requiere confirmación de cotización por el cliente / viñeta del Jefe Mecánico
    if (job.estado === 'COTIZACION' && dto.estado === 'TRABAJANDO') {
      if (!job.cotizacionConfirmada && job.autorizacionEstado !== 'APROBADO') {
        throw new BadRequestException(
          'Marca la viñeta de "Cotización confirmada por el cliente" antes de pasar a Trabajando.',
        );
      }
    }

    // Transiciones válidas: avanzar una etapa, retroceder o reabrir (solo admin).
    const curIdx = STATUS_FLOW.indexOf(job.estado);
    const toIdx = STATUS_FLOW.indexOf(dto.estado);
    const isForward = curIdx !== -1 && toIdx === curIdx + 1;
    const isBackward = curIdx !== -1 && toIdx === curIdx - 1;
    const isReopen = job.estado === 'FINALIZADO' && dto.estado === 'INGRESANDO';
    const isWorkshopOwner = ['WORKSHOP', 'ADMIN'].includes(signer.userType);

    if (!isForward && !isBackward && !isReopen) {
      throw new BadRequestException(
        `Transición de estado no válida: ${job.estado} → ${dto.estado}`,
      );
    }
    if ((isBackward || isReopen) && !isWorkshopOwner) {
      throw new ForbiddenException(
        'Solo el administrador del taller puede volver atrás en el flujo del vehículo.',
      );
    }

    const data: any = { estado: dto.estado };
    if (isReopen) {
      data.archivedFromCrm = false;
    }
    const observaciones =
      isBackward || isReopen
        ? `Retroceso de etapa${dto.observaciones ? `: ${dto.observaciones}` : ''}`
        : dto.observaciones;

    const [updatedJob] = await this.prisma.$transaction([
      this.prisma.workshopJob.update({ where: { id: jobId }, data }),
      this.prisma.workshopJobLog.create({
        data: {
          jobId,
          estado: dto.estado,
          observaciones,
          firmaUsuarioId: signer.userId,
          firmaUsuarioNombre: signer.userName,
          firmaUsuarioRol: signer.userRole,
        },
      }),
    ]);

    // Al llegar a FINALIZADO, guardar automáticamente el PDF Bento y trazabilidad en el historial universal por placa
    if (dto.estado === 'FINALIZADO') {
      await this.saveVehicleHistorySnapshot(workshopId, jobId).catch((err) =>
        console.warn('[vehicle-history] Error guardando snapshot al finalizar:', err?.message || err),
      );
    }

    return updatedJob;
  }

  async removeJob(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) {
      throw new ForbiddenException(
        'No tiene permiso para eliminar este registro',
      );
    }
    return this.prisma.workshopJob.delete({ where: { id: jobId } });
  }

  async findJobLogs(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) {
      throw new ForbiddenException('No tiene permiso para ver este registro');
    }
    return this.prisma.workshopJobLog.findMany({
      where: { jobId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─────────────────────────────────────────────
  // CHECKPOINTS
  // ─────────────────────────────────────────────

  async findCheckpoints(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return this.prisma.jobCheckpoint.findMany({
      where: { jobId },
      orderBy: { servicio: 'asc' },
    });
  }

  async bulkUpdateCheckpoints(
    workshopId: string,
    jobId: string,
    dto: BulkUpdateCheckpointsDto,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    for (const cp of dto.checkpoints) {
      const existing = await this.prisma.jobCheckpoint.findFirst({
        where: { jobId, servicio: cp.servicio },
      });
      if (existing) {
        await this.prisma.jobCheckpoint.update({
          where: { id: existing.id },
          data: { checked: cp.checked, notas: cp.notas },
        });
      } else {
        await this.prisma.jobCheckpoint.create({
          data: {
            jobId,
            servicio: cp.servicio,
            checked: cp.checked,
            notas: cp.notas,
          },
        });
      }
    }

    return this.prisma.jobCheckpoint.findMany({
      where: { jobId },
      orderBy: { servicio: 'asc' },
    });
  }

  // ─────────────────────────────────────────────
  // PART NEEDS (Piezas/Insumos necesarios)
  // ─────────────────────────────────────────────

  async findPartNeeds(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return this.prisma.jobPartNeed.findMany({
      where: { jobId },
      include: { inventoryItem: true },
    });
  }

  async createPartNeed(
    workshopId: string,
    jobId: string,
    dto: CreatePartNeedDto,
    actor?: { id: string; name?: string },
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    let precioUnitario = dto.precioUnitario;
    if (precioUnitario === undefined && dto.inventoryItemId) {
      const item = await this.prisma.inventoryItem.findUnique({
        where: { id: dto.inventoryItemId },
      });
      if (item) precioUnitario = Number(item.precioUnitario);
    }

    // Al agregar un insumo/repuesto del inventario se crea automáticamente
    // una solicitud PENDIENTE a almacén que debe aprobar el jefe mecánico
    const [partNeed] = await this.prisma.$transaction([
      this.prisma.jobPartNeed.create({
        data: {
          jobId,
          inventoryItemId: dto.inventoryItemId,
          nombre: dto.nombre,
          cantidad: dto.cantidad,
          esInsumo: dto.esInsumo,
          precioUnitario,
        },
        include: { inventoryItem: true },
      }),
      ...(dto.inventoryItemId
        ? [
            this.prisma.workshopMaterialRequest.create({
              data: {
                workshopId,
                jobId,
                inventoryItemId: dto.inventoryItemId,
                cantidad: dto.cantidad,
                justificacion: `Solicitud automática por ${dto.esInsumo ? 'insumo' : 'repuesto'}: ${dto.nombre}`,
                solicitadoPorId: actor?.id || 'sistema',
                solicitadoPor: actor?.name || 'Sistema',
              },
            }),
          ]
        : []),
    ]);

    return partNeed;
  }

  async removePartNeed(workshopId: string, jobId: string, partNeedId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return this.prisma.jobPartNeed.delete({ where: { id: partNeedId } });
  }

  async updatePartNeed(
    workshopId: string,
    jobId: string,
    partNeedId: string,
    dto: UpdatePartNeedDto,
    role?: string,
  ) {
    if (role === MECHANIC_ROLE)
      throw new ForbiddenException('Un mecánico no administra piezas');
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    const partNeed = await this.prisma.jobPartNeed.findUnique({
      where: { id: partNeedId },
    });
    if (!partNeed) throw new NotFoundException('Pieza/Insumo no encontrado');

    return this.prisma.jobPartNeed.update({
      where: { id: partNeedId },
      data: {
        ...(dto.nombre !== undefined && { nombre: dto.nombre }),
        ...(dto.cantidad !== undefined && { cantidad: dto.cantidad }),
        ...(dto.precioUnitario !== undefined && {
          precioUnitario: dto.precioUnitario,
        }),
      },
      include: { inventoryItem: true },
    });
  }

  async usePartNeed(
    workshopId: string,
    jobId: string,
    partNeedId: string,
    actor?: { userId: string; userName: string; role?: string },
  ) {
    if (actor?.role === MECHANIC_ROLE) {
      throw new ForbiddenException('Un mecánico no puede descontar inventario');
    }
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    const partNeed = await this.prisma.jobPartNeed.findUnique({
      where: { id: partNeedId },
    });
    if (!partNeed) throw new NotFoundException('Pieza/Insumo no encontrado');
    if (partNeed.yaUsado)
      throw new BadRequestException('Ya fue descontado del inventario');
    if (!partNeed.inventoryItemId)
      throw new BadRequestException('No está vinculado al inventario');

    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: partNeed.inventoryItemId },
    });
    if (!item) throw new NotFoundException('Item de inventario no encontrado');
    if (item.stock < partNeed.cantidad) {
      throw new BadRequestException(
        `Stock insuficiente. Disponible: ${item.stock}`,
      );
    }

    const precioUnitario =
      partNeed.precioUnitario !== null && partNeed.precioUnitario !== undefined
        ? partNeed.precioUnitario
        : item.precioUnitario;

    const [updated] = await this.prisma.$transaction([
      this.prisma.jobPartNeed.update({
        where: { id: partNeedId },
        data: {
          yaUsado: true,
          yaUsadoEn: new Date(),
          usadoPorId: actor?.userId,
          usadoPorNombre: actor?.userName,
          precioUnitario,
        },
      }),
      this.prisma.inventoryItem.update({
        where: { id: partNeed.inventoryItemId },
        data: { stock: { decrement: partNeed.cantidad } },
      }),
      this.prisma.inventoryMovement.create({
        data: {
          inventoryItemId: item.id,
          workshopId,
          tipo: 'SALIDA_ORDEN',
          cantidad: partNeed.cantidad,
          stockAnterior: item.stock,
          stockNuevo: item.stock - partNeed.cantidad,
          jobId,
          usuarioId: actor?.userId || 'sistema',
          usuarioNombre: actor?.userName || 'Jefe de Taller',
          motivo: `Verificado/usado en orden ${job.marca} ${job.modelo} (${job.placa || 'Sin placa'})`,
        },
      }),
      this.prisma.workshopMaterialRequest.updateMany({
        where: {
          jobId,
          inventoryItemId: partNeed.inventoryItemId,
          estado: { in: ['PENDIENTE', 'APROBADA'] },
        },
        data: {
          estado: 'ENTREGADA',
          cantidadEntregada: partNeed.cantidad,
          aprobadoPorId: actor?.userId,
          aprobadoPor: actor?.userName || 'Jefe de Taller',
          aprobadoEn: new Date(),
          entregadoPorId: actor?.userId,
          entregadoPor: actor?.userName || 'Jefe de Taller',
          entregadoEn: new Date(),
        },
      }),
    ]);

    return updated;
  }

  // ─────────────────────────────────────────────
  // WORKLOGS (Horas de mecánicos)
  // ─────────────────────────────────────────────

  private isWorklogAdmin(role?: string) {
    return !role || WORKLOG_ADMIN_ROLES.includes(role);
  }

  private async loadEditableJob(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return job;
  }

  async startWork(
    workshopId: string,
    jobId: string,
    dto: StartStopWorkDto,
    actor: { id: string; name: string; role?: string },
  ) {
    const job = await this.loadEditableJob(workshopId, jobId);
    let userId = dto.userId;
    if (!userId) {
      if (actor.role !== MECHANIC_ROLE)
        throw new BadRequestException('Indique el mecánico a asignar');
      userId = actor.id;
    } else if (actor.role === MECHANIC_ROLE && userId !== actor.id) {
      throw new ForbiddenException('Solo puede iniciar su propio trabajo');
    }

    const mechanic = await this.prisma.workshopUser.findFirst({
      where: { id: userId, workshopId },
    });
    if (!mechanic || !['MECANICO', 'JEFE_MECANICO'].includes(mechanic.role)) {
      throw new BadRequestException('El usuario no es un mecánico del taller');
    }

    if (job.estado !== 'TRABAJANDO') {
      throw new BadRequestException(
        'El trabajo de taller se inicia cuando el vehículo está en etapa Trabajando.',
      );
    }

    const worklogs = (job.mecanicosAsignados as any[]) || [];
    const active = worklogs.find((w) => w.userId === userId && w.inicio && !w.fin);
    if (active)
      throw new BadRequestException('El mecánico ya tiene el trabajo iniciado');

    const inicio = new Date();
    const pendingEntry = worklogs.find((w) => w.userId === userId && !w.inicio);
    const updatedWorklogs = pendingEntry
      ? worklogs.map((w) =>
          w.key === pendingEntry.key
            ? {
                ...w,
                inicio: inicio.toISOString(),
                iniciadoPor: actor.name || actor.id,
                tarifaHora: mechanic.tarifaHora != null ? Number(mechanic.tarifaHora) : w.tarifaHora ?? null,
              }
            : w,
        )
      : [
          ...worklogs,
          {
            key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            userId,
            nombre: mechanic.name,
            inicio: inicio.toISOString(),
            fin: null,
            horasReales: null,
            iniciadoPor: actor.name || actor.id,
            tarifaHora: mechanic.tarifaHora != null ? Number(mechanic.tarifaHora) : null,
          },
        ];

    const updateData: any = {
      mecanicosAsignados: updatedWorklogs,
    };

    const updated = await this.prisma.workshopJob.update({
      where: { id: jobId },
      data: updateData,
    });

    // Notificación al taller (campana + popup + sonido en el CRM)
    await this.notifyWorkshop(workshopId, {
      tipo: 'WORK_STARTED',
      titulo: '🔧 Trabajo iniciado',
      mensaje: `${mechanic.name} inició el trabajo en ${job.marca} ${job.modelo}${job.placa ? ` (${job.placa})` : ''} a las ${this.formatHora(inicio)}.`,
    });

    return updated.mecanicosAsignados;
  }

  async stopWork(
    workshopId: string,
    jobId: string,
    dto: StartStopWorkDto,
    actor: { id: string; role?: string },
  ) {
    const job = await this.loadEditableJob(workshopId, jobId);
    const userId = dto.userId || actor.id;
    if (actor.role === MECHANIC_ROLE && userId !== actor.id) {
      throw new ForbiddenException('Solo puede terminar su propio trabajo');
    }

    const worklogs = (job.mecanicosAsignados as any[]) || [];
    const entry = worklogs.find((w) => w.userId === userId && !w.fin);
    if (!entry)
      throw new BadRequestException(
        'No hay trabajo iniciado para este mecánico',
      );

    const fin = new Date();
    const inicio = new Date(entry.inicio);
    // Duración solo como referencia interna: NUNCA se suma a ningún costo
    // ni se envía al PDF del cliente (el admin registra las horas al finalizar).
    const horasReales = Math.max(
      0,
      Math.round(((fin.getTime() - inicio.getTime()) / 3600000) * 100) / 100,
    );

    const updated = await this.prisma.workshopJob.update({
      where: { id: jobId },
      data: {
        mecanicosAsignados: worklogs.map((w) =>
          w.key === entry.key
            ? { ...w, fin: fin.toISOString(), horasReales }
            : w,
        ),
      },
    });

    // Notificación al taller (campana + popup + sonido en el CRM)
    await this.notifyWorkshop(workshopId, {
      tipo: 'WORK_FINISHED',
      titulo: '✅ Trabajo terminado',
      mensaje: `${entry.nombre} terminó el trabajo en ${job.marca} ${job.modelo}${job.placa ? ` (${job.placa})` : ''} (${horasReales} h). Registre las horas trabajadas al finalizar el vehículo.`,
    });

    return updated.mecanicosAsignados;
  }

  // Crea una notificación para el taller (la campana del CRM la recoge).
  private async notifyWorkshop(
    workshopId: string,
    notif: { tipo: string; titulo: string; mensaje: string },
  ) {
    try {
      await this.prisma.notification.create({
        data: { workshopId, ...notif },
      });
    } catch {
      // La notificación es best-effort: no debe interrumpir la operación
    }
  }

  private formatHora(date: Date) {
    return date.toLocaleTimeString('es-BO', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/La_Paz',
    });
  }

  async updateWorklog(
    workshopId: string,
    jobId: string,
    worklogKey: string,
    dto: UpdateWorklogDto,
    role?: string,
  ) {
    if (!this.isWorklogAdmin(role))
      throw new ForbiddenException('No tiene permiso para editar horas');
    const job = await this.loadEditableJob(workshopId, jobId);
    const worklogs = (job.mecanicosAsignados as any[]) || [];
    const entry = worklogs.find((w) => w.key === worklogKey);
    if (!entry) throw new NotFoundException('Registro de horas no encontrado');

    const next = { ...entry };
    if (dto.horasReales !== undefined) next.horasReales = dto.horasReales;
    if (dto.inicio) next.inicio = dto.inicio;
    if (dto.fin) next.fin = dto.fin;

    const updated = await this.prisma.workshopJob.update({
      where: { id: jobId },
      data: {
        mecanicosAsignados: worklogs.map((w) =>
          w.key === worklogKey ? next : w,
        ),
      },
    });
    return updated.mecanicosAsignados;
  }

  async getMechanicHours(workshopId: string, from?: string, to?: string) {
    const jobs = await this.prisma.workshopJob.findMany({
      where: { workshopId },
      select: {
        id: true,
        marca: true,
        modelo: true,
        placa: true,
        clienteNombre: true,
        mecanicosAsignados: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows: any[] = [];
    for (const job of jobs) {
      const worklogs = (job.mecanicosAsignados as any[]) || [];
      for (const w of worklogs) {
        if (!w.fin) continue;
        const inicio = new Date(w.inicio);
        const fin = new Date(w.fin);
        if (from && inicio < new Date(from)) continue;
        if (to && fin > new Date(to)) continue;
        rows.push({
          jobId: job.id,
          worklogKey: w.key,
          marca: job.marca,
          modelo: job.modelo,
          placa: job.placa,
          clienteNombre: job.clienteNombre,
          userId: w.userId,
          nombre: w.nombre,
          inicio: w.inicio,
          fin: w.fin,
          horasReales: w.horasReales,
        });
      }
    }
    rows.sort((a, b) => new Date(b.fin).getTime() - new Date(a.fin).getTime());
    return rows;
  }

  async getInventoryMovements(workshopId: string) {
    const jobs = await this.prisma.workshopJob.findMany({
      where: { workshopId },
      select: {
        id: true,
        marca: true,
        modelo: true,
        placa: true,
        clienteNombre: true,
      },
    });
    const jobIds = jobs.map((j) => j.id);
    const partNeeds = await this.prisma.jobPartNeed.findMany({
      where: { jobId: { in: jobIds }, yaUsado: true },
      orderBy: { yaUsadoEn: 'desc' },
    });
    const jobMap = new Map(jobs.map((j) => [j.id, j]));
    return partNeeds.map((pn) => {
      const job = jobMap.get(pn.jobId);
      return {
        id: pn.id,
        fecha: pn.yaUsadoEn,
        yaUsadoEn: pn.yaUsadoEn,
        nombre: pn.nombre,
        pieza: pn.nombre,
        cantidad: pn.cantidad,
        movimiento: 'SALIDA',
        jobId: pn.jobId,
        marca: job?.marca,
        modelo: job?.modelo,
        placa: job?.placa,
        vehiculo: job
          ? `${job.marca} ${job.modelo}${job.placa ? ` (${job.placa})` : ''}`
          : pn.jobId,
        cliente: job?.clienteNombre,
        clienteNombre: job?.clienteNombre,
        mecanico: pn.usadoPorNombre || '-',
        usadoPorNombre: pn.usadoPorNombre || '-',
        precioUnitario: pn.precioUnitario,
      };
    });
  }

  // ─────────────────────────────────────────────
  // INVENTORY
  // ─────────────────────────────────────────────

  async findInventory(workshopId: string, categoria?: string, role?: string) {
    const where: any = { workshopId, estado: 'ACTIVE' };
    if (categoria) where.categoria = categoria;
    const items = await this.prisma.inventoryItem.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    if (role === MECHANIC_ROLE) {
      return items.map((item) => ({
        id: item.id,
        sku: item.sku,
        nombre: item.nombre,
        descripcion: item.descripcion,
        categoria: item.categoria,
        stock: item.stock,
        unidad: item.unidad,
        estado: item.estado,
      }));
    }
    return items;
  }

  async createInventoryItem(workshopId: string, dto: any) {
    return this.prisma.inventoryItem.create({
      data: {
        workshopId,
        nombre: dto.nombre,
        descripcion: dto.descripcion,
        categoria: dto.categoria,
        stock: dto.stock || 0,
        precioUnitario: dto.precioUnitario || 0,
        unidad: dto.unidad || 'unidad',
      },
    });
  }

  async updateInventoryItem(workshopId: string, itemId: string, dto: any) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: itemId },
    });
    if (!item) throw new NotFoundException('Item no encontrado');
    if (item.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return this.prisma.inventoryItem.update({
      where: { id: itemId },
      data: dto,
    });
  }

  async removeInventoryItem(workshopId: string, itemId: string) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: itemId },
    });
    if (!item) throw new NotFoundException('Item no encontrado');
    if (item.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');
    return this.prisma.inventoryItem.update({
      where: { id: itemId },
      data: { estado: 'INACTIVE' },
    });
  }

  private haversine(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ─────────────────────────────────────────────
  // WORKSHOP USERS (Equipo interno)
  // ─────────────────────────────────────────────

  async findWorkshopUsers(workshopId: string) {
    return this.prisma.workshopUser.findMany({
      where: { workshopId },
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, tarifaHora: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createWorkshopUser(workshopId: string, dto: CreateWorkshopUserDto) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { id: workshopId },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');

    const domain = workshop.nombre
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9]/g, '');
    const email = `${dto.emailPrefix.toLowerCase().trim()}@${domain}.com`;

    if (!domain || !isEmail(email)) {
      throw new BadRequestException(
        'El correo generado no es válido. Verifica el nombre del taller y el prefijo del correo',
      );
    }

    const existing = await this.prisma.workshopUser.findUnique({
      where: { workshopId_email: { workshopId, email } },
    });
    if (existing)
      throw new ConflictException(
        'Ya existe un usuario con ese email en el taller',
      );

    const plainPassword = dto.password || this.generatePassword();
    const hashedPassword = await bcrypt.hash(plainPassword, 10);

    const user = await this.prisma.workshopUser.create({
      data: {
        workshopId,
        name: dto.name.trim(),
        email,
        phone: dto.phone,
        role: dto.role,
        password: hashedPassword,
        ...(dto.tarifaHora !== undefined && { tarifaHora: dto.tarifaHora }),
      },
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, tarifaHora: true, createdAt: true },
    });

    return { ...user, plainPassword };
  }

  async updateWorkshopUser(
    workshopId: string,
    userId: string,
    dto: UpdateWorkshopUserDto,
  ) {
    const user = await this.prisma.workshopUser.findUnique({
      where: { id: userId },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (user.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    return this.prisma.workshopUser.update({
      where: { id: userId },
      data: {
        ...(dto.name && { name: dto.name.trim() }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.role && { role: dto.role }),
        ...(dto.status && { status: dto.status }),
        ...(dto.tarifaHora !== undefined && { tarifaHora: dto.tarifaHora }),
      },
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, tarifaHora: true, createdAt: true },
    });
  }

  async removeWorkshopUser(workshopId: string, userId: string) {
    const user = await this.prisma.workshopUser.findUnique({
      where: { id: userId },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (user.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    return this.prisma.workshopUser.update({
      where: { id: userId },
      data: { status: 'INACTIVE' },
    });
  }

  async resetWorkshopUserPassword(
    workshopId: string,
    userId: string,
    dto: ResetWorkshopUserPasswordDto,
  ) {
    const user = await this.prisma.workshopUser.findUnique({
      where: { id: userId },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (user.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    const plainPassword = dto.password || this.generatePassword();
    const hashedPassword = await bcrypt.hash(plainPassword, 10);

    await this.prisma.workshopUser.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    return { id: user.id, name: user.name, email: user.email, plainPassword };
  }

  async changeOwnWorkshopUserPassword(
    workshopUserId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.prisma.workshopUser.findUnique({
      where: { id: workshopUserId },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (user.status !== 'ACTIVE')
      throw new ForbiddenException('Cuenta desactivada');

    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match)
      throw new BadRequestException('La contraseña actual es incorrecta');

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await this.prisma.workshopUser.update({
      where: { id: workshopUserId },
      data: { password: hashedPassword },
    });

    return { success: true };
  }

  async findWorkshopUserByEmail(email: string) {
    return this.prisma.workshopUser.findFirst({
      where: { email, status: 'ACTIVE' },
      include: { workshop: true },
    });
  }

  private generatePassword(): string {
    const chars =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%';
    const bytes = randomBytes(12);
    let password = '';
    for (let i = 0; i < 12; i++) {
      password += chars.charAt(bytes[i] % chars.length);
    }
    return password;
  }

  // ─────────────────────────────────────────────
  // IMAGE UPLOAD
  // ─────────────────────────────────────────────

  async uploadJobImage(
    workshopId: string,
    jobId: string,
    file: Express.Multer.File,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    // Convertir a WebP (máx. 1600px) y eliminar el original JPG/PNG/GIF:
    // solo se conserva el archivo .webp en disco.
    const originalPath = join(UPLOAD_IMAGES_DIR, file.filename);
    const webpKey = `${file.filename.replace(/\.[^.]+$/, '')}.webp`;
    const webpPath = join(UPLOAD_IMAGES_DIR, webpKey);
    try {
      await sharp(originalPath)
        .rotate() // respeta la orientación EXIF de las fotos de cámara
        .resize({ width: WEBP_MAX_WIDTH, withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .toFile(webpPath);
    } catch {
      try { await unlink(originalPath); } catch { /* ya no existe */ }
      throw new BadRequestException('No se pudo procesar la imagen');
    }
    try { await unlink(originalPath); } catch { /* ya no existe */ }

    const existingUrls = [
      ...((job.imagenes as string[]) || []),
      ...((job.imagenesIngreso as string[]) || []),
      ...((job.imagenesTerminado as string[]) || []),
    ];
    let totalBytes = (await stat(webpPath)).size;
    for (const url of existingUrls) {
      try {
        totalBytes += (await stat(join(UPLOAD_IMAGES_DIR, imageKey(url)))).size;
      } catch {
        // archivo ya no existe (fue incrustado en un reporte y eliminado)
      }
    }
    if (totalBytes > MAX_JOB_IMAGES_BYTES) {
      try {
        await unlink(webpPath);
      } catch {
        // ya no existe
      }
      throw new BadRequestException(
        'Las fotos de un vehículo no pueden superar los 50MB en total',
      );
    }

    const baseUrl = process.env.APP_URL || 'http://localhost:3004';
    const url = `${baseUrl}/uploads/workshop-images/${webpKey}`;
    return { url };
  }

  // ─────────────────────────────────────────────
  // MIGRACIÓN DE FOTOS ANTIGUAS A WebP (una vez convertidas se borra el original)
  // ─────────────────────────────────────────────

  async migrateJobImagesToWebp(): Promise<void> {
    const IMAGE_FIELDS = [
      'imagenes',
      'imagenesIngreso',
      'imagenesTerminado',
      'diagnosticoImagenes',
    ] as const;

    const jobs = await this.prisma.workshopJob.findMany({
      select: { id: true, ...Object.fromEntries(IMAGE_FIELDS.map((f) => [f, true])), fotoTablero: true },
    });

    let converted = 0;
    for (const job of jobs) {
      const data: any = {};

      for (const field of IMAGE_FIELDS) {
        const list = (job[field] as string[]) || [];
        if (!Array.isArray(list) || list.length === 0) continue;
        const next: string[] = [];
        let changed = false;
        for (const url of list) {
          const newUrl = await convertImageFileToWebp(url);
          if (newUrl !== url) changed = true;
          if (newUrl !== url) converted++;
          next.push(newUrl);
        }
        if (changed) data[field] = next;
      }

      if (job.fotoTablero && NON_WEBP_EXT_RE.test(job.fotoTablero)) {
        const newUrl = await convertImageFileToWebp(job.fotoTablero);
        if (newUrl !== job.fotoTablero) {
          data.fotoTablero = newUrl;
          converted++;
        }
      }

      if (Object.keys(data).length > 0) {
        await this.prisma.workshopJob.update({ where: { id: job.id }, data });
      }
    }

    if (converted > 0) {
      console.log(
        `[workshop-images] Migración WebP: ${converted} foto(s) convertida(s) y original(es) eliminado(s)`,
      );
    }
  }

  // ─────────────────────────────────────────────
  // LOGO DEL TALLER (máx 300x300 px / 300 KB)
  // ─────────────────────────────────────────────

  async uploadLogo(workshopId: string, file: Express.Multer.File) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { id: workshopId },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');

    const discard = async () => {
      try {
        await unlink(join(UPLOAD_LOGOS_DIR, file.filename));
      } catch {
        // ya no existe
      }
    };

    if (file.size > MAX_LOGO_BYTES) {
      await discard();
      throw new BadRequestException(
        `El logo no puede pesar más de ${MAX_LOGO_BYTES / 1024} KB`,
      );
    }

    const dims = getImageDimensions(await readFile(file.path));
    if (!dims) {
      await discard();
      throw new BadRequestException('No se pudo leer la imagen del logo');
    }
    if (dims.width > MAX_LOGO_DIMENSION || dims.height > MAX_LOGO_DIMENSION) {
      await discard();
      throw new BadRequestException(
        `El logo debe medir máximo ${MAX_LOGO_DIMENSION}x${MAX_LOGO_DIMENSION} px (recibido ${dims.width}x${dims.height})`,
      );
    }

    // Eliminar logo anterior
    if (workshop.imageUrl) {
      try {
        await unlink(join(UPLOAD_LOGOS_DIR, imageKey(workshop.imageUrl)));
      } catch {
        // el logo anterior ya no existe
      }
    }

    const baseUrl = process.env.APP_URL || 'http://localhost:3004';
    const url = `${baseUrl}/uploads/logos/${file.filename}`;

    await this.prisma.workshop.update({
      where: { id: workshopId },
      data: { imageUrl: url },
    });

    return { url, width: dims.width, height: dims.height };
  }

  async removeLogo(workshopId: string) {
    const workshop = await this.prisma.workshop.findUnique({
      where: { id: workshopId },
    });
    if (!workshop) throw new NotFoundException('Taller no encontrado');

    if (workshop.imageUrl) {
      try {
        await unlink(join(UPLOAD_LOGOS_DIR, imageKey(workshop.imageUrl)));
      } catch {
        // el archivo ya no existe
      }
    }

    await this.prisma.workshop.update({
      where: { id: workshopId },
      data: { imageUrl: null },
    });

    return { success: true };
  }

  // ─────────────────────────────────────────────
  // REPORT GENERATION (BENTO PDF HTML)
  // ─────────────────────────────────────────────

  async generateJobReport(workshopId: string, jobId: string, role?: string): Promise<string> {
    if (role === MECHANIC_ROLE) throw new ForbiddenException('Un mecánico no puede generar reportes');
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: {
        workshop: true,
        logs: { orderBy: { createdAt: 'desc' } },
        partNeeds: { include: { inventoryItem: true } },
      },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId)
      throw new ForbiddenException('Sin permiso');

    const esc = (v: any) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const accent = (job.workshop.colorPrimario as string) || '#10b981';

    const resolvePartUnitPrice = (pn: any): number | null => {
      if (pn.precioUnitario != null) return Number(pn.precioUnitario);
      if (pn.inventoryItem?.precioUnitario != null) {
        return Number(pn.inventoryItem.precioUnitario);
      }
      return null;
    };

    const partNeeds = (job.partNeeds || [])
      .map((pn) => {
        const unit = resolvePartUnitPrice(pn);
        const lineTotal = unit != null ? unit * pn.cantidad : null;
        return `
      <tr>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#0f172a;font-weight:500;">${esc(pn.nombre)}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:center;font-size:12px;color:#334155;">${pn.cantidad}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:11px;color:#64748b;">
          <span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${pn.esInsumo ? '#f3e8ff' : '#eff6ff'};color:${pn.esInsumo ? '#7e22ce' : '#1d4ed8'};font-weight:600;font-size:10px;">
            ${pn.esInsumo ? 'Insumo' : 'Repuesto'}
          </span>
        </td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;color:#334155;">${unit != null ? `$${unit.toFixed(2)}` : '—'}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:700;color:#0f172a;">${lineTotal != null ? `$${lineTotal.toFixed(2)}` : '—'}</td>
      </tr>
    `;
      })
      .join('');

    const totalManoObra = Number(job.precioManoObra) || 0;

    const tipoTrabajo = job.tipoTrabajo as any;
    const tipoTrabajoCategorias: string[] = tipoTrabajo
      ? (tipoTrabajo.categorias || [])
      : [];
    const tipoTrabajoOtro: string = tipoTrabajo?.otro || '';
    const tipoTrabajoEtiquetas = [
      ...tipoTrabajoCategorias,
      ...(tipoTrabajoOtro ? [tipoTrabajoOtro] : []),
    ];
    const tipoTrabajoBadgesHtml = tipoTrabajoEtiquetas
      .map(
        (t) => `
      <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:#fef3c7;border:1px solid #fcd34d;font-size:11px;font-weight:600;color:#92400e;margin:0 4px 4px 0;">${esc(t)}</span>
    `,
      )
      .join('');

    const servicios = (job.serviciosRealizados as any[]) || [];
    const serviciosRows = servicios
      .map(
        (s) => `
      <tr>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#0f172a;">${esc(s.nombre || '-')}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:600;color:#0f172a;">$${(Number(s.precio) || 0).toFixed(2)}</td>
      </tr>
    `,
      )
      .join('');

    const totalRepuestos = (job.partNeeds || []).reduce((sum, pn) => {
      const unit = resolvePartUnitPrice(pn);
      if (unit != null) return sum + unit * pn.cantidad;
      return sum;
    }, 0);
    const precioServicioLegacy =
      job.precioServicio != null ? Number(job.precioServicio) : 0;
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : precioServicioLegacy;
    const totalCostos = totalServicios + totalRepuestos + totalManoObra;
    const pdfModoServicioHoras =
      ((job.workshop as any).pdfModoServicioHoras as string) || 'DESGLOSADO';
    const totalServicioYHoras = totalServicios + totalManoObra;
    const filasServicioYHorasHtml =
      pdfModoServicioHoras === 'COMBINADO'
        ? `<tr>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#334155;">Servicio y horas de trabajo</td>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:600;">${totalServicioYHoras > 0 ? `$${totalServicioYHoras.toFixed(2)}` : '—'}</td>
              </tr>`
        : `<tr>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#334155;">${servicios.length ? `Valor del servicio (${servicios.length})` : 'Valor del servicio'}</td>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:600;">${totalServicios > 0 ? `$${totalServicios.toFixed(2)}` : '—'}</td>
              </tr>
              <tr>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#334155;">Horas de trabajo (Mano de obra)</td>
                <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:600;">${totalManoObra > 0 ? `$${totalManoObra.toFixed(2)}` : '—'}</td>
              </tr>`;

    const STAGE_LABELS: Record<string, string> = {
      INGRESANDO: 'Inicial',
      CHECK_INICIAL: 'Check Inicial',
      COTIZACION: 'Cotización',
      TRABAJANDO: 'Trabajando',
      TERMINADO: 'Revisión',
      FINALIZADO: 'Finalizado',
    };

    const logs = (job.logs || [])
      .map(
        (log) => `
      <div style="display:flex;gap:10px;align-items:flex-start;padding:7px 10px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0;margin-bottom:6px;">
        <span style="width:8px;height:8px;border-radius:999px;background:${accent};margin-top:5px;flex-shrink:0;"></span>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
            <strong style="font-size:11px;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;">${esc(STAGE_LABELS[log.estado] || log.estado)}</strong>
            <span style="font-size:10px;color:#64748b;">${new Date(log.createdAt).toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}</span>
          </div>
          ${log.firmaUsuarioNombre ? `<p style="font-size:10px;color:#475569;margin:2px 0 0 0;">Responsable: <strong>${esc(log.firmaUsuarioNombre)}</strong>${log.firmaUsuarioRol ? ` (${esc(log.firmaUsuarioRol)})` : ''}</p>` : ''}
          ${log.observaciones ? `<p style="font-size:11px;color:#64748b;margin:2px 0 0 0;">${esc(log.observaciones)}</p>` : ''}
        </div>
      </div>
    `,
      )
      .join('');

    const embedReportImage = async (url: string): Promise<string> => {
      try {
        const name = imageKey(url);
        const data = await readFile(join(UPLOAD_IMAGES_DIR, name));
        const ext = extname(name).toLowerCase();
        const mime =
          ext === '.png'
            ? 'image/png'
            : ext === '.gif'
              ? 'image/gif'
              : ext === '.webp'
                ? 'image/webp'
                : 'image/jpeg';
        return `data:${mime};base64,${data.toString('base64')}`;
      } catch {
        return url;
      }
    };

    const renderImages = (urls: any) =>
      Promise.all(
        ((urls || []) as string[]).map(async (url) => {
          const src = await embedReportImage(url);
          return `<img src="${src}" style="width:100%;height:110px;object-fit:cover;border-radius:10px;border:1px solid #e2e8f0;" />`;
        }),
      );

    const embedLogo = async (): Promise<string> => {
      const url = job.workshop.imageUrl;
      if (!url) return '';
      try {
        const name = imageKey(url);
        const data = await readFile(join(UPLOAD_LOGOS_DIR, name));
        const ext = extname(name).toLowerCase();
        const mime =
          ext === '.png'
            ? 'image/png'
            : ext === '.gif'
              ? 'image/gif'
              : ext === '.webp'
                ? 'image/webp'
                : 'image/jpeg';
        return `data:${mime};base64,${data.toString('base64')}`;
      } catch {
        return url;
      }
    };

    const logoSrc = await embedLogo();
    const logoHtml = logoSrc
      ? `<img src="${logoSrc}" alt="Logo" style="width:56px;height:56px;object-fit:contain;border-radius:12px;border:1px solid #e2e8f0;background:#fff;padding:4px;" />`
      : '';

    const embedFotoTablero = async (): Promise<string> => {
      const url = job.fotoTablero;
      if (!url) return '';
      return embedReportImage(url);
    };
    const fotoTableroSrc = await embedFotoTablero();

    const imagenes = (await renderImages(job.imagenes)).join('');
    const imagenesTerminado = (
      await renderImages(job.imagenesTerminado)
    ).join('');
    const imagenesDiagnostico = (
      await renderImages(job.diagnosticoImagenes)
    ).join('');
    const imagenesIngreso = (
      await renderImages(job.imagenesIngreso)
    ).join('');

    const subtotal = totalCostos;
    let descuentoMonto = 0;
    if (job.descuentoTipo === 'PORCENTAJE') {
      descuentoMonto = subtotal * ((Number(job.descuentoValor) || 0) / 100);
    } else if (job.descuentoTipo === 'FIJO') {
      descuentoMonto = Math.min(subtotal, Number(job.descuentoValor) || 0);
    }
    const baseImponible = Math.max(0, subtotal - descuentoMonto);
    const ivaMonto = job.aplicaIva
      ? baseImponible * ((Number(job.porcentajeIva) || 13) / 100)
      : 0;
    const totalFinalUsd = baseImponible + ivaMonto;

    // Tipo de cambio oficial BCB (Banco Central de Bolivia)
    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateBcb = Number(job.tipoCambioAplicado) || rateInfo.oficial || 6.96;
    const totalFinalBob = Math.round(totalFinalUsd * rateBcb * 100) / 100;

    const mecanicosNombres = ((job.mecanicosAsignados as any[]) || [])
      .map((m) => m.nombre)
      .filter(Boolean);

    const fuelSteps = ['EMPTY', '1/4', '1/2', '3/4', 'FULL'];
    const fuelIdx = job.nivelCombustible ? fuelSteps.indexOf(job.nivelCombustible) : -1;
    const fuelPills = fuelSteps
      .map((f, idx) => {
        const active = idx === fuelIdx;
        return `<span style="padding:2px 7px;border-radius:6px;font-size:10px;font-weight:700;${
          active
            ? `background:${accent};color:#ffffff;`
            : 'background:#f1f5f9;color:#64748b;'
        }">${f === 'EMPTY' ? 'E' : f === 'FULL' ? 'F' : f}</span>`;
      })
      .join('');

    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Reporte Bento - ${esc(job.marca)} ${esc(job.modelo)} ${esc(job.placa || '')}</title>
      <style>
        * { box-sizing: border-box; }
        body {
          font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
          margin: 0;
          padding: 24px;
          background: #f8fafc;
          color: #0f172a;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .bento-wrap { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
        .bento-row { display: grid; grid-template-columns: repeat(12, 1fr); gap: 12px; }
        .card {
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          padding: 16px;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        .card-muted { background: #f8fafc; }
        .kicker { font-size: 10px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; margin: 0 0 8px 0; }
        .col-12 { grid-column: span 12; }
        .col-8 { grid-column: span 8; }
        .col-7 { grid-column: span 7; }
        .col-6 { grid-column: span 6; }
        .col-5 { grid-column: span 5; }
        .col-4 { grid-column: span 4; }
        .photo-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        @media (max-width: 680px) {
          .col-8, .col-7, .col-6, .col-5, .col-4 { grid-column: span 12; }
        }
        @media print {
          @page { size: A4; margin: 10mm; }
          body { padding: 0; background: #ffffff; }
          .card { box-shadow: none; }
        }
      </style>
    </head>
    <body>
      <div class="bento-wrap">
        <!-- HEADER BENTO -->
        <div class="card" style="border-top: 4px solid ${accent}; display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:14px;">
            ${logoHtml}
            <div>
              <h1 style="font-size:20px; font-weight:800; margin:0; color:#0f172a;">${esc(job.workshop.nombre)}</h1>
              <p style="font-size:12px; color:#64748b; margin:3px 0 0 0;">${esc(job.workshop.direccion)} · Tel: ${esc(job.workshop.telefono)}</p>
            </div>
          </div>
          <div style="text-align:right;">
            <span style="display:inline-block; padding:4px 10px; border-radius:999px; background:${accent}18; color:${accent}; font-size:10px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase;">
              ${esc(STAGE_LABELS[job.estado] || job.estado)}
            </span>
            <p style="font-size:11px; color:#64748b; margin:6px 0 0 0;">
              Ingreso: ${new Date(job.createdAt).toLocaleDateString('es-BO', { day: '2-digit', month: 'short', year: 'numeric' })}
            </p>
            ${job.placa ? `<p style="font-size:13px; font-weight:800; font-family:ui-monospace,monospace; color:#0f172a; margin:3px 0 0 0;">PLACA: ${esc(job.placa)}</p>` : ''}
          </div>
        </div>

        <!-- ROW 1: VEHÍCULO + CLIENTE + RESUMEN ECONÓMICO HERO -->
        <div class="bento-row">
          <div class="card col-5">
            <p class="kicker">Vehículo e Ingreso</p>
            <h2 style="font-size:17px; font-weight:800; margin:0; color:#0f172a;">${esc(job.marca)} ${esc(job.modelo)} <span style="font-weight:500;color:#64748b;">${job.anio}</span></h2>
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
              ${job.placa ? `<span style="padding:3px 8px;background:#f1f5f9;border-radius:6px;font-size:11px;font-family:ui-monospace,monospace;font-weight:700;">${esc(job.placa)}</span>` : ''}
              ${job.kilometraje ? `<span style="padding:3px 8px;background:#f1f5f9;border-radius:6px;font-size:11px;font-family:ui-monospace,monospace;">${job.kilometraje.toLocaleString()} km</span>` : ''}
              <span style="padding:3px 8px;background:#f1f5f9;border-radius:6px;font-size:11px;">${job.origen === 'COTIZACION' ? 'Cotización' : 'Ingreso Directo'}</span>
            </div>
            <div style="margin-top:10px;">
              <p style="font-size:10px;font-weight:700;color:#64748b;margin:0 0 4px 0;text-transform:uppercase;">Combustible al ingreso</p>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">${fuelPills}</div>
            </div>
            ${fotoTableroSrc ? `<div style="margin-top:10px;"><p style="font-size:10px;color:#64748b;margin:0 0 4px 0;">Foto del panel / odómetro:</p><img src="${fotoTableroSrc}" style="width:100%;max-height:90px;object-fit:cover;border-radius:10px;border:1px solid #e2e8f0;" /></div>` : ''}
          </div>

          <div class="card col-3" style="grid-column: span 3;">
            <p class="kicker">Cliente & Equipo</p>
            <p style="font-size:14px; font-weight:700; margin:0; color:#0f172a;">${esc(job.clienteNombre)}</p>
            ${job.clienteTelefono ? `<p style="font-size:12px; color:#64748b; margin:3px 0 0 0;">${esc(job.clienteTelefono)}</p>` : ''}
            <div style="margin-top:10px;padding-top:10px;border-top:1px solid #f1f5f9;">
              <p style="font-size:10px;font-weight:700;color:#64748b;margin:0 0 3px 0;text-transform:uppercase;">Autorización</p>
              <span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;${
                job.cotizacionConfirmada || job.autorizacionEstado === 'APROBADO'
                  ? 'background:#dcfce7;color:#166534;'
                  : 'background:#f1f5f9;color:#475569;'
              }">
                ${job.cotizacionConfirmada || job.autorizacionEstado === 'APROBADO' ? 'Confirmada por cliente' : 'Directa'}
              </span>
            </div>
            ${
              mecanicosNombres.length > 0
                ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #f1f5f9;">
                     <p style="font-size:10px;font-weight:700;color:#64748b;margin:0 0 3px 0;text-transform:uppercase;">Mecánicos</p>
                     <p style="font-size:11px;color:#334155;margin:0;">${esc(mecanicosNombres.join(', '))}</p>
                   </div>`
                : ''
            }
          </div>

          <div class="card col-4" style="background:linear-gradient(135deg, ${accent}14 0%, #ffffff 100%); border-color:${accent}40; display:flex; flex-direction:column; justify-content:space-between;">
            <div>
              <p class="kicker" style="color:${accent};">Total a Pagar (BCB)</p>
              <p style="font-size:26px; font-weight:900; margin:0; color:#0f172a; line-height:1.1;">$${totalFinalUsd.toFixed(2)} <span style="font-size:12px;font-weight:700;color:#64748b;">USD</span></p>
              <p style="font-size:18px; font-weight:800; margin:4px 0 0 0; color:#059669;">Bs. ${totalFinalBob.toFixed(2)}</p>
              <p style="font-size:10px; color:#64748b; margin:4px 0 0 0;">Tipo de cambio oficial BCB: <strong>${rateBcb.toFixed(2)} Bs/USD</strong></p>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11px;">
              <div><span style="color:#64748b;">Serv.+MO:</span> <strong>$${(totalServicios + totalManoObra).toFixed(2)}</strong></div>
              <div style="text-align:right;"><span style="color:#64748b;">Piezas:</span> <strong>$${totalRepuestos.toFixed(2)}</strong></div>
            </div>
          </div>
        </div>

        <!-- ROW 2: PROBLEMA + CHECK / DIAGNÓSTICO + TRAZABILIDAD DEL TRABAJO -->
        <div class="bento-row">
          <div class="card col-6" style="background:#fffbeb; border-color:#fde68a;">
            <p class="kicker" style="color:#92400e;">Problema Reportado en Inicial</p>
            <p style="font-size:13px; margin:0; color:#451a03; line-height:1.45;">${esc(job.problema)}</p>
            ${tipoTrabajoBadgesHtml ? `<div style="margin-top:10px;">${tipoTrabajoBadgesHtml}</div>` : ''}
          </div>
          <div class="card col-6" style="background:#f0fdf4; border-color:#bbf7d0;">
            <p class="kicker" style="color:#166534;">Check Inicial y Trabajo Realizado</p>
            ${job.diagnosticoMecanico ? `<p style="font-size:12px; margin:0 0 8px 0; color:#14532d;"><strong>Diagnóstico Check:</strong> ${esc(job.diagnosticoMecanico)}</p>` : ''}
            ${(job as any).descripcionTrabajo ? `<p style="font-size:12px; margin:0; color:#14532d;"><strong>Detalle del trabajo:</strong> ${esc((job as any).descripcionTrabajo)}</p>` : ''}
            ${!job.diagnosticoMecanico && !(job as any).descripcionTrabajo ? '<p style="font-size:12px; color:#64748b; margin:0;">Sin anotaciones técnicas adicionales.</p>' : ''}
          </div>
        </div>

        <!-- ROW 3: SERVICIOS + DESGLOSE ECONÓMICO -->
        <div class="bento-row">
          ${
            serviciosRows
              ? `<div class="card col-6">
                  <p class="kicker">Servicios Realizados</p>
                  <table style="width:100%; border-collapse:collapse;">
                    <thead><tr style="border-bottom:1px solid #e2e8f0;">
                      <th style="padding:6px 10px;text-align:left;font-size:10px;color:#64748b;text-transform:uppercase;">Servicio</th>
                      <th style="padding:6px 10px;text-align:right;font-size:10px;color:#64748b;text-transform:uppercase;">Precio</th>
                    </tr></thead>
                    <tbody>${serviciosRows}</tbody>
                  </table>
                </div>`
              : ''
          }
          <div class="card ${serviciosRows ? 'col-6' : 'col-12'}">
            <p class="kicker">Resumen Contable</p>
            <table style="width:100%; border-collapse:collapse;">
              <tbody>
                ${filasServicioYHorasHtml}
                <tr>
                  <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#334155;">Repuestos e Insumos</td>
                  <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:600;">${totalRepuestos > 0 ? `$${totalRepuestos.toFixed(2)}` : '—'}</td>
                </tr>
                <tr style="background:#f8fafc;">
                  <td style="padding:7px 10px;font-size:12px;font-weight:700;">Subtotal</td>
                  <td style="padding:7px 10px;text-align:right;font-size:12px;font-family:ui-monospace,monospace;font-weight:700;">$${subtotal.toFixed(2)}</td>
                </tr>
                ${
                  descuentoMonto > 0
                    ? `<tr>
                        <td style="padding:7px 10px;font-size:12px;color:#dc2626;">Descuento (${job.descuentoTipo === 'PORCENTAJE' ? `${job.descuentoValor}%` : 'Fijo'})</td>
                        <td style="padding:7px 10px;text-align:right;font-size:12px;font-family:ui-monospace,monospace;color:#dc2626;">-$${descuentoMonto.toFixed(2)}</td>
                      </tr>`
                    : ''
                }
                ${
                  job.aplicaIva
                    ? `<tr>
                        <td style="padding:7px 10px;font-size:12px;">IVA (${Number(job.porcentajeIva || 13)}%)</td>
                        <td style="padding:7px 10px;text-align:right;font-size:12px;font-family:ui-monospace,monospace;">+$${ivaMonto.toFixed(2)}</td>
                      </tr>`
                    : `<tr>
                        <td style="padding:5px 10px;font-size:11px;color:#94a3b8;">Tratamiento fiscal</td>
                        <td style="padding:5px 10px;text-align:right;font-size:11px;color:#94a3b8;">Sin IVA</td>
                      </tr>`
                }
                <tr style="background:${accent}14;">
                  <td style="padding:9px 10px;font-size:13px;font-weight:800;color:${accent};">TOTAL USD</td>
                  <td style="padding:9px 10px;text-align:right;font-size:14px;font-weight:800;font-family:ui-monospace,monospace;color:${accent};">$${totalFinalUsd.toFixed(2)}</td>
                </tr>
                <tr style="background:#ecfdf5;">
                  <td style="padding:9px 10px;font-size:13px;font-weight:800;color:#065f46;">TOTAL BOB (T.C. BCB ${rateBcb.toFixed(2)})</td>
                  <td style="padding:9px 10px;text-align:right;font-size:14px;font-weight:800;font-family:ui-monospace,monospace;color:#065f46;">Bs. ${totalFinalBob.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- ROW 4: PIEZAS E INSUMOS (PRECIO UNITARIO Y TOTAL) -->
        ${
          job.partNeeds && job.partNeeds.length > 0
            ? `<div class="card">
                <p class="kicker">Detalle de Repuestos e Insumos (Precio Unitario y Total)</p>
                <table style="width:100%; border-collapse:collapse;">
                  <thead><tr style="border-bottom:1px solid #e2e8f0;background:#f8fafc;">
                    <th style="padding:7px 10px;text-align:left;font-size:10px;color:#64748b;text-transform:uppercase;">Pieza / Insumo</th>
                    <th style="padding:7px 10px;text-align:center;font-size:10px;color:#64748b;text-transform:uppercase;">Cant.</th>
                    <th style="padding:7px 10px;text-align:left;font-size:10px;color:#64748b;text-transform:uppercase;">Tipo</th>
                    <th style="padding:7px 10px;text-align:right;font-size:10px;color:#64748b;text-transform:uppercase;">Precio U.</th>
                    <th style="padding:7px 10px;text-align:right;font-size:10px;color:#64748b;text-transform:uppercase;">Total</th>
                  </tr></thead>
                  <tbody>${partNeeds}</tbody>
                </table>
              </div>`
            : ''
        }

        <!-- ROW 5: EVIDENCIA FOTOGRÁFICA (3 DEL PROBLEMA + 3 SOLUCIONADO) -->
        ${
          imagenesDiagnostico || imagenesTerminado || imagenesIngreso || imagenes
            ? `<div class="bento-row">
                ${
                  imagenesDiagnostico
                    ? `<div class="card ${imagenesTerminado ? 'col-6' : 'col-12'}">
                        <p class="kicker">Fotos del Problema</p>
                        <div class="photo-grid-3">${imagenesDiagnostico}</div>
                      </div>`
                    : ''
                }
                ${
                  imagenesTerminado
                    ? `<div class="card ${imagenesDiagnostico ? 'col-6' : 'col-12'}">
                        <p class="kicker">Fotos del Problema Solucionado</p>
                        <div class="photo-grid-3">${imagenesTerminado}</div>
                      </div>`
                    : ''
                }
                ${
                  imagenesIngreso
                    ? `<div class="card col-6">
                        <p class="kicker">Fotos de Ingreso</p>
                        <div class="photo-grid-3">${imagenesIngreso}</div>
                      </div>`
                    : ''
                }
                ${
                  imagenes
                    ? `<div class="card col-6">
                        <p class="kicker">Otras Fotos del Trabajo</p>
                        <div class="photo-grid-3">${imagenes}</div>
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }

        <!-- ROW 6: TRAZABILIDAD + CONCLUSIONES Y FIRMAS -->
        <div class="bento-row">
          <div class="card col-7">
            <p class="kicker">Trazabilidad del Vehículo</p>
            ${logs || '<p style="font-size:12px;color:#64748b;margin:0;">Sin registros de etapas.</p>'}
          </div>
          <div class="card col-5" style="display:flex;flex-direction:column;gap:12px;">
            ${
              job.conclusionesEntrega
                ? `<div>
                    <p class="kicker">Conclusiones y Recomendaciones</p>
                    <p style="font-size:12px;color:#334155;margin:0;line-height:1.45;">${esc(job.conclusionesEntrega)}</p>
                   </div>`
                : ''
            }
            <div>
              <p class="kicker">Firmas de Conformidad</p>
              ${
                job.firmaIngreso || job.firmaDigital || job.autorizacionFirma
                  ? `<div style="display:flex;gap:12px;flex-wrap:wrap;">
                      ${job.firmaIngreso ? `<div><p style="font-size:10px;color:#64748b;margin:0 0 3px 0;">Ingreso</p><img src="${job.firmaIngreso}" style="height:64px;border:1px solid #e2e8f0;border-radius:8px;padding:4px;background:#fff;" /></div>` : ''}
                      ${job.autorizacionFirma ? `<div><p style="font-size:10px;color:#64748b;margin:0 0 3px 0;">Aprobación</p><img src="${job.autorizacionFirma}" style="height:64px;border:1px solid #e2e8f0;border-radius:8px;padding:4px;background:#fff;" /></div>` : ''}
                      ${job.firmaDigital ? `<div><p style="font-size:10px;color:#64748b;margin:0 0 3px 0;">Retiro</p><img src="${job.firmaDigital}" style="height:64px;border:1px solid #e2e8f0;border-radius:8px;padding:4px;background:#fff;" /></div>` : ''}
                    </div>`
                  : '<p style="font-size:11px;color:#94a3b8;margin:0;">Sin firmas digitales registradas.</p>'
              }
            </div>
          </div>
        </div>

        <div style="text-align:center; padding:6px 0;">
          <p style="font-size:10px; color:#94a3b8; margin:0;">
            RepuestoIA / AOSBolivia · Historial Técnico Automotriz · Generado el ${new Date().toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}
          </p>
        </div>
      </div>
    </body>
    </html>`;

    return html;
  }

  // ─────────────────────────────────────────────
  // CONFIRMACIÓN DE COTIZACIÓN, ARCHIVADO E HISTORIAL UNIVERSAL POR PLACA
  // ─────────────────────────────────────────────

  async confirmQuote(
    workshopId: string,
    jobId: string,
    confirmada: boolean,
    actor: { id: string; name: string; role?: string },
  ) {
    if (actor.role === MECHANIC_ROLE) {
      throw new ForbiddenException('Un mecánico no puede confirmar cotizaciones');
    }
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');

    if (!confirmada && job.autorizacionEstado === 'APROBADO') {
      const aprobadaPorCliente =
        !!job.autorizacionFirma ||
        (job.cotizacionConfirmadaPor || '').startsWith('Cliente (');
      if (aprobadaPorCliente) {
        throw new BadRequestException(
          'La cotización ya fue aprobada por el cliente y no se puede desmarcar.',
        );
      }
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.workshopJob.update({
        where: { id: jobId },
        data: {
          cotizacionConfirmada: confirmada,
          cotizacionConfirmadaPor: confirmada ? actor.name || actor.id : null,
          cotizacionConfirmadaEn: confirmada ? now : null,
          ...(confirmada && job.autorizacionEstado !== 'APROBADO'
            ? {
                autorizacionEstado: 'APROBADO',
                autorizacionDecididoEn: now,
              }
            : {}),
          ...(!confirmada && job.autorizacionEstado === 'APROBADO'
            ? {
                autorizacionEstado: job.autorizacionToken
                  ? 'PENDIENTE_APROBACION'
                  : 'SIN_SOLICITAR',
                autorizacionDecididoEn: null,
              }
            : {}),
        },
      });
      await tx.workshopJobLog.create({
        data: {
          jobId,
          estado: job.estado,
          observaciones: confirmada
            ? `Cotización confirmada por el cliente (registrado por ${actor.name || 'Jefe Mecánico'})`
            : `Confirmación de cotización desmarcada por ${actor.name || 'Jefe Mecánico'}`,
          firmaUsuarioId: actor.id,
          firmaUsuarioNombre: actor.name,
          firmaUsuarioRol: actor.role || 'JEFE_MECANICO',
        },
      });
      return res;
    });

    return updated;
  }

  async archiveJobFromCrm(workshopId: string, jobId: string, role?: string) {
    if (role === MECHANIC_ROLE) {
      throw new ForbiddenException('Un mecánico no puede archivar órdenes');
    }
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');
    if (job.estado !== 'FINALIZADO') {
      throw new BadRequestException('Solo se pueden sacar del CRM vehículos en estado FINALIZADO');
    }

    await this.saveVehicleHistorySnapshot(workshopId, jobId);

    return this.prisma.workshopJob.update({
      where: { id: jobId },
      data: { archivedFromCrm: true },
    });
  }

  private normalizePlaca(placa: string | null | undefined, jobId: string): string {
    const cleaned = (placa || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return cleaned || `SINPLACA-${jobId}`;
  }

  async saveVehicleHistorySnapshot(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: {
        workshop: true,
        logs: { orderBy: { createdAt: 'asc' } },
        partNeeds: { include: { inventoryItem: true } },
      },
    });
    if (!job || job.workshopId !== workshopId) return null;

    const pdfHtml = await this.generateJobReport(workshopId, jobId);
    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateBcb = Number(job.tipoCambioAplicado) || rateInfo.oficial || 6.96;

    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const totalManoObra = Number(job.precioManoObra) || 0;
    const piezasUsadas = (job.partNeeds || []).map((pn) => {
      const unit =
        pn.precioUnitario != null
          ? Number(pn.precioUnitario)
          : pn.inventoryItem?.precioUnitario != null
            ? Number(pn.inventoryItem.precioUnitario)
            : 0;
      return {
        nombre: pn.nombre,
        cantidad: pn.cantidad,
        esInsumo: pn.esInsumo,
        precioUnitario: unit,
        total: unit * pn.cantidad,
        yaUsado: pn.yaUsado,
      };
    });
    const totalRepuestos = piezasUsadas.reduce((s, p) => s + p.total, 0);
    const subtotal = totalServicios + totalManoObra + totalRepuestos;
    let descuentoMonto = 0;
    if (job.descuentoTipo === 'PORCENTAJE') {
      descuentoMonto = subtotal * ((Number(job.descuentoValor) || 0) / 100);
    } else if (job.descuentoTipo === 'FIJO') {
      descuentoMonto = Math.min(subtotal, Number(job.descuentoValor) || 0);
    }
    const base = Math.max(0, subtotal - descuentoMonto);
    const iva = job.aplicaIva ? base * ((Number(job.porcentajeIva) || 13) / 100) : 0;
    const totalUsd = Math.round((base + iva) * 100) / 100;
    const totalBob = Math.round(totalUsd * rateBcb * 100) / 100;

    const placaNormalizada = this.normalizePlaca(job.placa, job.id);
    const placaDisplay = job.placa ? job.placa.trim().toUpperCase() : null;

    const data = {
      workshopId: job.workshopId,
      workshopNombre: job.workshop.nombre,
      placa: placaDisplay,
      placaNormalizada,
      marca: job.marca,
      modelo: job.modelo,
      anio: job.anio,
      kilometraje: job.kilometraje,
      nivelCombustible: job.nivelCombustible,
      clienteNombre: job.clienteNombre,
      clienteTelefono: job.clienteTelefono,
      problema: job.problema,
      diagnosticoMecanico: job.diagnosticoMecanico,
      descripcionTrabajo: (job as any).descripcionTrabajo || null,
      conclusionesEntrega: job.conclusionesEntrega,
      tipoTrabajo: job.tipoTrabajo as any,
      trabajosRealizados: servicios as any,
      piezasUsadas: piezasUsadas as any,
      mecanicos: ((job.mecanicosAsignados as any[]) || []).map((m) => m.nombre).filter(Boolean) as any,
      fotosProblema: (job.diagnosticoImagenes || []) as any,
      fotosSolucionado: (job.imagenesTerminado || []) as any,
      fotoTablero: job.fotoTablero,
      trazabilidadLogs: (job.logs || []).map((l) => ({
        estado: l.estado,
        observaciones: l.observaciones,
        firmaUsuarioNombre: l.firmaUsuarioNombre,
        firmaUsuarioRol: l.firmaUsuarioRol,
        createdAt: l.createdAt,
      })) as any,
      totalUsd,
      totalBob,
      tipoCambioBcb: rateBcb,
      pdfHtml,
      fechaIngreso: job.createdAt,
      fechaFinalizado: new Date(),
    };

    return this.prisma.vehicleHistoryRecord.upsert({
      where: { jobId: job.id },
      create: { jobId: job.id, ...data },
      update: data,
    });
  }

  private async backfillFinalizedHistory() {
    try {
      const existing = await this.prisma.vehicleHistoryRecord.findMany({
        where: { jobId: { not: null } },
        select: { jobId: true },
      });
      const existingIds = existing.map((e) => e.jobId!).filter(Boolean);
      const missingJobs = await this.prisma.workshopJob.findMany({
        where: {
          estado: 'FINALIZADO',
          ...(existingIds.length > 0 ? { id: { notIn: existingIds } } : {}),
        },
        select: { id: true, workshopId: true },
        take: 30,
      });
      for (const mj of missingJobs) {
        await this.saveVehicleHistorySnapshot(mj.workshopId, mj.id).catch(() => null);
      }
    } catch {
      // best-effort backfill
    }
  }

  async getUniversalVehicleHistory(
    workshopId: string,
    query: { placa?: string; q?: string; scope?: string },
  ) {
    await this.backfillFinalizedHistory();

    const where: any = {};
    if (query.scope === 'mine') {
      where.workshopId = workshopId;
    }
    if (query.placa?.trim()) {
      const norm = query.placa.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      where.placaNormalizada = { contains: norm };
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      const norm = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
      where.OR = [
        { placaNormalizada: { contains: norm } },
        { placa: { contains: q, mode: 'insensitive' } },
        { marca: { contains: q, mode: 'insensitive' } },
        { modelo: { contains: q, mode: 'insensitive' } },
        { clienteNombre: { contains: q, mode: 'insensitive' } },
        { workshopNombre: { contains: q, mode: 'insensitive' } },
        { problema: { contains: q, mode: 'insensitive' } },
      ];
    }

    const records = await this.prisma.vehicleHistoryRecord.findMany({
      where,
      select: {
        id: true,
        jobId: true,
        workshopId: true,
        workshopNombre: true,
        placa: true,
        placaNormalizada: true,
        marca: true,
        modelo: true,
        anio: true,
        kilometraje: true,
        nivelCombustible: true,
        clienteNombre: true,
        clienteTelefono: true,
        problema: true,
        diagnosticoMecanico: true,
        descripcionTrabajo: true,
        conclusionesEntrega: true,
        tipoTrabajo: true,
        trabajosRealizados: true,
        piezasUsadas: true,
        mecanicos: true,
        fotosProblema: true,
        fotosSolucionado: true,
        fotoTablero: true,
        trazabilidadLogs: true,
        totalUsd: true,
        totalBob: true,
        tipoCambioBcb: true,
        fechaIngreso: true,
        fechaFinalizado: true,
      },
      orderBy: { fechaFinalizado: 'desc' },
      take: 200,
    });

    return records.map((r) => ({
      ...r,
      isOwnWorkshop: r.workshopId === workshopId,
      clienteTelefono: r.workshopId === workshopId ? r.clienteTelefono : null,
      totalUsd: r.totalUsd != null ? Number(r.totalUsd) : null,
      totalBob: r.totalBob != null ? Number(r.totalBob) : null,
      tipoCambioBcb: r.tipoCambioBcb != null ? Number(r.tipoCambioBcb) : null,
    }));
  }

  async getUniversalHistoryReport(
    workshopId: string,
    recordId: string,
    role?: string,
  ): Promise<string> {
    if (role === MECHANIC_ROLE) {
      throw new ForbiddenException('Un mecánico no puede visualizar reportes PDF');
    }
    const record = await this.prisma.vehicleHistoryRecord.findUnique({
      where: { id: recordId },
    });
    if (!record) throw new NotFoundException('Registro histórico no encontrado');
    // Si pertenece al taller actual y aún existe el job, regenerar o devolver el guardado
    if (record.pdfHtml) return record.pdfHtml;
    if (record.jobId && record.workshopId === workshopId) {
      return this.generateJobReport(workshopId, record.jobId, role);
    }
    throw new NotFoundException('PDF no disponible para este registro');
  }

  // ─────────────────────────────────────────────
  // WHATSAPP Y AUTORIZACIÓN DEL CLIENTE
  // ─────────────────────────────────────────────

  async sendDiagnosticApprovalWhatsApp(
    workshopId: string,
    jobId: string,
    userId: string,
    dto?: SendApprovalWhatsAppDto,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: { workshop: true, partNeeds: { include: { inventoryItem: true } } },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');
    if (!job.clienteTelefono) {
      throw new BadRequestException('El cliente no tiene un número de teléfono registrado');
    }

    // Generar token único con expiración
    const { token, expiresAt } = this.whatsAppService.generateApprovalToken();

    // Calcular costos presupuestados
    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const piezasCotizadas = (job.partNeeds || []).map((p) => {
      const unit =
        p.precioUnitario != null
          ? Number(p.precioUnitario)
          : p.inventoryItem?.precioUnitario != null
            ? Number(p.inventoryItem.precioUnitario)
            : null;
      return {
        nombre: p.nombre,
        cantidad: p.cantidad || 1,
        esInsumo: p.esInsumo,
        precioUnitario: unit,
      };
    });
    const totalRepuestos = piezasCotizadas.reduce(
      (sum, p) => sum + (p.precioUnitario || 0) * p.cantidad,
      0,
    );
    const totalManoObra = Number(job.precioManoObra) || 0;
    const totalEstimadoUsd = totalServicios + totalRepuestos + totalManoObra;

    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateBcb = rateInfo.oficial || 6.96;
    const totalEstimadoBob = Math.round(totalEstimadoUsd * rateBcb * 100) / 100;

    // Actualizar orden con token y estado pendiente de aprobación
    await this.prisma.workshopJob.update({
      where: { id: jobId },
      data: {
        autorizacionToken: token,
        autorizacionTokenExpira: expiresAt,
        autorizacionPresupuesto: totalEstimadoUsd,
        autorizacionEstado: 'PENDIENTE_APROBACION',
        tipoCambioAplicado: rateBcb,
        cotizacionConfirmada: false,
        cotizacionConfirmadaPor: null,
        cotizacionConfirmadaEn: null,
      },
    });

    return this.whatsAppService.sendDiagnosticApproval({
      workshopId,
      jobId,
      enviadoPorId: userId,
      clienteNombre: job.clienteNombre,
      clienteTelefono: job.clienteTelefono,
      vehiculo: `${job.marca} ${job.modelo} (${job.anio})`,
      placa: job.placa || undefined,
      diagnostico: job.diagnosticoMecanico || job.problema || 'Inspección técnica general',
      servicios: servicios.map((s) => ({ nombre: s.nombre, precio: Number(s.precio) || 0 })),
      piezas: piezasCotizadas,
      manoObra: totalManoObra,
      rateBcb,
      totalEstimadoUsd,
      totalEstimadoBob,
      token,
      appUrl: dto?.appUrl,
      workshopPhone:
        (job.workshop as any)?.whatsappNumero || job.workshop?.telefono,
    });
  }

  private async computeJobAccounting(job: any) {
    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const piezas = (job.partNeeds || []).map((p: any) => {
      const unit =
        p.precioUnitario != null
          ? Number(p.precioUnitario)
          : p.inventoryItem?.precioUnitario != null
            ? Number(p.inventoryItem.precioUnitario)
            : 0;
      return {
        nombre: p.nombre,
        cantidad: p.cantidad || 1,
        esInsumo: !!p.esInsumo,
        precioUnitario: unit,
      };
    });
    const totalRepuestos = piezas.reduce(
      (sum: number, p: any) => sum + (p.precioUnitario || 0) * p.cantidad,
      0,
    );
    const totalManoObra = Number(job.precioManoObra) || 0;
    const subtotal = totalServicios + totalRepuestos + totalManoObra;
    let descuentoMonto = 0;
    if (job.descuentoTipo === 'PORCENTAJE') {
      descuentoMonto = subtotal * ((Number(job.descuentoValor) || 0) / 100);
    } else if (job.descuentoTipo === 'FIJO') {
      descuentoMonto = Math.min(subtotal, Number(job.descuentoValor) || 0);
    }
    const base = Math.max(0, subtotal - descuentoMonto);
    const ivaMonto = job.aplicaIva ? base * ((Number(job.porcentajeIva) || 13) / 100) : 0;
    const totalFinalUsd = Math.round((base + ivaMonto) * 100) / 100;

    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateBcb = Number(job.tipoCambioAplicado) || rateInfo.oficial || 6.96;
    const totalFinalBob = Math.round(totalFinalUsd * rateBcb * 100) / 100;

    return {
      servicios: servicios.map((s) => ({ nombre: s.nombre, precio: Number(s.precio) || 0 })),
      piezas,
      totalServicios,
      totalRepuestos,
      totalManoObra,
      descuentoMonto,
      ivaMonto,
      totalFinalUsd,
      totalFinalBob,
      rateBcb,
    };
  }

  async getVehicleReadyWhatsAppPreview(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: { workshop: true, partNeeds: { include: { inventoryItem: true } } },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');

    const acc = await this.computeJobAccounting(job);
    const mensaje = this.whatsAppService.buildVehicleReadyAccountingMessage({
      clienteNombre: job.clienteNombre,
      vehiculo: `${job.marca} ${job.modelo} (${job.anio})`,
      placa: job.placa || undefined,
      tallerNombre: job.workshop.nombre,
      tallerDireccion: job.workshop.direccion,
      servicios: acc.servicios,
      piezas: acc.piezas,
      totalServicios: acc.totalServicios,
      totalManoObra: acc.totalManoObra,
      totalRepuestos: acc.totalRepuestos,
      descuentoMonto: acc.descuentoMonto,
      ivaMonto: acc.ivaMonto,
      totalPagarUsd: acc.totalFinalUsd,
      totalPagarBob: acc.totalFinalBob,
      rateBcb: acc.rateBcb,
      pdfModoServicioHoras: (job.workshop as any).pdfModoServicioHoras,
    });

    return {
      mensaje,
      clienteTelefono: job.clienteTelefono || '',
      totalUsd: acc.totalFinalUsd,
      totalBob: acc.totalFinalBob,
      rateBcb: acc.rateBcb,
    };
  }

  async sendVehicleReadyWhatsApp(
    workshopId: string,
    jobId: string,
    userId: string,
    dto?: SendPaymentWhatsAppDto,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: { workshop: true, partNeeds: { include: { inventoryItem: true } } },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');
    const telefono = dto?.clienteTelefono?.trim() || job.clienteTelefono;
    if (!telefono) {
      throw new BadRequestException('El cliente no tiene un número de teléfono registrado');
    }

    const acc = await this.computeJobAccounting(job);
    const defaultMensaje = this.whatsAppService.buildVehicleReadyAccountingMessage({
      clienteNombre: job.clienteNombre,
      vehiculo: `${job.marca} ${job.modelo} (${job.anio})`,
      placa: job.placa || undefined,
      tallerNombre: job.workshop.nombre,
      tallerDireccion: job.workshop.direccion,
      servicios: acc.servicios,
      piezas: acc.piezas,
      totalServicios: acc.totalServicios,
      totalManoObra: acc.totalManoObra,
      totalRepuestos: acc.totalRepuestos,
      descuentoMonto: acc.descuentoMonto,
      ivaMonto: acc.ivaMonto,
      totalPagarUsd: acc.totalFinalUsd,
      totalPagarBob: acc.totalFinalBob,
      rateBcb: acc.rateBcb,
      pdfModoServicioHoras: (job.workshop as any).pdfModoServicioHoras,
    });

    return this.whatsAppService.sendVehicleReady({
      workshopId,
      jobId,
      enviadoPorId: userId,
      clienteNombre: job.clienteNombre,
      clienteTelefono: telefono,
      vehiculo: `${job.marca} ${job.modelo}`,
      placa: job.placa || undefined,
      tallerNombre: job.workshop.nombre,
      tallerDireccion: job.workshop.direccion,
      totalPagarUsd: acc.totalFinalUsd,
      totalPagarBob: acc.totalFinalBob,
      workshopPhone:
        (job.workshop as any)?.whatsappNumero || job.workshop?.telefono,
      customMensaje: dto?.mensaje?.trim() || defaultMensaje,
    });
  }

  // Vista pública para el cliente desde WhatsApp
  async getJobByApprovalToken(token: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { autorizacionToken: token },
      include: {
        workshop: {
          select: {
            nombre: true,
            telefono: true,
            direccion: true,
            colorPrimario: true,
            imageUrl: true,
          },
        },
        partNeeds: true,
      },
    });

    if (!job) throw new NotFoundException('Enlace de aprobación no válido o inexistente.');

    const now = new Date();
    if (job.autorizacionTokenExpira && job.autorizacionTokenExpira < now && job.autorizacionEstado === 'PENDIENTE_APROBACION') {
      await this.prisma.workshopJob.update({
        where: { id: job.id },
        data: { autorizacionEstado: 'EXPIRADO' },
      });
      job.autorizacionEstado = 'EXPIRADO';
    }

    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateVenta = Number(job.tipoCambioAplicado) || rateInfo.oficial || 6.96;
    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const totalRepuestos = (job.partNeeds || []).reduce(
      (sum, p) => sum + Number(p.precioUnitario || 0) * (p.cantidad || 1),
      0,
    );
    const totalManoObra = Number(job.precioManoObra) || 0;
    const totalEstimadoUsd = totalServicios + totalRepuestos + totalManoObra;
    const totalEstimadoBob = totalEstimadoUsd * rateVenta;

    return {
      id: job.id,
      vehiculo: `${job.marca} ${job.modelo} (${job.anio})`,
      placa: job.placa,
      kilometraje: job.kilometraje,
      diagnosticoMecanico: job.diagnosticoMecanico || job.problema,
      diagnosticoImagenes: (job.diagnosticoImagenes as string[]) || [],
      servicios,
      piezas: job.partNeeds,
      manoObra: totalManoObra,
      totalEstimadoUsd,
      totalEstimadoBob,
      tipoCambioVenta: rateVenta,
      autorizacionEstado: job.autorizacionEstado,
      autorizacionTokenExpira: job.autorizacionTokenExpira,
      autorizacionDecididoEn: job.autorizacionDecididoEn,
      workshop: job.workshop,
    };
  }

  // Cliente aprueba o rechaza el presupuesto
  async decideJobApproval(
    token: string,
    dto: CustomerApprovalDecisionDto,
    ip: string,
    userAgent: string,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { autorizacionToken: token },
    });
    if (!job) throw new NotFoundException('Token no válido.');

    if (job.autorizacionEstado === 'APROBADO' || job.autorizacionEstado === 'RECHAZADO') {
      throw new ConflictException(
        `Este presupuesto ya fue ${job.autorizacionEstado === 'APROBADO' ? 'aprobado' : 'rechazado'} anteriormente el ${job.autorizacionDecididoEn ? new Date(job.autorizacionDecididoEn).toLocaleString('es-BO') : ''}.`,
      );
    }

    const now = new Date();
    if (job.autorizacionTokenExpira && job.autorizacionTokenExpira < now) {
      throw new BadRequestException('El enlace de aprobación ha expirado. Comuníquese con el taller.');
    }

    const nuevoEstado = dto.decision === 'APROBAR' ? 'APROBADO' : 'RECHAZADO';

    const updated = await this.prisma.workshopJob.update({
      where: { id: job.id },
      data: {
        autorizacionEstado: nuevoEstado,
        autorizacionDecididoEn: now,
        autorizacionIpCliente: ip,
        autorizacionUserAgent: userAgent,
        autorizacionFirma: dto.firma || undefined,
        autorizacionRechazoMotivo: dto.motivo || undefined,
        cotizacionConfirmada: nuevoEstado === 'APROBADO',
        ...(nuevoEstado === 'APROBADO'
          ? { cotizacionConfirmadaPor: 'Cliente (WhatsApp)', cotizacionConfirmadaEn: now }
          : {}),
      },
    });

    // Registrar en bitácora de auditoría
    await this.prisma.workshopJobLog.create({
      data: {
        jobId: job.id,
        estado: job.estado,
        observaciones: `Decisión del cliente: ${nuevoEstado} el presupuesto vía enlace web.${dto.motivo ? ` Motivo: ${dto.motivo}` : ''}`,
      },
    });

    return {
      ok: true,
      estado: nuevoEstado,
      decididoEn: now,
    };
  }

  // ─────────────────────────────────────────────
  // APROBACIÓN DEL CLIENTE DESDE SU CUENTA (app)
  // ─────────────────────────────────────────────

  /**
   * El taller solicita la aprobación del presupuesto: deja el job en
   * PENDIENTE_APROBACION para que el cliente lo vea en su app (seguimiento)
   * y decida con firma. No requiere teléfono ni WhatsApp.
   */
  async requestInAppApproval(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: { partNeeds: true, request: { select: { userId: true } } },
    });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');
    if (!job.request?.userId) {
      throw new BadRequestException(
        'Este vehículo no tiene un cliente con cuenta vinculada (no proviene de una solicitud del cliente). No se puede pedir aprobación desde la app.',
      );
    }

    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const totalRepuestos = (job.partNeeds || []).reduce(
      (sum, p) => sum + Number(p.precioUnitario || 0) * (p.cantidad || 1),
      0,
    );
    const totalManoObra = Number(job.precioManoObra) || 0;
    const totalEstimadoUsd = totalServicios + totalRepuestos + totalManoObra;

    const rateInfo = await this.exchangeRateService.getLatestRate();
    const rateBcb = rateInfo.oficial || 6.96;

    const updated = await this.prisma.workshopJob.update({
      where: { id: jobId },
      data: {
        autorizacionEstado: 'PENDIENTE_APROBACION',
        autorizacionPresupuesto: totalEstimadoUsd,
        tipoCambioAplicado: rateBcb,
        // Limpiar decisión anterior si se vuelve a solicitar
        autorizacionDecididoEn: null,
        autorizacionFirma: null,
        autorizacionRechazoMotivo: null,
        cotizacionConfirmada: false,
        cotizacionConfirmadaPor: null,
        cotizacionConfirmadaEn: null,
      },
    });

    return {
      ok: true,
      estado: updated.autorizacionEstado,
      totalEstimadoUsd,
      totalEstimadoBob: totalEstimadoUsd * rateBcb,
    };
  }

  /** El cliente ve el detalle del presupuesto pendiente en su app. */
  async getMyJobApproval(jobId: string, userId: string) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: {
        workshop: {
          select: { nombre: true, direccion: true, telefono: true },
        },
        request: { select: { userId: true } },
        partNeeds: true,
      },
    });
    if (!job || !job.request) throw new NotFoundException('Trabajo no encontrado');
    if (job.request.userId !== userId) {
      throw new ForbiddenException('No tienes acceso a este trabajo');
    }

    const servicios = (job.serviciosRealizados as any[]) || [];
    const totalServicios = servicios.length
      ? servicios.reduce((sum, s) => sum + (Number(s.precio) || 0), 0)
      : Number(job.precioServicio) || 0;
    const repuestos = (job.partNeeds || []).map((p) => ({
      nombre: p.nombre,
      cantidad: p.cantidad,
      esInsumo: p.esInsumo,
      precioUnitario: p.precioUnitario != null ? Number(p.precioUnitario) : null,
    }));
    const totalRepuestos = repuestos.reduce(
      (sum, p) => sum + (p.precioUnitario || 0) * p.cantidad,
      0,
    );
    const totalManoObra = Number(job.precioManoObra) || 0;
    const totalEstimadoUsd = totalServicios + totalRepuestos + totalManoObra;
    const rateVenta =
      Number(job.tipoCambioAplicado) ||
      (await this.exchangeRateService.getLatestRate()).oficial ||
      6.96;

    return {
      jobId: job.id,
      estado: job.estado,
      vehiculo: `${job.marca} ${job.modelo} ${job.anio}`,
      placa: job.placa,
      problema: job.problema,
      diagnostico: job.diagnosticoMecanico,
      workshop: job.workshop,
      autorizacionEstado: job.autorizacionEstado,
      autorizacionPresupuesto:
        job.autorizacionPresupuesto != null
          ? Number(job.autorizacionPresupuesto)
          : totalEstimadoUsd,
      autorizacionDecididoEn: job.autorizacionDecididoEn,
      autorizacionRechazoMotivo: job.autorizacionRechazoMotivo,
      autorizacionFirma: job.autorizacionFirma,
      servicios: servicios.map((s) => ({
        nombre: s.nombre,
        precio: Number(s.precio) || 0,
      })),
      repuestos,
      totalServicios,
      totalRepuestos,
      totalEstimadoUsd,
      tipoCambio: rateVenta,
      totalEstimadoBob: Math.round(totalEstimadoUsd * rateVenta * 100) / 100,
    };
  }

  /** El cliente aprueba o rechaza con firma desde su cuenta (app). */
  async decideMyJobApproval(
    jobId: string,
    userId: string,
    dto: CustomerApprovalDecisionDto,
    ip: string,
    userAgent: string,
  ) {
    const job = await this.prisma.workshopJob.findUnique({
      where: { id: jobId },
      include: { request: { select: { userId: true } } },
    });
    if (!job || !job.request) throw new NotFoundException('Trabajo no encontrado');
    if (job.request.userId !== userId) {
      throw new ForbiddenException('No tienes acceso a este trabajo');
    }

    if (job.autorizacionEstado === 'APROBADO' || job.autorizacionEstado === 'RECHAZADO') {
      throw new ConflictException(
        `Este presupuesto ya fue ${job.autorizacionEstado === 'APROBADO' ? 'aprobado' : 'rechazado'} anteriormente.`,
      );
    }

    const now = new Date();
    const nuevoEstado = dto.decision === 'APROBAR' ? 'APROBADO' : 'RECHAZADO';

    await this.prisma.workshopJob.update({
      where: { id: job.id },
      data: {
        autorizacionEstado: nuevoEstado,
        autorizacionDecididoEn: now,
        autorizacionIpCliente: ip,
        autorizacionUserAgent: userAgent,
        autorizacionFirma: dto.firma || undefined,
        autorizacionRechazoMotivo: dto.motivo || undefined,
        cotizacionConfirmada: nuevoEstado === 'APROBADO',
        ...(nuevoEstado === 'APROBADO'
          ? { cotizacionConfirmadaPor: 'Cliente (App)', cotizacionConfirmadaEn: now }
          : {}),
      },
    });

    await this.prisma.workshopJobLog.create({
      data: {
        jobId: job.id,
        estado: job.estado,
        observaciones: `Decisión del cliente: ${nuevoEstado} el presupuesto desde su app.${dto.motivo ? ` Motivo: ${dto.motivo}` : ''}`,
      },
    });

    return { ok: true, estado: nuevoEstado, decididoEn: now };
  }

  // ─────────────────────────────────────────────
  // EDICIÓN DE COSTO AL CLIENTE CON AUDITORÍA
  // ─────────────────────────────────────────────

  async updateJobCost(
    workshopId: string,
    jobId: string,
    user: { id: string; name: string; role?: string },
    dto: UpdateCostDto,
  ) {
    if (user.role && !['WORKSHOP', 'ADMIN', 'SUPERVISOR', 'CONTABILIDAD'].includes(user.role)) {
      throw new ForbiddenException('No tiene permisos para modificar el costo final.');
    }

    const job = await this.prisma.workshopJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Vehículo no encontrado');
    if (job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');
    if (job.estado === 'FINALIZADO') {
      throw new BadRequestException('No se puede modificar el costo de una orden ya finalizada.');
    }

    const precioAnterior = Number(job.precioServicio) || 0;
    const precioNuevo = dto.nuevoPrecio ?? dto.precioServicio ?? precioAnterior;

    const dataUpdate: any = { precioServicio: precioNuevo };
    if (dto.descuentoTipo !== undefined) dataUpdate.descuentoTipo = dto.descuentoTipo;
    if (dto.descuentoValor !== undefined) dataUpdate.descuentoValor = dto.descuentoValor;
    if (dto.aplicaIva !== undefined) dataUpdate.aplicaIva = dto.aplicaIva;
    if (dto.porcentajeIva !== undefined) dataUpdate.porcentajeIva = dto.porcentajeIva;

    const cambios: string[] = [];
    if (precioNuevo !== precioAnterior)
      cambios.push(`Precio servicio: $${precioAnterior} → $${precioNuevo}`);
    if (dto.descuentoTipo !== undefined && dto.descuentoTipo !== job.descuentoTipo)
      cambios.push(`Tipo descuento: ${job.descuentoTipo || 'ninguno'} → ${dto.descuentoTipo}`);
    if (dto.descuentoValor !== undefined && Number(dto.descuentoValor) !== Number(job.descuentoValor || 0))
      cambios.push(`Descuento: ${Number(job.descuentoValor || 0)} → ${Number(dto.descuentoValor)}`);
    if (dto.aplicaIva !== undefined && dto.aplicaIva !== job.aplicaIva)
      cambios.push(`IVA: ${job.aplicaIva ? 'sí' : 'no'} → ${dto.aplicaIva ? 'sí' : 'no'}`);
    if (dto.porcentajeIva !== undefined && Number(dto.porcentajeIva) !== Number(job.porcentajeIva || 13))
      cambios.push(`% IVA: ${Number(job.porcentajeIva || 13)} → ${Number(dto.porcentajeIva)}`);

    const justificacion = cambios.length
      ? `${dto.justificacion.trim()} (${cambios.join('; ')})`
      : dto.justificacion.trim();

    const [costAudit, updatedJob] = await this.prisma.$transaction([
      this.prisma.workshopJobCostAudit.create({
        data: {
          jobId,
          precioAnterior,
          precioNuevo,
          userId: user.id,
          userName: user.name || 'Usuario',
          justificacion,
        },
      }),
      this.prisma.workshopJob.update({
        where: { id: jobId },
        data: dataUpdate,
      }),
    ]);

    return {
      ok: true,
      precioAnterior,
      precioNuevo,
      justificacion: dto.justificacion,
      auditId: costAudit.id,
      presupuestoExcedido:
        job.autorizacionPresupuesto && precioNuevo > Number(job.autorizacionPresupuesto),
    };
  }

  async getJobCostAudits(workshopId: string, jobId: string) {
    const job = await this.prisma.workshopJob.findUnique({ where: { id: jobId } });
    if (!job || job.workshopId !== workshopId) throw new ForbiddenException('Sin permiso');

    return this.prisma.workshopJobCostAudit.findMany({
      where: { jobId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─────────────────────────────────────────────
  // SOLICITUDES Y SALIDAS DE ALMACÉN (MATERIALES)
  // ─────────────────────────────────────────────

  async createMaterialRequest(
    workshopId: string,
    jobId: string,
    user: { id: string; name: string },
    dto: CreateMaterialRequestDto,
  ) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: dto.inventoryItemId, workshopId },
    });
    if (!item) throw new NotFoundException('Item de inventario no encontrado');

    return this.prisma.workshopMaterialRequest.create({
      data: {
        workshopId,
        jobId,
        inventoryItemId: dto.inventoryItemId,
        servicioId: dto.servicioId,
        cantidad: dto.cantidad,
        justificacion: dto.justificacion,
        solicitadoPorId: user.id,
        solicitadoPor: user.name || 'Mecánico',
      },
      include: { inventoryItem: true },
    });
  }

  async listMaterialRequests(workshopId: string, jobId?: string) {
    const where: any = { workshopId };
    if (jobId) where.jobId = jobId;

    return this.prisma.workshopMaterialRequest.findMany({
      where,
      include: { inventoryItem: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveMaterialRequest(
    workshopId: string,
    requestId: string,
    user: { id: string; name: string; role?: string },
    dto: ApproveMaterialRequestDto,
  ) {
    // Solo el Jefe Mecánico o el Administrador (dueño) del taller aprueban/rechazan.
    // Nota: el dueño llega con role 'WORKSHOP' (sin workshopUserRole).
    if (user.role && !MATERIAL_APPROVER_ROLES.includes(user.role)) {
      throw new ForbiddenException(
        'Solo el Jefe Mecánico o el Administrador del taller puede aprobar solicitudes de material.',
      );
    }

    const req = await this.prisma.workshopMaterialRequest.findFirst({
      where: { id: requestId, workshopId },
      include: { inventoryItem: true, job: true },
    });
    if (!req) throw new NotFoundException('Solicitud de material no encontrada');
    if (req.estado !== 'PENDIENTE') {
      throw new ConflictException(`La solicitud ya se encuentra en estado ${req.estado}`);
    }

    // Rechazar: solo cambia el estado.
    if (dto.accion !== 'APROBAR') {
      return this.prisma.workshopMaterialRequest.update({
        where: { id: requestId },
        data: {
          estado: 'RECHAZADA',
          aprobadoPorId: user.id,
          aprobadoPor: user.name || 'Jefe de Taller',
          aprobadoEn: new Date(),
          justificacion: dto.motivo ? `${req.justificacion || ''} | Motivo rechazo: ${dto.motivo}` : req.justificacion,
        },
        include: { inventoryItem: true },
      });
    }

    // Aprobar: descuenta de inmediato del inventario general con trazabilidad.
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({
        where: { id: req.inventoryItemId },
      });
      if (!item) throw new NotFoundException('Item de inventario inexistente');

      if (item.stock < req.cantidad) {
        throw new BadRequestException(
          `Stock insuficiente en almacén. Disponible: ${item.stock}, Solicitado: ${req.cantidad}`,
        );
      }

      const stockNuevo = item.stock - req.cantidad;

      // 1. Descontar inventario general
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { stock: stockNuevo },
      });

      // 2. Registrar movimiento trazable
      await tx.inventoryMovement.create({
        data: {
          inventoryItemId: item.id,
          workshopId,
          tipo: 'SALIDA_ORDEN',
          cantidad: req.cantidad,
          stockAnterior: item.stock,
          stockNuevo,
          jobId: req.jobId,
          usuarioId: user.id,
          usuarioNombre: user.name || 'Jefe de Taller',
          motivo: `Aprobado para orden ${req.job.marca} ${req.job.modelo} (${req.job.placa || 'Sin placa'})`,
        },
      });

      // 3. Marcar como usado el partNeed vinculado (si existe) o crearlo, para que figure en la orden
      const existingPartNeed = await tx.jobPartNeed.findFirst({
        where: { jobId: req.jobId, inventoryItemId: item.id, yaUsado: false },
      });
      if (existingPartNeed) {
        await tx.jobPartNeed.update({
          where: { id: existingPartNeed.id },
          data: {
            yaUsado: true,
            yaUsadoEn: new Date(),
            usadoPorId: user.id,
            usadoPorNombre: user.name || 'Jefe de Taller',
          },
        });
      } else {
        await tx.jobPartNeed.create({
          data: {
            jobId: req.jobId,
            inventoryItemId: item.id,
            nombre: item.nombre,
            cantidad: req.cantidad,
            esInsumo: true,
            yaUsado: true,
            yaUsadoEn: new Date(),
            precioUnitario: item.precioUnitario,
            usadoPorId: user.id,
            usadoPorNombre: user.name || 'Jefe de Taller',
          },
        });
      }

      // 4. Actualizar la solicitud como aprobada y entregada (stock descontado)
      return tx.workshopMaterialRequest.update({
        where: { id: requestId },
        data: {
          estado: 'ENTREGADA',
          cantidadEntregada: req.cantidad,
          aprobadoPorId: user.id,
          aprobadoPor: user.name || 'Jefe de Taller',
          aprobadoEn: new Date(),
          entregadoPorId: user.id,
          entregadoPor: user.name || 'Jefe de Taller',
          entregadoEn: new Date(),
        },
        include: { inventoryItem: true },
      });
    });
  }

  async deliverMaterialRequest(
    workshopId: string,
    requestId: string,
    user: { id: string; name: string; role?: string },
    dto: DeliverMaterialRequestDto,
  ) {
    if (user.role && !['SUPERVISOR', 'INVENTARIO'].includes(user.role)) {
      throw new ForbiddenException(
        'Solo el Encargado de Almacén/Inventario puede registrar la entrega física de materiales.',
      );
    }

    const req = await this.prisma.workshopMaterialRequest.findFirst({
      where: { id: requestId, workshopId },
      include: { inventoryItem: true, job: true },
    });
    if (!req) throw new NotFoundException('Solicitud de material no encontrada');
    if (req.estado !== 'APROBADA') {
      throw new BadRequestException('Solo se pueden entregar materiales previamente aprobados.');
    }
    if (dto.cantidadEntregada > req.cantidad) {
      throw new BadRequestException(
        `La cantidad a entregar (${dto.cantidadEntregada}) no puede superar la autorizada (${req.cantidad}).`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({
        where: { id: req.inventoryItemId },
      });
      if (!item) throw new NotFoundException('Item de inventario inexistente');

      if (item.stock < dto.cantidadEntregada) {
        throw new BadRequestException(
          `Stock insuficiente en almacén. Disponible: ${item.stock}, Solicitado: ${dto.cantidadEntregada}`,
        );
      }

      const stockNuevo = item.stock - dto.cantidadEntregada;

      // 1. Descontar inventario
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { stock: stockNuevo },
      });

      // 2. Registrar movimiento trazable
      await tx.inventoryMovement.create({
        data: {
          inventoryItemId: item.id,
          workshopId,
          tipo: 'SALIDA_ORDEN',
          cantidad: dto.cantidadEntregada,
          stockAnterior: item.stock,
          stockNuevo,
          jobId: req.jobId,
          usuarioId: user.id,
          usuarioNombre: user.name || 'Almacenero',
          motivo: `Entrega para orden ${req.job.marca} ${req.job.modelo} (${req.job.placa || 'Sin placa'})`,
        },
      });

      // 3. Crear o actualizar JobPartNeed para que figure en la orden
      await tx.jobPartNeed.create({
        data: {
          jobId: req.jobId,
          inventoryItemId: item.id,
          nombre: item.nombre,
          cantidad: dto.cantidadEntregada,
          esInsumo: true,
          yaUsado: true,
          yaUsadoEn: new Date(),
          precioUnitario: item.precioUnitario,
          usadoPorId: user.id,
          usadoPorNombre: user.name || 'Almacenero',
        },
      });

      // 4. Actualizar estado de la solicitud
      return tx.workshopMaterialRequest.update({
        where: { id: requestId },
        data: {
          estado: 'ENTREGADA',
          cantidadEntregada: dto.cantidadEntregada,
          entregadoPorId: user.id,
          entregadoPor: user.name || 'Almacenero',
          entregadoEn: new Date(),
        },
        include: { inventoryItem: true },
      });
    });
  }

  // ─────────────────────────────────────────────
  // PLANTILLAS DE SERVICIOS CON INSUMOS PREDEFINIDOS
  // ─────────────────────────────────────────────

  async addSuggestedMaterialsToJob(
    workshopId: string,
    jobId: string,
    serviceId: string,
    user: { id: string; name: string },
  ) {
    const service = await this.prisma.workshopService.findFirst({
      where: { id: serviceId, workshopId },
    });
    if (!service) throw new NotFoundException('Servicio no encontrado');

    const sugeridos = (service.materialesSugeridos as any[]) || [];
    if (!sugeridos.length) {
      return { ok: true, mensaje: 'El servicio no tiene insumos predefinidos', agregados: 0 };
    }

    let agregados = 0;
    for (const mat of sugeridos) {
      if (mat.inventoryItemId) {
        await this.createMaterialRequest(workshopId, jobId, user, {
          inventoryItemId: mat.inventoryItemId,
          cantidad: Number(mat.cantidad) || 1,
          servicioId: service.id,
          justificacion: `Carga automática de insumo predefinido para servicio: ${service.nombre}`,
        });
        agregados++;
      }
    }

    return { ok: true, agregados };
  }

  // ─────────────────────────────────────────────
  // IMPORTACIÓN EXCEL DE INVENTARIO Y SERVICIOS
  // ─────────────────────────────────────────────

  getInventoryTemplate() {
    return this.excelImportService.generateInventoryTemplate();
  }

  getServicesTemplate() {
    return this.excelImportService.generateServicesTemplate();
  }

  previewInventoryImport(workshopId: string, buffer: Buffer) {
    return this.excelImportService.previewInventory(workshopId, buffer);
  }

  confirmInventoryImport(
    workshopId: string,
    userId: string,
    userName: string,
    items: InventoryPreviewItem[],
  ) {
    return this.excelImportService.confirmInventory(workshopId, userId, userName, items);
  }

  previewServicesImport(workshopId: string, buffer: Buffer) {
    return this.excelImportService.previewServices(workshopId, buffer);
  }

  confirmServicesImport(workshopId: string, services: ServicePreviewItem[]) {
    return this.excelImportService.confirmServices(workshopId, services);
  }

  // Tipo de cambio oficial BCB vigente
  async getExchangeRate() {
    const info = await this.exchangeRateService.getLatestRate();
    return {
      ...info,
      rate: info.oficial || 6.96,
      bcb: info.oficial || 6.96,
    };
  }
}

