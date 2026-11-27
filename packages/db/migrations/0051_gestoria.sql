CREATE TABLE "formulario" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"numero" text NOT NULL,
	"estado" text DEFAULT 'disponible' NOT NULL,
	"gestor_id" uuid,
	"tramite_id" uuid,
	"anulacion_motivo" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"usado_en" timestamp with time zone,
	CONSTRAINT "formulario_numero_uq" UNIQUE("tenant_id","tipo","numero"),
	CONSTRAINT "formulario_estado_valido" CHECK ("formulario"."estado" in ('disponible', 'usado', 'anulado')),
	CONSTRAINT "formulario_usado_con_tramite" CHECK ("formulario"."estado" <> 'usado' or "formulario"."tramite_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "gestor" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"cuit" text,
	"telefono" text,
	"email" text,
	"interno" boolean DEFAULT false NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gestor_nombre_uq" UNIQUE("tenant_id","nombre")
);
--> statement-breakpoint
CREATE TABLE "gestor_movimiento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"gestor_id" uuid NOT NULL,
	"fecha" date NOT NULL,
	"tipo" text NOT NULL,
	"importe" numeric(18, 2) NOT NULL,
	"detalle" text,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gestor_movimiento_tipo_valido" CHECK ("gestor_movimiento"."tipo" in ('anticipo', 'pago', 'devolucion')),
	CONSTRAINT "gestor_movimiento_importe_positivo" CHECK ("gestor_movimiento"."importe" > 0)
);
--> statement-breakpoint
CREATE TABLE "tramite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"numero" bigint NOT NULL,
	"tipo" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"vehiculo_id" uuid NOT NULL,
	"titular_id" uuid NOT NULL,
	"venta_id" uuid,
	"gestor_id" uuid,
	"sucursal_id" uuid NOT NULL,
	"registro" text,
	"presentado_en" date,
	"observacion" text,
	"inscripto_en" date,
	"dominio_asignado" text,
	"entregado_en" date,
	"entregado_a" text,
	"prenda_acreedor" text,
	"prenda_monto" numeric(18, 2),
	"prenda_moneda" text,
	"observaciones" text,
	"anulacion_motivo" text,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tramite_numero_uq" UNIQUE("tenant_id","numero"),
	CONSTRAINT "tramite_tipo_valido" CHECK ("tramite"."tipo" in ('inscripcion_inicial', 'transferencia', 'prenda', 'cancelacion_prenda', 'duplicado', 'otro')),
	CONSTRAINT "tramite_estado_valido" CHECK ("tramite"."estado" in ('pendiente', 'presentado', 'observado', 'inscripto', 'entregado', 'anulado')),
	CONSTRAINT "tramite_prenda_moneda_valida" CHECK ("tramite"."prenda_moneda" is null or "tramite"."prenda_moneda" in ('ARS', 'USD'))
);
--> statement-breakpoint
CREATE TABLE "tramite_gasto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tramite_id" uuid NOT NULL,
	"orden" smallint NOT NULL,
	"concepto" text NOT NULL,
	"importe" numeric(18, 2) NOT NULL,
	"cargo" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tramite_gasto_importe_positivo" CHECK ("tramite_gasto"."importe" > 0),
	CONSTRAINT "tramite_gasto_cargo_valido" CHECK ("tramite_gasto"."cargo" in ('cliente', 'concesionaria'))
);
--> statement-breakpoint
CREATE TABLE "tramite_secuencia" (
	"tenant_id" uuid NOT NULL,
	"ultimo" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "tramite_secuencia_tenant_id_pk" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
ALTER TABLE "tenant_modulo" DROP CONSTRAINT "tenant_modulo_conocido";--> statement-breakpoint
ALTER TABLE "ventas_config" ADD COLUMN "entrega_exige_patente" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "formulario" ADD CONSTRAINT "formulario_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formulario" ADD CONSTRAINT "formulario_gestor_id_gestor_id_fk" FOREIGN KEY ("gestor_id") REFERENCES "public"."gestor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formulario" ADD CONSTRAINT "formulario_tramite_id_tramite_id_fk" FOREIGN KEY ("tramite_id") REFERENCES "public"."tramite"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gestor" ADD CONSTRAINT "gestor_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gestor_movimiento" ADD CONSTRAINT "gestor_movimiento_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gestor_movimiento" ADD CONSTRAINT "gestor_movimiento_gestor_id_gestor_id_fk" FOREIGN KEY ("gestor_id") REFERENCES "public"."gestor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gestor_movimiento" ADD CONSTRAINT "gestor_movimiento_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_vehiculo_id_vehiculo_id_fk" FOREIGN KEY ("vehiculo_id") REFERENCES "public"."vehiculo"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_titular_id_entidad_comercial_id_fk" FOREIGN KEY ("titular_id") REFERENCES "public"."entidad_comercial"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_venta_id_venta_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."venta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_gestor_id_gestor_id_fk" FOREIGN KEY ("gestor_id") REFERENCES "public"."gestor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_sucursal_id_sucursal_id_fk" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite" ADD CONSTRAINT "tramite_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite_gasto" ADD CONSTRAINT "tramite_gasto_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite_gasto" ADD CONSTRAINT "tramite_gasto_tramite_id_tramite_id_fk" FOREIGN KEY ("tramite_id") REFERENCES "public"."tramite"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramite_secuencia" ADD CONSTRAINT "tramite_secuencia_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "formulario_estado_idx" ON "formulario" USING btree ("tenant_id","tipo","estado");--> statement-breakpoint
CREATE INDEX "gestor_movimiento_gestor_idx" ON "gestor_movimiento" USING btree ("gestor_id","fecha");--> statement-breakpoint
CREATE INDEX "tramite_estado_idx" ON "tramite" USING btree ("tenant_id","estado");--> statement-breakpoint
CREATE INDEX "tramite_venta_idx" ON "tramite" USING btree ("venta_id");--> statement-breakpoint
CREATE INDEX "tramite_gestor_idx" ON "tramite" USING btree ("gestor_id");--> statement-breakpoint
CREATE INDEX "tramite_gasto_tramite_idx" ON "tramite_gasto" USING btree ("tramite_id","orden");--> statement-breakpoint
ALTER TABLE "tenant_modulo" ADD CONSTRAINT "tenant_modulo_conocido" CHECK ("tenant_modulo"."modulo" in ('nucleo', 'contable', 'servicios', 'repuestos', 'cartera', 'ventas', 'financiacion', 'gestoria', 'rrhh'));