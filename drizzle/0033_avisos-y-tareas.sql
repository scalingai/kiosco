CREATE TABLE "avisos_llaves" (
	"id" integer PRIMARY KEY NOT NULL,
	"publica" text NOT NULL,
	"privada" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "avisos_llaves_una" CHECK ("avisos_llaves"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "avisos_suscripciones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quien" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"aparato" text,
	"baja_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "avisos_suscripciones_quien" CHECK ("avisos_suscripciones"."quien" in ('p', 'd'))
);
--> statement-breakpoint
CREATE TABLE "tareas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"titulo" text NOT NULL,
	"detalle" text,
	"para" text NOT NULL,
	"creada_por" text NOT NULL,
	"avisar_en" timestamp with time zone,
	"repetir_cada_min" integer,
	"ultimo_aviso_en" timestamp with time zone,
	"avisos_enviados" integer DEFAULT 0 NOT NULL,
	"hecha_en" timestamp with time zone,
	"anulada_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tareas_para" CHECK ("tareas"."para" in ('p', 'd')),
	CONSTRAINT "tareas_repetir" CHECK ("tareas"."repetir_cada_min" is null or "tareas"."repetir_cada_min" >= 15)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "avisos_suscripciones_endpoint_key" ON "avisos_suscripciones" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "tareas_pendientes_idx" ON "tareas" USING btree ("avisar_en");