import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import * as crypto from 'crypto';

export interface SendWhatsAppResult {
  exitoso: boolean;
  waMeUrl: string;
  mensaje: string;
  token?: string;
  respuestaApi?: string;
}

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) { }

  /**
   * Genera token criptográfico seguro para aprobación del cliente (expira en 72 horas)
   */
  generateApprovalToken(): { token: string; expiresAt: Date } {
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 horas
    return { token, expiresAt };
  }

  /**
   * Limpia número de teléfono quitando caracteres especiales y asegurando código de país Bolivia (591)
   */
  normalizePhone(phone: string): string {
    const clean = phone.replace(/[^0-9]/g, '');
    if (clean.length === 8) {
      return `591${clean}`;
    }
    return clean;
  }

  /**
   * Prepara y registra mensaje de WhatsApp para enviar diagnóstico y solicitud de aprobación
   */
  async sendDiagnosticApproval(params: {
    workshopId: string;
    jobId: string;
    enviadoPorId: string;
    clienteNombre: string;
    clienteTelefono: string;
    vehiculo: string;
    placa?: string;
    diagnostico: string;
    servicios: { nombre: string; precio: number }[];
    piezas?: { nombre: string; cantidad: number; esInsumo: boolean; precioUnitario: number | null }[];
    manoObra?: number;
    rateBcb?: number;
    totalEstimadoUsd: number;
    totalEstimadoBob: number;
    token: string;
    appUrl?: string;
    workshopPhone?: string;
  }): Promise<SendWhatsAppResult> {
    const baseAppUrl =
      params.appUrl ||
      this.config.get<string>('APP_URL') ||
      'http://localhost:3003';
    const linkAprobacion = `${baseAppUrl}/aprobacion/${params.token}`;

    const listaServicios = params.servicios.length
      ? params.servicios
        .map((s) => `• ${s.nombre}: $${Number(s.precio).toFixed(2)}`)
        .join('\n')
      : '• Revisión y servicio técnico';

    const listaPiezas =
      params.piezas && params.piezas.length > 0
        ? `\n🔩 *Repuestos e Insumos Cotizados:*\n${params.piezas
          .map((p) => {
            const unit = p.precioUnitario != null ? Number(p.precioUnitario) : null;
            const sub = unit != null ? unit * p.cantidad : null;
            return `• ${p.cantidad}x ${p.nombre}${p.esInsumo ? ' (Insumo)' : ''}: ${sub != null ? `$${sub.toFixed(2)} ($${unit!.toFixed(2)} c/u)` : 'Por definir'}`;
          })
          .join('\n')}\n`
        : '';

    const lineaManoObra =
      params.manoObra && params.manoObra > 0
        ? `\n👷 *Mano de Obra:* $${params.manoObra.toFixed(2)} USD\n`
        : '';

    const mensaje = `🔧 *Estimado/a ${params.clienteNombre}*, le saludamos de parte del taller.

Hemos realizado el check inicial de su vehículo *${params.vehiculo}*${params.placa ? ` (Placa: ${params.placa})` : ''}.

📋 *Diagnóstico Técnico:*
${params.diagnostico}

🛠️ *Servicios Presupuestados:*
${listaServicios}
${listaPiezas}${lineaManoObra}
💰 *Cotización Total:*
*$${params.totalEstimadoUsd.toFixed(2)} USD* (~*Bs. ${params.totalEstimadoBob.toFixed(2)}* al T.C. BCB ${(params.rateBcb || 6.96).toFixed(2)})

👉 *Por favor revise el detalle y confirme o rechace esta cotización en el siguiente enlace o respondiendo este mensaje:*
${linkAprobacion}

_El enlace tiene una validez de 72 horas._`;

    const telefonoNormalizado = this.normalizePhone(params.clienteTelefono);
    const waMeUrl = `https://wa.me/${telefonoNormalizado}?text=${encodeURIComponent(mensaje)}`;

    let exitoso = true;
    let respuestaApi = 'Enlace de WhatsApp generado correctamente';

    // Opcional: si existe un Webhook/API configurado en variables de entorno, se dispara
    const apiUrl = this.config.get<string>('WHATSAPP_API_URL');
    const apiToken = this.config.get<string>('WHATSAPP_API_TOKEN');

    if (apiUrl && apiToken) {
      try {
        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            phone: telefonoNormalizado,
            message: mensaje,
            ...(params.workshopPhone
              ? { from: this.normalizePhone(params.workshopPhone) }
              : {}),
          }),
        });
        if (!res.ok) {
          exitoso = false;
          respuestaApi = `Error HTTP ${res.status}: ${await res.text()}`;
        } else {
          respuestaApi = await res.text();
        }
      } catch (err: any) {
        exitoso = false;
        respuestaApi = `Fallo de conexión API: ${err.message}`;
      }
    }

    // Registrar en auditoría
    try {
      await this.prisma.whatsAppMessageLog.create({
        data: {
          workshopId: params.workshopId,
          jobId: params.jobId,
          destinatario: telefonoNormalizado,
          tipo: 'DIAGNOSTICO_AUTORIZACION',
          enviadoPorId: params.enviadoPorId,
          mensaje,
          exitoso,
          respuestaApi,
        },
      });
    } catch (e: any) {
      this.logger.error(`Error guardando whatsAppMessageLog: ${e.message}`);
    }

    return { exitoso, waMeUrl, mensaje, token: params.token, respuestaApi };
  }

  buildVehicleReadyAccountingMessage(params: {
    clienteNombre: string;
    vehiculo: string;
    placa?: string;
    tallerNombre: string;
    tallerDireccion: string;
    servicios: { nombre: string; precio: number }[];
    piezas: { nombre: string; cantidad: number; esInsumo: boolean; precioUnitario: number | null }[];
    totalServicios: number;
    totalManoObra: number;
    totalRepuestos: number;
    descuentoMonto: number;
    ivaMonto: number;
    totalPagarUsd: number;
    totalPagarBob: number;
    rateBcb: number;
    pdfModoServicioHoras?: string;
  }): string {
    const serviciosText = params.servicios.length
      ? params.servicios
        .map((s) => `  • ${s.nombre}: $${Number(s.precio).toFixed(2)}`)
        .join('\n')
      : params.totalServicios > 0
        ? `  • Servicio técnico general: $${params.totalServicios.toFixed(2)}`
        : '  • Sin cargos adicionales de servicio';

    const piezasText = params.piezas.length
      ? `\n🔩 *Repuestos e Insumos:*\n${params.piezas
        .map((p) => {
          const unit = p.precioUnitario != null ? Number(p.precioUnitario) : 0;
          const total = unit * p.cantidad;
          return `  • ${p.cantidad}x ${p.nombre}${p.esInsumo ? ' (Insumo)' : ''} — $${unit.toFixed(2)} c/u → *$${total.toFixed(2)}*`;
        })
        .join('\n')}\n`
      : '';

    const modoCombinado = params.pdfModoServicioHoras === 'COMBINADO';
    const bloqueManoObra = modoCombinado
      ? `👷 *Servicio y Mano de Obra:* $${(params.totalServicios + params.totalManoObra).toFixed(2)} USD\n`
      : params.totalManoObra > 0
        ? `👷 *Mano de Obra:* $${params.totalManoObra.toFixed(2)} USD\n`
        : '';

    const bloqueDescuento =
      params.descuentoMonto > 0
        ? `🏷️ *Descuento aplicado:* -$${params.descuentoMonto.toFixed(2)} USD\n`
        : '';
    const bloqueIva =
      params.ivaMonto > 0
        ? `🧾 *IVA (13%):* +$${params.ivaMonto.toFixed(2)} USD\n`
        : '';

    return `✅ *Estimado/a ${params.clienteNombre}*, le informamos que los trabajos en su vehículo *${params.vehiculo}*${params.placa ? ` (Placa: ${params.placa})` : ''} han sido *completados y revisados*.

📋 *DETALLE CONTABLE PARA PAGO Y RECOJO:*

🛠️ *Servicios:*
${serviciosText}
${piezasText}${bloqueManoObra}${bloqueDescuento}${bloqueIva}
💰 *TOTAL A CANCELAR:*
• En Dólares: *$${params.totalPagarUsd.toFixed(2)} USD*
• En Bolivianos (T.C. BCB ${params.rateBcb.toFixed(2)}): *Bs. ${params.totalPagarBob.toFixed(2)}*

🚗 *Su vehículo está listo para pago y retiro.*
📍 *Taller:* ${params.tallerNombre}
📌 *Dirección:* ${params.tallerDireccion}

¡Agradecemos su confianza!`;
  }

  /**
   * Prepara y registra mensaje de WhatsApp para notificar que el vehículo está listo para pago y entrega
   */
  async sendVehicleReady(params: {
    workshopId: string;
    jobId: string;
    enviadoPorId: string;
    clienteNombre: string;
    clienteTelefono: string;
    vehiculo: string;
    placa?: string;
    tallerNombre: string;
    tallerDireccion: string;
    totalPagarUsd?: number;
    totalPagarBob?: number;
    workshopPhone?: string;
    customMensaje?: string;
  }): Promise<SendWhatsAppResult> {
    const telefonoNormalizado = this.normalizePhone(params.clienteTelefono);

    const infoCosto =
      params.totalPagarUsd && params.totalPagarUsd > 0
        ? `\n💰 *Total a cancelar:* $${params.totalPagarUsd.toFixed(2)} USD${params.totalPagarBob ? ` (~Bs. ${params.totalPagarBob.toFixed(2)})` : ''}\n`
        : '';

    const mensaje =
      params.customMensaje?.trim() ||
      `✅ *Estimado/a ${params.clienteNombre}*, le informamos que los trabajos en su vehículo *${params.vehiculo}*${params.placa ? ` (Placa: ${params.placa})` : ''} han sido *finalizados con éxito*.

🚗 *Su vehículo ya está listo para ser retirado.*
${infoCosto}
📍 *Taller:* ${params.tallerNombre}
📌 *Dirección:* ${params.tallerDireccion}

¡Agradecemos su confianza!`;

    const waMeUrl = `https://wa.me/${telefonoNormalizado}?text=${encodeURIComponent(mensaje)}`;
    let exitoso = true;
    let respuestaApi = 'Enlace de WhatsApp generado correctamente';

    const apiUrl = this.config.get<string>('WHATSAPP_API_URL');
    const apiToken = this.config.get<string>('WHATSAPP_API_TOKEN');

    if (apiUrl && apiToken) {
      try {
        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            phone: telefonoNormalizado,
            message: mensaje,
            ...(params.workshopPhone
              ? { from: this.normalizePhone(params.workshopPhone) }
              : {}),
          }),
        });
        if (!res.ok) {
          exitoso = false;
          respuestaApi = `Error HTTP ${res.status}: ${await res.text()}`;
        } else {
          respuestaApi = await res.text();
        }
      } catch (err: any) {
        exitoso = false;
        respuestaApi = `Fallo de conexión API: ${err.message}`;
      }
    }

    try {
      await this.prisma.whatsAppMessageLog.create({
        data: {
          workshopId: params.workshopId,
          jobId: params.jobId,
          destinatario: telefonoNormalizado,
          tipo: 'VEHICULO_LISTO',
          enviadoPorId: params.enviadoPorId,
          mensaje,
          exitoso,
          respuestaApi,
        },
      });
    } catch (e: any) {
      this.logger.error(`Error guardando whatsAppMessageLog: ${e.message}`);
    }

    return { exitoso, waMeUrl, mensaje, respuestaApi };
  }
}
