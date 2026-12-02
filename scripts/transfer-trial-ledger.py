"""Inspect or permanently seal an inactive Pattern Engine trial SQLite database.

Stop the local Worker and drain the trial first. The receipt contains no request
content, credentials or individual usage IDs. A seal prevents any future paid
reservation even if an older Worker restarts on this database.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3

TARGETS = ("pattern-engine-provider-trial.fuzzymedia.workers.dev",
           "pattern-engine.fuzzymedia.workers.dev")


def transfer(database, target, seal=False):
    if target not in TARGETS:
        raise ValueError("Choose a declared Pattern Engine Worker.")
    db = sqlite3.connect(database.resolve(strict=True).as_uri() + ("?mode=rw" if seal else "?mode=ro"),
                         uri=True, timeout=10)
    try:
        db.execute("BEGIN IMMEDIATE" if seal else "BEGIN")
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "external_trial_calls" not in tables:
            raise ValueError("This is not the Pattern Engine trial ledger.")
        if "external_trial_seal" in tables:
            existing = db.execute("SELECT receipt FROM external_trial_seal WHERE singleton=1").fetchone()
            if existing:
                receipt = json.loads(existing[0])
                if receipt["target"] != target:
                    raise ValueError("This ledger was already transferred to another Worker.")
                return receipt

        history = hashlib.sha256()
        paid = held = calls = 0
        disputed = False
        if "external_trial_opening" in tables:
            prior = db.execute("SELECT receipt FROM external_trial_opening WHERE singleton=1").fetchone()
            if prior:
                opening = json.loads(prior[0])
                history.update(prior[0].encode())
                paid, held, calls = (opening[k] for k in ("billedMicroUsd", "heldMicroUsd", "calls"))
                disputed = opening["disputed"]
        for row in db.execute("SELECT id,opened,held,billed FROM external_trial_calls ORDER BY id"):
            _, _, maximum, billed = row
            if not isinstance(maximum, int) or maximum <= 0 or (billed is not None and
                    (not isinstance(billed, int) or billed < 0)):
                raise ValueError("Malformed cost record. Keep inference disabled pending audit.")
            history.update(json.dumps(row, separators=(",", ":")).encode() + b"\n")
            calls += 1
            if billed is None:
                held += maximum
            else:
                paid += billed
                disputed |= billed > maximum
        receipt = dict(version=1, sourceSha256=history.hexdigest(), target=target, calls=calls,
                       billedMicroUsd=paid, heldMicroUsd=held, disputed=disputed)
        if seal:
            # Old Worker builds also use this table for every outbound model call.
            # A database-level guard survives a process restart or code rollback.
            db.execute("""CREATE TABLE IF NOT EXISTS external_trial_seal
                       (singleton INTEGER PRIMARY KEY CHECK(singleton=1), receipt TEXT NOT NULL)""")
            db.execute("INSERT INTO external_trial_seal VALUES (1,?)", (json.dumps(receipt),))
            for operation in ("INSERT", "UPDATE", "DELETE"):
                db.execute(f"""CREATE TRIGGER trial_sealed_{operation.lower()} BEFORE {operation}
                    ON external_trial_calls BEGIN SELECT RAISE(ABORT,'External trial ledger transferred'); END""")
            db.commit()
        return receipt
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--target", choices=TARGETS, required=True)
    parser.add_argument("--seal", action="store_true", help="Permanently stop this ledger and issue the target receipt")
    args = parser.parse_args()
    receipt = transfer(args.database, args.target, args.seal)
    if args.seal:
        print(json.dumps(receipt, separators=(",", ":")))
    else:
        # An inspection receipt cannot accidentally be supplied to the Worker.
        print(json.dumps({"sealed": False, "inspection": receipt}, indent=2))
