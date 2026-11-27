CREATE TABLE "venta_preparacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venta_id" uuid NOT NULL,
	"orden" smallint NOT NULL,
	"tarea" text NOT NULL,
	"hecha_en" timestamp with time zone,
	"hecha_por" uuid,
	CONSTRAINT "venta_preparacion_orden_uq" UNIQUE("venta_id","orden")
);
--> statement-breakpoint
ALTER TABLE "comprobante" ADD COLUMN "venta_id" uuid;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entrega_programada" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entregada_en" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entregada_por" uuid;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entrega_recibio" text;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entrega_observaciones" text;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entrega_autorizacion" text;--> statement-breakpoint
ALTER TABLE "venta" ADD COLUMN "entrega_autorizada_por" uuid;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "gastos_en_factura" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "alicuota0km" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "alicuota_usado" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "alicuota_gastos" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "entrega_exige_factura" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "entrega_exige_saldo" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "entrega_exige_preparacion" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "tareas_preparacion" jsonb DEFAULT '["Lavado y preparación", "Control de pre-entrega", "Papeles listos"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "venta_preparacion" ADD CONSTRAINT "venta_preparacion_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_preparacion" ADD CONSTRAINT "venta_preparacion_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_preparacion" ADD CONSTRAINT "venta_preparacion_hecha_por_usuario_id_fk" FOREIGN KEY ("hecha_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobante" ADD CONSTRAINT "comprobante_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta" ADD CONSTRAINT "venta_entregada_por_usuario_id_fk" FOREIGN KEY ("entregada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta" ADD CONSTRAINT "venta_entrega_autorizada_por_usuario_id_fk" FOREIGN KEY ("entrega_autorizada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comprobante_venta_idx" ON "comprobante" USING btree ("venta_id");