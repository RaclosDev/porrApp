package app.porrapp.controller;

import app.porrapp.dto.PokerDTO.MusicSearch;
import app.porrapp.service.league.PokerMusicService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Una persona no puede gastar sola el cupo diario de YouTube de toda la app. */
class PokerMusicControllerTest {

    @Test
    void searchesAreLimitedPerPersonNotPerLeague() {
        PokerMusicService service = mock(PokerMusicService.class);
        when(service.search(any(), any(), any())).thenReturn(new MusicSearch(true, List.of()));
        PokerMusicController controller = new PokerMusicController(service);
        Principal ana = () -> "ana@test.invalid";
        Principal luis = () -> "luis@test.invalid";

        for (int i = 0; i < PokerMusicController.MAX_SEARCHES_PER_DAY; i++) controller.search(ana, (long) i, "queen");
        assertThatThrownBy(() -> controller.search(ana, 999L, "queen"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));

        verify(service, times(PokerMusicController.MAX_SEARCHES_PER_DAY)).search(eq("ana@test.invalid"), any(), any());
        assertThat(controller.search(luis, 1L, "queen")).isNotNull();
    }
}
