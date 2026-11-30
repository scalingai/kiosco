"""Planilla imprimible de costos de una compra (CSV de datos/compra-*.csv).
Uso: python3 datos/armar-planilla-compra.py datos/compra-xxx.csv "Título" > salida.html"""
import csv, html, sys
from decimal import Decimal, ROUND_HALF_UP
archivo, titulo = sys.argv[1], sys.argv[2]
DESC = {'21': Decimal('12739.11'), '10.5': Decimal('466.20')}  # descuento MP de la factura, sin IVA
PASO = 100

def cent(x): return Decimal(x).quantize(Decimal('0.01'), ROUND_HALF_UP)
def redondear(p):  # misma regla que redondearPrecio(): baja si sobran < $10, si no sube
    base = int(p // PASO) * PASO
    return max(PASO, base + (PASO if p - base >= 10 else 0))
def plata(x): return '$ ' + f"{x:,.0f}".replace(',', '.') if x == int(x) else '$ ' + f"{x:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')

rows = list(csv.DictReader(open(archivo)))
grupos = {}
for r in rows: grupos.setdefault(r['categoria'], []).append(r)
tr, total = [], Decimal(0)
for g in sorted(grupos):
    tr.append(f'<tr class="g"><td colspan="6">{g}</td></tr>')
    for r in sorted(grupos[g], key=lambda r: r['producto'].lower()):
        u = int(r['unidades']); costo = cent(r['precio_unit_con_iva'])
        tot = cent(Decimal(r['importe_sin_iva']) * (1 + Decimal(r['iva']) / 100)); total += tot
        bulto = f" <span class=b>({r['bultos']} × {r['unidades_por_bulto']})</span>" if r['unidades_por_bulto'] != '1' else ''
        tr.append(f"<tr><td class=c>{u}</td><td>{html.escape(r['producto'])}{bulto}</td>"
                  f"<td class=n>{plata(costo)}</td><td class=n>{plata(tot)}</td>"
                  f"<td class=n><b>{plata(redondear(costo * Decimal('1.4')))}</b></td><td></td></tr>")
netos = {}
for r in rows: netos[r['iva']] = netos.get(r['iva'], Decimal(0)) + Decimal(r['importe_sin_iva'])
pagado = sum(cent((n - DESC.get(k, 0)) * (1 + Decimal(k) / 100)) for k, n in netos.items())  # como lo calcula la factura
desc = total - pagado
unidades = sum(int(r['unidades']) for r in rows)
print(f"""<!doctype html><html><head><meta charset=utf-8><style>
@page{{size:A4 portrait;margin:11mm 9mm}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:9.5pt;color:#000}}
h1{{font-size:14pt;margin:0 0 1.5mm}} p{{margin:0 0 2.5mm;font-size:8.5pt}}
table{{width:100%;border-collapse:collapse}}
th,td{{border:1px solid #000;padding:0.7mm 1.6mm;height:4.2mm}}
th{{background:#ddd;font-size:8.5pt;text-align:left}}
thead{{display:table-header-group}} tr{{page-break-inside:avoid}}
td.c{{text-align:center;width:9mm}} td.n{{text-align:right;white-space:nowrap}}
.b{{color:#444;font-size:8pt}}
tr.g{{break-after:avoid}} tr.g td{{background:#eee;font-weight:bold}}
tfoot td{{font-weight:bold}} tfoot td.l{{text-align:right}}
col.m{{width:22mm}} col.v{{width:25mm}}
</style></head><body>
<h1>{html.escape(titulo)}</h1>
<p>Costo = precio CON IVA de la factura: como monotributista el IVA no se recupera, así que es lo que de verdad sale cada unidad.
Sugerido = costo × 1,4 redondeado a los $100 (si sobran $10 o más, sube). Es una referencia: el precio final lo decidís vos mirando la competencia.
El descuento de Mercado Pago bajó el total de la factura pero no se reparte entre los productos.</p>
<table><colgroup><col><col><col class=m><col class=m><col class=m><col class=v></colgroup>
<thead><tr><th>Cant.</th><th>Producto</th><th>Costo x unidad</th><th>Total renglón</th><th>Sugerido ×1,4</th><th>Precio venta</th></tr></thead>
<tbody>{''.join(tr)}</tbody>
<tfoot>
<tr><td class=c>{unidades}</td><td class=l>Subtotal mercadería (con IVA)</td><td></td><td class=n>{plata(total)}</td><td colspan=2></td></tr>
<tr><td></td><td class=l>Descuento Mercado Pago (con IVA)</td><td></td><td class=n>−{plata(desc)}</td><td colspan=2></td></tr>
<tr><td></td><td class=l>Total pagado (factura)</td><td></td><td class=n>{plata(pagado)}</td><td colspan=2></td></tr>
</tfoot></table></body></html>""")
