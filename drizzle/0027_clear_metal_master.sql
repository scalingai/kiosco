CREATE TYPE "public"."tipo_ajuste_stock" AS ENUM('conteo', 'rotura', 'vencido', 'consumo', 'robo', 'otro');--> statement-breakpoint
CREATE TABLE "stock_ajustes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"producto_id" uuid NOT NULL,
	"tipo" "tipo_ajuste_stock" NOT NULL,
	"cantidad" integer NOT NULL,
	"nota" text,
	"en" timestamp with time zone DEFAULT now() NOT NULL,
	"anulado_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_ajustes_conteo_no_negativo" CHECK ("stock_ajustes"."tipo" <> 'conteo' or "stock_ajustes"."cantidad" >= 0)
);
--> statement-breakpoint
ALTER TABLE "productos" ADD COLUMN "stock_minimo" integer;--> statement-breakpoint
ALTER TABLE "stock_ajustes" ADD CONSTRAINT "stock_ajustes_producto_id_productos_id_fk" FOREIGN KEY ("producto_id") REFERENCES "public"."productos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_ajustes_producto_idx" ON "stock_ajustes" USING btree ("producto_id","en");