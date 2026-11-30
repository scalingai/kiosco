import csv, html
rows=list(csv.DictReader(open('datos/carga-inicial.csv')))
G=[("Almacén",["Yerba","Mate cocido","Té ","Café","Puré","Tomate","Fideos","Arroz","Sal ","Azúcar","Edulcorante","Ketchup","Mayonesa","Mostaza"]),
("Bebidas",["Gaseosa","Agua","Pack","Speed","Baggio","Soda","Sky","Smirnoff","Frizze"]),
("Galletitas",["Don Satur","Galletitas","Cerealitas","Pepas","Criollitas","Mediatarde","Magdalenas","Surtidas","Rex (","Kesitas","Coronitas","Barritas de membrillo"]),
("Alfajores",["Alfajor","Matilda","Jorgito","Mini Fantoche","Guaymallén","Bon o Bon blanco","Bon o Bon negro"]),
("Golosinas",["Rhodesia","Caramelos","Gomitas","Misky","Mogul","Palito","Butter","Sugus","Medallones","Feeling","Marroc","Pico Dulce","Skittles","Alka","Mentho","Pop","Nugatón","Vocación","Gongys","Baby","Paragüitas","Bubb","Topline","Flics","Fizz","Tong","Bananita","Huevo","Kinder","Rocklets","Integra","Cereal","Barrita","KitKat","Hershey","Chocolate","Cofler","Bon o Bon","Ferrero","Vauquita","Full Maní","Celosas","Butter"]),
("Snacks",["Pipas","Saladix","Pringles","Krachitos","Chizitos","Bastoncitos"]),
("Limpieza e higiene",["Rollo","Papel higiénico","Hisopos","Trapo","Jabón","Esponja","Virulana","Broches","Rejillas","Curitas","Pañuelitos","Off"]),
("Kiosco varios",["Encendedor","Gas","Líquido","Fósforos","OCB","Papel OCB","Preservativos","Lamparita","Lámpara"])]
asig={g:[] for g,_ in G}; resto=[]
for r in rows:
    for g,ks in G:
        if any(r['producto'].startswith(k) or k in r['producto'] for k in ks): asig[g].append(r); break
    else: resto.append(r)
if resto: asig["Otros"]=resto
for g,l in asig.items(): print(g, len(l), "|", "; ".join(r["producto"] for r in l))
tr=[]
for g,lst in asig.items():
    if not lst: continue
    tr.append(f'<tr class="g"><td colspan="5">{g}</td></tr>')
    for r in sorted(lst,key=lambda r:r['producto']):
        tr.append(f"<tr><td class=c>{r['cantidad']}</td><td>{html.escape(r['producto'])}</td><td></td><td></td><td></td></tr>")
doc=f"""<!doctype html><html><head><meta charset=utf-8><style>
@page{{size:A4;margin:12mm 10mm}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#000}}
h1{{font-size:15pt;margin:0 0 2mm}} p{{margin:0 0 3mm;font-size:9pt}}
table{{width:100%;border-collapse:collapse}}
th,td{{border:1px solid #000;padding:1.3mm 2mm;height:5.2mm}}
th{{background:#ddd;font-size:9pt;text-align:left}}
thead{{display:table-header-group}} tr{{page-break-inside:avoid}}
td.c{{text-align:center;width:11mm}}
tr.g td{{background:#eee;font-weight:bold;font-size:9.5pt}}
col.p{{width:auto}} col.m{{width:24mm}}
</style></head><body>
<h1>Mercadería — costos y precios</h1>
<p>Costo = lo que sale UNA unidad (si comprás en blanco, sumale el 21% de IVA). Sugerido = costo × 1,4 redondeado a los $100. El precio de venta final lo decidís vos.</p>
<table><colgroup><col><col class=p><col class=m><col class=m><col class=m></colgroup>
<thead><tr><th>Cant.</th><th>Producto</th><th>Costo x unidad</th><th>Sugerido</th><th>Precio venta</th></tr></thead>
<tbody>{''.join(tr)}</tbody></table></body></html>"""
open('datos/planilla-precios.html','w').write(doc)
with open('datos/carga-inicial.csv','w',newline='') as f:
    w=csv.writer(f); w.writerow(['categoria','producto','cantidad','nota'])
    for g,lst in asig.items():
        for r in sorted(lst,key=lambda r:r['producto']): w.writerow([g,r['producto'],r['cantidad'],r['nota']])
