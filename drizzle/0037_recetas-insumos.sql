CREATE TABLE "recetas_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"producto_id" uuid NOT NULL,
	"insumo_id" uuid NOT NULL,
	"cantidad" integer,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recetas_items_cantidad_positiva" CHECK ("recetas_items"."cantidad" is null or "recetas_items"."cantidad" > 0)
);
--> statement-breakpoint
ALTER TABLE "productos" ADD COLUMN "es_insumo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recetas_items" ADD CONSTRAINT "recetas_items_producto_id_productos_id_fk" FOREIGN KEY ("producto_id") REFERENCES "public"."productos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recetas_items" ADD CONSTRAINT "recetas_items_insumo_id_productos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."productos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recetas_items_producto_insumo_key" ON "recetas_items" USING btree ("producto_id","insumo_id");--> statement-breakpoint
CREATE INDEX "recetas_items_insumo_idx" ON "recetas_items" USING btree ("insumo_id");