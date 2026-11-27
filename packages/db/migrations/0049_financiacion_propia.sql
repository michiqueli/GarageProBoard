CREATE TABLE "cobro" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"numero" bigint NOT NULL,
	"venta_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"sucursal_id" uuid NOT NULL,
	"fecha" date NOT NULL,
	"importe" numeric(18, 2) NOT NULL,
	"moneda" text NOT NULL,
	"medio" text NOT NULL,
	"detalle" text,
	"estado" text DEFAULT 'vigente' NOT NULL,
	"anulacion_motivo" text,
	"anulado_en" timestamp with time zone,
	"anulado_por" uuid,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobro_numero_uq" UNIQUE("tenant_id","numero"),
	CONSTRAINT "cobro_estado_valido" CHECK ("cobro"."estado" in ('vigente', 'anulado')),
	CONSTRAINT "cobro_moneda_valida" CHECK ("cobro"."moneda" in ('ARS', 'USD')),
	CONSTRAINT "cobro_medio_valido" CHECK ("cobro"."medio" in ('efectivo', 'transferencia', 'cheque', 'tarjeta', 'otro')),
	CONSTRAINT "cobro_importe_positivo" CHECK ("cobro"."importe" > 0)
);
--> statement-breakpoint
CREATE TABLE "cobro_imputacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"cobro_id" uuid NOT NULL,
	"cuota_id" uuid NOT NULL,
	"punitorio" numeric(18, 2) NOT NULL,
	"cuota" numeric(18, 2) NOT NULL,
	CONSTRAINT "cobro_imputacion_no_negativa" CHECK ("cobro_imputacion"."punitorio" >= 0 and "cobro_imputacion"."cuota" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cobro_secuencia" (
	"tenant_id" uuid NOT NULL,
	"ultimo" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "cobro_secuencia_tenant_id_pk" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
CREATE TABLE "financiacion_config" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sistema" text NOT NULL,
	"tasa_anual" numeric(7, 4),
	"cuotas_maximas" smallint NOT NULL,
	"frecuencia" text NOT NULL,
	"anticipo_minimo" numeric(5, 2),
	"punitorio_diario" numeric(7, 4),
	"dias_gracia" smallint NOT NULL,
	"documento" text NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_por" uuid,
	CONSTRAINT "financiacion_config_tenant_uq" UNIQUE("tenant_id"),
	CONSTRAINT "financiacion_config_sistema_valido" CHECK ("financiacion_config"."sistema" in ('frances', 'directo', 'cuota_fija', 'sin_interes')),
	CONSTRAINT "financiacion_config_frecuencia_valida" CHECK ("financiacion_config"."frecuencia" in ('mensual', 'quincenal', 'semanal')),
	CONSTRAINT "financiacion_config_documento_valido" CHECK ("financiacion_config"."documento" in ('ninguno', 'pagare', 'prenda')),
	CONSTRAINT "financiacion_config_cuotas_validas" CHECK ("financiacion_config"."cuotas_maximas" between 1 and 120),
	CONSTRAINT "financiacion_config_numeros_validos" CHECK (("financiacion_config"."tasa_anual" is null or "financiacion_config"."tasa_anual" >= 0)
        and ("financiacion_config"."anticipo_minimo" is null or "financiacion_config"."anticipo_minimo" between 0 and 100)
        and ("financiacion_config"."punitorio_diario" is null or "financiacion_config"."punitorio_diario" > 0)
        and "financiacion_config"."dias_gracia" >= 0)
);
--> statement-breakpoint
CREATE TABLE "venta_cuota" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venta_id" uuid NOT NULL,
	"numero" smallint NOT NULL,
	"vencimiento" date NOT NULL,
	"capital" numeric(18, 2) NOT NULL,
	"interes" numeric(18, 2) NOT NULL,
	"importe" numeric(18, 2) NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venta_cuota_numero_uq" UNIQUE("venta_id","numero"),
	CONSTRAINT "venta_cuota_importe_positivo" CHECK ("venta_cuota"."importe" > 0 and "venta_cuota"."capital" >= 0)
);
--> statement-breakpoint
CREATE TABLE "venta_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venta_id" uuid NOT NULL,
	"capital" numeric(18, 2) NOT NULL,
	"sistema" text NOT NULL,
	"tasa_anual" numeric(7, 4),
	"importe_cuota" numeric(18, 2),
	"cuotas" smallint NOT NULL,
	"frecuencia" text NOT NULL,
	"primer_vencimiento" date NOT NULL,
	"documento" text NOT NULL,
	"punitorio_diario" numeric(7, 4),
	"dias_gracia" smallint DEFAULT 0 NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venta_plan_venta_uq" UNIQUE("venta_id"),
	CONSTRAINT "venta_plan_sistema_valido" CHECK ("venta_plan"."sistema" in ('frances', 'directo', 'cuota_fija', 'sin_interes')),
	CONSTRAINT "venta_plan_frecuencia_valida" CHECK ("venta_plan"."frecuencia" in ('mensual', 'quincenal', 'semanal')),
	CONSTRAINT "venta_plan_documento_valido" CHECK ("venta_plan"."documento" in ('ninguno', 'pagare', 'prenda')),
	CONSTRAINT "venta_plan_capital_positivo" CHECK ("venta_plan"."capital" > 0),
	CONSTRAINT "venta_plan_cuotas_validas" CHECK ("venta_plan"."cuotas" between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "tenant_modulo" DROP CONSTRAINT "tenant_modulo_conocido";--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_cliente_id_entidad_comercial_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."entidad_comercial"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_sucursal_id_sucursal_id_fk" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_anulado_por_usuario_id_fk" FOREIGN KEY ("anulado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_imputacion" ADD CONSTRAINT "cobro_imputacion_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_imputacion" ADD CONSTRAINT "cobro_imputacion_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobro"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_imputacion" ADD CONSTRAINT "cobro_imputacion_cuota_id_venta_cuota_id_fk" FOREIGN KEY ("cuota_id") REFERENCES "public"."venta_cuota"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_secuencia" ADD CONSTRAINT "cobro_secuencia_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financiacion_config" ADD CONSTRAINT "financiacion_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financiacion_config" ADD CONSTRAINT "financiacion_config_actualizado_por_usuario_id_fk" FOREIGN KEY ("actualizado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_cuota" ADD CONSTRAINT "venta_cuota_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_cuota" ADD CONSTRAINT "venta_cuota_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_plan" ADD CONSTRAINT "venta_plan_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venta_plan" ADD CONSTRAINT "venta_plan_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cobro_venta_idx" ON "cobro" USING btree ("venta_id","numero");--> statement-breakpoint
CREATE INDEX "cobro_fecha_idx" ON "cobro" USING btree ("tenant_id","fecha");--> statement-breakpoint
CREATE INDEX "cobro_imputacion_cobro_idx" ON "cobro_imputacion" USING btree ("cobro_id");--> statement-breakpoint
CREATE INDEX "venta_cuota_vencimiento_idx" ON "venta_cuota" USING btree ("tenant_id","vencimiento");--> statement-breakpoint
ALTER TABLE "tenant_modulo" ADD CONSTRAINT "tenant_modulo_conocido" CHECK ("tenant_modulo"."modulo" in ('nucleo', 'contable', 'servicios', 'repuestos', 'cartera', 'ventas', 'financiacion', 'rrhh'));