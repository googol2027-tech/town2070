CREATE UNIQUE INDEX IF NOT EXISTS idx_town_event_reactions_unique
  ON town_event_reactions(event_id, citizen_name);
