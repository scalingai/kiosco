ALTER TABLE "productos" ADD COLUMN "fraccion_de_id" uuid;--> statement-breakpoint
ALTER TABLE "productos" ADD COLUMN "fraccion_rinde" integer;--> statement-breakpoint
ALTER TABLE "productos" ADD CONSTRAINT "productos_fraccion_de_id_productos_id_fk" FOREIGN KEY ("fraccion_de_id") REFERENCES "public"."productos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "productos" ADD CONSTRAINT "productos_fraccion_rinde_positivo" CHECK ("productos"."fraccion_rinde" is null or "productos"."fraccion_rinde" > 0);