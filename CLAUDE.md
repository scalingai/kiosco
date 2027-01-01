# kiosco — convenciones

App de fiado del maxikiosco El Osito. Next.js 16 (App Router) + Drizzle +
Postgres, instalable como PWA.
El README explica cómo arrancarla; acá está lo que hay que respetar al tocarla.

Next 16 rompió cosas respecto de lo que la mayoría de los modelos tienen
memorizado (`params` es una Promise, tipos de rutas generados, Turbopack por
defecto). Las reglas de la propia versión instalada están en **`AGENTS.md`** y en
`node_modules/next/dist/docs/`. Leelas antes de escribir código de framework.

## Verificar antes de decir "listo"

No hay CI. La sesión verifica sola y pega la salida:

```bash
npm run typecheck && npm run lint && npm run build
```

"Compila" no es "funciona". Si el cambio toca saldos, la carga por voz o la
anulación, hay que **ejercitarlo de verdad** — con el server levantado y datos de
`npm run db:semilla` — y mostrar el resultado.

## Reglas que no se negocian

**La plata va en centavos enteros (`bigint`).** Nunca `float`, nunca `numeric`
leído como número de JS. Las únicas conversiones viven en `src/lib/plata.ts`.

**El saldo se calcula, no se guarda.** No agregar una columna `saldo` a
`clientes` "para que sea más rápido". Si hay un problema de performance, se
resuelve con un índice o una vista materializada, no desnormalizando la verdad.

**El stock también se calcula, no se guarda** (2026-12-01). Lo que hay de un
producto es: el último conteo + unidades compradas después − vendidas después
± ajustes después (`src/lib/existencias.ts`, función pura, y `leerExistencias()`
en `stock.ts`). No agregar una columna `stock` a `productos`: cada venta, compra
y anulación tendría que acordarse de tocarla, y anular una venta hoy devuelve
la mercadería sola. Lo único que se guarda es lo que no se puede deducir, en
`stock_ajustes`: el conteo (`tipo = 'conteo'`, `cantidad` = lo que HAY, pisa la
cuenta) y lo que se fue sin pasar por la caja (rotura, vencido, consumo,
faltante, otro: `cantidad` con signo). Se anulan, no se borran.

- Lo que no se sabe se dice: nunca contado ni comprado es `null` («—»), no cero.
- Una compra entra DESPUÉS de un conteo si su fecha de factura es posterior al
  día del conteo, o si es del mismo día y se cargó después.
- Un renglón de compra viejo en `gr`/`ml` cuenta bultos, no gramos.
- Un fraccionado no tiene stock propio: vender una bolsita descuenta 1/rinde de
  la RAÍZ, y lo que muestra es cuántas se pueden armar con lo que queda. No se
  cuenta ni se ajusta el fraccionado: se cuenta el origen (la acción lo rechaza).
- **Insumos y recetas** (el pan y la salchicha del pancho). Un insumo es un
  producto normal con `productos.es_insumo = true`: se compra, se cuenta y se
  ajusta como cualquiera, pero el mostrador no lo ofrece. `recetas_items` dice
  cuánto gasta UNA unidad vendida de un producto (`cantidad`: pan 1, salchicha 1)
  y la venta genera la salida del insumo en la misma cuenta pura
  (`calcularExistencias`, `recetas`). El producto con receta sigue sin stock
  propio. `cantidad` null = el aderezo: se usa pero no se mide, no descuenta, y
  se controla por rinde (`rindeDeInsumos`: panchos vendidos entre una compra y la
  siguiente → costo por pancho). Las recetas son configuración: `ponerReceta`
  las reemplaza borrando y reinsertando filas.
- Las ventas por total suelto (sin ítems) y el fiado no descuentan nada: no
  dicen qué se llevó. Las diferencias las corrige el próximo conteo.
- El stock inicial de la lista dictada se carga con `node scripts/cargar-catalogo.mjs
  --aplicar --stock-inicial`. Esa lista YA incluye las compras del 30/11, por eso
  el conteo vale después de ellas.

**Los movimientos no se borran.** `anulado_en` y listo. Un `DELETE` sobre
`movimientos` hace desaparecer la explicación de una deuda.

**Un ítem sin precio no vale cero.** Vale *todavía no sabemos*. Cuando el total
no lo declaró nadie (`total_declarado = false`) y hay ítems con
`precio_unitario_centavos` en null, la app lo marca con "faltan precios" y no
esconde a ese cliente aunque su saldo sea cero. Nunca lo conviertas en un cero
silencioso "para simplificar la query".

**El service worker no se mete con la navegación.** Cachea `/_next/static` y
`/iconos` y nada más. Ya pasó una vez: interceptaba las navegaciones para
mostrar una pantalla de "sin conexión" propia y terminó mostrándola con el
servidor arriba. No agregues fallbacks de navegación ni caché de páginas: si no
hay red, el error lo pone el navegador, que no se equivoca.

**La promo por cantidad se guarda partida** (2026-12-03). «2 por $1.500» vive
en `productos.promo_cantidad` + `promo_precio_centavos` y se aplica sola en el
carrito (`importeDelRenglon()`), sólo en efectivo. Al cobrar, `aItemsDeVenta()`
parte el renglón en unidades de promo y sueltas, porque la venta guarda precio
por unidad: la suma de los ítems tiene que dar lo que se cobró.

**El costo por unidad se calcula, no se carga.** Al proveedor se le compra por
bulto. El renglón de una compra guarda lo que dice la factura —cuántos bultos,
`unidades_por_bulto` e `importe_centavos`— y el costo sale de dividir, al
mostrarlo. Guardarlo redondeado hace que el renglón deje de sumar lo que se
pagó: $41.000 entre 18 unidades no da un número redondo.

**El costo a mano es un respaldo, no una segunda verdad** (2026-12-01, pedido
de Agus). `productos.costo_manual_centavos` es lo que sale UNA unidad, ya con
IVA, escrito a mano o por el asistente: para el stock que ya estaba y lo que se
compró sin factura. Se usa SÓLO mientras el producto no tenga una compra con
costo (`costoDe: "mano"` en `FilaStock`); en cuanto hay una, manda la factura y
el manual queda guardado pero no se usa. En un fraccionado, el manual del
origen se divide por el rinde, igual que la compra.

Cuando hay una FACTURA o un ticket (la foto de lo que se compró), lo que va es
la compra (`guardarCompra`), no el costo a mano: la compra además suma las
unidades al stock y le pone la deuda al proveedor. El costo a mano es para
cuando no hay papel: «la Coca me sale $1.500».

**El precio lo manda el medio de pago** (2026-12-22, pedido de Agus). En el
mostrador se elige Efectivo, Mercado Pago o Posnet y el carrito se acomoda
solo: no hay selector de precio aparte. Posnet (débito o crédito) es precio de
transferencia + 5% sobre el total (`recargoPosnet()` en `carrito.ts`), y se
guarda como un ítem «Recargo posnet 5%» con costo 0. No es un medio nuevo en la
base: la plata cae en Mercado Pago. Se cierra en el momento (el aparato ya dijo
si pasó) y el cobro se vincula cuando aparece.

**El cigarrillo tiene dos precios de lista** (2026-12-01). `productos.
precio_otro_medio_centavos` es el precio FIJO cobrando por transferencia,
Mercado Pago o tarjeta, y le gana a `recargo_milesimas` (un porcentaje
redondeado a $100 no da el número del cartel). En el mostrador, elegir Mercado
Pago o Banco abajo pasa los renglones a ese precio en el momento, y Cobrar con
QR o por transferencia estando en efectivo cambia el precio y FRENA: el total
nuevo se le canta al cliente antes de que pague. Lo que se guarda en la venta
es el precio que se cobró, como siempre.

**Una compra se mide SIEMPRE en unidades.** Tres cajones de seis botellas son
dieciocho botellas, y punto. Los `ml` o `gr` son del envase, no de la compra, y
viven en `productos.contenido`. El renglón llegó a tener su propio selector de
unidad y estaba mal: hacía elegir dos veces la misma cosa y permitía que las
dos no coincidieran. `compras_items.unidad` quedó en `un` fijo; la columna
sigue existiendo porque las compras viejas la usaron.

**El importe del renglón se escribe por bulto, y eso es el default.** El
mayorista lista el precio del cajón, no el total de la partida, así que pedir
el total obligaba a multiplicar de cabeza antes de anotar — justo la cuenta que
la app tendría que hacer. Se puede cambiar a total renglón por renglón
(`RenglonBorrador.modo`), pero lo que se GUARDA es siempre el total
(`totalDelRenglon()`): con el precio del bulto guardado, la suma de los
renglones dejaría de dar lo que dice la factura.

**El importe de la factura NO es el costo.** Comprando en blanco el mayorista
factura + IVA, así que lo que sale de verdad cada unidad es el importe por 1,21
(`compras.en_blanco` → `costoConIva()`). En negro, el importe ya es el costo.
Todo lo que sea margen o precio sugerido se calcula sobre el costo CON IVA:
sacarlo contra el importe de la factura infla la ganancia un 21%.

`en_blanco` arranca en `false` a propósito. Las compras cargadas antes de que
existiera no declararon nada, y ponerles IVA por default les habría cambiado el
costo a todas de un día para el otro sin que nadie lo dijera.

**Un descuento baja el costo, no el precio de venta.** Cuando el proveedor
descuenta —una promo, pago contado— esa mercadería te salió menos y el margen
sube. Bajar la góndola es otra decisión, y se toma aparte.

Hay dos descuentos y NO son lo mismo:

- El del **renglón** (`compras_items.descuento_centavos`) sí cambia el costo por
  unidad: `costoDeReferencia()` trabaja sobre el neto. La promo suele ser de un
  producto —"2x1 en palitos"— y ahí es donde se puede atribuir sin inventar.
- El de la **factura** (`compras.descuento_centavos`) sólo baja lo que salió de
  la caja. NO se reparte entre los renglones: prorratearlo sería adivinar a qué
  producto correspondía, y un costo adivinado se ve igual que uno real.

Los dos guardan una **nota** al lado, y no es decorativa: un costo que bajó de
golpe tres meses después parece un error de carga. La nota es lo único que
distingue "hubo promo" de "alguien se equivocó tipeando".

El `importe_centavos` del renglón sigue siendo lo que dice el papel, en bruto.
El neto se calcula al leer (`netoDelRenglon()`), por la misma razón que el costo
por unidad: si se guardara neto, el renglón dejaría de coincidir con la factura
del proveedor, que es contra lo que se controla.

**Margen y multiplicador no son lo mismo**, y se confunden todo el tiempo:
multiplicar el costo por 1,4 no es ganar 40%, es ganar 28,6% de lo que cobrás.
`calcularMargen()` devuelve los dos números y la pantalla muestra los dos. El
1,4 es sólo una sugerencia; si el producto tiene `precio_venta_centavos`
cargado, la app dice el margen REAL en vez de uno inventado.

**Y el 1,4 se ajusta por producto.** La bebida se vende con menos margen que la
golosina y el cigarrillo con casi nada: un solo número para todo el kiosco no
existe. Va en `productos.multiplicador_milesimas` (1400 = 1,4), entero por la
misma razón que la plata. Es **nullable y sin default**: así se distingue "nunca
lo toqué" de "decidí que sea 1,4", y el día que cambie el general, los que nadie
ajustó lo siguen. Con un `default 1400` en la columna ese cambio no llegaría a
ninguno.

**El precio sugerido se redondea a los $100, y desde $10 arriba sube.** Nadie
cobra $4.357 ni tiene monedas para ese vuelto. `redondearPrecio()` baja al
múltiplo de $100 cuando sobran menos de $10, y sube al siguiente cuando sobran
$10 o más: $509 queda en $500 y $510 pasa a $600. Nunca devuelve cero — algo
que vale $30 se sugiere a $100.

Esta regla **reemplaza** a la del "más cercano" que estuvo escrita acá hasta el
2026-11-09. Confirmada por Agus ese día, mirando lo que hacía el código desde
el 2026-09-12: el redondeo defiende el margen, y la rebaja la decide una
persona mirando la góndola, no la calculadora. Un paso único de $100 en vez de
escalones por tamaño: es la regla que se puede decir en una frase.

⚠️ El sugerido es eso, **una sugerencia**. Si el de la otra cuadra lo tiene más
barato, el precio se pone a mano y la app calcula el margen que de verdad
quedó.

**En los rubros de bebidas, `db:catalogo` es la única verdad.** Los que están en
`RUBROS_PROPIOS` (gaseosas, aguas, saborizadas, jugos, energizantes, alcohol,
helados, lácteos) se cargan a mano ahí, y al final el script **borra de esos
rubros lo que no generó**. Sin eso, cada corrida del importador metía marcas y
formatos que el kiosco no tiene y había que podar rubro por rubro. Los rubros
que NO están en esa lista se llenan con lo que traiga el importador, porque
todavía no hay nada curado.

Lo que nunca se borra, aunque sobre: un producto con compras encima o con
precio de venta cargado. Eso significa que alguien lo usa de verdad.

**El código de barras no se adivina.** `productos.codigo_barras` se valida con
el dígito verificador del EAN (`codigoValido()` en `src/lib/codigos.ts`) antes de
guardarse. Un código equivocado no falla ruidosamente: escanea y trae otro
producto, que es peor que no tenerlo. Por lo mismo, cuando `db:importar`
encuentra más de un producto que podría corresponder a un EAN, **no elige
ninguno**: lo reporta y sigue. Y `buscar-ean.ts` descarta la tienda entera si
devuelve más de un producto para el mismo código.

**Una ristra larga de dígitos es un escaneo, nunca un precio.** El campo del
mostrador tiene dos lecturas —buscar producto o cobrar monto suelto— y
`pareceCodigoDeBarras()` decide cuál. Si entró un código y no es de ningún
producto, el camino **termina ahí**: no se pasa a la búsqueda por nombre ni al
monto suelto. Ver abajo por qué.

**Antes de dar de alta un producto desde un código, buscar el duplicado.**
`buscarParecidos()` mira si eso ya está en el catálogo con otro nombre y sin
código (mismo nombre normalizado, o misma marca y mismo `contenido`). Dar de
alta uno nuevo cuando ya existía parte el historial de costos en dos filas y
**no se nota**: las dos funcionan, y el costo de referencia sale de la que se
compró. Por eso en pantalla la opción de arriba es siempre pegarle el código al
que ya está, y crear uno nuevo es la acción secundaria.

Marca y tamaño aciertan el grupo pero **no la variante**: "Monster 473" son los
cinco Monster de 473. Eso se ORDENA con la tabla `VARIANTES` (original↔común,
sin azúcar↔zero) y lo elige una persona con un toque. No se resuelve solo, y no
hace falta un modelo: es comparar strings con respuesta exacta, `normalizarNombre()`
es la misma función que usa el índice único de la base, y una fusión equivocada
pega dos historiales que después nadie desarma.

**Rubro y envase son dos ejes distintos, no uno.** El rubro es qué cosa es
(`categorias`, en dos niveles con `padre_id`: Bebidas › Gaseosas) y el envase es
cómo viene (`productos.envase`: botella, retornable, lata, tetra). Un producto
es de UN rubro pero viene en VARIOS envases: si "lata" fuera una categoría, al
cargar la Coca en lata habría que elegir entre "gaseosas" y "latas" y se pierde
una de las dos. No los mezcles en una sola lista.

**La marca agrupa; el cálculo va de bulto a unidad.** Un producto puede tener
`marca_id` (opcional: el pan no tiene) y `contenido` + `contenido_unidad`, que
son descriptivos —distinguen la gaseosa de 500 ml de la de 2,25 L en la lista—.
El cálculo que importa es otro: de lo que dice la factura a lo que sale UNA
unidad, `costoDeReferencia()` sobre `cantidad × unidades_por_bulto`.

**No hay precio por litro ni por kilo derivado del contenido.** Existió y se
sacó (2026-09-07, pedido de Agus): en un kiosco no se decide nada con eso, y un
número que nadie mira es código que hay que mantener igual. Si vuelve a pedirse,
el dato para calcularlo sigue estando en `productos.contenido`.

**Un audio nunca escribe directo.** `/api/voz` devuelve una propuesta; la
escritura pasa siempre por `src/app/acciones.ts` después de que alguien confirmó.
Si aparece la tentación de "cargar automático cuando la confianza es alta", no.

**El PIN no viaja al navegador.** Lo que va en la cookie es un HMAC firmado con
el PIN como clave (`src/lib/sesion.ts`). No guardes el PIN en una cookie, ni en
`localStorage`, ni lo mandes en una respuesta. Y las comparaciones van en tiempo
constante, no con `===`.

**Hay dos usuarios: administrador y empleado** (2026-12-30, pedido de Agus). El
admin entra con el PIN. El empleado no tiene PIN: ve las ventas de la jornada
—sin números, totales, otros días, modificar ni anular—, vende, y habla sólo con
el asistente de D. Se cambia desde el menú. «Sin PIN» vale sólo en un aparato
donde alguna vez se puso el PIN (cookie `osito_aparato`): la app está en internet.
Se cumple en el servidor, en tres lugares: `permisos-empleado.ts` (lista de lo que
SÍ puede abrir; lo nuevo le queda cerrado), `vista-empleado.ts` (los costos no
viajan) y cada función de `acciones.ts`, que arranca con `exigirAdmin()`,
`exigirSesion()` o `exigirAsistente()` — una acción nueva sin eso no pasa el test
`permisos-empleado.test.ts`. Lo que llama a una acción sin cookie desde el servidor
(`/api/carga`, el aviso de MP) va adentro de `conPermisoInterno()`.

**El middleware sólo deja pasar sin PIN lo que la PWA necesita** para poder
instalarse: manifest, iconos, `sw.js` y `/sin-conexion`. Nada que muestre datos.
`/pagar` (2026-12-20) es la página del QR del mostrador: sólo el alias de cobro, sin tocar la base.
La única excepción con datos es `/api/widget` (2026-12-16, pedido de Agus,
sabiendo que queda público): los totales del día y de la semana para el widget
del iPhone. Sólo agregados; no le agregues clientes, costos ni renglones.

**Los nombres que se normalizan se eligen con `SelectorNombre`.** Proveedor,
marca, producto y cliente comparten ese campo, y no es cosmético: filtra con
`normalizarNombre()`, la MISMA función que la base usa en su índice único, y
muestra el alta como una fila aparte ("Crear X, no estaba en la lista"). Que la
pantalla y el servidor compartan esa función es lo que hace que lo que ves sea
lo que va a pasar. No vuelvas a `<datalist>`: lo dibuja el sistema operativo
—en Windows es un cuadro negro—, compara el texto crudo (así "coca cola" no
encontraba "Coca-Cola") y no distingue elegir de crear, que es como se termina
con el mismo proveedor cargado tres veces.

**El pedido al proveedor NO es una compra.** Vive en `reposiciones` /
`reposiciones_items` (`/reponer`), aparte de `compras`, y la razón es el costo:
`costoDeReferencia()` sale de la última compra, así que meter ahí un pedido con
precios estimados haría que todo el catálogo calcule márgenes contra plata que
nadie pagó todavía — sin avisar. El `importe_bulto_centavos` del renglón es
nullable y sin default: mientras el proveedor no cantó el precio, eso es
*todavía no sabemos*, y el total dice que está incompleto en vez de mentir.

«Traer lo de siempre» arranca el pedido con lo que ya se le compró a ese
proveedor. Copia las cantidades pero **no el importe**: el precio de la vez
pasada no es el de hoy. Se muestra al lado («antes $7.000 el bulto») y un ▲
marca cuando subió.

**Una transferencia se cruza por MONTO y HORA, nunca por nombre.** La venta
«por transferencia» queda pendiente (como la del QR) y el mostrador le pregunta
a Mercado Pago cada 4 s si entró un cobro de ese monto exacto, aprobado, que no
sea de un QR, no anterior a 5 min de la venta y no usado por otra
(`elegirTransferencia()` en `src/lib/conciliacion.ts`; `cobros_mp.mp_id` es
único). Mercado Pago NO tiene webhook para transferencias recibidas: por eso se
consulta. Varias ventas esperando el mismo monto van en orden de llegada —para
la caja da igual cuál es cuál—. El nombre de quien paga no se tipea en el
mostrador: el cliente se descubre DESPUÉS, por el CUIT/DNI que manda Mercado
Pago (`clientes.documento`, único). Si ya existe es él; si no, se le crea el
perfil con el nombre que manda MP. Un homónimo con otro documento lleva los
últimos 4 dígitos al lado: dos Juan Pérez no se fusionan. Sin documento no se
asocia a nadie. Naranja X no tiene API pública para esto: el alias de la caja
es el de Mercado Pago.

**La comisión de Mercado Pago se calcula, no se carga** (2026-12-22, pedido de
Agus: «los costos de cobrar con el posnet»). Es `monto − neto` del cobro
vinculado (`comisionDelCobro()` en `conciliacion.ts`); sin neto es null, no cero.
Se ve debajo del importe de MP en cada venta y sumada por vía en el pie.
`cobros.comisionesDelPeriodo({desde, hasta})` da el resumen. **Todavía NO se
resta de la ganancia** de Finanzas: eso cambia cómo se calcula la plata y lo
decide Agus.

**En Ventas el posnet tiene su columna** (2026-12-28, pedido de Agus). La plata sigue
siendo `porMedio.mercadopago` (cae en esa cuenta): `conPosnet` en `FilaVenta` dice en
qué columna se muestra, por el ítem de recargo (`esRecargoPosnet`) o porque el cobro
vinculado fue con tarjeta. El QR del aparato sin recargo no se distingue: queda en
Mercado Pago. El logo de MP es el SVG oficial (`public/iconos/mercado-pago.svg`).

**El asistente no mira la conciliación por reloj** (2026-12-20). El vigía
(`vigia-cobros.ts`) lee la conciliación de la jornada cada ~5 min y, sólo si hay
algo NUEVO sin resolver (cobro sin venta con más de 10 min, venta MP sin cobro con
más de 30, cruzada que no se vinculó), le manda UN mensaje `[Conciliación] …` al
asistente de P (`avisarAlAsistente`, sin nombres de pagadores). Qué es nuevo y el
texto salen de `aviso-conciliacion.ts` (pura, con test: `node --experimental-strip-types
--test src/lib/aviso-conciliacion.test.ts`). Lo avisado se recuerda en memoria: un
reinicio puede repetirlo una vez. El server sólo avisa; lo que se haga lo decide el asistente.

**Toda escritura pasa por `src/app/acciones.ts`.** No agregar route handlers que
inserten. Un solo lugar por donde entra todo.

La única excepción de forma es `/api/carga` (2026-12-01, pedido de Agus): la
entrada del asistente del kiosco (un agente de Agents) por HTTPS. NO escribe
por su cuenta: la escritura es cualquier función exportada de `acciones.ts`, por
su nombre, y la lectura es una lista EXPLÍCITA de consultas de `src/lib` que no
escriben (`leer.<módulo>.<función>`). Acceso completo a propósito: Agus quiere
que el asistente pueda hacer todo. Se protege con `CARGA_TOKEN` (Bearer, tiempo
constante) y sin esa variable contesta 404. Una acción nueva en `acciones.ts`
le aparece sola al asistente: pensala también como algo que se llama desde
afuera. Lo que no existe tampoco por ahí: borrar (anular deja la fila).

**Una sola burbuja de asistente, con una pestaña por socio** (2027-01-01, pedido de Agus).
Las dos charlas quedan montadas: la pestaña dice cómo está cada una. El empleado ve sólo la de D.
El panel es de vidrio (`.chat-vidrio` en `globals.css`).
Abre creciendo desde la burbuja y cierra volviendo a ella.
El lugar de abajo con el teclado abierto se MIDE (`aireDelTeclado`): el iPhone a veces descuenta su barrita y a veces no.

**Las hojas (`Hoja`) son de vidrio y suben y bajan con animación** (2027-01-01). Vender en la
compu usa la foto ya borroneada en vez de desenfocar en vivo: la compu del mostrador es floja.
El buscador queda pegado arriba con un acceso por rubro (`data-sin-flecha`: las flechas lo saltean).

**Dos cajas en la compu** (2027-01-01, pedido de Agus: «hacer 2 cuentas al mismo tiempo»). Vender
es un popup casi a pantalla completa; «+ Otra caja» o F8 lo parte en dos (`cajas` en
`AccionesFlotantes`, `paneles` en `Hoja`). Cada caja es un `Mostrador` entero con su carrito, y abrir
o cerrar una no remonta la otra. El lector y las teclas van a la `activa` sola. El QR es uno: si una
caja lo espera, la otra no lo puede usar. Un clic afuera no cierra. En el celular, una caja y sin
título: el buscador y la × van pegados arriba.

**El paso entre pantallas lo hace `PasoDePagina`** (2027-01-01, pedido de Agus): la que está se
apaga al tocar y la nueva entra del lado que le toca según el orden del menú. Anima cada caja de
vidrio por separado, nunca un padre con opacidad. No usar `<ViewTransition>`: anima una foto sin desenfoque.

**El asistente no tiene tabla de mensajes.** La charla vive en la sesión del
asistente en Agents; `/asistente` (solapa de Inicio) la lee en vivo por
`/api/asistente/stream` y escribe con `escribirAlAsistente`. Todo lo firma el
servidor con `KIOSCO_AGENTS_SECRETO` (`src/lib/asistente.ts`): el secreto no va
al navegador. Guardar los mensajes también acá serían dos verdades.

**Avisos al celular y tareas** (2026-12-07, pedido de Agus). Una tarea tiene
dueño (`para` = «p» o «d»), hora de aviso y, si se quiere, insistencia cada N
minutos hasta que se marca hecha. Vive en la solapa Tareas de Inicio y se crea
también desde el chat (`crearTarea` por `/api/carga`). El aviso sale por dos
lados: push al celular (Web Push, `src/lib/avisos.ts`; las llaves VAPID las
genera la app sola la primera vez y las guarda en `avisos_llaves`, nadie las
copia a mano —si están `VAPID_PUBLICA`/`VAPID_PRIVADA` en el entorno, mandan
ésas— y NO se rotan: cambiarlas mata todas las suscripciones) y un mensaje al
asistente de ese socio, que se lo dice en su burbuja. El reloj es un `setInterval` de un minuto en
`src/instrumentation.ts`, no un cron aparte. Como el PIN es uno solo, el
aparato se anota a nombre de P o de D: la primera vez que se abre la app en
un celular sin avisos aparece sola la ventanita «¿De quién es este celular?»
(`PedirAvisos`, «Ahora no» la calla un día). En iPhone sólo
anda con la app instalada en la pantalla de inicio. Las tareas no se borran:
se hacen o se anulan.

**Escribir una letra en cualquier pantalla abre Vender** con eso en el buscador (pedido de Agus; se
sacó y lo pidió de vuelta el 2027-01-01). No pasa si el cursor está en un campo, si hay otra ventana
abierta (chat, compra, alta) ni con Ctrl/Cmd/Alt. F2 también la abre.

**Vender se maneja entero con el teclado** (2026-12-24, pedido de Agus). El
cursor no sale nunca del buscador: las flechas mueven una MARCA (`data-marcado`,
`useFlechas`), Enter toca lo marcado, + − y Supr tocan el renglón del carrito y F9
marca Cobrar. Tipear o escanear apaga la marca, y eso no es un detalle: el Enter
del lector caería sobre lo marcado y podría cobrar la venta. F9 marca pero no
cobra, y Enter sostenido no hace nada. A dónde va cada flecha se decide por
posición en pantalla (`src/lib/flechas.ts`). Un botón nuevo adentro de un
`[data-zona]` entra solo; un campo nuevo lleva `data-suelta`.

**El menú tiene cinco secciones y no se le agregan más.** Inicio, Ventas,
Stock, Pedidos y Finanzas, más el botón de Vender. Tareas y Cámara van aparte, como
«Especiales» (2027-01-01, pedido de Agus): no son planillas del negocio. Llegó a tener once entradas
planas y el problema no era el largo: Compras es de dónde salió lo que
hay en Stock. Como entradas sueltas te obligaban a saber de antemano en qué
pantalla vive el dato que buscás. Una pantalla nueva es una **solapa** adentro
de la sección donde uno la iría a buscar (`Solapas.tsx`), no una entrada más.
Fiado e Historial se sacaron (2027-01-01, pedido de Agus: no se usan): las tablas y las
acciones siguen, las rutas viejas llevan a Ventas.

El ancho de la columna (96 px) depende de que la etiqueta vaya ABAJO del ícono
y no al costado. Poner el texto al lado la vuelve a atar a la palabra más larga.

**Las proporciones salen de `globals.css` y de `src/components/ui/`.** Tres
alturas de control y ninguna más: `control-c` 32px (acciones dentro de una fila),
`control-m` 40px (formularios en compu) y `control-g` 48px (el mostrador, el
celular, y la acción principal de cada pantalla). Dos radios: `rounded-control`
(campos, chips) y `rounded-superficie` (tarjetas, hojas); los botones de acción
son píldora. Para un botón, un campo, elegir uno de pocos o un mensaje, usar
`Boton`, `Campo`, `Segmentado` y `Aviso` en vez de armar las clases a mano:
llegó a haber seis altos de botón distintos y cinco radios, y eso se ve
desprolijo aunque nadie sepa nombrar por qué. Una sola acción `principal` por
pantalla. Es la disciplina de un sistema como el Andes de Mercado Libre, con
los colores del kiosco: el look de Mercado Libre NO se copia.

**Una pantalla que es una sola tabla llega a los bordes** (2026-12-28, pedido de
Agus: «no me gusta que esté flotando»). Se arma con `PantallaPlanilla`: la hoja
blanca ES la planilla, sin tarjeta adentro (las solapas y los números van arriba, sobre el paisaje); en la compu la tabla llena el alto y el
pie de totales queda pegado abajo. El aspecto lo dan las variantes `in-[.al-borde]:`
de `Solapas`, `Tira` y `Tabla`. Las tarjetas (`Planilla`) quedan para las pantallas
con varios bloques, como el Inicio.

**En la lista de Ventas, un renglón por producto** (2027-01-01, pedido de Agus): su foto, el
nombre y el importe, con la hora, el medio y el total arriba. En el celular arranca COMPACTA
(una línea por venta: hora, fotos, dibujito del pago y total) y «Ver productos» la abre; se recuerda. Arriba de todo, «Ganancia» es
`margenCentavos` de `totalesDelPeriodo`, la misma cuenta que Finanzas, antes de gastos.

**Análisis muestra una pregunta por vez** (2027-01-01, pedido de Agus: «más lindo, desarrollado y
navegable»): Productos, Rubros, Reponer, Sin vender, Horarios y Caja, en `AnalisisNavegable`.
Un rubro lleva a sus productos y un producto abre su ficha. En el celular son renglones con foto
y el número del orden elegido; la planilla con todas las columnas queda para la compu. Algo
nuevo entra como otra parte, no como una tabla más abajo.

**Las pantallas no llevan título** (2026-12-26, pedido de Agus): la solapa marcada y
el menú ya dicen dónde estás. `Solapas` lleva a su derecha el período y los botones,
todo en un renglón, y guarda el título sólo para el lector de pantalla.

**El Inicio es el tablero de análisis** (2026-12-26, pedido de Agus: «análisis profundo
con mucha data»). Arriba HOY contra el mismo día de la semana pasada a la misma hora;
abajo, el período elegido. Las cuentas son puras y con test (`tablero-cuentas.ts`), las
consultas propias en `tablero.ts`. Un período en curso se compara con el anterior cortado
a la misma altura, y una conclusión sin datos que la sostengan no se escribe. Con el ojito
cerrado se borronean todas las cifras (`Discreto`): la compu la ve el cliente.

**Los lotes de gente** (2027-01-01, pedido de Agus) son bloques de día y horario con
nombre y motivo de afuera («Previa del viernes»): la lista `LOTES` de
`lotes-cuentas.ts` cubre las 24 horas de los 7 días sin pisarse (hay test), y el día es
el de la jornada. Se predice con el promedio de los mismos días de la semana, y la
pantalla dice por cuánto le viene errando. Un día que no fue normal (feriado, corte de luz) se
suma a `DIAS_RAROS`: no entra en ningún promedio ni se predice. Lo que hay que pagar
(alquiler el 5, contador, sueldos) está en `COMPROMISOS` de `compromisos.ts`; que ya
se pagó lo dicen los gastos cargados, no una marca. «Queda limpio» = lo que dejaron las
ventas − un treintavo de lo mensual − los gastos del día; los retiros no se restan. Finanzas
no cambió.

**Toda la app es vidrio sobre un paisaje** (2027-01-01, pedido de Agus: «como si
fueran widgets», «que nada aparezca de golpe», «el mismo diseño para todas las páginas»).
La foto (`Paisaje`) la pone el layout y está QUIETA: un fondo animado ya se sacó por la
memoria de la compu del mostrador. Arriba, una cifra grande al centro y las demás en
widgets (`Tira`, y `Widgets.tsx` en el Inicio); abajo, hojas casi opacas para leer. Los
colores de texto los da vuelta `.sobre-paisaje` en `globals.css`: suelto sobre la foto va
en blanco, adentro de una `section`, `.vidrio` o `.bg-tarjeta` vuelve a oscuro; una caja
clara nueva que no sea ninguna de ésas se suma a esa lista. El desenfoque (`.vidrio`) va
sólo en lo de arriba y en la MISMA caja que se anima (adentro de un padre con opacidad
aparece de golpe). Lo que entra se envuelve en `Aparece` y se anima una sola vez; las
cifras cuentan con `CifraViva`. Con el ojito cerrado, el botón tiene que seguir nítido.

**Las cuatro planillas comparten el mismo esqueleto**, en este orden:
`Solapas` (con `BarraPeriodo` al lado) → `Tira` de KPIs → `Tabla`. El período sale siempre
de `src/lib/periodo.ts`, que es una función pura: le entra lo que dice la URL y
sale el rango y el título. Antes cada pantalla resolvía su propio rango y "el
mes" de una empezaba el día 1 mientras el de la otra hacía 30 días para atrás,
así que dos pantallas que decían lo mismo no daban lo mismo.

Reglas de la planilla, que son las que la hacen leerse como Excel:

- **Una columna por medio de pago**, no una columna "medio": se ve la mezcla de
  cobro de un vistazo. El dato ya está así en `ventas_pagos`.
- **Un vacío se escribe `—`** (`<Nada/>` de `Tabla.tsx`), nunca en blanco. Una
  celda vacía y una que no cargó se ven igual, y con plata esa diferencia es la
  que te hace revisar el dato dos veces.
- **Los totales van en el pie** (`tfoot`), no arriba: arriba va la `Tira`, que
  es otra cosa. Y salen de consultas agregadas, no de sumar las filas dibujadas,
  porque la planilla está recortada.
- Las columnas tienen que caer en la misma `x` en todos los grupos. Si un rubro
  pone el costo en un lado y otro en otro, hay que volver a leer los
  encabezados en cada grupo y deja de ser una planilla.

**La ganancia sale del costo congelado en la venta.** `ventas_items.
costo_unitario_centavos` guarda lo que costaba esa unidad CUANDO se vendió. No
reconstruyas el costo desde las compras ni leas el del producto: eso reescribe
la historia cada vez que cambia un precio.

**Y ese costo es el de la TANDA, no el de la última compra** (2026-12-10,
pedido de Agus: «sino no sabemos cuánto ganamos realmente»). Primero entra,
primero sale: si quedaban 10 latas a $1.000 y llegan 24 a $1.279, las 10
viejas se venden a $1.000 de costo. Lo calcula el servidor al guardar la venta
(`costosPorTanda()` en `stock.ts`, la cuenta pura en `src/lib/tandas.ts`): las
que ya se fueron son las más viejas, `total de las tandas − hay`. Con conteo, lo
contado son las unidades más nuevas de las compras anteriores (y lo que no
alcanza a cubrir ninguna compra va al costo a mano). Stock negativo = lo que
sobra va al costo de la última tanda. Donde no se sabe (ni contado ni
comprado), queda el costo que manda el mostrador. El costo que se MUESTRA en
Stock sigue siendo el de la última compra: es lo que sale reponer.

Y lo que no se sabe se dice. Una venta cargada como total suelto no tiene ítems,
así que no tiene costo: no suma como 100% de ganancia **ni como cero**. Finanzas
muestra sobre qué porcentaje de las ventas está calculada. Es la misma regla que
la de los ítems sin precio.

**La inversión inicial no es un gasto del negocio.** Salió del bolsillo de los
socios y nunca pasó por el mostrador; contarla hundiría el mes de apertura.
`esGastoOperativo()` la excluye del balance y del resumen del mes — no lo rompas.

**La ganancia se queda en el negocio hasta que alguien la retira, y lo que se
divide en partes iguales es el RETIRO, no la ganancia.** No hace falta tabla
nueva: un retiro es un `gasto` con `categoria = 'retiro'` y su `socio_id`.

## Cámara

La webcam del mostrador transmite (`/camara/transmisor`) y se mira desde la
solapa Cámara de Inicio. **No toca la base**: el «en vivo» es el último cuadro
JPEG en memoria del proceso (una sola réplica) y las grabaciones son tramos de
un minuto en disco, `AAAA-MM-DD/HH-MM-SS.webm` en hora Argentina, dentro de
`CAMARA_DIR` (`/data/camara`, un volumen; en dev `.data/camara`). El listado sale
de leer las carpetas. Todas las rutas `/api/camara/*` van detrás del PIN: no las
agregues a la lista de lo que pasa sin PIN del middleware.

**Es la única excepción a «nada se borra»**: las grabaciones de más de 7 días se
borran solas (`borrarGrabacionesViejas`, una vez por hora desde
`instrumentation.ts`). Son video, no historia del negocio. Un tramo se sirve con
`Range` porque Safari no reproduce un `<video>` sin eso.

**Transcripción** (11/12). Un trabajo de `instrumentation.ts`, cada 5 minutos y sólo
en producción (en dev, con `CAMARA_TRANSCRIBIR=1`), llama a `transcribirPendientes()`:
manda al transcriptor local (`src/lib/transcriptor.ts`, faster-whisper en EasyPanel,
`TRANSCRIPTOR_URL`, por defecto `http://naviasoft_transcriptor:8000`) los tramos sin
texto, del más viejo al más nuevo, **de a uno** (el servidor es compartido) y sólo
si tienen más de 90 s. El resultado queda en `HH-MM-SS.json` al lado del webm
(`{texto, segmentos, transcriptoEn}`; un silencio guarda `texto: ""` para no
repetirlo; si falla guarda `{error, intentos}` y se rinde a los 3). Se borra junto
con el día. El asistente lo lee con `camara.transcripciones(dia, desde?, hasta?)`
(horas `HH:MM`) y el visor lo muestra debajo del reproductor
(`/api/camara/tramo?...&transcripcion=1`).

**El asistente se entera solo** (el server únicamente avisa, nunca escribe nada del
negocio; sin `KIOSCO_AGENTS_SECRETO` no manda nada). Dos avisos al asistente de P al
transcribir: (1) si un tramo nuevo dice «María» (sin tildes ni mayúsculas, palabra
entera) → `[Cámara · María] …` enseguida, con el tramo y el siguiente si ya está
transcripto; se marca `mariaAvisadoEn` en el json para no repetir; (2) al terminar
la corrida, si hubo voz nueva con texto, UNA línea `[Cámara] Voz nueva …` (como mucho
una cada 5 min). El análisis lo guarda el asistente con `guardarAnalisisCamara({dia,
resumen?, destacados?})` en `AAAA-MM-DD/analisis.json` (merge: destacados sin duplicar
por archivo+título, el resumen se reemplaza) y se lee con `camara.analisisCamara(dia)`;
el visor muestra resumen y destacados (tocar uno salta al `segundo`) y marca los tramos.

**La transcripción se pule, pero el original nunca se pisa** (11/12). Al transcriptor
se le manda un `prompt` (castellano rioplatense + los ~30 productos más vendidos del
mes, cacheado 1 h; tope ~200 palabras). La versión pulida con hablantes la escribe el
asistente con `guardarTranscripcionPulida({dia, archivo, texto, hablantes?})`: una línea
por intervención, `Agus P: …`, `Cliente: …`, `Persona 2: …`. Queda en el json del
tramo como `pulida: {texto, hablantes, en}` al lado de `texto`/`segmentos`, que no se
tocan. `camara.transcripciones` devuelve `archivo`, `segmentos` (desde/hasta, para
separar intervenciones) y `pulida`; el visor muestra la pulida con cada hablante de un
color y «Ver original» alterna.

## Cosas que ya mordieron

- **PGlite no crea directorios anidados.** Hay que `mkdirSync(..., {recursive:true})`
  antes de abrirlo. Está resuelto en `src/db/client.ts` y en `scripts/semilla.ts`.
- **PGlite tiene que estar en `serverExternalPackages`**, si no el bundler le
  rompe el `.wasm`.
- **`turbopack.root` está fijado** porque si no Turbopack sube buscando un
  lockfile y agarra uno suelto del home del usuario.
- **Los modelos de Groq se dan de baja.** `llama-3.3-70b-versatile` ya no existe.
  Si el paso de interpretación tira 404, mirá qué hay disponible con
  `GET https://api.groq.com/openai/v1/models` y actualizá el default de
  `GROQ_MODELO_TEXTO` en `src/lib/voz.ts`.
- **Después de `db:generate` hay que REINICIAR el dev server.** Las migraciones
  se aplican al conectar (`migrate()` en `src/db/client.ts`) y `getDb()` cachea
  la conexión por proceso: un server que ya estaba levantado nunca corre la
  migración nueva. El código pasa `typecheck`, `lint` y `build` —el SQL se arma
  en runtime— y la página revienta con `Failed query: column ... does not
  exist`. Ya pasó con `multiplicador_milesimas`.
- **Los scripts de base se corren con el dev server APAGADO.** `getDb()` cachea
  la conexión por proceso, y PGlite es un solo escritor por directorio: si
  `db:semilla` o `db:catalogo` escriben mientras el server tiene `.data/pg`
  abierto, el script dice que hizo todo y la app sigue mostrando lo de antes.
  No falla, miente. Lo mismo al borrar `.data`: hay que reiniciar el server
  después.
- **Se trabaja contra la base de PRODUCCIÓN, no contra una local de juguete**
  (decisión de Agus, 2026-11-09). Es un kiosco con un solo usuario: los datos
  que importan —el catálogo real, los precios, los pedidos— están en prod, y
  armar algo contra datos inventados no sirve para decidir nada.

  El camino es un túnel SSH: `npm run tunel` deja la base en `localhost:45432`
  y `.env.local` apunta ahí. **No se abre el puerto a internet**: EasyPanel lo
  publica con `sslmode=disable`, o sea la clave en texto plano, y un puerto de
  Postgres abierto lo escanean bots todo el día. La clave del túnel está
  restringida en el servidor a reenviar ese puerto y nada más: no abre shell.

  Lo que esto implica y hay que tener presente SIEMPRE: con el túnel abierto,
  `npm run dev` escribe en la base de verdad. Una venta de prueba es una venta.
- **Los scripts de base van a donde apunte `DATABASE_URL`.** `scripts/lib/base.ts`
  usa la misma regla que la app: si la variable está definida (leyendo `.env.local`
  y `.env` a mano, porque un script lanzado con `node` no pasa por Next), conecta
  a ese Postgres; si no, a PGlite. **Siempre imprime a qué base va antes de tocar
  nada** — la primera línea de la salida es `Base: …`, y si no la leíste no sabés
  qué estás por modificar.
- **Escribir en producción pide `--prod` aparte.** `db:catalogo` borra todo lo que
  no generó dentro de `RUBROS_PROPIOS` y `db:limpiar --aplicar` borra productos:
  contra producción eso no se deshace y no hay backup del que tirar. Por eso el
  freno corta **antes de conectar** —ni siquiera corre las migraciones— y por eso
  son dos banderas y no una: "quiero escribir" y "sé que es producción" son dos
  decisiones distintas. Sin `--aplicar` contra producción el script sólo lee y ni
  migra.
- **El catálogo se lleva a producción con `db:sincronizar`, no con el
  importador.** `db:importar` sale a buscar a catálogos ajenos que cambian y
  vuelve a meter lo que ya se podó: contra prod no da lo mismo. Lo que hay que
  llevar es el estado aprobado, no repetir el proceso que lo produjo. El script
  no borra nada y sólo completa campos en `null`, así que un precio cargado
  desde el celular le gana al catálogo de referencia.
- **El escaneo cobraba el código como precio.** Hasta el 2026-11-09, un código
  que no estaba cargado caía al monto suelto y metía un renglón "Varios" de
  miles de millones de pesos, sin error. Pasaba seguido porque de los productos
  con precio de venta la mayoría todavía no tiene código. Dos redes ahora:
  `pareceCodigoDeBarras()` corta el camino antes, y `TOPE_SUELTO` en
  `Mostrador.tsx` rechaza un renglón de más de $1.000.000.
- **Una función de `stock.ts` en un componente de cliente rompe el build.**
  `stock.ts` importa `src/db/client.ts`, así que traer de ahí una FUNCIÓN (no un
  tipo) arrastra el driver de Postgres al bundle del navegador y el build muere
  con `module not found`. Un `import type` se borra en compilación y no pasa
  nada; un import normal, sí. Por eso los helpers de código de barras viven en
  `src/lib/codigos.ts`, que no depende de nada.
- **Una `DATABASE_URL` VACÍA en el entorno le gana al `.env.local`.** Esta
  máquina trae `DATABASE_URL` y `DIRECT_URL` definidas pero vacías, y Next NO
  pisa lo que ya está en `process.env`: los `.env*` sólo rellenan lo ausente.
  Resultado: la cadena vacía gana, `src/db/client.ts` la ve falsy y cae a
  PGlite. **No hay ningún error** — las dos bases tienen el mismo schema, así
  que la app anda perfecto con los datos equivocados. El 2026-11-09 nos hizo
  leer números de la base local creyendo que eran de producción. Por eso
  `npm run dev` pasa por [scripts/dev.mjs](scripts/dev.mjs), que borra esas
  variables si están vacías, y por eso la app imprime `[base] conectado a …`
  al arrancar. **Si no leíste esa línea, no sabés contra qué estás trabajando.**
- **El túnel se corta solo y no avisa.** Pasó con `Connection reset by peer`
  después de un rato quieto. `npm run tunel` ahora manda latido cada 30 s y se
  vuelve a levantar solo, avisando en pantalla mientras está caído. Igual, la
  verdad la dice el log `[base]` de la app, no el túnel.
- **Los ids se validan contra un regex de UUID** antes de ir a la base: sin eso,
  una URL con basura sale como 500 en vez de 404.

## Idioma

Todo en castellano rioplatense: nombres de tablas, columnas, funciones,
variables, comentarios y textos de pantalla. No mezclar con inglés.
