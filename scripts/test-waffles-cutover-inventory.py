"""Readiness fails closed on absent, missing or altered evidence artifacts."""
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location("inventory", Path(__file__).with_name("waffles-cutover-inventory.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class InventoryTests(unittest.TestCase):
    def test_evidence_and_inventory_are_required(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name, target in module.FUNCTIONS.items():
                source = root / "supabase/functions" / name / "index.ts"
                source.parent.mkdir(parents=True, exist_ok=True)
                source.write_text("legacy")
                path = root / target
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("target")
            self.assertFalse(module.inventory(root, root, {})["readyForWebFlip"])
            artifact = root / "reviewed-report.txt"
            artifact.write_text("operator reviewed evidence")
            evidence = {gate: {"status": "verified", "operator": "reviewer", "verifiedAt": "2026-10-08T00:00:00Z",
                               "artifact": str(artifact), "sha256": module.fingerprint(artifact)} for gate in module.GATES}
            self.assertTrue(module.inventory(root, root, evidence)["readyForWebFlip"])
            artifact.write_text("changed after review")
            self.assertFalse(module.inventory(root, root, evidence)["readyForWebFlip"])


if __name__ == "__main__":
    unittest.main()
