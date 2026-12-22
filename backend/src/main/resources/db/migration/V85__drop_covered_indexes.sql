-- Los cubren otros que empiezan por la misma columna: idx_matches_comp_date (competition_id, match_date) y la
-- restricción uq_predictions_user_edition (user_id, edition_id).
DROP INDEX IF EXISTS idx_matches_competition_id;
DROP INDEX IF EXISTS idx_predictions_user;
