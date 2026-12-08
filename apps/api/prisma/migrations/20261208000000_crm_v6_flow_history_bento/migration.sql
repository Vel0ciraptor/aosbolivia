-- Flujo CRM v6: trazabilidad de trabajo, confirmación de cotización, archivado del tablero e historial universal por placa
ALTER TABLE "workshop_jobs"
  ADD COLUMN IF NOT EXISTS "descripcionTrabajo" TEXT,
  ADD COLUMN IF NOT EXISTS "cotizacionConfirmada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "cotizacionConfirmadaPor" TEXT,
  ADD COLUMN IF NOT EXISTS "cotizacionConfirmadaEn" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "archivedFromCrm" BOOLEAN NOT NULL DEFAULT false;

-- Migrar órdenes antiguas en SALIDA a TERMINADO (Revisión Supervisor/Contabilidad)
UPDATE "workshop_jobs" SET "estado" = 'TERMINADO' WHERE "estado" = 'SALIDA';

CREATE TABLE IF NOT EXISTS "vehicle_history_records" (
  "id" TEXT NOT NULL,
  "jobId" TEXT,
  "workshopId" TEXT NOT NULL,
  "workshopNombre" TEXT NOT NULL,
  "placa" TEXT,
  "placaNormalizada" TEXT NOT NULL,
  "marca" TEXT NOT NULL,
  "modelo" TEXT NOT NULL,
  "anio" INTEGER NOT NULL,
  "kilometraje" INTEGER,
  "nivelCombustible" TEXT,
  "clienteNombre" TEXT NOT NULL,
  "clienteTelefono" TEXT,
  "problema" TEXT NOT NULL,
  "diagnosticoMecanico" TEXT,
  "descripcionTrabajo" TEXT,
  "conclusionesEntrega" TEXT,
  "tipoTrabajo" JSONB,
  "trabajosRealizados" JSONB,
  "piezasUsadas" JSONB,
  "mecanicos" JSONB,
  "fotosProblema" JSONB,
  "fotosSolucionado" JSONB,
  "fotoTablero" TEXT,
  "trazabilidadLogs" JSONB,
  "totalUsd" DECIMAL(65,30),
  "totalBob" DECIMAL(65,30),
  "tipoCambioBcb" DECIMAL(65,30),
  "pdfHtml" TEXT NOT NULL,
  "fechaIngreso" TIMESTAMP(3) NOT NULL,
  "fechaFinalizado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "vehicle_history_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vehicle_history_records_jobId_key" ON "vehicle_history_records"("jobId");
CREATE INDEX IF NOT EXISTS "vehicle_history_records_placaNormalizada_idx" ON "vehicle_history_records"("placaNormalizada");
CREATE INDEX IF NOT EXISTS "vehicle_history_records_workshopId_idx" ON "vehicle_history_records"("workshopId");
