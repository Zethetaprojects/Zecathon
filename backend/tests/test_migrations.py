"""An existing database must gain every column the models read, or live pages fail."""
from sqlalchemy import create_engine, inspect, text

from app.database import Base, ensure_columns


def test_judging_columns_are_added_to_an_existing_database(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path}/old.db")
    Base.metadata.create_all(engine)
    added = {"hackathons": "judge_brief", "tracks": "judge_rubric", "judge_scores": "marks"}
    with engine.begin() as conn:
        for table, column in added.items():
            conn.execute(text(f"ALTER TABLE {table} DROP COLUMN {column}"))
    ensure_columns(engine)
    for table, column in added.items():
        assert column in {c["name"] for c in inspect(engine).get_columns(table)}
