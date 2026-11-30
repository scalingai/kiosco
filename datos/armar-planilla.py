"""Arma la planilla imprimible de precios desde carga-inicial.csv.
Uso: python3 datos/armar-planilla.py [categoria] > salida.html"""
import csv, html, sys
filtro = sys.argv[1] if len(sys.argv) > 1 else None
rows = [r for r in csv.DictReader(open('datos/carga-inicial.csv')) if not filtro or r['categoria'] == filtro]
MARCAS_DOBLES = ("Philip Morris", "Red Point", "Lucky Strike")
def marca(nombre):
    for m in MARCAS_DOBLES:
        if nombre.startswith(m): return m
    return nombre.split()[0]
grupos = {}
for r in rows: grupos.setdefault(r['categoria'], []).append(r)
tr = []
for g, lst in grupos.items():
    if not filtro: tr.append(f'<tr class="g"><td colspan="5">{g}</td></tr>')
    marca_ant = None
    for r in sorted(lst, key=lambda r: (marca(r['producto']).lower(), r['producto'].lower())):
        if filtro and marca(r['producto']) != marca_ant:
            marca_ant = marca(r['producto'])
            tr.append(f'<tr class="m"><td></td><td colspan="4">{html.escape(marca_ant)}</td></tr>')
        tr.append(f"<tr><td class=c>{r['cantidad'] or '—'}</td><td>{html.escape(r['producto'])}</td><td></td><td></td><td></td></tr>")
titulo = f"{filtro} — costos y precios" if filtro else "Mercadería — costos y precios"
ayuda = ("Cantidad en atados (1 cartón = 10 atados). Costo = lo que sale UN atado. El cigarrillo deja poco margen: el 1,4 no aplica, el precio lo marca la tabacalera."
         if filtro == "Cigarrillos" else
         "Costo = lo que sale UNA unidad (si comprás en blanco, sumale el 21% de IVA). Sugerido = costo × 1,4 redondeado a los $100. El precio de venta final lo decidís vos.")
print(f"""<!doctype html><html><head><meta charset=utf-8><style>
@page{{size:A4 portrait;margin:12mm 10mm}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#000}}
h1{{font-size:15pt;margin:0 0 2mm}} p{{margin:0 0 3mm;font-size:9pt}}
table{{width:100%;border-collapse:collapse}}
th,td{{border:1px solid #000;padding:1.3mm 2mm;height:5.2mm}}
th{{background:#ddd;font-size:9pt;text-align:left}}
thead{{display:table-header-group}} tr{{page-break-inside:avoid}}
td.c{{text-align:center;width:11mm}}
tr.g{{break-after:avoid}} tr.g td{{background:#eee;font-weight:bold;font-size:9.5pt}}
col.m{{width:28mm}}
tr.m{{break-after:avoid}} tr.m td{{font-weight:bold;font-size:9pt;border-top:2px solid #000;background:#f6f6f6}}
</style></head><body>
<h1>{titulo}</h1><p>{ayuda}</p>
<table><colgroup><col><col><col class=m><col class=m><col class=m></colgroup>
<thead><tr><th>Cant.</th><th>Producto</th><th>Costo x unidad</th><th>Sugerido</th><th>Precio venta</th></tr></thead>
<tbody>{''.join(tr)}</tbody></table></body></html>""")
