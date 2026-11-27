CREATE TABLE "comision_regla" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"orden" smallint NOT NULL,
	"vendedor_id" uuid,
	"condicion" text,
	"base" text NOT NULL,
	"valor" numeric(18, 4) NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comision_regla_base_valida" CHECK ("comision_regla"."base" in ('fijo', 'precio', 'margen')),
	CONSTRAINT "comision_regla_condicion_valida" CHECK ("comision_regla"."condicion" is null or "comision_regla"."condicion" in ('0km', 'usado')),
	CONSTRAINT "comision_regla_valor_positivo" CHECK ("comision_regla"."valor" > 0),
	CONSTRAINT "comision_regla_porcentaje" CHECK ("comision_regla"."base" = 'fijo' or "comision_regla"."valor" <= 100),
	CONSTRAINT "comision_regla_moneda_valida" CHECK ("comision_regla"."moneda" in ('ARS', 'USD'))
);
--> statement-breakpoint
CREATE TABLE "comisiones_config" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"devenga_al" text NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_por" uuid,
	CONSTRAINT "comisiones_config_tenant_uq" UNIQUE("tenant_id"),
	CONSTRAINT "comisiones_config_devengo_valido" CHECK ("comisiones_config"."devenga_al" in ('confirmada', 'facturada', 'entregada'))
);
--> statement-breakpoint
CREATE TABLE "liquidacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"numero" bigint NOT NULL,
	"vendedor_id" uuid NOT NULL,
	"hasta" date NOT NULL,
	"estado" text DEFAULT 'borrador' NOT NULL,
	"observaciones" text,
	"cerrada_en" timestamp with time zone,
	"cerrada_por" uuid,
	"pagada_en" timestamp with time zone,
	"pagada_por" uuid,
	"anulacion_motivo" text,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "liquidacion_numero_uq" UNIQUE("tenant_id","numero"),
	CONSTRAINT "liquidacion_estado_valido" CHECK ("liquidacion"."estado" in ('borrador', 'cerrada', 'pagada', 'anulada'))
);
--> statement-breakpoint
CREATE TABLE "liquidacion_renglon" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"liquidacion_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"venta_id" uuid,
	"concepto" text NOT NULL,
	"base" text,
	"aviso" text,
	"importe" numeric(18, 2) NOT NULL,
	"moneda" text NOT NULL,
	"creado_por" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "liquidacion_renglon_tipo_valido" CHECK ("liquidacion_renglon"."tipo" in ('venta', 'reverso', 'ajuste')),
	CONSTRAINT "liquidacion_renglon_moneda_valida" CHECK ("liquidacion_renglon"."moneda" in ('ARS', 'USD')),
	CONSTRAINT "liquidacion_renglon_con_venta" CHECK ("liquidacion_renglon"."tipo" = 'ajuste' or "liquidacion_renglon"."venta_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "liquidacion_secuencia" (
	"tenant_id" uuid NOT NULL,
	"ultimo" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "liquidacion_secuencia_tenant_id_pk" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
ALTER TABLE "tenant_modulo" DROP CONSTRAINT "tenant_modulo_conocido";--> statement-breakpoint
ALTER TABLE "comision_regla" ADD CONSTRAINT "comision_regla_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comision_regla" ADD CONSTRAINT "comision_regla_vendedor_id_usuario_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comisiones_config" ADD CONSTRAINT "comisiones_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comisiones_config" ADD CONSTRAINT "comisiones_config_actualizado_por_usuario_id_fk" FOREIGN KEY ("actualizado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion" ADD CONSTRAINT "liquidacion_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion" ADD CONSTRAINT "liquidacion_vendedor_id_usuario_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion" ADD CONSTRAINT "liquidacion_cerrada_por_usuario_id_fk" FOREIGN KEY ("cerrada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion" ADD CONSTRAINT "liquidacion_pagada_por_usuario_id_fk" FOREIGN KEY ("pagada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion" ADD CONSTRAINT "liquidacion_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion_renglon" ADD CONSTRAINT "liquidacion_renglon_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion_renglon" ADD CONSTRAINT "liquidacion_renglon_liquidacion_id_liquidacion_id_fk" FOREIGN KEY ("liquidacion_id") REFERENCES "public"."liquidacion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion_renglon" ADD CONSTRAINT "liquidacion_renglon_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion_renglon" ADD CONSTRAINT "liquidacion_renglon_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "liquidacion_secuencia" ADD CONSTRAINT "liquidacion_secuencia_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "liquidacion_vendedor_idx" ON "liquidacion" USING btree ("tenant_id","vendedor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "liquidacion_borrador_uq" ON "liquidacion" USING btree ("tenant_id","vendedor_id") WHERE estado = 'borrador';--> statement-breakpoint
CREATE INDEX "liquidacion_renglon_liquidacion_idx" ON "liquidacion_renglon" USING btree ("liquidacion_id");--> statement-breakpoint
CREATE INDEX "liquidacion_renglon_venta_idx" ON "liquidacion_renglon" USING btree ("venta_id");--> statement-breakpoint
ALTER TABLE "tenant_modulo" ADD CONSTRAINT "tenant_modulo_conocido" CHECK ("tenant_modulo"."modulo" in ('nucleo', 'contable', 'servicios', 'repuestos', 'cartera', 'ventas', 'financiacion', 'gestoria', 'comisiones', 'rrhh'));