-- Fecha que da a un cruce su sitio en el cuadro: la que tenía al conocerse los dos equipos. Las elecciones se guardan
-- por posición, así que un aplazamiento no puede moverlo. Null si la fecha no ha cambiado desde entonces.
ALTER TABLE matches ADD COLUMN bracket_date TIMESTAMP WITH TIME ZONE;
