# Catálogo: dudas para resolver

Generado el 2026-12-01 a partir de `carga-inicial.csv` (272 renglones), con los catálogos de Jumbo, Carrefour, ChangoMas y Disco. Resultado en `catalogo-final.csv`.

- **EAN de confianza alta: 39.** Marca, variante y tamaño coinciden y no hay otro candidato.
- **EAN de confianza media: 34.** Es el producto, pero con un supuesto (por ejemplo, "Fanta" = naranja) o con otro código conocido del mismo envase. Están abajo, para revisar.
- **Sin EAN: 199** (105 con candidatos que no se pudieron separar y 94 sin nada que buscar o sin resultados).

Todos los EAN se volvieron a pedir por código exacto a las 4 tiendas y pasan el dígito verificador.

## Posibles duplicados dentro de la lista

- **Matilda** (10) y **Alfajor Matilda** (10): el cuaderno dice "10 Matilda". ¿Son 10 o 20?
- **Pringles** (3) y **Pringles grandes** (3): ¿las mismas?
- **Galletitas Mediatarde** aparece dos veces (6 y 2). ¿Son 8 en total?
- **Alfajor Tri-Shot** aparece dos veces (8 y 1), más **Tri-Shot blanco** (3). Los dos primeros son el mismo producto (Shot triple con maní): el EAN quedó solo en el primero.
- **Alfajor Fantoche** (12) y **Fantoche triple chocolate** (8): la nota del cuaderno pregunta si son los mismos.
- **Pack Coca-Cola 2,25 L** (cuaderno) y **Coca-Cola 2,25 L** (MDB 30/11): ¿la misma compra?
- **Jugo Baggio 200 ml** (cuaderno) y **Baggio chico naranja / multifruta (pack)** (MDB): ¿el renglón del cuaderno es alguno de esos sabores?
- **Pack de agua Manaos** y **Agua Villa Manaos 2 L / 600 ml**: ¿el pack es de alguna de esas?
- **Bon o Bon dorado** (4) y **Bon o Bon x30 (caja)** (1): si la caja se vende suelta, es el mismo bombón.
- **Jorgito x6** y **Alfajor Jorgito blanco / negro**; **Mini Fantoche x6** y **Fantoche**: ¿el x6 se vende entero o se desarma?
- **Azúcar (paquete)** (10, cuaderno) y **Azúcar Ledesma 1 kg** (10, Maxiconsumo): la nota dice que son aparte; si el del cuaderno también es Ledesma 1 kg, es el mismo producto.

## Sin EAN por ambigüedad

Hay varios productos posibles y el nombre no alcanza para elegir. Con el envase en la mano se resuelve: escanearlo, o decir cuál es.

- **Azúcar Hileret 250 g** (Almacén): Hileret 250 g hay light e impalpable; no dice cuál. Candidatos: `7794940000550` Edulcorante en Polvo Hileret Light 250 Grs; `7794940000147` Azucar Hileret Impalpable Caja 250 G
- **Café Arlistan 100 g** (Almacén): Arlistan 100 g tiene varias versiones (Suave Más Aroma, Suave, soluble, descafeinado). Candidatos: `7790070933645` Café Suave Mas Aroma Arlistan 100 Gr; `7790070936493` Arlistán Suave X 100 Gr; `7791150016531` Café Arlistan Soluble X 100 Gr
- **Café en saquitos La Morenita (caja)** (Almacén): la caja viene de 12 o de 20 saquitos. Candidatos: `7790170903005` Café Intenso 60 Grs x 12 Un La Morenita; `7790170903937` Café Torrado Tostado con Azúcar 100 Grs x
- **Edulcorante Hileret x100** (Almacén): Hileret x100 hay clásico, stevia, Zucra, sweet; no dice cuál. Candidatos: `7794940000116` Endulzante Hileret Clasico X 100 Sobrecito; `7794940000765` Edulcorante Stevia x 100 Un 80 Grs Hileret; `7794940000611` Edulcorante en polvo x 100 Un 80 Grs Hiler
- **Edulcorante Hileret x50** (Almacén): Hileret x50 hay clásico (2 códigos), stevia y Zucra. Candidatos: `7790490998026` Edulcorante x 50 Un 40 Grs Hileret; `7794940000109` Endulzante Hileret Clasico X 50 Sobrecitos; `7794940000758` Edulcorante Stevia x 50 Un 40 Grs Hileret
- **Mate cocido Taragüí** (Almacén): no dice cuántos saquitos (25/50/100). Candidatos: `7790387800050` Mate Cocido 75 Grs x 25 Un Taragui; `7790387800067` Mate Cocido 150 Grs x 50 Un Taragui; `7790387800074` Mate Cocido 300 Grs x 100 Un Taragui
- **Mostaza Natura** (Almacén): no dice tamaño (250 o 500 g). Candidatos: `7791866004211` Mostaza 250 Grs Natura; `7791866000510` Aderezo Mostaza 500 Grs Natura
- **Puré de tomate Arcor** (Almacén): no dice tamaño (210/520/530/1050 g). Candidatos: `7790580146115` Pure De Tomate Arcor X 520 Gr; `7790580138844` Pure De Tomate Arcor X530g; `7790580129279` Puré de Tomate 210 Grs Arcor
- **Sal fina Celusal** (Almacén): no dice tamaño ni envase (caja/paquete/salero 500 g, 250 g). Candidatos: `7790072001014` Sal Fina Celusal 500 Gr.; `7790072002080` Sal Fina Celusal 500 Gr; `7790072001038` Sal Fina Celusal 500 Gr
- **Tomate en lata Arcor** (Almacén): en lata hay entero y cubeteado. Candidatos: `7790580647001` Tomate Perita Arcor Entero Lata 415 G; `7790580647018` Tomate Perita Arcor Cubeteado Lata 415 G P
- **Té Taragüí** (Almacén): no dice variedad ni cantidad de saquitos. Candidatos: `7790387000122` Té Taragui Internacional 25 Saquitos; `7790387800135` Té Negro 50 Grs x 25 Un Taragui; `7790387800142` Te Sin Filtro Diamantado Taragui 50 Saquit
- **Yerba Amanda 500 g** (Almacén): Amanda 500 g tiene tradicional, suave, selección especial, despalada…. Candidatos: `7792710000182` Yerba Amanda Tradicional 500 Grs; `7792710006436` Yerba Mate Suave con Palo 500 Grs Amanda; `7792710000090` Yerba Mate con Palo Especial 500 Grs Amand
- **Yerba Cruz de Malta 500 g** (Almacén): hay tradicional, selección especial, sin palo y saborizadas. Candidatos: `7790070509048` Yerba Tradicional Sin Tacc Cruz De Malta 5; `7790070507389` Yerba Mate Seleccion Especial Cruz De Malt; `7791445001013` Yerba Mate Cruz De Malta Con Palo Paquete
- **Yerba Rosamonte 500 g** (Almacén): Rosamonte 500 g tiene especial, suave, plus, 55 aniversario…. Candidatos: `7790411000029` Yerba Mate Rosamonte Con Palo 500 Gr; `7790411000050` Yerba Mate con Palo 500 Grs Rosamonte; `7790411000500` Yerba Mate Rosamonte Con Palo Suave Paquet
- **Agua Villa Manaos 600 ml** (Bebidas): en 600 ml hay sin gas y con gas. Candidatos: `7798113300270` Agua sin gas Villamanaos 600 ml; `7798113300287` Agua mineral con gas Villamanaos en botell
- **Frizze** (Bebidas): no dice sabor ni envase (Blue/Limonata/Pomelata, botella 1 L o lata 473). Candidatos: `7791540053184` Frizante Frizze Blue 1lt; `7791540053153` Bebida Frizzante Sabor Blue 473 Cc Frizze; `7791540053191` Frizante Frizze Limonata 1lt
- **Gaseosa Manaos 600 ml** (Bebidas): no dice sabor (cola, lima limón, pomelo…). Candidatos: `7798113300201` Gaseosa cola Manaos 600 ml; `7798113300218` Gaseosa lima limón Manaos 600 ml; `7798113301093` Gaseosa Manaos pomelo blanco en botella 60
- **Jugo Baggio 1 L** (Bebidas): no dice sabor. Candidatos: `7790036000329` Jugo Baggio Pronto Naranja; `7790036000343` Jugo Baggio Pronto Durazno; `7790036000367` Jugo Listo Baggio Pronto Mix Frutal 1lt
- **Jugo Baggio 200 ml** (Bebidas): no dice sabor. Candidatos: `7790036000565` Jugo Listo Baggio Pronto Naranja 200cc; `7790036000572` Jugo Listo Baggio Pronto Manzana 200cc; `7790036000619` Jugo Listo Baggio Pronto Multifrut 200cc
- **Pack Coca-Cola 2,25 L** (Bebidas): posible duplicado de 'Coca-Cola 2,25 L' (MDB 30/11); un pack tiene código propio distinto de la botella suelta. Candidatos: `7790895000997` Gaseosa Coca-cola Sabor Original 2.25 L (botella suelta); `7790895005091` Coca Cola 2,25 L - Pack 4 (pack x4)
- **Sky** (Bebidas): no dice tamaño ni sabor (700 ml original, 750 ml, Infusions). Candidatos: `7791200200828` Vodka 700ml Skyy; `7791200000213` Vodka Skyy 750 Ml
- **Smirnoff** (Bebidas): no dice tamaño ni sabor; el clásico es 700 ml. Candidatos: `7791250001345` Vodka Smirnoff 700 Ml; `7791250002243` Vodka Smirnoff Watermelon 700cc; `7791250001871` Vodka Smirnoff Raspberry 700 Ml
- **Speed chico** (Bebidas): 'chico' puede ser 250 o 269 ml. Candidatos: `7798119220015` Bebida Energizante Speed Unlimited 250 Ml; `7798119220299` Energizante Speed Unlimited 269cc
- **Don Satur** (Galletitas): no dice cuál: bizcochos dulces/salados 200 g, talitas…. Candidatos: `7795735000335` Bizcochos Sabor Dulce 200 Grs Don Satur; `7795735000328` Bizcochos De Grasa Don Satur 200 Gr; `7795735000106` Talitas 140 Grs Don Satur
- **Galletitas Cerealitas** (Galletitas): no dice variedad ni gramos. Candidatos: `7622201736033` Galletitas Saladas Clásicas 212 Grs Cereal; `7622201745981` Galletitas Cracker Cereal Salvado Cerealit; `7622202273995` Galletitas Avena Miel 170gr Cerealitas
- **Galletitas Criollitas** (Galletitas): no dice tamaño (100 g, 300 g, 400 g, 499 g). Candidatos: `7790040377707` Galletitas De Agua Criollitas Originales 1; `7790040377806` Galletitas De Agua Criollitas Originales 3; `7790040139015` Galletitas Criollitas 499 Gr
- **Galletitas Mediatarde** (Galletitas): no dice tamaño (105 g, 315 g, 420/440 g); posible duplicado con el renglón siguiente. Candidatos: `7790040143593` Galletitas clásicas Mediatarde 105 g.; `7790040133686` Galletitas Mediatarde clásicas 105 g; `7790040135734` Galletitas Mediatarde X420g
- **Galletitas Mediatarde** (Galletitas): duplicado del renglón anterior; mismo problema de tamaño. Candidatos: `7790040143593` Galletitas clásicas Mediatarde 105 g.; `7790040133686` Galletitas Mediatarde clásicas 105 g; `7790040135734` Galletitas Mediatarde X420g
- **Galletitas Oreo** (Galletitas): no dice tamaño ni variedad (original 118 g, mini 50 g…). Candidatos: `7622201735296` Galletitas Oreo Rellenas Con Crema Sabor O; `7622201761288` Galletitas Oreo Mini Rellenas Sabor Origin; `7622202219337` Galletitas Mini Oreo Rellenas Con Crema Sa
- **Galletitas Pepas 200 g** (Galletitas): sin marca; en 200 g hay Terepín, Kapac, Dimax, Arrozen…. Candidatos: `7798054220156` Galletitas Terepín Pepas 200 Gr; `7794906020080` Galletitas Pepas 200 Gr Kapac
- **Galletitas Pepas 400 g** (Galletitas): sin marca; en 400 g hay Terepín, La Nonna, Arcor…. Candidatos: `7798054220149` Galletitas Terepín Pepas 400 Gr; `7798048730340` Delicia De La Nonna Pepas X 400; `7790040617902` Galletitas Pepas Arcor X400 Grs
- **Galletitas Pepitos** (Galletitas): no dice tamaño; y la de 119 g tiene 3 códigos distintos en las tiendas. Candidatos: `7622201735906` Galletitas Sabor Chips de Chocolate 119 Gr; `7622201808662` Galletitas Pepitos 119g; `7622201503260` Pepitos Regular 60x119g
- **Galletitas Pitusas vainilla** (Galletitas): vainilla hay de 160 g y de 300 g. Candidatos: `7791324157022` Galletitas Rellenas Sabor Vainilla 160 Grs; `7791324157428` Galletitas Pitusas vainilla mini 300 g.
- **Kesitas (caja)** (Galletitas): no dice gramos (75 g, 125 g, 250 g estuche). Candidatos: `7790040003606` Galletitas Snacks Sabor Queso 75 Grs Kesit; `7790040173200` Galletitas Kesitas 125 Gr; `7790040144033` Galletitas Saladas Sabor Queso 250 Grs Kes
- **Rex (caja)** (Galletitas): no dice gramos (75 g, 125 g, 225 g). Candidatos: `7790040003569` Galletitas Saladas 75 Grs Rex; `7790040719804` Galletitas Rex Original 125 Gr; `7790040144125` Galletitas Saladas Sabor Original 225 Grs
- **Surtidas Bagley** (Galletitas): no dice gramos (400 g). Candidatos: `7790040147720` Galletitas surtidas Bagley en bolsa 400 g.
- **Alfajor Fantoche** (Alfajores): no dice cuál (simple Night/Day 50 g o triple); posible duplicado con 'Fantoche triple chocolate'. Candidatos: `7791672002067` Alfajor Fantoche Simple Night 50 Gr; `7791672002074` Alfajor Fantoche Simple Day 50 Gr; `77991577` Alfajor Triple Sabor Chocolate 85 Grs Fant
- **Alfajor Fantoche triple dulce de leche** (Alfajores): los dos triples Fantoche son de dulce de leche: ¿es el blanco (77991584)?. Candidatos: `77991584` Alfajor Fantoche Triple Leche X 85 Gr; `77991577` Alfajor Triple Sabor Chocolate 85 Grs Fant
- **Alfajor Milka** (Alfajores): no dice cuál (simple mousse 42 g, súper dulce de leche 70 g, triple mousse 55 g…). Candidatos: `7622300759506` Alfajor Milka Simple Mousse 42 Gr; `7622202370021` Alfajor Simple Super Dulce De Leche X 70 G; `77903785` Alfajor Triple Sabor Mousse 55 Grs 1 Un Mi
- **Alfajor Terrabusi** (Alfajores): no dice cuál (clásico 50 g, triple clásico 70 g, glaseado 38 g…). Candidatos: `77939234` Alfajor Sabor Chocolate Negro 50 Grs Terra; `77903792` Alfajor Terrabusi Triple Clásico 70g.; `7622300202859` Alfajor Terrabusi Blanco Glaseado 38 Gr
- **Jorgito x6** (Alfajores): no dice cuál pack de 6 (negro, blanco, mini…). Candidatos: `7790957000026` Alfajor Negro Con Dulce De Leche Jorgito 3; `7790957000019` Alfajores Blancos 300 Grs x 6 Un Jorgito; `7790957000545` Alfajor Negro Con Dulce De Leche Jorgito M
- **Mini Fantoche x6** (Alfajores): mini x6 hay de chocolate y blanco. Candidatos: `7791672002012` Alfajor Mini Sabor Chocolate 150 Grs x 6 U; `7791672002005` Alfajor Mini Blanco Fantoche 6 U
- **Bon o Bon x30 (caja)** (Golosinas): la caja x30 tiene código propio y no aparece; si se vende suelto, es el mismo producto que 'Bon o Bon dorado' (77958921). Candidatos: `77958921` Bombón Leche Bon O Bon 15 Gr
- **Bubbaloo (caja)** (Golosinas): no dice sabor; los chicles sueltos de 5 g son menta, tutti frutti, uva, frutilla (y la caja tiene otro código). Candidatos: `77982346` Chicle de menta Bubbaloo 5 g.; `77982353` Chicle de tutti frutti Bubbaloo 5 g.; `77982377` Chicle de uva Bubbaloo 5 g.
- **Butter Toffees** (Golosinas): no dice sabor ni bolsa (80 g, 140 g, 822 g). Candidatos: `7790580118846` Caramelos Butter Toffees Aguila 822 Gr; `7790580134204` Caramelos Butter Toffees Surtido 140g; `7790580152093` Caramelos Butter Toffees Sabor Leche 80 Gr
- **Caramelos Arcor Miel y Menta** (Golosinas): no dice bolsa (150 g, 335 g, 405 g). Candidatos: `7790580118297` Caramelos Arcor Rellenos Miel + Menta 335; `7790580343606` Caramelos Arcor Rellenos Miel Con Menta 40; `7790580470104` Caramelos Arcor Duros Rellenos Miel Con Me
- **Caramelos gajito** (Golosinas): no dice bolsa (80/140/485/975 g); también existe Gajitos de Lipo. Candidatos: `7790580152192` Caramelos Gajitos Surtido 80 Grs Arcor; `7790580134242` Caramelos surtidos gajitos Arcor bolsa 140; `7790580212001` Caramelos Arcor Duros Frutales Gajitos X 9
- **Caramelos masticables Misky** (Golosinas): no dice bolsa (498 g, 800 g, frutales 800/810 g). Candidatos: `7790580178109` Caramelos masticables Misky 800 g.; `7790580113704` Caramelos Misky Masticables Frutales Bsa 8; `7794612100441` Caramelos masticables Misky bolsa 498 g.
- **Cereal Fort** (Golosinas): 'Cereal Fort': ¿barra Fel-Fort? hay original, manzana, flekos. Candidatos: `7790206039005` Barra De Cereal Fel-fort Original X 69gr B; `7790206039050` Barra De Cereal Fel-fort Manz X 66gr Bar 6; `7790206039203` Barra De Cereal Fel-fort Flekos X 54gr Bar
- **Chocolate Cofler Aireado 27 g** (Golosinas): 27 g hay con leche, mixto y blanco. Candidatos: `7790580103361` Chocolate Aireado Cofler 27 Gr; `7790580103385` Chocolate Aireado Cofler 27 Gr; `7790580103378` Chocolate Blanco Aireado Cofler 27 Gr
- **Chocolate Cofler Aireado 55 g** (Golosinas): 55 g hay con leche (7790580033408, solo Jumbo/Disco), mixto y blanco. Candidatos: `7790580033408` Chocolate Cofler Aireado 55 Gr; `7790580103422` Chocolate Cofler Aireado Mixto 55 Gr; `7790580103415` Chocolate Cofler Aireado Blanco 55 Gr
- **Gomitas Mogul Tiburones** (Golosinas): no dice tamaño; en tiendas solo bolsita 30 g, y la nota dice '¿1 caja?'. Candidatos: `7790580200114` Gomitas Mogul Tiburoncito 30 Gr
- **Gongys** (Golosinas): no dice cuál (trenza, nubecitas, frutilla 28 g…). Candidatos: `7798186030593` Malvaviscos Billiken vainilla trenza gongy; `7798186033594` Nubecitas Gongys 28 g.; `7798186033570` Marshmallows Gongys 28g
- **Hershey's** (Golosinas): no dice cuál (con leche 82 g, cookies and cream 77 g…). Candidatos: `7899970402814` Hersheys Chocolate Con Leche 82gr; `7899970402852` Hersheys Cookies And Cream 77gr
- **Huevo Kinder** (Golosinas): cada edición del huevo tiene su código (M&B, verde, Lui…). Candidatos: `77954930` Huevo Sorpresa M&b 20 Gr Kinder; `78931039` Kinder Huevo Verde 20 Gr; `7898024395850` Huevo Kinder Sorpresa Lui 20 Gr
- **Integra dulce de leche** (Golosinas): hay coco y DDL, banana y DDL, proteica DDL. Candidatos: `7798343751668` Barra de Chocolate de Coco y Dulce de Lech; `7798343751675` Barra de Chocolate Sabor Banana y Dulce de; `7798343751972` Barra proteica Integra de dulce de leche 4
- **Integra maní** (Golosinas): hay chocolate y pasta de maní 41 g y proteica maní y chocolate 45 g. Candidatos: `7798343751699` Barra De Chocolate Pasta De Mani X 41 Grs; `7798343751422` Barra Proteica Sabor Maní y Chocolate 45 G
- **Kinder Joy** (Golosinas): unidad 20 g (78602731) pero Carrefour la publica como 'celeste 40 g'; hay x2 y rosa. Candidatos: `78602731` Huevo Kinder Joy 20 Gr; `7861002900421` Huevo Kinder Joy 2 U; `7797394002453` Huevo De Chocolate Kinder Joy 40 Gr
- **KitKat** (Golosinas): no dice cuál (leche, dark, white, cappuccino, triple). Candidatos: `7891000248799` Oblea Leche 4 Fingers 41.5 Grs Kitkat®; `7891000379073` Oblea Dark 4 Fingers 41,5 Grs Kitkat®; `7891000379028` Oblea White 4 Fingers 41.5 Grs Kitkat®
- **Mentho-Plus Duo x12** (Golosinas): Duo tiene cereza/naranja y uva/limón; y la caja x12 tiene código propio. Candidatos: `77978776` Caramelos Mentho Plus Duros X29gr-duo-cere; `77978769` Caramelos Mentho Plus Duros X29gr-duo-uva/
- **Mentho-Plus Zero x12** (Golosinas): no dice sabor (cherry, strong…). Candidatos: `77946805` Caramelos Mentho Plus Cherry 30.4 Gr; `77901095` Caramelos Menthoplus strong zero 27 g.
- **Mentho-Plus x12** (Golosinas): no dice sabor (mentol, naranja, cereza…). Candidatos: `77964564` Caramelos Mentho Plus Mentol 30,4 Gr; `77944412` Pastillas Mentho Plus Naranja 27.2gr
- **Mogul Extreme sandía** (Golosinas): no dice tamaño (50 g, 80 g, lenguas, tubitos). Candidatos: `7790580129347` Mogul Sandia Extreme 50 Rg; `7790580153915` Gomitas Sandia Extreme X 80 Grs Mogul; `7790580154615` Lenguas Extreme Sandi X 80 Grs Mogul
- **Nugatón** (Golosinas): no dice cuál (postre 75/100 g, oblea 27 g). Candidatos: `7792360092711` Postre Nugaton 75 Gr; `7792222041055` Oblea Leche 27 Gr Nugaton
- **Palito de la Selva** (Golosinas): no dice bolsa (150 g, 600 g, 660 g). Candidatos: `7790380258018` Caramelos Palitos De La Selva X 150 Gr; `7622201802592` Palitos De La Selva 660gr; `7622210654854` Caramelos masticables Palitos De La Selva
- **Paragüitas** (Golosinas): solo aparece la caja x20 (7790206009534); el paragüita suelto tiene otro código. Candidatos: `7790206009534` Chocolate Paraguitas Caja 20 U (caja x20)
- **Pico Dulce** (Golosinas): probablemente la barra de 14 g (77991959), pero no lo dice. Candidatos: `77991959` Chupetín Barra 14 Grs Pico Dulce; `7792860004542` Chupetines Pico Dulce 5 U
- **Pop** (Golosinas): no dice cuál (Mr Pops, Push Pop, Ring Pop…). Candidatos: `7790580151171` Chupetin Mr Pops Explosive Frutilla 10gr
- **Pop Evolution** (Golosinas): no dice sabor (cherry, blueberry, tutti frutti…) ni peso de la bolsa. Candidatos: `7790580118037` Chupetin Evolution Cherry Mr.pops 480 Gr; `7790580118099` Chupetin Evolution Blueberry Mr. Pops 432; `7790580116811` Chupetines Sabor Surtido 432 Grs Mr Pop´s
- **Rocklets chico** (Golosinas): si es el de 20 g, tiene 2 códigos (7790580421007 y 39372734) más ediciones especiales. Candidatos: `7790580421007` Confites Sabor Chocolate con Leche 20 Grs; `39372734` Confites Sabor Chocolate con Leche 20 Grs
- **Rocklets grande** (Golosinas): no dice gramos (120, 130, 150 g). Candidatos: `7790580107635` Choc Rocklets Bolsa 150g.; `7790580145040` Confites Rocklets De Chocolate 130 Grs
- **Sugus confitados** (Golosinas): no dice gramos (25 g, 50 g, 200 g). Candidatos: `7790580056001` Caramelos Sugus Confitados 50 Gr; `7790580061807` Caramelos Sugus Confitados Paquete 25 Gr
- **Topline Seven (caja)** (Golosinas): no dice sabor; la caja tiene código propio. Candidatos: `77983794` Chicles Topline Buble Fun 14 G; `77964137` Chicles Sabor Menthol 14 Grs x 1 Un Toplin; `77948496` Chicle 7 Violet Cherry X 14 Gr Topline
- **Vocación** (Golosinas): no dice variedad ni tamaño (clásica 141 g, acaramelada 145 g, x3…). Candidatos: `7790040146389` Galletitas Vocacion Clasica X141g; `7790040133211` Galletita Vocacion Acaramelada X145g
- **Chizitos Krachitos** (Snacks): no dice gramos (60, 125, 170 g). Candidatos: `7794520869003` Chizitos Sabor Queso 60 Grs Krachitos; `7794520870450` Palitos de maíz Krachitos sabor queso 125; `7794520869010` Chizitos Queso Krachitos 170 Gr
- **Maní pelado Krachitos** (Snacks): no dice gramos ni si es salado o sin sal. Candidatos: `7794520412650` Maní pelado Krachitos frito salado 65 g.; `7794520870443` Maní pelado frito salado Krachitos 90 grs; `7794520868983` Mani Pelado Krachitos Con Sal 70g
- **Papas Krachitos cebolla y crema** (Snacks): no dice gramos; la tienda solo tiene 90 g y el kiosco tiene otros tamaños (ver 'clásicas 105 g'). Candidatos: `7794520869140` Papas Crema Y Cebolla 90 Grs Krachitos
- **Papas Krachitos cheddar** (Snacks): no dice gramos (55, 65, 90 g). Candidatos: `7794520868297` Papas Fritas Cheddar Krachitos 55g; `7794520000796` Papas fritas Krachitos cheddar 65 g.; `7794520868877` Papas fritas Krachitos sabor cheddar en bo
- **Papas Krachitos clásicas** (Snacks): no dice gramos; la de 105 g es otro renglón. Candidatos: `7794520868914` Papas Pay Krachitos 55 Gr
- **Papas Krachitos corte americano** (Snacks): no dice gramos (50, 55, 65, 115 g). Candidatos: `7794520868808` Papas Corte Americano Krachitos 55 Gr; `7794520869324` Papas fritas corte americano Krachitos 50; `7794520442657` Papas Fritas Krachitos Corte Americáno 65
- **Papas Krachitos jamón serrano** (Snacks): no dice gramos (55 o 90 g). Candidatos: `7794520441650` Papas Fritas Krachitos 55 Gr; `7794520868853` Papas fritas Krachitos sabor jamón serrano
- **Papas Krachitos ketchup** (Snacks): no dice gramos (55, 65, 90 g). Candidatos: `7794520868280` Papas Fritas Ketchup Krachitos 55g; `7794520000666` Papas fritas Krachitos ketchup 65 g.; `7794520868891` Papas Ketchup Krachitos 90 Gr
- **Pringles** (Snacks): no dice sabor ni tamaño; posible duplicado de 'Pringles grandes'. Candidatos: `7896004009186` Papas Fritas Sabor Original 37 Grs Pringle; `7896004009155` Papas Fritas Pringles Original X104gs
- **Pringles grandes** (Snacks): no dice sabor (original 104 g, queso 109 g, crema y cebolla 109 g). Candidatos: `7896004009155` Papas Fritas Pringles Original X104gs; `7896004009179` Papas Fritas Sabor Queso 109 Grs Pringles; `7896004009162` Papas Fritas Pringles Crema Y Cebolla X109
- **Saladix 40 g** (Snacks): 40 g hay pizza y jamón. Candidatos: `7790040152021` Snacks Saladix Pizza 40gr; `7790040152014` Snacks Sabor Jamón 40 Grs Saladix
- **Saladix Cross 135 g** (Snacks): 135 g hay pizza, original y queso. Candidatos: `7790040124912` Saladix Cross 135 Gr; `7790040129641` Saladix Cross Original X135g; `7790040130890` Saladix Cross Queso X135g
- **Saladix Cross 67 g** (Snacks): 67 g hay original, picante y lima, y otro código 'cross 67/74 g'. Candidatos: `7790040129634` Snacks Salados Cross Sabor Original 67 Grs; `7790040141285` Galletitas Snacks Cross Sabor Picante y Li; `7790040124905` Saladix Cross 74 Gr
- **Jabón Rexona** (Limpieza e higiene): no dice cuál (barra 90/120 g, multipack, líquido). Candidatos: `7791293046891` Jabón En Barra Rexona Original Multipack 3; `7791293050928` Jabón de Tocador Bamboo 120 Grs x 3 Un Rex
- **Repelente Off** (Limpieza e higiene): no dice cuál (crema 200 g, aerosol 170 cc, extra duración…). Candidatos: `7790520012173` Repelente para Mosquitos Crema 200 Grs Off; `7790520025395` Repelente Para Mosquitos Family Aerosol 17; `7790520996343` Repelente Para Mosquitos Off! Extra Duraci
- **Virulana** (Limpieza e higiene): 'Virulana' lana de acero tiene 3 códigos distintos en Jumbo/Disco (rollitos x10, etc.). Candidatos: `7794440001637` Lana De Acero Virulana; `7794440001712` Lana De Acero Virulana; `7794440001705` Lana De Acero Virulana
- **Encendedor Bic Maxi** (Kiosco varios): Carrefour/ChangoMas lo publican como 'Bic Maxi/classic' pero Jumbo pone el mismo código a un encendedor de cocina; además es UPC de 12 dígitos. Candidatos: `0070330609723` Encendedor De Cocina-402-liso-bli-un.-1
- **Preservativos Prime** (Kiosco varios): no dice cuál (skin, superfino, espermicida, lubricado). Candidatos: `7791519702815` Preservativos Prime Superfino X9; `7791519702822` Preservativos Prime Extra Lubricado X9; `7791519700231` Preservativos Prime Espermicida 6 U
- **Preservativos Tulipán** (Kiosco varios): no dice cuál (clásico 6/3, ultrafino, superfino). Candidatos: `7791014001512` Preservativos Tulipan Clasico 6 U; `7791014121906` Preservativos Tulipan Ultrafino; `7791014090325` Preservativos Tulipan Clasico 3u
- **Sal fina Dos Anclas 500 g** (Almacén): 500 g viene en caja, paquete y salero, cada uno con su código. Candidatos: `7792900000138` Sal Fina Dos Anclas 500 Gr; `7792900000428` Sal Fina 500 Grs Dos Anclas; `7792900634135` Sal Fina 500 Grs Dos Anclas
- **Mayonesa Natura sachet 125 g** (Almacén): los dos códigos de 125 que hay los publican como 'sabor limón'; no se puede confirmar que sea la clásica. Candidatos: `7791866001197` Mayonesa Sabor Limón 125 Cc Natura; `7791290785106` Mayonesa Sabor Limón 125 Cc Natura
- **Sal gruesa Dos Anclas 500 g** (Almacén): 500 g viene en paquete, caja y salero. Candidatos: `7792900613079` Sal Dos Anclas Gruesa 500gr; `7792900092676` Sal Gruesa 500 Grs Dos Anclas; `7792900614021` Sal Gruesa Dos Anclas 500 Gr
- **Toallitas femeninas Doncella con alas 8 u** (Limpieza e higiene): el código 'con alas x8' (7790940216144) Jumbo y ChangoMas lo publican como 'con desodorante'; hay además ultrafina, nocturna y tanga x8. Candidatos: `7790940216144` Toallas Femeninas Doncella Con Desodorante; `7790940216236` Toallitas Femeninas Ultrafinas con Alas x; `7790940216243` Toallitas Femeninas Nocturna con Alas x 8
- **Jabón líquido Ariel doypack 800 ml** (Limpieza e higiene): 800 ml doypack hay Platinum y Delicados. Candidatos: `7790990003190` Jabon Liquido Ariel Platinum Dp 800 Ml; `7790990002810` Jabón líquido para ropa Ariel Delicados Do
- **Jabón líquido Zorro plus doypack 800 ml** (Limpieza e higiene): Zorro Plus 800 ml aparece como botella (7790990002131) y 'original 800 ml' (7790990990063); doypack no. Candidatos: `7790990002131` Detergente Liquido Zorro Plus Bot 800ml; `7790990990063` Detergente Líquido Para Ropa Zorro Plus Or
- **Cerveza Brahma** (Bebidas): no dice envase (lata 473, lata 710, retornable 1 L). Candidatos: `7792798015061` Cerveza Rubia X 710 Cc Brahma; `7792798007493` Cerveza Brahma Chopp Rubia 1lt Ret
- **Cerveza Schneider** (Bebidas): no dice tamaño (473 o 354); 354 no aparece en las tiendas. Candidatos: `7793147118860` Cerveza Rubia 473 Ml Schneider (473)
- **Cerveza Isenbeck** (Bebidas): no dice tamaño; y la de 473 tiene 3 códigos en las tiendas. Candidatos: `7795697104737` Cerveza Isenbeck 354 Ml (354); `7795697611167` Cerveza Isenbeck Premium Lata 473 Cc (473); `7793147573515` Cerveza blanca liviana Isenbeck lata 473 m (473)
- **Jugo Cepita naranja 1 L** (Bebidas): naranja 1 L tiene 3 códigos distintos en las tiendas. Candidatos: `7790895648267` Jugo Sabor Naranja 1 Lts Cepita; `7790895009815` Jugo Sabor Naranja 1 Lts Cepita; `7790895646560` Jugo Sabor Naranja 1 Lts Cepita
- **Vino Federico de Alvear** (Bebidas): no dice tipo (blanco dulce, rosado dulce, tinto). Candidatos: `7791670027086` Vino Blanco Dulce 750 Cc Federico de Alvea; `7791670027109` Vino Rosado Dulce 750 Cc Federico de Alvea; `7791670027123` Vino Federico De Alvear Red Blend 750ml

## Nombres que no se entienden

- **Arroz amarillo 1 kg**: sin marca: no se puede buscar
- **Arroz chico amarillo**: sin marca ni gramos
- **Arroz chico verde**: sin marca ni gramos; ¿'arroz verde' es arroz con espinaca/verdura?
- **Azúcar (paquete)**: sin marca ni tamaño
- **Edulcorante Si Light**: no aparece 'Si Light' en las tiendas (sí 'Si Diet' líquido 200/500 cc); ¿es ese?. Algo parecido: `7790036948188` Edulcorante Si Diet 200 cc.; `7790036020211` Edulcorante Si Diet Liquido X 500 Cc.
- **Pack de agua Manaos**: '(1/c/c)' no se entiende; ¿pack de qué tamaño? ¿con gas?. Algo parecido: `7798113301529` Manaos Aguas C/ Gas
- **Alfajor mousse**: sin marca
- **Alfajor mousse blanco**: sin marca
- **Alka x12**: en las tiendas solo hay bolsas de 200 g y 800 g; '(x12)' no corresponde a ninguna. Algo parecido: `7794612001687` Caramelos Duros Sabor Cherry y Mentol 200; `7794612002479` Caramelos Alka Duros X 800 Gr
- **Bubble ¿?**: no se lee el nombre
- **Caramelos menta choco duro**: sin marca
- **Caramelos rellenos frutales**: sin marca
- **Cereal pistacho**: no se sabe qué producto es ni la marca
- **Feeling**: no se sabe qué producto es (30 unidades: ¿bombón/oblea?)
- **Medallones de menta**: sin marca
- **Misky choco blanco**: no se sabe qué producto es (¿chocolatín? ¿caramelo?)
- **Misky choco negro**: no se sabe qué producto es (¿chocolatín? ¿caramelo?)
- **Skittles celestes**: 'celestes' no corresponde a una variante clara; los códigos que publican las tiendas son UPC incompletos

## No están en ninguna de las 4 tiendas

Marcas chicas o de mayorista (Marolio, Misky en bolsa de 1 kg, OCB, Tong, Duplex…). El código hay que tomarlo del envase.

- **Yerba Marolio 500 g**, **Galletitas Pitusas limón**, **Alfajor Matilda**, **Matilda**, **Caramelos Fizz (caja)**, **Caramelos Misky Chiquitas 1 kg**, **Caramelos Misky Eucalipto 1 kg**, **Caramelos Misky Grandes 1 kg**, **Caramelos Misky Miel**, **Chicle Baby Doll** (Baby Doll aparece solo como chupetín (4 u., sorpresa); chicle no), **Flics menta**, **Gomitas Mogul Cerebros**, **Marroc** (¿el Marroc de Felfort? no está en las tiendas (sí Cachafaz, Cabsha, Oblibon)), **Tong (caja)**, **Bastoncitos Krachitos** (no aparecen bastoncitos Krachitos en paquete chico (solo extra queso 300 g, ketchup 50 g)), **Saladix salame (caja x4)**, **Papel higiénico Duplex blanco x4 rollos**, **Rollo de cocina Duplex Extra Calidad 40 paños x3**, **Encendedor BX7 x12**, **Encendedor Candela x25**, **Papel OCB Expert**, **Papel OCB negro**, **Caldo Knorr verdura x2**, **Harina leudante Marolio 1 kg**, **Harina 0000 Marolio 1 kg**, **Pan rallado Marolio 500 g**, **Lomitos de atún Marolio al aceite 170 g**, **Fideos Francesca fusilli 500 g**

## Sin EAN a propósito

- **Genéricos o sin marca:** Pack de agua, Soda sifón, Galletitas barritas de membrillo, Magdalenas, Pipas (tira), Broches para ropa, Curitas, Esponja de platos, Hisopos, Rejillas, Trapo de piso, Fósforos Azufre x5, Gas para encendedor chico, Gas para encendedor grande, Lamparita 10 W, Lámpara 12 W, Líquido para encendedores.
- **Renglón agrupado:** Fideos Arcor (varios) (cada corte tiene su código).
- **Cigarrillos (30):** las tiendas no los venden. Se cargan escaneando el atado.

## EAN de confianza media, para revisar

Tienen código, pero con un supuesto. Si alguno no coincide con el envase del kiosco, borrarle el EAN antes de cargarlo.

- **Yerba CBSé Hierbas Serranas 500 g** `7790710334535`: hay otros códigos de CBSé hierbas serranas 500 g (7790710000102 anterior; 7790710334269 etiqueta negra)
- **Yerba Mañanita 500 g** `7790387015324`: es la actual (4flex, en las 4 tiendas); hay un código viejo de paquete con palo 7790387712001
- **Yerba Taragüí con palo 500 g** `7790387013627`: se asume con palo (la común); existe sin palo 7790387013504 y la lata
- **Yerba Unión Suave Original 500 g** `7790387014624`: hay otros Unión 500 g (liviana 7790387014143, lata)
- **Agua Villa Manaos sin gas 2 L** `7798113301611`: se asume sin gas (en 2 L las tiendas solo tienen sin gas)
- **Energizante Speed Unlimited 473 ml** `7798119220237`: se asume 'grande' = lata 473 común (hay Zero 473 7798119220381 y Tropical 473)
- **Galletitas Pitusas chocolate mini 160 g** `7791324157046`: se asume el paquete chico de 160 g (es el único de chocolate)
- **Galletitas Pitusas frutilla mini 160 g** `7791324157466`: se asume 160 g (la de 300 g es vainilla rellena con frutilla)
- **Galletitas Pitusas mousse de chocolate mini 160 g** `7791324157084`: solo Carrefour la tiene
- **Galletitas Suavecitas chips de chocolate 140 g** `7791324156926`: es la única Suavecitas que tienen las tiendas
- **Galletitas surtidas Diversión 400 g** `7790040143364`: hay otro código de la misma bolsa 400 g (7790040711105, 'Arcor Diversión')
- **Alfajor Fantoche triple chocolate 85 g** `77991577`: hay otro código 'triple chocolate 85 g' (7791672002210) que parece ser la caja x6
- **Alfajor Jorgito blanco 50 g** `77905758`: solo Jumbo/Disco (mismo grupo); Carrefour publica un código inválido
- **Alfajor Shot triple con maní 60 g** `77956699`: 'Tri-Shot' no blanco = Shot triple con maní (el clásico)
- **Bananita Dolca 30 g** `77988263`: hay otro código 'Bananita Dolca 30 g' en Jumbo/Disco (7790430060356)
- **Barra de cereal Cereal Mix yoghurt frutilla** `77935274`: 
- **Barra de cereal Cereal Mix light yoghurt frutilla** `77995407`: Jumbo lo publica como '200 g' (error de su ficha); Carrefour/ChangoMas: light 26 g
- **Bombón Bon o Bon leche 15 g** `77958921`: se asume que 'dorado' es el clásico de leche (envoltorio dorado)
- **Galletitas Celosas bañadas 350 g** `7798036830151`: es una galletita bañada, no golosina (¿cambiar de rubro?); solo Carrefour la tiene
- **Oblea Rhodesia clásica 22 g** `77995681`: se asume la clásica; hay otro código 'Rhodesia 23 g' (77976260) y la de chocolate (7622201142223)
- **Snack Saladix cheddar estuche 90 g** `7790040155633`: se asume que 'caja' es el estuche de 90 g
- **Pañuelos Elite Pocket triple hoja x6** `7790250054962`: existe también la versión Disney x6 (7790250054986)
- **Encendedor Bic Mini** `0070330605282`: UPC-A 070330605282 llevado a 13 dígitos con un 0 adelante (las 4 tiendas coinciden); verificar escaneando uno: el lector puede leer 12 dígitos
- **Lámpara LED Candela bulbo 15 W cálida** `7798347080856`: se asume luz cálida (es la única de 15 W en las tiendas)
- **Mayonesa Natura doypack 237 g** `7791866001203`: la tienda dice 237 g / 250 cc
- **Detergente Cif limón 300 ml** `7791290792555`: hay otro 'Cif Bioactive limón 300 ml' (7791290794054)
- **Toallitas femeninas Ladysoft Comfort normal con alas x8** `7790250096788`: hay otro 'Comfort Soft x8' en Jumbo/Disco (7790250097617)
- **Detergente Ala ultra limón 300 ml** `7791290792685`: hay un código anterior (7791290791275)
- **Fanta naranja 1,75 L** `7790895007255`: se asume naranja (hay pomelo y zero de 1,75)
- **Fanta naranja 600 ml** `7790895650888`: se asume naranja; hay un código anterior en Jumbo/Disco (7790895063091)
- **Jugo Baggio Pronto naranja 200 ml** `7790036000565`: es el código de la cajita suelta, no del pack; hay un código anterior (7790036972497)
- **Jugo Baggio Pronto multifruta 200 ml** `7790036000619`: es el código de la cajita suelta, no del pack; hay un código anterior (7790036972558)
- **Aperitivo Gancia americano 950 ml** `7790950000160`: se asume la botella de 950 ml (la nota lo pregunta)
- **Fernet Branca 750 ml** `7790290101602`: hay otro código 'Fernet Branca 750' (7790290001193) y ediciones especiales
