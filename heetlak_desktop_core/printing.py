import os

# Character width of common thermal printers (font A, 203 dpi).
PAPER_WIDTH = {'58mm': 32, '80mm': 48}


def _wrap(text, width):
    text = str(text or '')
    if width <= 0:
        return [text]
    out = []
    cur = ''
    for ch in text:
        if ch == '\n':
            out.append(cur)
            cur = ''
        else:
            cur += ch
            if len(cur) >= width:
                out.append(cur)
                cur = ''
    out.append(cur)
    return out


def _fit(left, right, width):
    left = str(left or '')
    right = str(right or '')
    room = width - len(right) - 1
    if room < 1:
        return (left + ' ' + right)[:width]
    if len(left) > room:
        left = left[:max(0, room - 1)] + '…'
    return left + ' ' * max(1, width - len(left) - len(right)) + right


def format_picking_list(order, items, paper='80mm'):
    """Plain-text picking list for a thermal printer (not a final sales invoice).

    order: dict with id, store_name, customer_name, customer_phone, address_text, handover_mode
    items: list of dicts with name/name_ar, qty, unit, notes
    """
    width = PAPER_WIDTH.get(paper, PAPER_WIDTH['80mm'])
    lines = []

    def add(text=''):
        lines.extend(_wrap(text, width))

    add('HEETLAK - PICKING LIST')
    add('قائمة تجهيز - ليست فاتورة بيع نهائية')
    add('-' * width)
    add(_fit('Order', order.get('id', ''), width))
    add(_fit('Store', order.get('store_name', ''), width))
    add(_fit('Customer', order.get('customer_name', ''), width))
    if order.get('customer_phone'):
        add(_fit('Phone', order['customer_phone'], width))
    mode = 'Delivery' if order.get('handover_mode') == 'delivery' else 'Pickup'
    add(_fit('Handover', mode, width))
    if order.get('address_text'):
        add('Address:')
        add(order['address_text'])
    add('-' * width)
    for i, it in enumerate(items or [], 1):
        name = it.get('name') or it.get('name_ar') or it.get('name_en') or ''
        qty = it.get('qty', '')
        unit = it.get('unit', '')
        add(f'{i}. {name} x{qty} {unit}'.rstrip())
        if it.get('notes'):
            add(f'   note: {it["notes"]}')
        status = it.get('status')
        if status and status != 'found':
            add(f'   status: {status}')
        if it.get('actual_price') is not None:
            add(f'   price: {it["actual_price"]}')
    add('-' * width)
    if order.get('estimated_subtotal') is not None:
        add(_fit('Estimated (not final)', order['estimated_subtotal'], width))
    add('Worker notes: ____________________')
    add('Cashier review: _________________')
    add('HEETLAK')
    return '\n'.join(lines)


class PrinterManager:
    def __init__(self):
        self.available = False
        try:
            import win32print
            self.win32print = win32print
            self.available = True
        except Exception:
            self.win32print = None

    def list_printers(self):
        if not self.available:
            return []
        try:
            return [p[2] for p in self.win32print.EnumPrinters(2)]
        except Exception:
            return []

    def print_text(self, printer_name, text):
        if not self.available:
            return False, 'printer module unavailable'
        try:
            h = self.win32print.OpenPrinter(printer_name)
            self.win32print.StartDocPrinter(h, 1, ('HEETLAK', None, 'RAW'))
            self.win32print.StartPagePrinter(h)
            self.win32print.WritePrinter(h, text.encode('utf-8'))
            self.win32print.EndPagePrinter(h)
            self.win32print.EndDocPrinter(h)
            self.win32print.ClosePrinter(h)
            return True, 'ok'
        except Exception as e:
            return False, str(e)
