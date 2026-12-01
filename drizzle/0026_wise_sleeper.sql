CREATE TABLE "cobros_mp" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mp_id" text NOT NULL,
	"sucursal_id" uuid,
	"fecha_en" timestamp with time zone NOT NULL,
	"monto_centavos" bigint NOT NULL,
	"neto_centavos" bigint,
	"tipo" text NOT NULL,
	"medio" text,
	"estado" text NOT NULL,
	"pagador_nombre" text,
	"pagador_documento" text,
	"descripcion" text,
	"referencia_externa" text,
	"venta_id" uuid,
	"conciliado_en" timestamp with time zone,
	"ignorado_en" timestamp with time zone,
	"motivo" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN "documento" text;--> statement-breakpoint
ALTER TABLE "cobros_mp" ADD CONSTRAINT "cobros_mp_sucursal_id_sucursales_id_fk" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobros_mp" ADD CONSTRAINT "cobros_mp_venta_id_ventas_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."ventas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobros_mp_mp_id_key" ON "cobros_mp" USING btree ("mp_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cobros_mp_venta_key" ON "cobros_mp" USING btree ("venta_id");--> statement-breakpoint
CREATE INDEX "cobros_mp_fecha_idx" ON "cobros_mp" USING btree ("fecha_en");--> statement-breakpoint
CREATE UNIQUE INDEX "clientes_documento_key" ON "clientes" USING btree ("documento");