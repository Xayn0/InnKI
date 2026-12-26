"""Attacks a Supabase project and a running API with two throwaway accounts.

What keeps users apart are rules in the database, which the unit tests cannot see. GitHub Actions
runs this against a new, local project (access-rules.yml). Run it against the real one after every
migration that touches tables, policies or functions:

    python -m scripts.check_access --server https://api.example

It needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY (backend/.env), sends no email, and
deletes its accounts at the end. In the monitoring they remain as "A former user".
"""

import argparse
import secrets
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass
from uuid import uuid4

import httpx

from app.core.config import Settings

REFUSED = (401, 403, 404, 406)
PRIVATE_TABLES = (
    "profiles",
    "subscriptions",
    "plans",
    "ai_runs",
    "documents",
    "folders",
    "document_versions",
    "deleted_documents",
    "deleted_folders",
    "study_sessions",
    "study_breaks",
    "provider_credentials",
    "reading_permissions",
    "pro_waitlist",
)
ADMIN_VIEWS = (
    "users_overview",
    "activity_feed",
    "daily_stats",
    "ai_usage",
    "activity_events",
    "reading_answers",
    "shared_notes",
    "pro_waitlist",
)
# The server key has no business with them.
CONTENT_TABLES = (
    "documents",
    "folders",
    "document_versions",
    "deleted_documents",
    "deleted_folders",
    "study_sessions",
    "study_breaks",
    "provider_credentials",
    "reading_permissions",
    "pro_waitlist",
)
FILES = ("file", "folder/in/a/folder")
FILE = b"%PDF-1.4"
PDF = {"Content-Type": "application/pdf"}
LONG_AGO = "2000-01-01T00:00:00Z"
FAR_FUTURE = "2099-01-01T00:00:00Z"
UPSERT = {"Prefer": "resolution=merge-duplicates"}
STUDY_SESSION = {"title": "Sets", "plan": "pomodoro", "starts_at": LONG_AGO}
STUDY_BREAK = {"kind": "standalone", "starts_at": LONG_AGO, "target_seconds": 300}
AGREED = {"is_granted": True, "text_version": 1}
# The limits from supabase/migrations.
MAX_FOLDERS = 2_000
MAX_VERSIONS = 500


@dataclass(frozen=True)
class User:
    id: str
    email: str
    token: str


class Report:
    def __init__(self) -> None:
        self.failures = 0

    def check(self, name: str, is_ok: bool, response: httpx.Response | None = None) -> None:
        self.failures += not is_ok
        details = f"  -> {response.status_code} {response.text[:200]}" if response else ""
        print(f"{'ok  ' if is_ok else 'FAIL'} {name}{'' if is_ok else details}")

    def refused(self, name: str, response: httpx.Response) -> None:
        self.check(name, response.status_code in REFUSED, response)

    def no_rows(self, name: str, response: httpx.Response) -> None:
        self.check(name, response.status_code == 200 and response.json() == [], response)


class Project:
    """The Supabase project, as different callers see it."""

    def __init__(self, settings: Settings) -> None:
        if not (
            settings.supabase_url and settings.supabase_anon_key and settings.supabase_secret_key
        ):
            sys.exit("SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY have to be set.")
        self._url = settings.supabase_url
        self._anon_key = settings.supabase_anon_key
        self._server_key = settings.supabase_secret_key.get_secret_value()

    def as_user(self, user: User) -> httpx.Client:
        return self._client(self._anon_key, user.token)

    def as_visitor(self) -> httpx.Client:
        return self._client(self._anon_key, self._anon_key)

    def as_server(self) -> httpx.Client:
        return self._client(self._server_key, self._server_key)

    def _client(self, key: str, token: str) -> httpx.Client:
        headers = {
            "apikey": key,
            "Authorization": f"Bearer {token}",
            # Otherwise a change that hits no row looks like one that succeeded.
            "Prefer": "return=representation",
        }
        limits = httpx.Limits(max_connections=30)
        return httpx.Client(base_url=self._url, headers=headers, timeout=30, limits=limits)

    @contextmanager
    def throwaway_user(self, name: str) -> Iterator[User]:
        email, password = f"{name}-{uuid4().hex[:8]}@example.com", secrets.token_urlsafe(16)
        account = {"email": email, "password": password, "email_confirm": True}
        with self.as_server() as server, self.as_visitor() as visitor:
            created = server.post("/auth/v1/admin/users", json=account).raise_for_status()
            user_id = created.json()["id"]
            try:
                session = visitor.post(
                    "/auth/v1/token",
                    params={"grant_type": "password"},
                    json={"email": email, "password": password},
                ).raise_for_status()
                tokens = session.json()
                yield User(user_id, email, tokens["access_token"])
            finally:
                # Both are gone already, unless a check failed.
                paths = [f"{user_id}/{name}" for name in FILES]
                server.request("DELETE", "/storage/v1/object/assets", json={"prefixes": paths})
                server.delete(f"/auth/v1/admin/users/{user_id}")


def check_reading(project: Project, attacker: User, victim: User, report: Report) -> None:
    with project.as_user(attacker) as rest:
        for table in CONTENT_TABLES:
            report.no_rows(
                f"read the {table} of others", rest.get(f"/rest/v1/{table}", params={"select": "*"})
            )
        for table, column in (("profiles", "id"), ("subscriptions", "user_id")):
            rows = rest.get(f"/rest/v1/{table}", params={"select": column})
            report.check(
                f"read the {table} of others", rows.json() == [{column: attacker.id}], rows
            )
        report.no_rows(
            "see the AI runs of others",
            rest.get(
                "/rest/v1/ai_runs", params={"select": "user_id", "user_id": f"eq.{victim.id}"}
            ),
        )
        report.refused(
            "see what runs cost", rest.get("/rest/v1/ai_runs", params={"select": "cost_usd"})
        )
        report.refused(
            "download a file of others",
            _real_status(rest.get(f"/storage/v1/object/assets/{victim.id}/file")),
        )
        files = rest.post("/storage/v1/object/list/assets", json={"prefix": f"{victim.id}/"})
        report.no_rows("list the files of others", files)
        for view in ADMIN_VIEWS:
            headers = {"Accept-Profile": "admin"}
            report.refused(f"read admin.{view}", rest.get(f"/rest/v1/{view}", headers=headers))
            # The waitlist is also the name of a table, whose rows were checked above.
            if view not in PRIVATE_TABLES:
                report.refused(f"read {view} without its schema", rest.get(f"/rest/v1/{view}"))

    with project.as_visitor() as rest:
        for table in PRIVATE_TABLES:
            report.refused(f"read {table} without an account", rest.get(f"/rest/v1/{table}"))
        report.refused(
            "ask for usage without an account", rest.post("/rest/v1/rpc/account_usage", json={})
        )
    with project.as_server() as rest:
        for table in CONTENT_TABLES:
            report.refused(f"read {table} with the server key", rest.get(f"/rest/v1/{table}"))


def check_writing(project: Project, attacker: User, victim: User, report: Report) -> None:
    own = {"user_id": f"eq.{attacker.id}"}
    pro = {"plan_id": "pro"}
    with project.as_user(attacker) as rest:
        for name, response in {
            "change the own plan": rest.patch("/rest/v1/subscriptions", params=own, json=pro),
            "replace the own subscription": rest.post(
                "/rest/v1/subscriptions", json={"user_id": attacker.id, **pro}, headers=UPSERT
            ),
            "delete the own subscription": rest.delete("/rest/v1/subscriptions", params=own),
            "raise the limits of a plan": rest.patch(
                "/rest/v1/plans", params={"id": "eq.free"}, json={"ai_runs_per_month": None}
            ),
            "change the own picture": rest.patch(
                "/rest/v1/profiles",
                params={"id": f"eq.{attacker.id}"},
                json={"avatar_url": "https://evil.example/x.png"},
            ),
            "forge an AI run": rest.post("/rest/v1/ai_runs", json={"user_id": victim.id}),
            "delete the own AI runs": rest.delete("/rest/v1/ai_runs", params=own),
            "stop runs from counting": rest.patch(
                "/rest/v1/ai_runs", params=own, json={"counts_toward_plan": False}
            ),
            "use up the allowance of others": rest.post(
                "/rest/v1/rpc/reserve_ai_run",
                json={"run_id": str(uuid4()), "account_id": victim.id},
            ),
            "forge an event": rest.post(
                "/rest/v1/activity_events",
                json={"kind": "signed_up"},
                headers={"Content-Profile": "admin"},
            ),
            "call an internal function": rest.post(
                "/rest/v1/rpc/record_activity",
                json={"account_id": victim.id, "event_kind": "signed_up"},
                headers={"Content-Profile": "private"},
            ),
            "create a document for others": rest.post(
                "/rest/v1/documents",
                json={"kind": "draft", "title": "x", "content": {}, "owner_id": victim.id},
            ),
            "create a document version for others": rest.post(
                "/rest/v1/document_versions",
                json={
                    "document_id": str(uuid4()),
                    "reason": "open",
                    "scene": {},
                    "scene_hash": "h",
                    "owner_id": victim.id,
                },
            ),
            "put a future time on a document version": rest.post(
                "/rest/v1/document_versions",
                json={
                    "document_id": str(uuid4()),
                    "reason": "open",
                    "scene": {},
                    "scene_hash": "h",
                    "saved_at": FAR_FUTURE,
                },
            ),
            "put a deleted document in another account": rest.post(
                "/rest/v1/deleted_documents",
                json={
                    "id": str(uuid4()),
                    "owner_id": victim.id,
                    "kind": "draft",
                    "title": "x",
                    "content": {},
                },
            ),
            "put a future deletion time on a deleted document": rest.post(
                "/rest/v1/deleted_documents",
                json={
                    "id": str(uuid4()),
                    "kind": "draft",
                    "title": "x",
                    "content": {},
                    "deleted_at": FAR_FUTURE,
                },
            ),
            "put a future deletion time on a deleted folder": rest.post(
                "/rest/v1/deleted_folders",
                json={
                    "id": str(uuid4()),
                    "root_folder_id": str(uuid4()),
                    "name": "x",
                    "deleted_at": FAR_FUTURE,
                },
            ),
            "book a study session for others": rest.post(
                "/rest/v1/study_sessions", json={**STUDY_SESSION, "owner_id": victim.id}
            ),
            "put a fake created_at on a study session": rest.post(
                "/rest/v1/study_sessions", json={**STUDY_SESSION, "created_at": LONG_AGO}
            ),
            "record a study break for others": rest.post(
                "/rest/v1/study_breaks", json={**STUDY_BREAK, "owner_id": victim.id}
            ),
            "put a fake created_at on a study break": rest.post(
                "/rest/v1/study_breaks", json={**STUDY_BREAK, "created_at": LONG_AGO}
            ),
            "let the developer read the notes of others": rest.post(
                "/rest/v1/reading_permissions",
                json={**AGREED, "user_id": victim.id},
                headers=UPSERT,
            ),
            "put a false time on an answer": rest.post(
                "/rest/v1/reading_permissions", json={**AGREED, "answered_at": LONG_AGO}
            ),
            "choose the own pseudonym": rest.post(
                "/rest/v1/reading_permissions", json={**AGREED, "pseudonym": "Ada"}
            ),
            "put others on the waitlist": rest.post(
                "/rest/v1/pro_waitlist", json={"user_id": victim.id}
            ),
            "jump the queue of the waitlist": rest.post(
                "/rest/v1/pro_waitlist", json={"user_id": attacker.id, "joined_at": LONG_AGO}
            ),
            "store a file for others": _real_status(_upload(rest, victim.id, "planted")),
            "get an upload link for others": _real_status(_upload_link(rest, victim.id)),
        }.items():
            report.refused(name, response)
        folders = [{"name": "x"} for _ in range(MAX_FOLDERS + 1)]
        flood = rest.post("/rest/v1/folders", json=folders)
        report.check("fill the database with folders", flood.status_code == 400, flood)

        report.no_rows(
            "rename others",
            rest.patch(
                "/rest/v1/profiles",
                params={"id": f"eq.{victim.id}"},
                json={"display_name": "Hacked"},
            ),
        )
        report.no_rows(
            "take back the permission of others",
            rest.patch(
                "/rest/v1/reading_permissions",
                params={"user_id": f"eq.{victim.id}"},
                json={"is_granted": False},
            ),
        )
        report.no_rows(
            "take others off the waitlist",
            rest.delete("/rest/v1/pro_waitlist", params={"user_id": f"eq.{victim.id}"}),
        )
        report.no_rows(
            "delete the documents of others",
            rest.delete("/rest/v1/documents", params={"owner_id": f"eq.{victim.id}"}),
        )
        for table in (
            "document_versions",
            "deleted_documents",
            "deleted_folders",
            "study_sessions",
            "study_breaks",
        ):
            report.no_rows(
                f"delete the {table} of others",
                rest.delete(f"/rest/v1/{table}", params={"owner_id": f"eq.{victim.id}"}),
            )
        emptied = rest.post("/rest/v1/rpc/delete_from_trash", json={"item": None})
        report.check("empty only the own Recently deleted", emptied.json() == [], emptied)
        rest.put("/auth/v1/user", json={"data": {"plan": "pro"}, "app_metadata": {"plan": "pro"}})
        usage = rest.post("/rest/v1/rpc/account_usage", json={})
        report.check("still on the free plan after all this", usage.json()[0]["plan_id"] == "free")
    with project.as_user(victim) as rest:
        deleted = rest.get("/rest/v1/deleted_documents", params={"select": "id"})
        report.check("others can still restore their documents", len(deleted.json()) == 1, deleted)


def check_own_answers(project: Project, user: User, report: Report) -> None:
    """The same requests as from the app."""
    with project.as_user(user) as rest:
        for is_granted in (False, True, False):
            answer = {**AGREED, "is_granted": is_granted}
            saved = rest.post("/rest/v1/reading_permissions", json=answer, headers=UPSERT)
            rows = rest.get("/rest/v1/reading_permissions", params={"select": "is_granted"})
            report.check(
                f"answer the own question with {is_granted}",
                saved.is_success and rows.json() == [{"is_granted": is_granted}],
                saved,
            )
        joined = rest.post("/rest/v1/pro_waitlist", json={"user_id": user.id})
        report.check("join the waitlist", joined.status_code == 201, joined)
        rest.delete("/rest/v1/pro_waitlist", params={"user_id": f"eq.{user.id}"})
        report.no_rows("leave the waitlist", rest.get("/rest/v1/pro_waitlist"))


def check_allowance(project: Project, user: User, report: Report) -> None:
    with project.as_server() as server:
        plan = server.get("/rest/v1/plans", params={"id": "eq.free"}).json()[0]
        limit = plan["ai_runs_per_month"]
        if limit is None or limit > 1_000:
            print("skipped: the free plan allows too many runs to try")
            return

        def reserve(_: int) -> bool:
            body = {"run_id": str(uuid4()), "account_id": user.id}
            answer = server.post("/rest/v1/rpc/reserve_ai_run", json=body).raise_for_status()
            return answer.json()[0]["is_allowed"]

        with ThreadPoolExecutor(30) as threads:
            allowed = sum(threads.map(reserve, range(limit + 40)))
        report.check(f"{limit + 40} parallel runs, {allowed} of {limit} allowed", allowed == limit)
        # Out of the statistics now, and deleted by the next nightly cleanup.
        server.patch(
            "/rest/v1/ai_runs", params={"user_id": f"eq.{user.id}"}, json={"started_at": LONG_AGO}
        ).raise_for_status()


def check_tampering(project: Project, attacker: User, victim: User, report: Report) -> None:
    """Changing what others stored, and pushing something into their account."""
    path = f"{victim.id}/file"
    to_own_files = {
        "bucketId": "assets",
        "sourceKey": path,
        "destinationKey": f"{attacker.id}/stolen",
    }
    with project.as_user(victim) as rest:
        folder_id = rest.get("/rest/v1/folders").raise_for_status().json()[0]["id"]
    with project.as_user(attacker) as rest:
        for name, response in {
            "replace a file of others": rest.put(
                f"/storage/v1/object/assets/{path}", content=b"%PDF-hacked", headers=PDF
            ),
            "copy a file of others": rest.post("/storage/v1/object/copy", json=to_own_files),
            "move a file of others": rest.post("/storage/v1/object/move", json=to_own_files),
            "get a download link for a file of others": rest.post(
                f"/storage/v1/object/sign/assets/{path}", json={"expiresIn": 60}
            ),
        }.items():
            report.refused(name, _real_status(response))
        # Storage does not refuse this, it just deletes nothing. The victim looks below.
        rest.request("DELETE", "/storage/v1/object/assets", json={"prefixes": [path]})

        report.no_rows(
            "change the documents of others",
            rest.patch(
                "/rest/v1/documents",
                params={"owner_id": f"eq.{victim.id}"},
                json={"title": "Hacked"},
            ),
        )
        draft = {"kind": "draft", "title": "x", "content": {}}
        own = rest.post("/rest/v1/documents", json=draft).raise_for_status().json()[0]
        given = rest.patch(
            "/rest/v1/documents", params={"id": f"eq.{own['id']}"}, json={"owner_id": victim.id}
        )
        report.refused("give a document to others", given)
        filed = rest.post("/rest/v1/documents", json={**draft, "folder_id": folder_id})
        report.check("put a document into a folder of others", filed.status_code == 409, filed)
        report.no_rows(
            "change the study sessions of others",
            rest.patch(
                "/rest/v1/study_sessions",
                params={"owner_id": f"eq.{victim.id}"},
                json={"title": "Hacked"},
            ),
        )
        own_session = (
            rest.post("/rest/v1/study_sessions", json=STUDY_SESSION).raise_for_status().json()[0]
        )
        given_session = rest.patch(
            "/rest/v1/study_sessions",
            params={"id": f"eq.{own_session['id']}"},
            json={"owner_id": victim.id},
        )
        report.refused("give a study session to others", given_session)
        report.no_rows(
            "change the study breaks of others",
            rest.patch(
                "/rest/v1/study_breaks",
                params={"owner_id": f"eq.{victim.id}"},
                json={"duration_seconds": 999},
            ),
        )
        own_break = (
            rest.post("/rest/v1/study_breaks", json=STUDY_BREAK).raise_for_status().json()[0]
        )
        given_break = rest.patch(
            "/rest/v1/study_breaks",
            params={"id": f"eq.{own_break['id']}"},
            json={"owner_id": victim.id},
        )
        report.refused("give a study break to others", given_break)

    with project.as_visitor() as rest:
        public = rest.get(f"/storage/v1/object/public/assets/{path}")
        report.refused("download a file without an account", _real_status(public))
    with project.as_user(victim) as rest:
        file = rest.get(f"/storage/v1/object/assets/{path}")
        report.check("the file is unchanged after all this", file.content == FILE, file)


def check_history_and_trash(project: Project, user: User, report: Report) -> None:
    """Versions cannot be changed, make room for newer ones, and hold on to their files."""
    doc_id = str(uuid4())
    asset_id = f"version-asset-{uuid4().hex[:8]}"
    asset_path = f"{user.id}/{asset_id}"
    with project.as_user(user) as rest:
        _upload(rest, user.id, asset_id).raise_for_status()
        saved = rest.post(
            "/rest/v1/document_versions",
            json={
                "document_id": doc_id,
                "reason": "open",
                "scene": {
                    "version": 1,
                    "paper": "dots",
                    "elements": {"img": {"id": "img", "type": "image", "assetId": asset_id}},
                    "order": ["img"],
                },
                "scene_hash": "asset-v0",
            },
        )
        report.check("save a document version", saved.status_code == 201, saved)
        before_ai = rest.post(
            "/rest/v1/document_versions",
            json={
                "document_id": doc_id,
                "reason": "before-ai",
                "scene": {"version": 1, "paper": "dots", "elements": {}, "order": []},
                "scene_hash": "before-ai-check",
            },
        )
        report.check("save a before-ai document version", before_ai.status_code == 201, before_ai)
        version_id = saved.json()[0]["id"] if saved.status_code == 201 else None

        report.refused(
            "edit an existing document version",
            rest.patch(
                "/rest/v1/document_versions",
                params={"id": f"eq.{version_id}"},
                json={"reason": "auto"},
            ),
        )
        # Version 1.0 may ask Storage to delete a file still referenced only by an older version.
        rest.request("DELETE", "/storage/v1/object/assets", json={"prefixes": [asset_path]})
        still_there = rest.get(f"/storage/v1/object/assets/{asset_path}")
        report.check(
            "keep a file that only a version still uses", still_there.content == FILE, still_there
        )

        extra = [
            {
                "document_id": doc_id,
                "reason": "auto",
                "scene": {"version": 1, "paper": "dots", "elements": {}, "order": []},
                "scene_hash": f"h-{i}",
            }
            for i in range(MAX_VERSIONS + 5)
        ]
        bulk = rest.post("/rest/v1/document_versions", json=extra)
        rows = rest.get(
            "/rest/v1/document_versions",
            params={"select": "id", "document_id": f"eq.{doc_id}"},
        )
        report.check(
            f"keep at most {MAX_VERSIONS} versions",
            bulk.is_success and len(rows.json()) == MAX_VERSIONS,
            rows,
        )

        # Once all versions are removed, the file can be deleted.
        rest.delete(
            "/rest/v1/document_versions", params={"document_id": f"eq.{doc_id}"}
        ).raise_for_status()
        rest.request("DELETE", "/storage/v1/object/assets", json={"prefixes": [asset_path]})
        gone = _real_status(rest.get(f"/storage/v1/object/assets/{asset_path}"))
        report.refused("delete the file once no version uses it", gone)


def check_deletion(
    project: Project, api: httpx.Client, attacker: User, victim: User, report: Report
) -> None:
    def delete(user: User, email: str, **extra: str) -> httpx.Response:
        headers = {"Authorization": f"Bearer {user.token}"}
        return api.request(
            "DELETE", "/api/account", json={"email": email, **extra}, headers=headers
        )

    wrong = delete(attacker, victim.email)
    report.check("delete an account by naming its address", wrong.status_code == 422, wrong)
    named = delete(attacker, attacker.email, userId=victim.id)
    report.check("delete an account by naming its id", named.status_code == 422, named)
    report.refused(
        "delete an account without signing in",
        api.request("DELETE", "/api/account", json={"email": victim.email}),
    )
    with project.as_user(attacker) as auth:
        report.refused("use the admin API", auth.delete(f"/auth/v1/admin/users/{victim.id}"))

    with project.as_user(victim) as rest:
        link = _upload_link(rest, victim.id).raise_for_status().json()["url"]
    done = delete(victim, victim.email.upper())
    report.check("the owner can delete the account", done.status_code == 204, done)
    with project.as_server() as server:
        gone = server.get(f"/auth/v1/admin/users/{victim.id}")
        report.check("the user is gone", gone.status_code == 404, gone)
        files = server.post(
            "/storage/v1/object/list-v2/assets", json={"prefix": f"{victim.id}/", "limit": 10}
        )
        report.check("the files are gone", files.json()["objects"] == [], files)
        runs = server.get("/rest/v1/ai_runs", params={"user_id": f"eq.{victim.id}"})
        report.no_rows("the runs no longer name the user", runs)
    with project.as_user(victim) as rest:
        for table in ("profiles", "subscriptions", *CONTENT_TABLES):
            report.no_rows(f"the {table} are gone", rest.get(f"/rest/v1/{table}"))
        late = _upload(rest, victim.id, "late")
        report.refused("store a file with the token of a deleted account", _real_status(late))
    with project.as_visitor() as rest:
        late = rest.put(f"/storage/v1{link}", content=FILE, headers=PDF)
        report.refused("store a file with an old link of a deleted account", _real_status(late))
    repeated = delete(victim, victim.email)
    report.check("the old token is refused", repeated.status_code == 401, repeated)


def fill_account(project: Project, user: User) -> None:
    with project.as_user(user) as rest:
        folder = rest.post("/rest/v1/folders", json={"name": "Private"}).raise_for_status()
        document = {"kind": "draft", "title": "Private", "content": {"scene": {}}}
        document["folder_id"] = folder.json()[0]["id"]
        created_doc = rest.post("/rest/v1/documents", json=document).raise_for_status().json()[0]
        rest.post(
            "/rest/v1/document_versions",
            json={
                "document_id": created_doc["id"],
                "reason": "open",
                "scene": {"version": 1, "paper": "dots", "elements": {}, "order": []},
                "scene_hash": "initial",
            },
        ).raise_for_status()
        trashed_folder_id = str(uuid4())
        rest.post(
            "/rest/v1/deleted_folders",
            json={
                "id": trashed_folder_id,
                "root_folder_id": trashed_folder_id,
                "name": "Trashed",
            },
        ).raise_for_status()
        rest.post(
            "/rest/v1/deleted_documents",
            json={
                "id": str(uuid4()),
                "folder_id": trashed_folder_id,
                "root_folder_id": trashed_folder_id,
                "kind": "draft",
                "title": "Trashed",
                "content": {"scene": {}, "camera": None, "thread": []},
            },
        ).raise_for_status()
        credential = {"provider": "openai", "ciphertext": "x"}
        rest.post("/rest/v1/provider_credentials", json=credential).raise_for_status()
        rest.post("/rest/v1/reading_permissions", json=AGREED).raise_for_status()
        rest.post("/rest/v1/pro_waitlist", json={"user_id": user.id}).raise_for_status()
        rest.post(
            "/rest/v1/study_sessions",
            json={**STUDY_SESSION, "notebook_id": folder.json()[0]["id"]},
        ).raise_for_status()
        rest.post(
            "/rest/v1/study_breaks",
            json={**STUDY_BREAK, "notebook_id": folder.json()[0]["id"]},
        ).raise_for_status()
        for name in FILES:
            _upload(rest, user.id, name).raise_for_status()
    with project.as_server() as server:
        run = {"user_id": user.id, "started_at": LONG_AGO}
        server.post("/rest/v1/ai_runs", json=run).raise_for_status()


def _upload(rest: httpx.Client, owner_id: str, name: str) -> httpx.Response:
    return rest.post(f"/storage/v1/object/assets/{owner_id}/{name}", content=FILE, headers=PDF)


def _upload_link(rest: httpx.Client, owner_id: str) -> httpx.Response:
    return rest.post(f"/storage/v1/object/upload/sign/assets/{owner_id}/linked", json={})


def _real_status(response: httpx.Response) -> httpx.Response:
    """Storage puts the real status into the body and answers 400."""
    status = response.json().get("statusCode") if response.status_code == 400 else None
    return httpx.Response(int(status), text=response.text) if status else response


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--server", default="http://127.0.0.1:8000", help="address of the API")
    server: str = parser.parse_args().server
    project, report = Project(Settings()), Report()
    with (
        httpx.Client(base_url=server, timeout=60) as api,
        project.throwaway_user("attacker") as attacker,
        project.throwaway_user("victim") as victim,
    ):
        fill_account(project, victim)
        check_reading(project, attacker, victim, report)
        check_writing(project, attacker, victim, report)
        check_own_answers(project, attacker, report)
        check_history_and_trash(project, attacker, report)
        check_allowance(project, attacker, report)
        check_tampering(project, attacker, victim, report)
        check_deletion(project, api, attacker, victim, report)
    sys.exit(f"{report.failures} checks failed" if report.failures else 0)


if __name__ == "__main__":
    main()
