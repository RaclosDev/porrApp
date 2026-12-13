package app.porrapp.dto;

import app.porrapp.model.League;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** El nombre de una liga no puede pasar de lo que cabe en su columna, ni al crearla ni al renombrarla. */
class LeagueNameLimitTest {

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void close() {
        FACTORY.close();
    }

    @Test
    void creatingRejectsANameLongerThanTheColumn() {
        LeagueCreateDTO dto = new LeagueCreateDTO();
        dto.setPoolFormat("MATCH_DAY");
        dto.setName("a".repeat(League.NAME_MAX));
        assertThat(VALIDATOR.validate(dto)).isEmpty();

        dto.setName("a".repeat(League.NAME_MAX + 1));
        assertThat(VALIDATOR.validate(dto)).extracting(violation -> violation.getMessage())
                .containsExactly("El nombre de la liga es demasiado largo");
    }

    @Test
    void renamingRejectsANameLongerThanTheColumn() {
        LeagueUpdateDTO dto = new LeagueUpdateDTO();
        dto.setName("a".repeat(League.NAME_MAX));
        assertThat(VALIDATOR.validate(dto)).isEmpty();

        dto.setName("a".repeat(League.NAME_MAX + 1));
        assertThat(VALIDATOR.validate(dto)).extracting(violation -> violation.getMessage())
                .containsExactly("El nombre de la liga es demasiado largo");
    }
}
