CREATE TABLE IF NOT EXISTS citizen_memory (
 citizen_name TEXT PRIMARY KEY,
 memory_model TEXT NOT NULL,
 episodic_memories TEXT NOT NULL DEFAULT '[]',
 associations TEXT NOT NULL DEFAULT '[]',
 updated_at TEXT NOT NULL
);