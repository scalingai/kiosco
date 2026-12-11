CREATE TYPE "public"."tipo_consignacion" AS ENUM('entrega', 'devolucion', 'pago');--> statement-breakpoint
CREATE TABLE "consignacion_movimientos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" "tipo_consignacion" NOT NULL,
	"proveedor_id" uuid NOT NULL,
	"producto_id" uuid,
	"cantidad" integer,
	"costo_unitario_centavos" bigint,
	"monto_centavos" bigint,
	"medio" "medio_pago",
	"fecha" date NOT NULL,
	"nota" text,
	"anulado_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consignacion_forma" CHECK (("consignacion_movimientos"."tipo" = 'pago' and "consignacion_movimientos"."monto_centavos" > 0 and "consignacion_movimientos"."medio" is not null and "consignacion_movimientos"."producto_id" is null and "consignacion_movimientos"."cantidad" is null)
        or ("consignacion_movimientos"."tipo" = 'entrega' and "consignacion_movimientos"."cantidad" > 0 and "consignacion_movimientos"."costo_unitario_centavos" >= 0 and "consignacion_movimientos"."producto_id" is not null)
        or ("consignacion_movimientos"."tipo" = 'devolucion' and "consignacion_movimientos"."cantidad" > 0 and "consignacion_movimientos"."producto_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "consignacion_movimientos" ADD CONSTRAINT "consignacion_movimientos_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignacion_movimientos" ADD CONSTRAINT "consignacion_movimientos_producto_id_productos_id_fk" FOREIGN KEY ("producto_id") REFERENCES "public"."productos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consignacion_proveedor_idx" ON "consignacion_movimientos" USING btree ("proveedor_id","fecha");--> statement-breakpoint
CREATE INDEX "consignacion_producto_idx" ON "consignacion_movimientos" USING btree ("producto_id");