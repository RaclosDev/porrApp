package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LeagueFactoryTest {

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final LeagueFactory factory = new LeagueFactory(leagues, memberships);
    private final UserAccount owner = UserAccount.builder().id(7L).googleEmail("owner@example.invalid").build();

    @BeforeEach
    void savedLeaguesGetAnId() {
        when(leagues.findByJoinCode(anyString())).thenReturn(Optional.empty());
        when(leagues.save(any(League.class))).thenAnswer(call -> {
            League league = call.getArgument(0);
            league.setId(31L);
            return league;
        });
    }

    @ParameterizedTest(name = "{0}: código de {1} caracteres")
    @CsvSource({"POOL,10", "POKER,10", "TOURNAMENT,10", "SCOREBOARD,8"})
    @DisplayName("Cada clase de liga conserva la longitud de su código de invitación")
    void everyKindKeepsItsJoinCodeLength(String kind, int length) {
        League league = factory.create(owner, "Los jueves", kind, "clave-1");

        assertTrue(league.getJoinCode().matches("[A-HJ-NP-Z2-9]{" + length + "}"), league.getJoinCode());
        assertEquals(kind, league.getKind());
        assertEquals("Los jueves", league.getName());
        assertEquals("clave-1", league.getCreationKey());
        assertSame(owner, league.getAdminUser());
    }

    @Test
    @DisplayName("Quien crea la liga queda como miembro administrador")
    void theCreatorBecomesAdminMember() {
        League league = factory.create(owner, "Los jueves", League.KIND_POKER, null);

        ArgumentCaptor<Membership> saved = ArgumentCaptor.forClass(Membership.class);
        verify(memberships).save(saved.capture());
        assertEquals(new Membership.MembershipId(7L, 31L), saved.getValue().getId());
        assertEquals("ADMIN", saved.getValue().getRole());
        assertSame(owner, saved.getValue().getUser());
        assertSame(league, saved.getValue().getLeague());
    }

    @Test
    @DisplayName("Un nombre hecho solo de caracteres invisibles se rechaza en cualquier clase de liga")
    void invisibleNamesAreRejected() {
        assertThrows(BusinessException.class,
                () -> factory.create(owner, "\u200B\u200B\u3164", League.KIND_POKER, null));
        verify(leagues, never()).save(any(League.class));
    }

    @Test
    @DisplayName("Un código que ya usa otra liga se descarta y se prueba con otro")
    void takenCodesAreSkipped() {
        when(leagues.findByJoinCode(anyString()))
                .thenReturn(Optional.of(new League()), Optional.of(new League()), Optional.empty());

        League league = factory.create(owner, "Los jueves", League.KIND_POOL, null);

        verify(leagues, times(3)).findByJoinCode(anyString());
        assertEquals(10, league.getJoinCode().length());
    }

    @ParameterizedTest(name = "{0}: «{1}»")
    @CsvSource({
            "SCOREBOARD,'No se pudo generar el código, inténtalo de nuevo'",
            "POKER,'No se pudo generar el código de invitación, inténtalo de nuevo'"})
    @DisplayName("Sin códigos libres responde con un conflicto reintentable y no guarda nada")
    void givesUpWithAConflict(String kind, String message) {
        when(leagues.findByJoinCode(anyString())).thenReturn(Optional.of(new League()));

        BusinessException error = assertThrows(BusinessException.class,
                () -> factory.create(owner, "Los jueves", kind, null));

        assertEquals(409, error.getStatus().value());
        assertEquals(message, error.getMessage());
        verify(leagues, times(10)).findByJoinCode(anyString());
        verify(leagues, never()).save(any());
        verify(memberships, never()).save(any());
    }

    @Test
    @DisplayName("Sin clave de idempotencia no se busca ninguna creación anterior")
    void withoutKeyThereIsNoRepeat() {
        assertTrue(factory.alreadyCreated(owner, null).isEmpty());
        assertTrue(factory.repeated(owner, null, "Los viernes", League.KIND_SCOREBOARD).isEmpty());
        verify(leagues, never()).findByAdminUserIdAndCreationKey(any(), any());
    }

    @Test
    @DisplayName("La creación repetida devuelve la liga de esa clave si es de la misma clase")
    void repeatedCreationReturnsTheSameLeague() {
        League poker = League.builder().id(4L).kind(League.KIND_POKER).build();
        when(leagues.findByAdminUserIdAndCreationKey(7L, "clave-1")).thenReturn(Optional.of(poker));

        assertSame(poker, factory.repeated(owner, "clave-1", "Los viernes", League.KIND_POKER).orElseThrow());
        assertSame(poker, factory.alreadyCreated(owner, "clave-1").orElseThrow());
        assertTrue(factory.repeated(owner, "otra-clave", "Los viernes", League.KIND_POKER).isEmpty());
    }

    @Test
    @DisplayName("Una clave gastada en otra clase de liga es un 409")
    void aKeyUsedByAnotherKindIsAConflict() {
        League pool = League.builder().id(4L).build();
        when(leagues.findByAdminUserIdAndCreationKey(7L, "clave-1")).thenReturn(Optional.of(pool));

        BusinessException error = assertThrows(BusinessException.class,
                () -> factory.repeated(owner, "clave-1", "Otra", League.KIND_SCOREBOARD));

        assertEquals(409, error.getStatus().value());
        assertEquals("La solicitud ya se ha usado", error.getMessage());
    }
}
