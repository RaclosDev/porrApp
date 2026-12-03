package app.porrapp.service.league;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class InvitationImageRendererTest {

    @Test
    void unavailableInvitationFontFailsWithGenericServerErrorWithoutItsPath() {
        String internalPath = "fonts/internal/private.ttf";

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class, () -> InvitationImageRenderer.loadFont(internalPath));

        assertThat(error.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(error.getReason()).isEqualTo("No se pudo generar la imagen de invitación.");
        assertThat(error.getReason()).doesNotContain(internalPath);
        assertThat(error.getCause()).isNotNull();
    }

    @Test
    void genericCardIsDrawnOnce() {
        InvitationImageRenderer renderer = new InvitationImageRenderer("https://porrapp.app");
        assertThat(renderer.generic()).isSameAs(renderer.generic());
    }

    @Test
    void cardWithoutPhotoShowsTheInitialsOfTheFirstTwoWords() {
        assertThat(InvitationImageRenderer.initials("Los del bar")).isEqualTo("LD");
        assertThat(InvitationImageRenderer.initials("  póker ")).isEqualTo("P");
        assertThat(InvitationImageRenderer.initials("¡Ñandú 2026!")).isEqualTo("Ñ2");
        assertThat(InvitationImageRenderer.initials("🎲 🎲")).isEqualTo("P");
    }
}
