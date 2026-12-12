"""Flags unusual debits in a Nakhla Bank CSV statement, for a person to review.

Usage: python3 report.py statement.csv
"""
import csv
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal
from statistics import median


@dataclass(frozen=True)
class Operation:
    date: str
    label: str
    amount: Decimal
    rib: str


def read_statement(lines):
    """Columns are read by position because the headings are translated."""
    rows = csv.reader(lines, delimiter=";")
    next(rows, None)
    return [Operation(r[0], r[1], Decimal(r[2]), r[4]) for r in rows if r]


def review(operations, large_factor=3, burst=5):
    """Returns a list of (rule, operation or date) findings."""
    debits = defaultdict(list)
    for op in operations:
        if op.amount < 0:
            debits[op.rib].append(op)

    findings = []
    for items in debits.values():
        # Same day, same label, same amount: possibly paid twice.
        for op, count in Counter(items).items():
            if count > 1:
                findings.append(("possible double payment", op))
        # Far above what this account usually spends. Needs some history first.
        if len(items) >= 5:
            usual = median(-op.amount for op in items)
            findings += [("unusually large", op) for op in items if -op.amount > usual * large_factor]
        for date, count in Counter(op.date for op in items).items():
            if count >= burst:
                findings.append(("many debits in one day", next(o for o in items if o.date == date)))
    return findings


def main(argv):
    if len(argv) != 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    with open(argv[1], encoding="utf-8-sig", newline="") as handle:
        findings = review(read_statement(handle))
    for rule, op in findings:
        print(f"{rule}: {op.date}  {op.label}  {op.amount}")
    print(f"{len(findings)} item(s) to review")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
