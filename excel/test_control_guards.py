import unittest
from datetime import date, timedelta
from pathlib import Path

from openpyxl import load_workbook

from control_guards import check_completeness, check_freshness, check_scenario_limits, overall_status


WORKBOOK = Path(__file__).with_name("client-scenario-engine.xlsx")


class WorkbookControlGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wb = load_workbook(WORKBOOK, data_only=False)

    def test_control_policy_handles_fresh_stale_future_and_missing_dates(self):
        as_of = date(2026, 12, 18)
        self.assertEqual(check_freshness(as_of, as_of, 1), "PASS")
        self.assertEqual(check_freshness(as_of - timedelta(days=1), as_of, 1), "PASS")
        self.assertIn("stale", check_freshness(as_of - timedelta(days=2), as_of, 1).lower())
        self.assertIn("future", check_freshness(as_of + timedelta(days=1), as_of, 1).lower())
        self.assertIn("missing", check_freshness(None, as_of, 1).lower())

    def test_control_policy_blocks_missing_required_values(self):
        self.assertEqual(check_completeness([1, "x", date(2026, 12, 18)]), "PASS")
        self.assertIn("missing", check_completeness([1, None]).lower())
        self.assertIn("missing", check_completeness([1, ""]).lower())

    def test_control_policy_enforces_rate_and_credit_boundaries(self):
        self.assertEqual(check_scenario_limits(200, -200, 300), "PASS")
        self.assertIn("exceeds", check_scenario_limits(201, 0, 0).lower())
        self.assertIn("exceeds", check_scenario_limits(0, -201, 0).lower())
        self.assertIn("exceeds", check_scenario_limits(0, 0, 301).lower())
        self.assertIn("invalid", check_scenario_limits(None, 0, 0).lower())

    def test_overall_status_blocks_if_any_guard_fails(self):
        self.assertEqual(overall_status(["PASS", "PASS", "PASS"]), "PASS")
        self.assertEqual(overall_status(["PASS", "BLOCKED: stale", "PASS"]), "BLOCKED")

    def test_control_panel_checks_freshness_completeness_and_scenario_limits(self):
        self.assertIn("Controls", self.wb.sheetnames)
        controls = self.wb["Controls"]
        self.assertIn("Market data freshness", str(controls["B8"].value))
        self.assertIn("required inputs", str(controls["B9"].value).lower())
        self.assertIn("scenario limits", str(controls["B10"].value).lower())
        self.assertIn("MarketData!", controls["C4"].value)
        self.assertIn("MarketData!", controls["C5"].value)
        self.assertIn("C5-C4>C6", controls["C8"].value)
        self.assertIn("COUNTBLANK(MarketData!", controls["C9"].value)
        self.assertIn("COUNTBLANK(Positions!", controls["C9"].value)
        for token in ("Positions!", "200", "300", "BLOCKED"):
            self.assertIn(token, controls["C10"].value)
        self.assertIn("C8", controls["C11"].value)
        self.assertIn("C9", controls["C11"].value)
        self.assertIn("C10", controls["C11"].value)

    def test_calculated_sheets_and_prompt_fail_closed(self):
        for sheet_name in ("Results", "Cashflows", "Facts"):
            sheet = self.wb[sheet_name]
            gated = [cell.coordinate for row in sheet.iter_rows() for cell in row
                     if isinstance(cell.value, str) and cell.value.startswith("=")]
            self.assertTrue(gated, f"{sheet_name} should contain computed formulas")
            for ref in gated:
                self.assertIn("Controls!$C$11", sheet[ref].value,
                              f"{sheet_name}!{ref} must gate on overall status")
        review = self.wb["Review"]
        self.assertIn("Controls!$C$11", review["E5"].value)
        self.assertIn("BLOCKED", review["E5"].value)

    def test_scenario_inputs_have_range_validation_and_default_checks_pass(self):
        positions = self.wb["Positions"]
        validations = [
            validation for validation in positions.data_validations.dataValidation
            if "B15:D15" in str(validation.sqref)
        ]
        self.assertTrue(validations, "scenario inputs should have a validation rule")
        formula = str(validations[0].formula1)
        self.assertIn("200", formula)
        self.assertIn("300", formula)
        controls = self.wb["Controls"]
        self.assertEqual(controls["C6"].value, 1, "default max market-data age should be one day")
        self.assertIn("MarketData!$C$6", self.wb["Facts"]["D23"].value)
        self.assertIn("not a security boundary", str(controls["B13"].value).lower())


if __name__ == "__main__":
    unittest.main()
