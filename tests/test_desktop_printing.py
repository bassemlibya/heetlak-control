import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from heetlak_desktop_core.printing import format_picking_list, PAPER_WIDTH


class TestPickingListPrinting(unittest.TestCase):
    order = {
        'id': 'SM123', 'store_name': 'سوبرماركت التجربة', 'customer_name': 'علي',
        'customer_phone': '0910000001', 'address_text': 'حي الأندلس، شارع النصر، بجانب الجامع',
        'handover_mode': 'delivery', 'estimated_subtotal': 12000,
    }
    items = [
        {'name': 'حليب كامل الدسم 1 لتر', 'qty': 2, 'unit': 'pcs', 'status': 'found', 'actual_price': 4500},
        {'name': 'خبز أبيض', 'qty': 1, 'unit': 'pcs', 'status': 'not_found', 'notes': 'غير متوفر'},
        {'name': 'بيض 30 بيضة', 'qty': 1, 'unit': 'tray', 'status': 'substitute', 'actual_price': 3000},
    ]

    def test_80mm_width_and_content(self):
        text = format_picking_list(self.order, self.items, '80mm')
        self.assertIn('HEETLAK - PICKING LIST', text)
        self.assertIn('SM123', text)
        self.assertIn('1. حليب كامل الدسم 1 لتر x2 pcs', text)
        self.assertIn('not_found', text)
        self.assertIn('substitute', text)
        for line in text.split('\n'):
            self.assertLessEqual(len(line), PAPER_WIDTH['80mm'], line)

    def test_58mm_width(self):
        text = format_picking_list(self.order, self.items, '58mm')
        self.assertIn('SM123', text)
        for line in text.split('\n'):
            self.assertLessEqual(len(line), PAPER_WIDTH['58mm'], line)

    def test_empty_items(self):
        text = format_picking_list({'id': 'X'}, [], '80mm')
        self.assertIn('X', text)
        self.assertNotIn('None', text)


if __name__ == '__main__':
    unittest.main()
