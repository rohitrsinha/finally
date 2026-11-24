import sqlite3

from app.db import init_db, repository


def test_insert_and_list(tmp_path):
    p = tmp_path / "f.db"
    init_db(p)
    repository.insert_snapshot(p, 10000.0)
    rows = repository.list_snapshots(p)
    assert len(rows) == 1
    assert rows[0].total_value == 10000.0
    assert isinstance(rows[0].time, float)


def test_ordering_and_microseconds(tmp_path):
    p = tmp_path / "f.db"
    init_db(p)
    repository.insert_snapshot(p, 1.0, recorded_at="2026-01-01T00:00:02.000000+00:00")
    repository.insert_snapshot(p, 2.0, recorded_at="2026-01-01T00:00:01.000000+00:00")
    assert [r.total_value for r in repository.list_snapshots(p)] == [2.0, 1.0]
    repository.insert_snapshot(p, 3.0)
    c = sqlite3.connect(p)
    stamps = [r[0] for r in c.execute("SELECT recorded_at FROM portfolio_snapshots")]
    c.close()
    assert all("." in s for s in stamps)
