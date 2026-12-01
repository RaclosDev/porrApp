-- Liga de juegos de mesa, rediseñada como la de póker: cada quedada (board_nights) tiene partidas de
-- juegos distintos; cada partida guarda sus participantes (lados: una persona o una pareja), sus apuntes
-- y, al terminar, el puesto y los puntos de liga de cada lado. Cada juego se apunta con una de siete hojas.
-- Los jugadores siguen siendo los de score_tracker_players (los comparte el póker). Las tablas score_*
-- se conservan hasta que se borren en una migración posterior.

CREATE TABLE board_games (
    id bigserial PRIMARY KEY,
    league_id bigint NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    name varchar(60) NOT NULL,
    template_key varchar(60),
    sheet varchar(16) NOT NULL,
    rules jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT board_games_sheet_check
        CHECK (sheet IN ('WINNER', 'ROUND_WINS', 'ROUND_POINTS', 'SETS', 'FINAL', 'VERSUS', 'COOP'))
);
CREATE INDEX idx_board_games_league ON board_games (league_id);
CREATE UNIQUE INDEX uq_board_games_league_name ON board_games (league_id, lower(name));

-- La quedada es un día: se crea sola con la primera partida (o antes, programada) y no hay que cerrarla.
CREATE TABLE board_nights (
    id bigserial PRIMARY KEY,
    league_id bigint NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    played_on date NOT NULL,
    title varchar(80),
    scheduled boolean NOT NULL DEFAULT false,
    format varchar(12),
    format_game_id bigint REFERENCES board_games (id) ON DELETE SET NULL,
    created_by_user_id bigint REFERENCES app_users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT board_nights_format_check CHECK (format IS NULL OR format IN ('SWISS', 'LEAGUE', 'KNOCKOUT'))
);
CREATE UNIQUE INDEX uq_board_nights_league_day ON board_nights (league_id, played_on);

CREATE TABLE board_night_players (
    night_id bigint NOT NULL REFERENCES board_nights (id) ON DELETE CASCADE,
    player_id bigint NOT NULL REFERENCES score_tracker_players (id) ON DELETE CASCADE,
    answer varchar(5) NOT NULL DEFAULT 'YES',
    PRIMARY KEY (night_id, player_id),
    CONSTRAINT board_night_players_answer_check CHECK (answer IN ('YES', 'NO', 'MAYBE'))
);
CREATE INDEX idx_board_night_players_player ON board_night_players (player_id);

CREATE TABLE board_matches (
    id bigserial PRIMARY KEY,
    league_id bigint NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    night_id bigint NOT NULL REFERENCES board_nights (id) ON DELETE CASCADE,
    game_id bigint NOT NULL REFERENCES board_games (id) ON DELETE CASCADE,
    number integer NOT NULL,
    sheet varchar(16) NOT NULL,
    rules jsonb NOT NULL DEFAULT '{}'::jsonb,
    fields jsonb NOT NULL DEFAULT '{}'::jsonb,
    status varchar(10) NOT NULL DEFAULT 'PLAYING',
    tournament_round integer,
    watch_token varchar(32) NOT NULL UNIQUE,
    version integer NOT NULL DEFAULT 0,
    created_by_user_id bigint REFERENCES app_users (id) ON DELETE SET NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CONSTRAINT board_matches_status_check CHECK (status IN ('PLAYING', 'FINISHED'))
);
CREATE INDEX idx_board_matches_league_status ON board_matches (league_id, status);
CREATE INDEX idx_board_matches_night ON board_matches (night_id);
CREATE INDEX idx_board_matches_game ON board_matches (game_id);

CREATE TABLE board_match_sides (
    id bigserial PRIMARY KEY,
    match_id bigint NOT NULL REFERENCES board_matches (id) ON DELETE CASCADE,
    seat integer NOT NULL,
    name varchar(60),
    fields jsonb NOT NULL DEFAULT '{}'::jsonb,
    final_total bigint,
    placement integer,
    league_points integer,
    UNIQUE (match_id, seat)
);

CREATE TABLE board_side_players (
    side_id bigint NOT NULL REFERENCES board_match_sides (id) ON DELETE CASCADE,
    player_id bigint NOT NULL REFERENCES score_tracker_players (id) ON DELETE CASCADE,
    league_id bigint NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    PRIMARY KEY (side_id, player_id)
);
CREATE INDEX idx_board_side_players_player ON board_side_players (player_id);
CREATE INDEX idx_board_side_players_league ON board_side_players (league_id);

CREATE TABLE board_entries (
    id bigserial PRIMARY KEY,
    match_id bigint NOT NULL REFERENCES board_matches (id) ON DELETE CASCADE,
    number integer NOT NULL,
    note varchar(120),
    client_request_id uuid,
    created_by_user_id bigint REFERENCES app_users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_board_entries_match ON board_entries (match_id);
CREATE UNIQUE INDEX uq_board_entries_request ON board_entries (match_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

CREATE TABLE board_entry_values (
    entry_id bigint NOT NULL REFERENCES board_entries (id) ON DELETE CASCADE,
    side_id bigint NOT NULL REFERENCES board_match_sides (id) ON DELETE CASCADE,
    points bigint,
    won boolean NOT NULL DEFAULT false,
    extras jsonb,
    PRIMARY KEY (entry_id, side_id)
);
CREATE INDEX idx_board_entry_values_side ON board_entry_values (side_id);

-- ---- Copia de lo apuntado hasta ahora ----
-- Juegos: POINTS y ROUNDS → puntos por ronda; WINS → rondas ganadas; DIRECT → ganador.
INSERT INTO board_games (league_id, name, sheet, rules, created_at)
SELECT g.league_id, g.name,
       CASE g.mode WHEN 'WINS' THEN 'ROUND_WINS' WHEN 'DIRECT' THEN 'WINNER' ELSE 'ROUND_POINTS' END,
       jsonb_strip_nulls(jsonb_build_object(
           'direction', CASE WHEN g.lower_wins THEN 'LOW' ELSE 'HIGH' END,
           'target', CASE WHEN g.mode = 'WINS' THEN g.target_wins END,
           'legacyId', g.id)),
       g.created_at
FROM score_games g;

-- Cada día con partidas pasa a ser una quedada (un día de calendario por liga).
INSERT INTO board_nights (league_id, played_on, created_at)
SELECT d.league_id, (d.started_at AT TIME ZONE 'Europe/Madrid')::date, min(d.started_at)
FROM score_days d
WHERE EXISTS (SELECT 1 FROM score_tracker_sessions s WHERE s.day_id = d.id)
GROUP BY d.league_id, (d.started_at AT TIME ZONE 'Europe/Madrid')::date;

-- Cada partida con rondas pasa terminada (los resultados se calculan al leerla la primera vez).
CREATE TEMP TABLE legacy_match ON COMMIT DROP AS
SELECT s.id AS session_id, s.league_id, s.started_at, coalesce(s.ended_at, s.started_at) AS ended_at,
       bg.id AS game_id, bg.sheet, bg.rules, n.id AS night_id,
       row_number() OVER (PARTITION BY n.id ORDER BY s.id) AS number
FROM score_tracker_sessions s
JOIN score_days d ON d.id = s.day_id
JOIN board_games bg ON (bg.rules ->> 'legacyId')::bigint = s.game_id
JOIN board_nights n ON n.league_id = s.league_id
    AND n.played_on = (d.started_at AT TIME ZONE 'Europe/Madrid')::date
WHERE EXISTS (SELECT 1 FROM score_tracker_rounds r WHERE r.session_id = s.id);

ALTER TABLE board_matches ADD COLUMN legacy_session_id bigint;
INSERT INTO board_matches (league_id, night_id, game_id, number, sheet, rules, status, watch_token,
                           started_at, finished_at, legacy_session_id)
SELECT league_id, night_id, game_id, number, sheet, rules - 'legacyId', 'FINISHED',
       md5(random()::text || session_id::text), started_at, ended_at, session_id
FROM legacy_match;

ALTER TABLE board_match_sides ADD COLUMN legacy_player_id bigint;
INSERT INTO board_match_sides (match_id, seat, legacy_player_id)
SELECT m.id, row_number() OVER (PARTITION BY m.id ORDER BY p.position, p.id) - 1, p.id
FROM board_matches m
JOIN score_session_players sp ON sp.session_id = m.legacy_session_id
JOIN score_tracker_players p ON p.id = sp.player_id;

INSERT INTO board_side_players (side_id, player_id, league_id)
SELECT s.id, s.legacy_player_id, m.league_id
FROM board_match_sides s JOIN board_matches m ON m.id = s.match_id;

ALTER TABLE board_entries ADD COLUMN legacy_round_id bigint;
INSERT INTO board_entries (match_id, number, note, created_by_user_id, created_at, updated_at, legacy_round_id)
SELECT m.id, row_number() OVER (PARTITION BY m.id ORDER BY r.id), r.note, r.created_by_user_id,
       r.created_at, r.updated_at, r.id
FROM score_tracker_rounds r JOIN board_matches m ON m.legacy_session_id = r.session_id;

INSERT INTO board_entry_values (entry_id, side_id, points, won)
SELECT e.id, s.id,
       CASE WHEN m.sheet = 'ROUND_POINTS' THEN sc.points END,
       m.sheet <> 'ROUND_POINTS' AND sc.points > 0
FROM board_entries e
JOIN board_matches m ON m.id = e.match_id
JOIN score_tracker_scores sc ON sc.round_id = e.legacy_round_id
JOIN board_match_sides s ON s.match_id = m.id AND s.legacy_player_id = sc.player_id;

-- Partidas copiadas que aún no tienen el resultado guardado: se calcula al leerlas.
UPDATE board_games SET rules = rules - 'legacyId';
ALTER TABLE board_entries DROP COLUMN legacy_round_id;
ALTER TABLE board_match_sides DROP COLUMN legacy_player_id;
ALTER TABLE board_matches DROP COLUMN legacy_session_id;
