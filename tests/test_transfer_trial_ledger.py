import json
from pathlib import Path
import runpy
import sqlite3
import tempfile
import unittest

script = runpy.run_path(str(Path(__file__).parents[1]/"scripts/transfer-trial-ledger.py"))
transfer, hosts = script["transfer"], script["TARGETS"]


class TrialTransferTest(unittest.TestCase):
    def test_seal_carries_all_holds_and_prevents_reuse(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/"fixture.sqlite"
            with sqlite3.connect(path) as db:
                db.execute("CREATE TABLE external_trial_calls(id TEXT,opened INTEGER,held INTEGER,billed INTEGER)")
                db.executemany("INSERT INTO external_trial_calls VALUES(?,?,?,?)",
                               [("one",1,4000000,19000),("two",2,4222500,None)])
            observed = transfer(path, hosts[0])
            self.assertEqual((observed["billedMicroUsd"],observed["heldMicroUsd"],observed["calls"]),(19000,4222500,2))
            self.assertFalse(observed["disputed"])
            self.assertEqual(transfer(path,hosts[0],True),observed)
            self.assertEqual(transfer(path,hosts[0],True),observed)
            with self.assertRaises(ValueError): transfer(path,hosts[1],True)
            with sqlite3.connect(path) as db:
                for sql in ("INSERT INTO external_trial_calls VALUES ('new',3,3000,NULL)",
                            "UPDATE external_trial_calls SET billed=0","DELETE FROM external_trial_calls"):
                    with self.assertRaises(sqlite3.IntegrityError): db.execute(sql)

    def test_prior_seed_and_disputes_survive_another_transfer(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/"fixture.sqlite"
            with sqlite3.connect(path) as db:
                db.execute("CREATE TABLE external_trial_calls(id TEXT,opened INTEGER,held INTEGER,billed INTEGER)")
                db.execute("CREATE TABLE external_trial_opening(singleton INTEGER,receipt TEXT, exposure INTEGER)")
                prior = dict(billedMicroUsd=10000,heldMicroUsd=4000000,calls=2,disputed=False)
                db.execute("INSERT INTO external_trial_opening VALUES (1,?,4010000)",(json.dumps(prior),))
                db.execute("INSERT INTO external_trial_calls VALUES ('third',3,3000,3001)")
            observed = transfer(path,hosts[1],True)
            self.assertEqual((observed["billedMicroUsd"],observed["heldMicroUsd"],observed["calls"]),(13001,4000000,3))
            self.assertTrue(observed["disputed"])
