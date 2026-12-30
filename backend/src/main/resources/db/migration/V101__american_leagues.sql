-- Ligas nacionales de América y las dos copas continentales que faltaban. Se cargan en la barrida diaria y cada una
-- se ofrece cuando el proveedor publica su calendario.
INSERT INTO competitions (name, external_id, format_type) VALUES
    ('Liga Profesional Argentina', 'arg.1', 'LEAGUE'),
    ('Brasileirão Serie A', 'bra.1', 'LEAGUE'),
    ('Primera A de Colombia', 'col.1', 'LEAGUE'),
    ('Primera División de Chile', 'chi.1', 'LEAGUE'),
    ('Liga 1 de Perú', 'per.1', 'LEAGUE'),
    ('LigaPro Ecuador', 'ecu.1', 'LEAGUE'),
    ('Liga AUF Uruguaya', 'uru.1', 'LEAGUE'),
    ('Primera División de Paraguay', 'par.1', 'LEAGUE'),
    ('Liga FUTVE', 'ven.1', 'LEAGUE'),
    ('División Profesional de Bolivia', 'bol.1', 'LEAGUE'),
    ('Primera División de Costa Rica', 'crc.1', 'LEAGUE'),
    ('Liga Nacional de Guatemala', 'gua.1', 'LEAGUE'),
    ('Liga Nacional de Honduras', 'hon.1', 'LEAGUE'),
    ('Primera División de El Salvador', 'slv.1', 'LEAGUE'),
    ('Copa Sudamericana', 'conmebol.sudamericana', 'TOURNAMENT'),
    ('Copa de Campeones Concacaf', 'concacaf.champions', 'TOURNAMENT');
