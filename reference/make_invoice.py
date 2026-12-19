import json, sys
from decimal import Decimal, ROUND_HALF_UP
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

W, H = 612, 792
S = 792 / 1650.0
OFF = (612 - 1179 * S) / 2
FS = S / (612 / 1179.0)
RED = HexColor('#B8362F'); PINK = HexColor('#F5E8E6'); HDR = HexColor('#FEF8F7')
LINE = HexColor('#EBC4C0'); TXT = HexColor('#404040'); WHITE = HexColor('#FFFFFF')

def X(p): return p * S + OFF
def Y(p): return H - p * S
def money(v):
    s = f"${abs(v):,.2f}"
    return "-" + s if v < 0 else s

def render(d, out):
    items = d['items']
    sub = sum(Decimal(str(i['rate'])) * Decimal(str(i.get('qty', 1))) for i in items)
    sub = sub.quantize(Decimal('0.01'), ROUND_HALF_UP)
    tax = (sub * Decimal(str(d['tax_rate']))).quantize(Decimal('0.01'), ROUND_HALF_UP)
    total = sub + tax
    c = canvas.Canvas(out, pagesize=(W, H))
    def text(px, py, s, size=10, bold=False, align='l', color=TXT):
        size *= FS
        c.setFillColor(color); c.setFont('Helvetica-Bold' if bold else 'Helvetica', size)
        y = Y(py) - size * 0.35
        (c.drawString if align == 'l' else c.drawRightString)(X(px), y, s)
    def rect(x0, y0, x1, y1, color):
        c.setFillColor(color); c.rect(X(x0), Y(y1), X(x1) - X(x0), (y1 - y0) * S, stroke=0, fill=1)

    rect(48, 36, 1131, 342, HDR); rect(48, 18, 1131, 36, RED)
    rect(62, 90, 296, 290, WHITE)
    c.drawImage('logo.png', X(64), Y(288), X(294) - X(64), (288 - 92) * S)
    b = d['business']
    text(320, 136, b['name'], 14.5, True)
    text(320, 181, b['owner']); text(320, 213, b['phone']); text(320, 245, b['email'])
    if b.get('gst_number'): text(320, 277, 'GST #: ' + b['gst_number'])
    for lab, val, ly in (('INVOICE', d['number'], 57), ('DATE', d['date'], 134), ('DUE', d['due'], 212), ('BALANCE DUE', None, 289)):
        text(1119, ly, lab, 8.5, True, 'r')
        text(1119, ly + 31, val if val else 'CAD ' + money(total), 10.5, False, 'r')
    text(58, 372, 'BILL TO', 8.5, True)
    text(58, 412, d['bill_to'], 13, True)
    extra = 0
    for k, l in enumerate(d.get('bill_to_lines', [])):
        text(58, 440 + 21 * k, l); extra = 21 * (k + 1) + 4

    y = 455 + extra
    rect(48, y, 1131, y + 43, RED)
    for lab, px, al in (('DESCRIPTION', 68, 'l'), ('RATE', 862, 'r'), ('QTY', 972, 'r'), ('AMOUNT', 1111, 'r')):
        text(px, y + 22, lab, 8.5, True, al, WHITE)
    y += 43
    for i, it in enumerate(items):
        desc = it.get('desc', [])
        h = 21.5 * (1 + len(desc)) + 38
        if i % 2 == 1: rect(48, y, 1131, y + h, PINK)
        top = y + 29
        text(68, top, it['title'], 10, bool(desc) or it.get('bold'))
        for j, dl in enumerate(desc): text(68, top + 22 * (j + 1), dl)
        qty = it.get('qty', 1); unit = it.get('unit', '')
        if unit == 'Hrs' and qty == 1: unit = 'Hr'
        amt = Decimal(str(it['rate'])) * Decimal(str(qty))
        text(862, top, money(it['rate']), 10, False, 'r')
        text(972, top, f"{qty:g}" + (f" {unit}" if unit else ''), 10, False, 'r')
        text(1111, top, money(float(amt)), 10, False, 'r')
        y += h
    c.setStrokeColor(LINE); c.setLineWidth(1)
    base = max(y + 20, 1087); o = base - 1087
    c.line(X(48), Y(base), X(1131), Y(base))
    text(58, 1141 + o, 'Payment Info', 14, True)
    text(58, 1191 + o, 'PAYMENT INSTRUCTIONS', 8.5, True); text(58, 1223 + o, d['payment_instructions'])
    text(58, 1268 + o, 'BY CHEQUE', 8.5, True); text(58, 1300 + o, d['cheque_to'])
    if d.get('etransfer'):
        text(58, 1348 + o, 'BY E-TRANSFER', 8.5, True); text(58, 1380 + o, d['etransfer'])
    text(606, 1131 + o, 'SUBTOTAL', 8.5, True); text(1119, 1131 + o, money(float(sub)), 10, False, 'r')
    text(606, 1181 + o, f"{d.get('tax_name','TAX')} ({d['tax_rate']*100:g}%)", 8.5, True); text(1119, 1181 + o, money(float(tax)), 10, False, 'r')
    text(606, 1232 + o, 'TOTAL', 8.5, True); text(1119, 1232 + o, money(float(total)), 10, False, 'r')
    rect(594, 1257 + o, 1131, 1311 + o, HexColor('#FBEFEE'))
    c.line(X(594), Y(1257 + o), X(1131), Y(1257 + o))
    text(606, 1285 + o, 'BALANCE DUE', 8.5, True); text(1119, 1285 + o, 'CAD ' + money(float(total)), 13, True, 'r')
    if d.get('signed_date'):
        c.drawImage('sig.png', X(596), Y(1485 + o), X(810) - X(596), 135 * S, mask='auto')
        text(594, 1525 + o, 'DATE SIGNED', 8.5, True); text(594, 1557 + o, d['signed_date'])
    c.line(X(48), Y(1640), X(588), Y(1640))
    c.save()
    return float(sub), float(tax), float(total)

if __name__ == '__main__':
    print(render(json.load(open(sys.argv[1])), sys.argv[2]))
