CREATE TABLE "arca_config" (
	"id" integer PRIMARY KEY NOT NULL,
	"cuit" text NOT NULL,
	"punto_venta" integer,
	"ambiente" text DEFAULT 'produccion' NOT NULL,
	"clave_privada" text NOT NULL,
	"pedido_certificado" text NOT NULL,
	"certificado" text,
	"facturar_desde" timestamp with time zone,
	"ticket_token" text,
	"ticket_sign" text,
	"ticket_vence" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arca_config_una" CHECK ("arca_config"."id" = 1),
	CONSTRAINT "arca_config_ambiente" CHECK ("arca_config"."ambiente" in ('produccion', 'homologacion'))
);
--> statement-breakpoint
CREATE TABLE "facturas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cobro_id" uuid NOT NULL,
	"venta_id" uuid,
	"tipo" integer NOT NULL,
	"punto_venta" integer NOT NULL,
	"numero" integer,
	"fecha" date NOT NULL,
	"importe_centavos" bigint NOT NULL,
	"estado" text NOT NULL,
	"cae" text,
	"cae_vence" date,
	"error" text,
	"ambiente" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "facturas_estado" CHECK ("facturas"."estado" in ('emitida', 'rechazada', 'incierta'))
);
--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_cobro_id_cobros_mp_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobros_mp"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_venta_id_ventas_id_fk" FOREIGN KEY ("venta_id") REFERENCES "public"."ventas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "facturas_cobro_key" ON "facturas" USING btree ("cobro_id");--> statement-breakpoint
CREATE INDEX "facturas_venta_idx" ON "facturas" USING btree ("venta_id");--> statement-breakpoint
CREATE INDEX "facturas_fecha_idx" ON "facturas" USING btree ("fecha");