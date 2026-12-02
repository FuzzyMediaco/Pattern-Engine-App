"""Verify local project isolation through the Studio UI on one browser origin with synthetic account sessions."""

import argparse
import gzip
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

A = "b868623e-fe5e-4866-a3d0-3d40ede490e1"
B = "c748971d-aed9-4d51-a89c-8c828fa4ab79"
base = "pattern-engine-library"


def test(url, report):
    project = json.loads(
        gzip.decompress(
            Path(
                "docs/qa/live-provider-gallery/mixer-cover/project.json.gz"
            ).read_bytes()
        )
    )
    state = {}

    def set_session(role, workspace=None):
        state.clear()
        state.update(
            required=True,
            checkoutAvailable=False,
            account={
                "role": role,
                "email": role + "@example.invalid",
                "plans": [],
                "complimentary": False,
            },
        )
        if role == "owner":
            state.update(
                workspaceId="27f1bbeb-3fbc-4c79-9b9b-b2979963aafb", legacyWorkspace=True
            )
        if workspace is not None:
            state["workspaceId"] = workspace

    set_session("owner")
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 1200, "height": 950}, service_workers="block"
        )
        # Only the signed-in session contract is fixture data. Project storage,
        # import, navigation, progress and deletion run in the actual application.
        ctx.route("**/api/account/session", lambda route: route.fulfill(json=state))
        page = ctx.new_page()
        page.set_default_timeout(15000)

        def open_library():
            page.goto(url, wait_until="domcontentloaded")
            page.get_by_role("navigation", name="Main navigation").get_by_role(
                "button", name="Library & QA"
            ).click()

        def import_as(name):
            raw = json.dumps({**project, "title": name}).encode()
            page.get_by_label("Import project JSON").set_input_files(
                {"name": "project.json", "mimeType": "application/json", "buffer": raw}
            )
            page.get_by_role("button", name="Assembly", exact=True).wait_for()

        def techpack():
            page.get_by_role("navigation", name="Main navigation").get_by_role(
                "button", name="Tech Pack"
            ).click()

        open_library()
        # Seed exactly the records written by the pre-account v1 library.
        page.evaluate(
            """project => new Promise((resolve,reject)=>{
          const open=indexedDB.open('pattern-engine-library',1);
          open.onupgradeneeded=()=>open.result.createObjectStore('patterns',{keyPath:'id'});
          open.onsuccess=()=>{const db=open.result, tx=db.transaction('patterns','readwrite');
            tx.objectStore('patterns').put({id:project.id,pattern:project,updatedAt:1});
            tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>reject(tx.error)};
          open.onerror=()=>reject(open.error)
        })""",
            {**project, "title": "Original owner drawing"},
        )
        open_library()
        expect(
            page.get_by_role("button", name="Delete Original owner drawing")
        ).to_have_count(1)
        set_session("member", A)
        open_library()
        expect(
            page.get_by_text("Your saved patterns will appear here.")
        ).to_be_visible()
        import_as("A portable cover")
        techpack()
        page.get_by_role("button", name="Follow one step at a time").click()
        page.get_by_role("button", name="Mark step complete").click()
        expect(page.get_by_role("button", name="Mark step incomplete")).to_be_visible()
        set_session("member", B)
        # Same document: a focused tab sees a new server session and must
        # discard the old draft and active guide before showing B's library.
        with page.expect_response(lambda res: res.url.endswith("/api/account/session")):
            page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(page.get_by_role("button", name="Mark step incomplete")).to_have_count(0)
        page.get_by_role("navigation", name="Main navigation").get_by_role(
            "button", name="Library & QA"
        ).click()
        expect(
            page.get_by_text("Your saved patterns will appear here.")
        ).to_be_visible()
        import_as("B portable cover")
        techpack()
        expect(
            page.get_by_role("button", name="Follow one step at a time")
        ).to_be_visible()
        expect(page.get_by_text("0 of 20 steps complete")).to_be_visible()
        open_library()
        page.get_by_role("button", name="Delete B portable cover").click()
        page.get_by_role("button", name="Delete", exact=True).click()
        expect(
            page.get_by_text("Your saved patterns will appear here.")
        ).to_be_visible()
        set_session("member", A)
        open_library()
        expect(
            page.get_by_role("button", name="Delete A portable cover")
        ).to_have_count(1)
        expect(
            page.get_by_role("button", name="Delete Original owner drawing")
        ).to_have_count(0)
        page.get_by_role("button", name="Open A portable cover").click()
        techpack()
        expect(page.get_by_role("button", name="Mark step incomplete")).to_be_visible()
        set_session("owner")
        open_library()
        expect(
            page.get_by_role("button", name="Delete Original owner drawing")
        ).to_have_count(1)
        expect(
            page.get_by_role("button", name="Delete A portable cover")
        ).to_have_count(0)
        names = sorted(
            page.evaluate("async()=> (await indexedDB.databases()).map(db=>db.name)")
        )
        assert all(
            n in names for n in [base, base + "-member-" + A, base + "-member-" + B]
        ), names
        ctx.close()
        browser.close()
    result = {
        "browser": "Chromium",
        "sessionService": "synthetic local fixture",
        "legacyOwnerLibraryPreserved": True,
        "memberLibrariesSeparate": True,
        "samePortableIdImportedAcrossAccounts": True,
        "memberDeleteIsolated": True,
        "sewingProgressIsolated": True,
        "liveAccountSwitchClearedDraftAndGuide": True,
        "projectStoredInCloud": False,
    }
    if report:
        report.write_text(json.dumps(result, indent=2) + "\n")
    print(
        "Owner v1 library, two member libraries, same project ID, per-member progress, re-entry and isolated deletion passed."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if urlsplit(args.url).hostname not in {"127.0.0.1", "localhost", "::1"}:
        parser.error("Use a local Studio server for synthetic session tests.")
    test(args.url, args.report)
