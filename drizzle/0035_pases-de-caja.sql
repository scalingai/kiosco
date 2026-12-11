CREATE TABLE "pases_de_caja" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fecha" date NOT NULL,
	"de" "medio_pago" NOT NULL,
	"a" "medio_pago" NOT NULL,
	"monto_centavos" bigint NOT NULL,
	"nota" text,
	"mp_id" text,
	"anulado_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pases_de_caja_medios" CHECK ("pases_de_caja"."de" <> "pases_de_caja"."a"),
	CONSTRAINT "pases_de_caja_monto" CHECK ("pases_de_caja"."monto_centavos" > 0)
);
--> statement-breakpoint
CREATE INDEX "pases_de_caja_fecha_idx" ON "pases_de_caja" USING btree ("fecha");