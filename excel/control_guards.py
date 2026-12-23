"""Reference policy for the Excel workbook's synthetic control checks.

The workbook applies the same rules with formulas. This Python model is used
by the regression tests; it is not a production authorization boundary.
"""
from datetime import date
from math import isfinite
from typing import Iterable, cast


def check_freshness(market_data_as_of: date | None, valuation_date: date | None, max_age_days: int) -> str:
    if market_data_as_of is None or valuation_date is None:
        return "BLOCKED: missing market data date"
    age = (valuation_date - market_data_as_of).days
    if age < 0:
        return "BLOCKED: future-dated market data"
    if age > max_age_days:
        return "BLOCKED: stale market data"
    return "PASS"


def check_completeness(values: Iterable[object]) -> str:
    if any(value is None or (isinstance(value, str) and not value.strip()) for value in values):
        return "BLOCKED: required inputs missing"
    return "PASS"


def check_scenario_limits(rate_2y: object, rate_30y: object, credit_bp: object,
                          max_rate_bp: int = 200, max_credit_bp: int = 300) -> str:
    values = (rate_2y, rate_30y, credit_bp)
    if any(not isinstance(value, (int, float)) or isinstance(value, bool) or not isfinite(value)
           for value in values):
        return "BLOCKED: invalid scenario input"
    rate_2y, rate_30y, credit_bp = (cast(float, value) for value in values)
    if abs(rate_2y) > max_rate_bp or abs(rate_30y) > max_rate_bp or abs(credit_bp) > max_credit_bp:
        return "BLOCKED: scenario exceeds limits"
    return "PASS"


def overall_status(checks: Iterable[str]) -> str:
    return "PASS" if all(value == "PASS" for value in checks) else "BLOCKED"
