"""Planilla imprimible de stock para poner precios, desde carga-inicial.csv.
Uso: python3 datos/armar-planilla.py [categoria] > salida.html"""
import csv, html, sys
from decimal import Decimal
filtro = sys.argv[1] if len(sys.argv) > 1 else None
ORDEN = ["Bebidas", "Cigarrillos", "Almacén", "Galletitas", "Alfajores", "Golosinas", "Snacks", "Limpieza e higiene", "Kiosco varios"]
MARCAS_DOBLES = ("Philip Morris", "Red Point", "Lucky Strike")
def marca(n):
    for m in MARCAS_DOBLES:
        if n.startswith(m): return m
    return n.split()[0]
def plata(x):
    x = Decimal(x); s = f"{x:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
    return '$ ' + (s[:-3] if s.endswith(',00') else s)
rows = [r for r in csv.DictReader(open('datos/carga-inicial.csv')) if not filtro or r['categoria'] == filtro]
grupos = {}
for r in rows: grupos.setdefault(r['categoria'], []).append(r)
tr = []
for g in sorted(grupos, key=lambda g: ORDEN.index(g) if g in ORDEN else 99):
    if not filtro: tr.append(f'<tr class="g"><td colspan="4">{g}</td></tr>')
    ant = None
    for r in sorted(grupos[g], key=lambda r: ((marca(r['producto']).lower() if g == 'Cigarrillos' else ''), r['producto'].lower())):
        if g == 'Cigarrillos' and marca(r['producto']) != ant:
            ant = marca(r['producto']); tr.append(f'<tr class="m"><td></td><td colspan="3">{html.escape(ant)}</td></tr>')
        costo = f"<b>{plata(r['costo_unitario'])}</b>" if r.get('costo_unitario') else ''
        tr.append(f"<tr><td class=c>{r['cantidad'] or '—'}</td><td>{html.escape(r['producto'])}</td><td class=n>{costo}</td><td></td></tr>")
titulo = f"{filtro} — precios" if filtro else "Stock — precios de venta"
print(f"""<!doctype html><html><head><meta charset=utf-8><style>
@page{{size:A4 portrait;margin:11mm 9mm}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:9.5pt;color:#000}}
h1{{font-size:14pt;margin:0 0 1.5mm}} p{{margin:0 0 2.5mm;font-size:8.5pt}}
table{{width:100%;border-collapse:collapse}}
th,td{{border:1px solid #000;padding:0.7mm 1.6mm;height:4.4mm}}
th{{background:#ddd;font-size:8.5pt;text-align:left}}
thead{{display:table-header-group}} tr{{page-break-inside:avoid}}
td.c{{text-align:center;width:9mm}} td.n{{text-align:right;white-space:nowrap}}
tr.g,tr.m{{break-after:avoid}} tr.g td{{background:#ddd;font-weight:bold;font-size:10pt}}
tr.m td{{font-weight:bold;font-size:8.5pt;background:#f3f3f3}}
col.m{{width:28mm}} col.v{{width:34mm}}
</style></head><body>
<h1>{titulo}</h1>
<p>Costo x unidad: lo que sale UNA unidad (con IVA). Vacío = todavía no lo sabemos: completalo a mano con la factura o el ticket. Cigarrillos en atados.</p>
<table><colgroup><col><col><col class=m><col class=v></colgroup>
<thead><tr><th>Cant.</th><th>Producto</th><th>Costo x unidad</th><th>Precio venta</th></tr></thead>
<tbody>{''.join(tr)}</tbody></table></body></html>""")
