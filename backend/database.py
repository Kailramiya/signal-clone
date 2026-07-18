import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.declarative import declarative_base

raw_url = os.getenv("DATABASE_URL", "")
if not raw_url:
    raw_url = "sqlite:///./signal_clone.db"

DATABASE_URL = raw_url.strip().strip('"').strip("'")

# Render sometimes prefixes Postgres URLs with "postgres://" instead of "postgresql://"
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

try:
    # SQLite requires connect_args={"check_same_thread": False}, Postgres does not
    if DATABASE_URL.startswith("sqlite"):
        engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
    else:
        engine = create_engine(DATABASE_URL)
except Exception as e:
    print(f"\n==========================================")
    print(f"CRITICAL ERROR: Invalid DATABASE_URL: '{DATABASE_URL}'")
    print(f"Please check your Render Environment Variables and make sure you pasted the PostgreSQL URL correctly.")
    print(f"==========================================\n")
    raise e

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
