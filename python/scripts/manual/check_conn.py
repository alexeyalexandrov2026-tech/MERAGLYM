import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from meraglym.db.session import get_db_connection

try:
    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT 1")
        print("Connected successfully:", cur.fetchone())
except Exception as e:
    print("Error:", e)
