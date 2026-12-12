import unittest
from decimal import Decimal

from report import Operation, read_statement, review


def debit(amount, date="2026-12-01", label="Shop"):
    return Operation(date, label, Decimal(-amount), "rib")


class ReviewTest(unittest.TestCase):
    def rules(self, operations):
        return [rule for rule, _ in review(operations)]

    def test_quiet_statement(self):
        self.assertEqual(self.rules([debit(100, "2026-12-01"), debit(120, "2026-12-02")]), [])

    def test_double_payment(self):
        self.assertEqual(self.rules([debit(100), debit(100)]), ["possible double payment"])

    def test_large_debit_needs_history(self):
        usual = [debit(100, f"2026-12-0{d}") for d in range(1, 6)]
        self.assertEqual(self.rules([debit(900)]), [])
        self.assertEqual(self.rules(usual + [debit(900, "2026-12-07")]), ["unusually large"])

    def test_burst(self):
        self.assertEqual(self.rules([debit(100 + i) for i in range(5)]), ["many debits in one day"])

    def test_reads_quoted_fields(self):
        lines = ['"d";"l";"a";"b";"r"', '"2026-12-03";"Shop; ""bio""";"-820.00";"1.00";"123"']
        self.assertEqual(read_statement(lines)[0].label, 'Shop; "bio"')


if __name__ == "__main__":
    unittest.main()
