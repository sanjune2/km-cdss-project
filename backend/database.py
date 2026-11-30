import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

load_dotenv(Path(__file__).resolve().with_name(".env"))


DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL이 설정되지 않았습니다.")

DATABASE_URL = DATABASE_URL.replace(
    "postgresql+psycopg2://",
    "postgresql+psycopg://",
    1
).replace(
    "postgresql://",
    "postgresql+psycopg://",
    1
)


engine = create_engine(DATABASE_URL, pool_pre_ping=True, hide_parameters=True)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


def test_connection():
    with engine.connect() as connection:
        result = connection.execute(text("SELECT 1"))
        return result.scalar_one()


if __name__ == "__main__":
    print("PostgreSQL 연결 결과:", test_connection())
