package app.porrapp.controller;

import app.porrapp.model.League;
import app.porrapp.model.PokerSession;
import app.porrapp.service.league.PokerLeagueService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.InvitationImageRenderer;
import app.porrapp.service.account.ProfileImageService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.web.util.HtmlUtils;

import java.util.Optional;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.awt.Color;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JoinPreviewControllerTest {

    // Uno por test: la caché de imágenes no se comparte entre pruebas.
    private final InvitationImageRenderer renderer = new InvitationImageRenderer("https://porrapp.app");

    @Test
    void invitationUsesVersionedLandingArtworkAndMatchingMetadata() throws Exception {
        LeagueService leagueService = mock(LeagueService.class);
        League league = League.builder().id(5L).name("La peña de Raclos").joinCode("ABCDEFGH23").build();
        when(leagueService.getLeagueByJoinCode("ABCDEFGH23")).thenReturn(Optional.of(league));
        when(leagueService.findActiveEdition(anyLong())).thenReturn(Optional.empty());
        JoinPreviewController controller = new JoinPreviewController(leagueService, mock(ProfileImageService.class), renderer, mock(PokerLeagueService.class));

        String html = controller.preview("ABCDEFGH23");
        assertThat(html).contains("image.png?v=5", "property=\"og:image:width\" content=\"1200\"",
                "property=\"og:image:height\" content=\"630\"");

        byte[] png = controller.invitationImage("ABCDEFGH23");
        var image = ImageIO.read(new ByteArrayInputStream(png));
        assertThat(image.getWidth()).isEqualTo(1200);
        assertThat(image.getHeight()).isEqualTo(630);
        assertThat(new Color(image.getRGB(0, 0), true)).isEqualTo(new Color(244, 243, 240));
        assertThat(new Color(image.getRGB(1100, 420), true)).isEqualTo(Color.WHITE);
        Files.createDirectories(Path.of("target", "invitation-preview"));
        Files.write(Path.of("target", "invitation-preview", "invitation.png"), png);
    }

    @ParameterizedTest
    @CsvSource({
            League.KIND_POKER + ", Timbita, Liga de póker",
            League.KIND_SCOREBOARD + ", Noche de juegos, Juego de mesa",
            League.KIND_TOURNAMENT + ", Torneo del sábado, Torneo de seguimiento"
    })
    void nonPoolInvitationUsesTheLeagueTypeInTheLinkAndImage(String kind, String name, String description)
            throws Exception {
        LeagueService leagues = mock(LeagueService.class);
        InvitationImageRenderer images = mock(InvitationImageRenderer.class);
        League league = League.builder().id(7L).name(name).kind(kind).build();
        when(leagues.getLeagueByJoinCode("INVITATION")).thenReturn(Optional.of(league));
        JoinPreviewController controller = new JoinPreviewController(leagues, mock(ProfileImageService.class), images, mock(PokerLeagueService.class));

        assertThat(HtmlUtils.htmlUnescape(controller.preview("INVITATION"))).contains(
                "property=\"og:title\" content=\"" + name + "\"",
                "property=\"og:description\" content=\"" + description + "\"",
                "name=\"twitter:description\" content=\"" + description + "\"");
        controller.invitationImage("INVITATION");
        verify(images).render(anyString(), eq(new InvitationImageRenderer.Card(name, description, "Invitación")), any());
    }

    @Test
    void invitationImagesAreDrawnOnceUntilTheLeagueChanges() throws Exception {
        LeagueService leagueService = mock(LeagueService.class);
        ProfileImageService images = mock(ProfileImageService.class);
        League league = League.builder().id(6L).name("Amigos").joinCode("ABCDEFGH24").build();
        when(leagueService.getLeagueByJoinCode("ABCDEFGH24")).thenReturn(Optional.of(league));
        when(leagueService.findActiveEdition(anyLong())).thenReturn(Optional.empty());
        when(images.getLeagueImage(6L)).thenReturn(Optional.empty());
        JoinPreviewController controller = new JoinPreviewController(leagueService, images, renderer, mock(PokerLeagueService.class));

        byte[] first = controller.invitationImage("ABCDEFGH24");
        assertThat(controller.invitationImage("ABCDEFGH24")).isSameAs(first);
        verify(images, times(1)).getLeagueImage(6L);

        league.setName("Amigos 2026");
        assertThat(controller.invitationImage("ABCDEFGH24")).isNotSameAs(first);
        verify(images, times(2)).getLeagueImage(6L);
    }

    @Test
    void leagueNamesWithRegexReplacementCharactersAreWrittenLiterally() throws Exception {
        LeagueService leagueService = mock(LeagueService.class);
        League league = League.builder().id(5L).name("Liga $1 \\ <b>").joinCode("ABCDEFGH23").build();
        when(leagueService.getLeagueByJoinCode("ABCDEFGH23")).thenReturn(Optional.of(league));
        when(leagueService.findActiveEdition(anyLong())).thenReturn(Optional.empty());

        String html = new JoinPreviewController(leagueService, mock(ProfileImageService.class), renderer,
                mock(PokerLeagueService.class)).preview("abcdefgh23");

        assertThat(html).contains("<title>Liga $1 \\ &lt;b&gt;</title>");
        assertThat(html).contains("content=\"Liga $1 \\ &lt;b&gt;\"");
    }
    @Test
    void invitationRendersTheImageStoredInThisInstallation() throws Exception {
        LeagueService groups = mock(LeagueService.class);
        ProfileImageService images = mock(ProfileImageService.class);
        when(groups.getLeagueByJoinCode("LOCAL")).thenReturn(Optional.of(
                League.builder().id(5L).name("Local").joinCode("LOCAL").build()));
        var photo = new java.awt.image.BufferedImage(8, 8, java.awt.image.BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < 8; x++) for (int y = 0; y < 8; y++) photo.setRGB(x, y, Color.MAGENTA.getRGB());
        var bytes = new java.io.ByteArrayOutputStream();
        ImageIO.write(photo, "png", bytes);
        when(images.getLeagueImage(5L)).thenReturn(Optional.of(
                new ProfileImageService.StoredImage(bytes.toByteArray(), "image/png", null)));

        var rendered = ImageIO.read(new ByteArrayInputStream(
                new JoinPreviewController(groups, images, renderer, mock(PokerLeagueService.class)).invitationImage("LOCAL")));

        assertThat(new Color(rendered.getRGB(190, 280))).isEqualTo(Color.MAGENTA);
        org.mockito.Mockito.verify(images).getLeagueImage(5L);
    }


    @Test
    void pokerTournamentLinkShowsTheTournamentInsteadOfTheLeague() throws Exception {
        LeagueService leagues = mock(LeagueService.class);
        PokerLeagueService sessions = mock(PokerLeagueService.class);
        InvitationImageRenderer images = mock(InvitationImageRenderer.class);
        League league = League.builder().id(7L).name("Villa Brothers").kind(League.KIND_POKER).build();
        PokerSession session = new PokerSession();
        session.setId(31L);
        session.setLeagueId(7L);
        session.setScheduledOn(java.time.LocalDate.of(2026, 12, 9));
        session.setPlaceName("VillaPoker");
        session.setPlaceAddress("Calle secreta 1");
        session.setStartTime(java.time.LocalTime.of(21, 30));
        when(leagues.getLeagueByJoinCode("POKER9")).thenReturn(Optional.of(league));
        when(sessions.openTournament(7L, 31L)).thenReturn(Optional.of(session));
        JoinPreviewController controller = new JoinPreviewController(leagues, mock(ProfileImageService.class), images,
                sessions);

        String html = HtmlUtils.htmlUnescape(controller.preview("POKER9", 31L));
        assertThat(html).contains(
                "property=\"og:title\" content=\"Torneo de póker · Miércoles, 9 de diciembre · 21:30\"",
                "property=\"og:description\" content=\"Inscripciones abiertas · VillaPoker · Villa Brothers\"",
                "image.png?torneo=31&v=");
        // La dirección no sale en la vista previa: solo el nombre del sitio.
        assertThat(html).doesNotContain("Calle secreta");
        controller.invitationImage("POKER9", 31L);
        verify(images).render(anyString(), eq(new InvitationImageRenderer.Card("Miércoles, 9 de diciembre · 21:30",
                "Inscripciones abiertas", "VillaPoker", "Villa Brothers")), any());
    }

    @Test
    void closedOrForeignTournamentFallsBackToTheLeague() throws Exception {
        LeagueService leagues = mock(LeagueService.class);
        PokerLeagueService sessions = mock(PokerLeagueService.class);
        League league = League.builder().id(7L).name("Villa Brothers").kind(League.KIND_POKER).build();
        PokerSession closed = new PokerSession();
        closed.setId(31L);
        closed.setScheduledOn(java.time.LocalDate.of(2026, 12, 9));
        closed.setClosedAt(1L);
        when(leagues.getLeagueByJoinCode("POKER9")).thenReturn(Optional.of(league));
        when(sessions.openTournament(7L, 31L)).thenReturn(Optional.empty());
        JoinPreviewController controller = new JoinPreviewController(leagues, mock(ProfileImageService.class),
                mock(InvitationImageRenderer.class), sessions);

        assertThat(HtmlUtils.htmlUnescape(controller.preview("POKER9", 31L)))
                .contains("property=\"og:title\" content=\"Villa Brothers\"")
                .doesNotContain("torneo=31");
    }

    @Test
    void tournamentCardImageRenders() throws Exception {
        LeagueService leagues = mock(LeagueService.class);
        PokerLeagueService sessions = mock(PokerLeagueService.class);
        League league = League.builder().id(7L).name("Villa Brothers Poker League").kind(League.KIND_POKER).build();
        PokerSession session = new PokerSession();
        session.setId(31L);
        session.setScheduledOn(java.time.LocalDate.of(2026, 12, 9));
        session.setPlaceName("VillaPoker");
        when(leagues.getLeagueByJoinCode("POKER9")).thenReturn(Optional.of(league));
        when(sessions.openTournament(7L, 31L)).thenReturn(Optional.of(session));
        byte[] png = new JoinPreviewController(leagues, mock(ProfileImageService.class), renderer, sessions)
                .invitationImage("POKER9", 31L);
        Files.createDirectories(Path.of("target", "invitation-preview"));
        Files.write(Path.of("target", "invitation-preview", "tournament.png"), png);
        assertThat(ImageIO.read(new ByteArrayInputStream(png)).getWidth()).isEqualTo(1200);
    }
}
