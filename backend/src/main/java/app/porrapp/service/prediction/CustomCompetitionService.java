package app.porrapp.service.prediction;

import app.porrapp.service.league.LeagueAdmins;
import app.porrapp.service.tournament.CompetitionService;
import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.CustomResultRequest;
import app.porrapp.dto.MatchChangeEffect;
import app.porrapp.dto.MatchResponseDTO;
import app.porrapp.dto.LeagueStandingDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.CompetitionTeam;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Membership;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class CustomCompetitionService {
    private final LeagueRepository leagueRepository;
    private final EditionRepository editionRepository;
    private final TeamRepository teamRepository;
    private final CompetitionTeamRepository competitionTeamRepository;
    private final MatchRepository matchRepository;
    private final ScoreInvalidationService scoreInvalidationService;
    private final MatchPointsService matchPointsService;
    private final MembershipRepository membershipRepository;
    private final UserAccountRepository userAccountRepository;
    private final PredictionRepository predictionRepository;
    private final CompetitionService competitionService;
    private final SeasonStandingsService seasonStandingsService;
    private final CustomLockService lockService;
    private final ReopeningGuard reopeningGuard;

    private static final java.time.format.DateTimeFormatter FIRST_MATCH_FORMAT =
            java.time.format.DateTimeFormatter.ofPattern("d/M/yyyy HH:mm")
                    .withZone(java.time.ZoneId.of("Europe/Madrid"));

    /** Margen máximo antes del partido: 30 días. */
    static final int MAX_LOCK_OFFSET_MINUTES = 30 * 24 * 60;

    /** Cambia el cierre. Lo que ya está cerrado con predicciones no se puede reabrir: un cambio que lo haría se rechaza. */
    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode"}, allEntries = true)
    public Edition setLockConfig(Long leagueId, String email, PredictionLockMode mode, Integer offsetMinutes,
                                 Instant lockDate) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        LeagueAdmins.require(edition.getLeague(), email, "Solo el administrador puede cambiar el cierre");
        ReopeningGuard.Snapshot before = reopeningGuard.snapshot(edition);
        applyLockConfig(edition, mode, offsetMinutes, lockDate);
        reopeningGuard.requireNothingReopened(before, edition);
        return edition;
    }

    /**
     * Lo que ese cierre cerraría en el momento, sin guardar nada: la transacción es de solo lectura, así que lo
     * que se le cambia a la edición para calcularlo no llega a la base de datos. Falla igual que al guardarlo.
     */
    @Transactional(readOnly = true)
    public app.porrapp.dto.LockClosing lockClosing(Long leagueId, String email, PredictionLockMode mode,
                                                   Integer offsetMinutes, Instant lockDate) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        LeagueAdmins.require(edition.getLeague(), email, "Solo el administrador puede cambiar el cierre");
        ReopeningGuard.Snapshot before = reopeningGuard.snapshot(edition);
        ReopeningGuard.Closed closed = reopeningGuard.closed(edition);
        applyLockConfig(edition, mode, offsetMinutes, lockDate);
        reopeningGuard.requireNothingReopened(before, edition);
        // Deshacerlo sería el cambio contrario: se mira con la misma regla que lo rechazaría.
        boolean reversible = !ReopeningGuard.reopens(reopeningGuard.snapshot(edition), before);
        return reopeningGuard.closed(edition).since(closed, reversible);
    }

    private void applyLockConfig(Edition edition, PredictionLockMode mode, Integer offsetMinutes, Instant lockDate) {
        if (mode == null) throw BusinessException.badRequest("Elige cómo se cierran las predicciones");
        if (app.porrapp.model.PoolFormat.isRaceBased(edition.getPoolFormat())) {
            throw BusinessException.badRequest("En Fórmula 1 cada Gran Premio se cierra al empezar la clasificación");
        }
        int offset = offsetMinutes == null ? 0 : offsetMinutes;
        if (offset < 0 || offset > MAX_LOCK_OFFSET_MINUTES) {
            throw BusinessException.badRequest("El margen debe estar entre 0 minutos y 30 días");
        }
        // Por jornadas y superviviente se pronostica partido a partido: se cierran igual.
        if (app.porrapp.model.PoolFormat.isMatchBased(edition.getPoolFormat())) {
            setMatchdayLock(edition, mode, offset);
            return;
        }
        // Temporada completa: jornadas y eliminatorias se cierran por partes (por rondas o por partidos) y las
        // zonas al empezar la fase regular. Nunca una fecha: cerraría la liga entera.
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON) {
            if (mode != PredictionLockMode.PER_ROUND && mode != PredictionLockMode.PER_MATCH) {
                throw BusinessException.badRequest("Una temporada completa se cierra por rondas o por partidos");
            }
            edition.setLockMode(mode);
            edition.setLockOffsetMinutes(offset);
            edition.setLockDate(null);
            return;
        }
        if (mode == PredictionLockMode.PER_DAY) {
            throw BusinessException.badRequest("El cierre por días es solo para ligas por jornadas");
        }
        if (DrawnKnockout.applies(edition) && !mode.progressive()) {
            // Las rondas siguientes aún no tienen cruces: no puede cerrarse todo a la vez.
            throw BusinessException.badRequest("Los cruces se sortean ronda a ronda: se cierra por rondas o por eliminatorias");
        }
        if (mode.progressive() && !PredictableBracket.applies(edition)) {
            throw BusinessException.badRequest("Esta competición solo admite cerrar en una fecha o en el primer partido");
        }
        Instant now = Instant.now();
        edition.setLockMode(mode);
        if (mode == PredictionLockMode.FIXED_DATE) {
            if (lockDate == null) {
                throw BusinessException.badRequest("Con el cierre en una fecha fija hace falta la fecha de cierre (lockDate)");
            }
            if (!lockDate.isAfter(now)) {
                throw BusinessException.badRequest("La fecha de cierre debe ser futura");
            }
            // Con el cierre después del primer cruce se rellenaría el cuadro sabiendo ya resultados.
            Instant firstMatch = lockService.bracketClosesAt(edition);
            if (firstMatch != null && lockDate.isAfter(firstMatch)) {
                throw BusinessException.badRequest("La fecha de cierre debe ser anterior al primer cruce ("
                        + FIRST_MATCH_FORMAT.format(firstMatch) + "): después ya se sabrían resultados");
            }
            edition.setLockOffsetMinutes(0);
            edition.setLockDate(lockDate);
        } else {
            edition.setLockOffsetMinutes(offset);
            edition.setLockDate(mode == PredictionLockMode.FIRST_MATCH ? lockService.firstMatchLock(edition) : null);
            if (mode == PredictionLockMode.FIRST_MATCH && edition.getLockDate() != null
                    && !edition.getLockDate().isAfter(now)) {
                throw BusinessException.badRequest("Con ese margen el cierre ya habría pasado");
            }
        }
    }

    /** Liga por jornadas: cada partido, cada día o cada jornada al empezar su primer partido, menos el margen. */
    private static void setMatchdayLock(Edition edition, PredictionLockMode mode, int offset) {
        if (mode != PredictionLockMode.PER_MATCH && mode != PredictionLockMode.PER_DAY
                && mode != PredictionLockMode.PER_ROUND) {
            throw BusinessException.badRequest("Una liga por jornadas se cierra por partidos, por días o por jornadas");
        }
        edition.setLockMode(mode);
        edition.setLockOffsetMinutes(offset);
        // Cada partido se cierra por su cuenta: una fecha de cierre de antes cerraría toda la liga.
        edition.setLockDate(null);
    }

    /** Estado del cierre para los miembros: qué grupos y ganadores siguen abiertos. */
    @Transactional(readOnly = true)
    public CustomLockService.LockState lockState(Long leagueId, String email) {
        Edition edition = memberEdition(leagueId, email);
        Long userId = userAccountRepository.findByGoogleEmail(email).map(UserAccount::getId).orElse(null);
        java.util.Set<Long> frozen = reopeningGuard.frozenFor(userId, edition);
        CustomLockService.LockState state = lockService.state(edition, frozen);
        return !frozen.isEmpty() && ReopeningGuard.reopened(state, lockService.state(edition)) ? state.withOwnMove() : state;
    }

    /** El cierre de la liga, sin lo que esté cerrado solo para quien pregunta. */
    @Transactional(readOnly = true)
    public CustomLockService.LockState sharedLockState(Long leagueId, String email) {
        return lockService.state(memberEdition(leagueId, email));
    }

    /** Predicción de zonas de una liga de temporada completa: tablas, zonas con sus plazas y cierre. */
    @Transactional(readOnly = true)
    public app.porrapp.dto.SeasonStandingsPickerDTO seasonStandings(Long leagueId, String email) {
        return seasonStandingsService.picker(memberEdition(leagueId, email), Instant.now());
    }

    /** La liga pronostica los playoffs de la NBA, serie a serie. */
    @Transactional(readOnly = true)
    public boolean playsSeries(Long leagueId, String email) {
        return DrawnKnockout.playsSeries(memberEdition(leagueId, email));
    }

    /**
     * Cierre de un cuadro recién creado sin elegirlo: el de su primer partido con fecha. Si la competición ya
     * ha empezado, ese cierre habría pasado y hay que elegir otro; sin partidos aún, lo fija la sincronización.
     */
    @Transactional
    public void applyDefaultLock(Long leagueId) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE").orElse(null);
        if (edition == null || edition.getLockMode() != PredictionLockMode.FIRST_MATCH) return;
        Instant lock = lockService.firstMatchLock(edition);
        if (lock != null && !lock.isAfter(Instant.now())) {
            throw BusinessException.badRequest("La competición ya ha empezado: elige cómo se cierran las predicciones "
                    + "(lockMode) o una fecha de cierre futura (lockDate)");
        }
        edition.setLockDate(lock);
    }

    /** En el modo «primer partido» el cierre sigue al primer partido aunque cambie el calendario. */
    private void refreshFirstMatchLock(Long leagueId) {
        editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .filter(edition -> edition.getLockMode() == PredictionLockMode.FIRST_MATCH)
                .ifPresent(edition -> edition.setLockDate(lockService.firstMatchLock(edition)));
    }

    /** Equipo de una competición propia con el grupo de su participación, si juega fase de grupos. */
    public record GroupedTeam(Team team, String groupName) {
    }

    @Transactional(readOnly = true)
    public List<GroupedTeam> teams(Long leagueId, String email) {
        Competition competition = memberCompetition(leagueId, email);
        Map<Long, String> groups = competitionTeamRepository.groupByTeamId(competition.getId());
        return teamRepository.findByCompetitionIdOrderByNameAsc(competition.getId()).stream()
                .map(team -> new GroupedTeam(team, groups.get(team.getId()))).toList();
    }

    @Transactional(readOnly = true)
    public List<MatchResponseDTO> matches(Long leagueId, String email) {
        Competition competition = memberCompetition(leagueId, email);
        return matchRepository.findByCompetitionIdOrderByMatchDateAsc(competition.getId()).stream()
                .map(MatchResponseDTO::fromEntity).toList();
    }

    @Transactional(readOnly = true)
    public List<LeagueStandingDTO> standings(Long leagueId, String email) {
        Competition competition = memberCompetition(leagueId, email);
        return competitionService.getCustomStandings(competition.getId());
    }

    private Competition memberCompetition(Long leagueId, String email) {
        Edition edition = memberEdition(leagueId, email);
        Competition competition = edition.getCompetition();
        if (competition == null || competition.getOwnerLeague() == null
                || !leagueId.equals(competition.getOwnerLeague().getId())) {
            throw BusinessException.notFound("Competición personalizada no encontrada");
        }
        return competition;
    }

    /** Edición activa de una liga a la que pertenece el usuario (o que administra). */
    private Edition memberEdition(Long leagueId, String email) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        boolean admin = edition.getLeague().isAdmin(email);
        boolean member = userAccountRepository.findByGoogleEmail(email)
                .map(user -> membershipRepository.existsById(new Membership.MembershipId(user.getId(), leagueId)))
                .orElse(false);
        if (!admin && !member) throw BusinessException.forbidden("No perteneces a esta liga");
        return edition;
    }

    @Transactional
    public Team addTeam(Long leagueId, String email, String rawName) {
        return addTeam(leagueId, email, rawName, null);
    }

    @Transactional
    public Team addTeam(Long leagueId, String email, String rawName, String rawGroupName) {
        return addTeam(leagueId, email, rawName, rawGroupName, null).team();
    }

    /** El grupo se guarda en la participación del equipo en la competición, no en el equipo. */
    @Transactional
    public GroupedTeam addTeam(Long leagueId, String email, String rawName, String rawGroupName, String rawLogoUrl) {
        Competition competition = ownedCompetition(leagueId, email);
        String logoUrl = logoUrl(rawLogoUrl);
        String name = rawName.trim();
        String groupName = rawGroupName == null ? null : rawGroupName.trim();
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        if (edition.getPoolFormat() != app.porrapp.model.PoolFormat.MATCH_DAY
                && predictionRepository.existsByEditionLeagueId(leagueId)) {
            throw BusinessException.conflict("No se pueden cambiar los equipos después de la primera predicción");
        }
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.FULL_BRACKET) {
            if (groupName == null || groupName.isBlank() || groupName.length() > 50) {
                throw BusinessException.badRequest("Indica un grupo de hasta 50 caracteres");
            }
        } else if (groupName != null && !groupName.isBlank()) {
            throw BusinessException.badRequest("Este formato no tiene fase de grupos");
        }
        if (teamRepository.existsByCompetitionIdAndNameIgnoreCase(competition.getId(), name)) {
            throw BusinessException.conflict("Ya existe un equipo con ese nombre");
        }
        Team team = teamRepository.save(Team.builder().name(name).competition(competition).logoUrl(logoUrl).build());
        // «a» es el grupo «A» que ya existe, no otro distinto.
        String group = groupName == null || groupName.isBlank() ? null
                : competitionTeamRepository.groupByTeamId(competition.getId()).values().stream()
                        .filter(groupName::equalsIgnoreCase).findFirst().orElse(groupName);
        competitionTeamRepository.save(CompetitionTeam.builder().competition(competition).team(team)
                .groupName(group).build());
        return new GroupedTeam(team, group);
    }

    /** El escudo es solo estético: se puede cambiar aunque ya haya pronósticos. */
    @Transactional
    @CacheEvict(value = {"matches", "matchRadar"}, allEntries = true)
    public GroupedTeam setTeamLogo(Long leagueId, Long teamId, String email, String rawLogoUrl) {
        Competition competition = ownedCompetition(leagueId, email);
        Team selected = team(competition, teamId);
        selected.setLogoUrl(logoUrl(rawLogoUrl));
        return new GroupedTeam(selected, competitionTeamRepository.groupByTeamId(competition.getId()).get(teamId));
    }

    /** Solo direcciones https absolutas; vacío quita el escudo. */
    private static String logoUrl(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String value = raw.trim();
        try {
            java.net.URI uri = new java.net.URI(value);
            if (uri.getHost() == null && uri.getRawAuthority() != null) {
                // Un dominio con ñ o tildes se guarda en su forma ASCII (punycode).
                var authority = java.util.regex.Pattern.compile("([^:@]+)(:\\d+)?").matcher(uri.getRawAuthority());
                if (authority.matches()) {
                    String port = authority.group(2) == null ? "" : authority.group(2);
                    value = value.replaceFirst(java.util.regex.Pattern.quote(uri.getRawAuthority()),
                            java.net.IDN.toASCII(authority.group(1), java.net.IDN.USE_STD3_ASCII_RULES) + port);
                    uri = new java.net.URI(value);
                }
            }
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && value.length() <= 500) {
                return value;
            }
        } catch (java.net.URISyntaxException | IllegalArgumentException ignored) {
            // Se rechaza abajo con el mismo mensaje.
        }
        throw BusinessException.badRequest("El escudo debe ser una dirección https de hasta 500 caracteres");
    }

    @Transactional
    public void deleteTeam(Long leagueId, Long teamId, String email) {
        Competition competition = ownedCompetition(leagueId, email);
        Team selected = team(competition, teamId);
        // Por jornadas se predice partido a partido: un equipo sin partidos no está en ninguna predicción.
        boolean matchDay = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .map(Edition::getPoolFormat).filter(app.porrapp.model.PoolFormat.MATCH_DAY::equals).isPresent();
        if (!matchDay && predictionRepository.existsByEditionLeagueId(leagueId)) {
            throw BusinessException.conflict("No se pueden cambiar los equipos después de la primera predicción");
        }
        boolean inUse = matchRepository.findByCompetitionId(competition.getId()).stream()
                .anyMatch(match -> match.getHomeTeam() != null && teamId.equals(match.getHomeTeam().getId())
                        || match.getAwayTeam() != null && teamId.equals(match.getAwayTeam().getId()));
        if (inUse) throw BusinessException.conflict("Elimina antes los partidos de este equipo");
        teamRepository.delete(selected);
    }

    @Transactional
    @CacheEvict(value = {"matches", "matchRadar", "competitionStandings", "userGroups", "groupById", "groupByCode"}, allEntries = true)
    public MatchResponseDTO addMatch(Long leagueId, String email, CustomMatchRequest request) {
        Competition competition = ownedCompetition(leagueId, email);
        if (request.homeTeamId().equals(request.awayTeamId())) {
            throw BusinessException.badRequest("Selecciona dos equipos distintos");
        }
        Team home = team(competition, request.homeTeamId());
        Team away = request.awayTeamId() == null ? null : team(competition, request.awayTeamId());
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        String round = request.round() == null ? "group" : request.round().trim();
        boolean bracket = round.matches("bracket-(?:[1-9]|[12][0-9]|3[01])");
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.MATCH_DAY) {
            if (bracket || away == null) throw BusinessException.badRequest("Esta liga se juega por jornadas");
        } else if (!bracket && !"group".equals(round)) {
            throw BusinessException.badRequest("Ronda no válida");
        }
        String homeGroup = null;
        if (!bracket && edition.getPoolFormat() != app.porrapp.model.PoolFormat.MATCH_DAY) {
            Map<Long, String> groups = competitionTeamRepository.groupByTeamId(competition.getId());
            homeGroup = groups.get(home.getId());
            if (edition.getPoolFormat() != app.porrapp.model.PoolFormat.FULL_BRACKET || away == null
                    || homeGroup == null || !homeGroup.equals(groups.get(away.getId()))) {
                throw BusinessException.badRequest("El partido de grupos requiere dos equipos del mismo grupo");
            }
        }
        List<Match> configuredMatches = bracket ? matchRepository.findByCompetitionId(competition.getId()) : List.of();
        boolean repeated = configuredMatches.stream()
                .filter(existing -> round.equals(existing.getRound()))
                .anyMatch(existing -> existing.getHomeTeam() != null
                        && (existing.getHomeTeam().getId().equals(home.getId())
                            || away != null && existing.getHomeTeam().getId().equals(away.getId()))
                        || existing.getAwayTeam() != null
                        && (existing.getAwayTeam().getId().equals(home.getId())
                            || away != null && existing.getAwayTeam().getId().equals(away.getId())));
        if (repeated) throw BusinessException.conflict("Un equipo ya está en otro cruce de esta ronda");
        if (bracket) {
            for (Team team : away == null ? List.of(home) : List.of(home, away)) {
                boolean out = configuredMatches.stream().anyMatch(played -> played.getRound() != null
                        && played.getRound().startsWith("bracket-") && roundNumber(played.getRound()) < roundNumber(round)
                        && Boolean.TRUE.equals(played.getFinished())
                        && played.getWinnerTeam() != null && !played.getWinnerTeam().getId().equals(team.getId())
                        && (played.getHomeTeam() != null && played.getHomeTeam().getId().equals(team.getId())
                            || played.getAwayTeam() != null && played.getAwayTeam().getId().equals(team.getId())));
                if (out) throw BusinessException.conflict(team.getName() + " ya está eliminado");
            }
        }
        boolean toComplete = "bracket-1".equals(round) && bracketPredicted(edition, leagueId);
        if ("bracket-1".equals(round)) {
            if (toComplete) requireBracketOpen(edition, AppTime.fromLocal(request.matchDate()));
        } else if (bracket) {
            int remaining = (int) configuredMatches.stream()
                    .filter(existing -> "bracket-1".equals(existing.getRound())).count();
            int roundNumber = Integer.parseInt(round.substring("bracket-".length()));
            for (int number = 2; number <= roundNumber; number++) {
                if (remaining <= 1) {
                    throw BusinessException.badRequest("Esa ronda no cabe en el cuadro configurado");
                }
                remaining = (remaining + 1) / 2;
            }
            long created = configuredMatches.stream().filter(existing -> round.equals(existing.getRound())).count();
            if (created >= remaining) {
                throw BusinessException.conflict("La ronda ya tiene todos sus cruces");
            }
            if (away == null) requireRest(configuredMatches, home, roundNumber);
            if (away != null && sameTie(configuredMatches, home, away, roundNumber)) {
                throw BusinessException.conflict(home.getName() + " y " + away.getName()
                        + " salen del mismo cruce: solo pasa uno");
            }
        }
        if (request.matchDate() == null && !bracket) {
            throw BusinessException.badRequest("Indica la fecha del partido");
        }
        if (request.matchDate() != null && AppTime.fromLocal(request.matchDate()).isBefore(Instant.now().minus(365, ChronoUnit.DAYS))) {
            throw BusinessException.badRequest("La fecha del partido no es válida");
        }
        // Dos administradores a la vez: ida y vuelta sí, el mismo partido dos veces no.
        Instant date = AppTime.fromLocal(request.matchDate());
        if (!bracket && matchRepository.findByCompetitionId(competition.getId()).stream()
                .anyMatch(existing -> date.equals(existing.getMatchDate()) && plays(existing, home) && plays(existing, away))) {
            throw BusinessException.conflict("Ese partido ya está creado");
        }
        Match match = matchRepository.save(Match.builder()
                .competition(competition).homeTeam(home).awayTeam(away)
                .matchDate(AppTime.fromLocal(request.matchDate())).round(round)
                .groupName(homeGroup).build());
        if (toComplete) {
            List<Match> first = firstRound(configuredMatches);
            List<Match> now = new java.util.ArrayList<>(first);
            now.add(match);
            reshapeBrackets(leagueId, first, now);
        }
        refreshFirstMatchLock(leagueId);
        scoreInvalidationService.invalidateCompetition(competition.getId());
        return MatchResponseDTO.fromEntity(match);
    }

    /**
     * De esos dos equipos solo uno puede llegar a la ronda: ya se cruzan antes o, sin crear aún la ronda anterior, sus
     * cruces de la primera llevan al mismo hueco.
     */
    private static boolean sameTie(List<Match> all, Team home, Team away, int round) {
        List<Match> earlier = all.stream().filter(tie -> isBracket(tie) && roundNumber(tie.getRound()) < round).toList();
        if (earlier.stream().anyMatch(tie -> plays(tie, home) && plays(tie, away))) return true;
        if (earlier.stream().anyMatch(tie -> roundNumber(tie.getRound()) > 1 && (plays(tie, home) || plays(tie, away)))) {
            return false;
        }
        List<Match> first = firstRound(earlier);
        int one = slot(first, home);
        int other = slot(first, away);
        return one >= 0 && other >= 0 && one >> (round - 2) == other >> (round - 2);
    }

    /**
     * Desde la segunda ronda solo descansa uno, y solo si llegan impares: el que sale del último cruce. Si ese ya
     * juega la ronda, o las anteriores no siguen el cuadro, vale el que quede. No se elige a cualquiera: un descanso no
     * puntúa, y quien hubiera predicho que ese equipo ganaba su cruce se quedaría sin sus puntos.
     */
    private static void requireRest(List<Match> all, Team team, int round) {
        List<Match> first = firstRound(all);
        int arriving = first.size();
        for (int number = 2; number < round; number++) arriving = (arriving + 1) / 2;
        List<Match> created = all.stream().filter(tie -> isBracket(tie) && roundNumber(tie.getRound()) == round).toList();
        if (arriving % 2 == 0) {
            throw BusinessException.badRequest(team.getName() + " no puede descansar: en esa ronda todos tienen rival");
        }
        created.stream().filter(tie -> tie.getAwayTeam() == null).findFirst().ifPresent(tie -> {
            throw BusinessException.conflict("En esa ronda ya descansa " + tie.getHomeTeam().getName());
        });
        int last = arriving - 1;
        java.util.function.Predicate<Team> fromLast = one -> slot(first, one) >> (round - 2) == last;
        if (fromLast.test(team) || created.stream().anyMatch(tie -> fromLast.test(tie.getHomeTeam())
                || fromLast.test(tie.getAwayTeam()))) return;
        boolean offBracket = all.stream().filter(tie -> isBracket(tie) && tie.getAwayTeam() != null)
                .filter(tie -> roundNumber(tie.getRound()) > 1 && roundNumber(tie.getRound()) < round)
                .anyMatch(tie -> slot(first, tie.getHomeTeam()) >> (roundNumber(tie.getRound()) - 1)
                        != slot(first, tie.getAwayTeam()) >> (roundNumber(tie.getRound()) - 1));
        if (!offBracket) {
            throw BusinessException.badRequest(team.getName()
                    + " no puede descansar: descansa quien sale del último cruce del cuadro");
        }
    }

    private static int slot(List<Match> firstRound, Team team) {
        return java.util.stream.IntStream.range(0, firstRound.size())
                .filter(index -> plays(firstRound.get(index), team)).findFirst().orElse(-1);
    }

    @Transactional
    @CacheEvict(value = {"matches", "matchRadar", "competitionStandings", "matchdayStats"}, allEntries = true)
    public MatchResponseDTO setResult(Long leagueId, Long matchId, String email, CustomResultRequest request) {
        Competition competition = ownedCompetition(leagueId, email);
        Match match = matchRepository.findById(matchId)
                .filter(m -> m.getCompetition() != null && competition.getId().equals(m.getCompetition().getId()))
                .orElseThrow(() -> BusinessException.notFound("Partido no encontrado"));
        if (match.getAwayTeam() == null) {
            throw BusinessException.badRequest("Un descanso no tiene resultado");
        }
        Team winner = request.homeScore() > request.awayScore() ? match.getHomeTeam()
                : request.awayScore() > request.homeScore() ? match.getAwayTeam() : null;
        if (request.winnerTeamId() != null) {
            if (match.getRound() == null || !match.getRound().startsWith("bracket-")) {
                throw BusinessException.badRequest("Solo las eliminatorias admiten ganador de desempate");
            }
            if (!request.winnerTeamId().equals(match.getHomeTeam().getId())
                    && !request.winnerTeamId().equals(match.getAwayTeam().getId())) {
                throw BusinessException.badRequest("El ganador no pertenece al partido");
            }
            if (winner != null && !request.winnerTeamId().equals(winner.getId())) {
                throw BusinessException.badRequest("El ganador contradice el marcador");
            }
            winner = request.winnerTeamId().equals(match.getHomeTeam().getId())
                    ? match.getHomeTeam() : match.getAwayTeam();
        }
        if (match.getRound() != null && match.getRound().startsWith("bracket-") && winner == null) {
            throw BusinessException.badRequest("Indica el ganador del empate");
        }
        if (winner != null && isBracket(match)) replaceEliminated(match, winner);
        match.setHomeScore(request.homeScore());
        match.setAwayScore(request.awayScore());
        match.setFinished(true);
        match.setStatus(MatchStatusNormalized.FINISHED);
        match.setWinnerTeam(winner);
        // Sin sincronización que los puntúe: las predicciones del partido se puntúan al poner el resultado.
        matchPointsService.evaluatePredictionsForMatch(match);
        scoreInvalidationService.invalidateCompetition(competition.getId());
        return MatchResponseDTO.fromEntity(match);
    }

    /**
     * Las rondas siguientes ya creadas donde estaba el que ahora cae pasan a tener al ganador. Con alguna ya
     * jugada no se puede: antes hay que quitar su resultado.
     */
    private void replaceEliminated(Match match, Team winner) {
        Team out = winner == match.getHomeTeam() ? match.getAwayTeam() : match.getHomeTeam();
        List<Match> later = laterMatches(match, out);
        requireUnplayed(later);
        for (Match next : later) {
            if (plays(next, winner)) {
                throw BusinessException.conflict("Elimina antes el cruce " + fixture(next));
            }
            if (out.getId().equals(next.getHomeTeam().getId())) next.setHomeTeam(winner);
            else next.setAwayTeam(winner);
        }
    }

    /** Vuelve a dejar un partido sin resultado, con sus puntos recalculados. */
    @Transactional
    @CacheEvict(value = {"matches", "matchRadar", "competitionStandings", "matchdayStats"}, allEntries = true)
    public MatchResponseDTO clearResult(Long leagueId, Long matchId, String email) {
        Competition competition = ownedCompetition(leagueId, email);
        Match match = matchOf(competition, matchId);
        if (!Boolean.TRUE.equals(match.getFinished())) return MatchResponseDTO.fromEntity(match);
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        ReopeningGuard.Snapshot before = takeResultOff(edition, match);
        reopeningGuard.dateMoved(before, edition, match, userAccountRepository.findByGoogleEmail(email)
                .map(UserAccount::getId).orElse(null), bracketPredicted(edition, leagueId));
        matchPointsService.clearMatchPoints(match);
        scoreInvalidationService.invalidateCompetition(competition.getId());
        return MatchResponseDTO.fromEntity(match);
    }

    /** Quita el resultado del partido y devuelve lo que había cerrado antes, si el resultado era lo que cerraba. */
    private ReopeningGuard.Snapshot takeResultOff(Edition edition, Match match) {
        if (isBracket(match) && match.getWinnerTeam() != null) {
            requireUnplayed(laterMatches(match, match.getWinnerTeam()));
        }
        // Donde el resultado cierra las predicciones, quien lo quita se queda con la suya, como al mover una fecha.
        boolean revealed = app.porrapp.model.PoolFormat.isMatchBased(edition.getPoolFormat())
                || edition.getLockMode() != null && edition.getLockMode().progressive() || CustomLockService.groupsFirst(edition);
        ReopeningGuard.Snapshot before = revealed ? reopeningGuard.snapshot(edition) : ReopeningGuard.Snapshot.NOTHING;
        match.setHomeScore(null);
        match.setAwayScore(null);
        match.setFinished(false);
        match.setStatus(MatchStatusNormalized.SCHEDULED);
        match.setWinnerTeam(null);
        return before;
    }

    /**
     * Lo que mover la fecha de un partido o quitar su resultado haría con las predicciones, sin guardar nada: la
     * transacción es de solo lectura, como en {@link #lockClosing}. Falla igual que al guardarlo.
     */
    @Transactional(readOnly = true)
    public MatchChangeEffect matchChangeEffect(Long leagueId, Long matchId, String email, boolean clearResult, Instant date) {
        return effect(leagueId, matchId, email, (edition, match) -> {
            if (!clearResult) return moveDate(edition, match, date);
            return Boolean.TRUE.equals(match.getFinished()) ? takeResultOff(edition, match) : ReopeningGuard.Snapshot.NOTHING;
        });
    }

    /** Lo mismo, al poner un resultado: donde cierra las predicciones, también lo hace antes de su hora. */
    @Transactional(readOnly = true)
    public MatchChangeEffect resultEffect(Long leagueId, Long matchId, String email) {
        return effect(leagueId, matchId, email, (edition, match) -> {
            ReopeningGuard.Snapshot before = reopeningGuard.snapshot(edition);
            match.setFinished(true);
            match.setStatus(MatchStatusNormalized.FINISHED);
            return before;
        });
    }

    private MatchChangeEffect effect(Long leagueId, Long matchId, String email,
                                     java.util.function.BiFunction<Edition, Match, ReopeningGuard.Snapshot> change) {
        Match match = matchOf(administeredCompetition(leagueId, email), matchId);
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        boolean tiesFilled = bracketPredicted(edition, leagueId);
        return reopeningGuard.moved(change.apply(edition, match), edition, match, tiesFilled).effect();
    }

    /**
     * Lo que añadir ese partido haría con las predicciones. Se añade de verdad, con todas sus comprobaciones, y la
     * transacción se deshace: no queda nada guardado. Falla igual que al añadirlo.
     */
    @Transactional
    public MatchChangeEffect newMatchEffect(Long leagueId, String email, CustomMatchRequest request) {
        Competition competition = ownedCompetition(leagueId, email);
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        ReopeningGuard.Snapshot before = reopeningGuard.snapshot(edition);
        Match match = matchOf(competition, addMatch(leagueId, email, request).id());
        Edition after = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE").orElseThrow();
        MatchChangeEffect effect = reopeningGuard.moved(before, after, match, bracketPredicted(after, leagueId)).effect();
        org.springframework.transaction.interceptor.TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        return effect;
    }

    private Match matchOf(Competition competition, Long matchId) {
        return matchRepository.findById(matchId)
                .filter(match -> match.getCompetition() != null && competition.getId().equals(match.getCompetition().getId()))
                .orElseThrow(() -> BusinessException.notFound("Partido no encontrado"));
    }

    private static boolean isBracket(Match match) {
        return match.getRound() != null && match.getRound().startsWith("bracket-");
    }

    private static boolean plays(Match match, Team team) {
        return match.getHomeTeam() != null && team.getId().equals(match.getHomeTeam().getId())
                || match.getAwayTeam() != null && team.getId().equals(match.getAwayTeam().getId());
    }

    /** Cruces de rondas posteriores en los que está ese equipo; con descansos por medio puede haber varios. */
    private List<Match> laterMatches(Match match, Team team) {
        return matchRepository.findByCompetitionId(match.getCompetition().getId()).stream()
                .filter(other -> isBracket(other) && roundNumber(other.getRound()) > roundNumber(match.getRound())
                        && plays(other, team))
                .toList();
    }

    private static void requireUnplayed(List<Match> later) {
        later.stream().filter(next -> Boolean.TRUE.equals(next.getFinished())).findFirst().ifPresent(next -> {
            throw BusinessException.conflict("Quita antes el resultado de " + fixture(next));
        });
    }

    private static String fixture(Match match) {
        return match.getHomeTeam().getName() + " – "
                + (match.getAwayTeam() == null ? "Descanso" : match.getAwayTeam().getName());
    }

    @Transactional
    @CacheEvict(value = {"matches", "matchRadar", "matchdayStats", "userGroups", "groupById", "groupByCode"}, allEntries = true)
    public MatchResponseDTO setMatchDate(Long leagueId, Long matchId, String email, Instant date) {
        Competition competition = ownedCompetition(leagueId, email);
        Match match = matchOf(competition, matchId);
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        ReopeningGuard.Snapshot before = moveDate(edition, match, date);
        reopeningGuard.dateMoved(before, edition, match, userAccountRepository.findByGoogleEmail(email)
                .map(UserAccount::getId).orElse(null), bracketPredicted(edition, leagueId));
        scoreInvalidationService.invalidateCompetition(competition.getId());
        return MatchResponseDTO.fromEntity(match);
    }

    /** Cambia la fecha del partido y devuelve lo que había cerrado antes. */
    private ReopeningGuard.Snapshot moveDate(Edition edition, Match match, Instant date) {
        if (Boolean.TRUE.equals(match.getFinished())) {
            throw BusinessException.conflict("No se puede cambiar la fecha de un partido finalizado");
        }
        if (match.getAwayTeam() == null) {
            throw BusinessException.badRequest("Un descanso no necesita fecha");
        }
        if (date == null && (match.getRound() == null || !match.getRound().startsWith("bracket-"))) {
            throw BusinessException.badRequest("Indica la fecha del partido");
        }
        if (date != null && date.isBefore(Instant.now().minus(365, ChronoUnit.DAYS))) {
            throw BusinessException.badRequest("La fecha del partido no es válida");
        }
        ReopeningGuard.Snapshot before = reopeningGuard.snapshot(edition);
        match.setMatchDate(date);
        if (edition.getLockMode() == PredictionLockMode.FIRST_MATCH) edition.setLockDate(lockService.firstMatchLock(edition));
        return before;
    }

    @Transactional
    @CacheEvict(value = {"matches", "matchRadar", "competitionStandings", "matchdayStats", "userGroups", "groupById", "groupByCode"}, allEntries = true)
    public void deleteMatch(Long leagueId, Long matchId, String email) {
        Competition competition = ownedCompetition(leagueId, email);
        Match match = matchRepository.findById(matchId)
                .filter(candidate -> candidate.getCompetition() != null
                        && competition.getId().equals(candidate.getCompetition().getId()))
                .orElseThrow(() -> BusinessException.notFound("Partido no encontrado"));
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        boolean tiesFilled = bracketPredicted(edition, leagueId);
        boolean toComplete = "bracket-1".equals(match.getRound()) && tiesFilled;
        if (toComplete) requireBracketOpen(edition, null);
        if (predictionRepository.existsByEditionLeagueId(leagueId)) {
            PredictionLockMode mode = edition.getLockMode();
            if (mode != null && mode.progressive() || CustomLockService.groupsFirst(edition)) {
                CustomLockService.LockState before = lockService.state(edition);
                CustomLockService.LockState after = lockService.stateWithoutMatch(edition, matchId);
                // Sin cuadros rellenos no se ha visto ninguna elección de cruces: solo cuentan los grupos.
                if (tiesFilled ? ReopeningGuard.reopened(before, after)
                        : ReopeningGuard.reopened(ReopeningGuard.onlyGroups(before), ReopeningGuard.onlyGroups(after))) {
                    throw BusinessException.conflict("Ese partido mantiene cerradas predicciones que ya no se pueden reabrir");
                }
            } else if (mode == PredictionLockMode.FIRST_MATCH && edition.isLocked()) {
                Instant nextLock = lockService.firstMatchLockWithoutMatch(edition, matchId);
                if (nextLock == null || nextLock.isAfter(Instant.now())) {
                    throw BusinessException.conflict("Ese partido mantiene cerrado el plazo de predicciones");
                }
            }
            if (!app.porrapp.model.PoolFormat.isMatchBased(edition.getPoolFormat())
                    && reopeningGuard.seenWhileOpen(match, lockService.state(edition))) {
                throw BusinessException.conflict("Ese partido ya enseñó las predicciones de todos: no se puede borrar");
            }
        }
        if (isBracket(match)) {
            java.util.stream.Stream.of(match.getHomeTeam(), match.getAwayTeam()).filter(java.util.Objects::nonNull)
                    .flatMap(team -> laterMatches(match, team).stream()).findFirst().ifPresent(next -> {
                        throw BusinessException.conflict("Elimina antes el cruce " + fixture(next));
                    });
        }
        // Por jornadas o por días, el partido quitado puede ser el que mantiene cerrados a los demás.
        boolean byMatches = app.porrapp.model.PoolFormat.isMatchBased(edition.getPoolFormat());
        ReopeningGuard.Snapshot before = byMatches ? reopeningGuard.snapshot(edition) : null;
        if (toComplete) {
            List<Match> first = firstRound(matchRepository.findByCompetitionId(competition.getId()));
            reshapeBrackets(leagueId, first, first.stream().filter(tie -> !matchId.equals(tie.getId())).toList());
        }
        matchRepository.delete(match);
        if (byMatches) {
            matchRepository.flush();
            reopeningGuard.requireNothingReopened(before, edition);
        }
        refreshFirstMatchLock(leagueId);
        scoreInvalidationService.invalidateCompetition(competition.getId());
    }

    /** Alguien ha rellenado ya el cuadro. En el cuadro completo, quien solo ha predicho los grupos no cuenta. */
    private boolean bracketPredicted(Edition edition, Long leagueId) {
        if (edition.getPoolFormat() != app.porrapp.model.PoolFormat.FULL_BRACKET) {
            return predictionRepository.existsByEditionLeagueId(leagueId);
        }
        return predictionRepository.findByEditionLeagueId(leagueId).stream()
                .map(app.porrapp.model.Prediction::getBracketData)
                .anyMatch(data -> data != null && data.getCustomRounds() != null && !data.getCustomRounds().isEmpty());
    }

    /**
     * Con cuadros ya rellenos, los cruces de la primera ronda solo cambian mientras todos puedan completar el suyo:
     * nada cerrado y ningún cruce empezado ni jugado, aunque la fecha fija de cierre sea posterior.
     */
    private void requireBracketOpen(Edition edition, Instant newTie) {
        CustomLockService.LockState state = lockService.state(edition);
        Instant now = Instant.now();
        boolean started = matchRepository.findByCompetitionId(edition.getCompetition().getId()).stream()
                .filter(tie -> isBracket(tie) && tie.getAwayTeam() != null)
                .anyMatch(tie -> Boolean.TRUE.equals(tie.getFinished())
                        || tie.getMatchDate() != null && !tie.getMatchDate().isAfter(now));
        if (started || state.fullyLocked() || state.picks().stream().flatMap(List::stream).anyMatch(Boolean::booleanValue)
                || newTie != null && !newTie.minus(state.offsetMinutes(), ChronoUnit.MINUTES).isAfter(now)) {
            throw BusinessException.conflict("No se pueden cambiar los cruces con el cuadro ya empezado");
        }
    }

    private static List<Match> firstRound(List<Match> all) {
        return all.stream().filter(match -> "bracket-1".equals(match.getRound()))
                .sorted(java.util.Comparator.comparing(Match::getId)).toList();
    }

    /** Pasa los cuadros ya rellenos a la nueva primera ronda: lo que sigue valiendo se queda y el resto, sin elegir. */
    private void reshapeBrackets(Long leagueId, List<Match> before, List<Match> after) {
        var json = new app.porrapp.model.PredictionDataConverter();
        for (var prediction : predictionRepository.findByEditionLeagueId(leagueId)) {
            var data = prediction.getBracketData();
            if (data == null || data.getCustomRounds() == null || data.getCustomRounds().isEmpty()) continue;
            var copy = json.convertToEntityAttribute(json.convertToDatabaseColumn(data));
            List<List<String>> rounds = reshape(data.getCustomRounds(), before, after);
            copy.setCustomRounds(rounds);
            copy.setChampion(rounds.isEmpty() ? null : rounds.get(rounds.size() - 1).get(0));
            prediction.setBracketData(copy);
        }
    }

    private static List<List<String>> reshape(List<List<String>> old, List<Match> before, List<Match> after) {
        List<List<String>> rounds = new java.util.ArrayList<>();
        List<String> current = new java.util.ArrayList<>();
        for (Match tie : after) {
            int index = before.indexOf(tie);
            current.add(tie.getAwayTeam() == null ? tie.getHomeTeam().getName() : index < 0 ? null : pick(old, 0, index));
        }
        while (!current.isEmpty()) {
            rounds.add(current);
            if (current.size() == 1) break;
            List<String> next = new java.util.ArrayList<>();
            for (int slot = 0; slot * 2 < current.size(); slot++) {
                String home = current.get(slot * 2);
                String away = slot * 2 + 1 < current.size() ? current.get(slot * 2 + 1) : null;
                String pick = pick(old, rounds.size(), slot);
                if (slot * 2 + 1 == current.size()) next.add(home);
                else next.add(home != null && away != null && (home.equals(pick) || away.equals(pick)) ? pick : null);
            }
            current = next;
        }
        // Un cruce que pasa a ser la final: solo vale si era su campeón.
        if (rounds.size() == 1 && old.size() > 1 && after.get(0).getAwayTeam() != null
                && !java.util.Objects.equals(current.get(0), pick(old, old.size() - 1, 0))) current.set(0, null);
        return rounds;
    }

    private static String pick(List<List<String>> rounds, int round, int index) {
        return round < rounds.size() && rounds.get(round) != null && index < rounds.get(round).size()
                ? rounds.get(round).get(index) : null;
    }

    private Team team(Competition competition, Long teamId) {
        return teamRepository.findById(teamId)
                .filter(t -> t.getCompetition() != null && competition.getId().equals(t.getCompetition().getId()))
                .orElseThrow(() -> BusinessException.badRequest("El equipo no pertenece a esta competición"));
    }

    /** Con la liga bloqueada hasta el final: dos administradores a la vez no crean lo mismo ni se pisan. */
    private Competition ownedCompetition(Long leagueId, String email) {
        leagueRepository.findWithLockById(leagueId);
        return administeredCompetition(leagueId, email);
    }

    private Competition administeredCompetition(Long leagueId, String email) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        LeagueAdmins.require(edition.getLeague(), email, "Solo el administrador puede editar esta competición");
        Competition competition = edition.getCompetition();
        if (competition.getOwnerLeague() == null || !leagueId.equals(competition.getOwnerLeague().getId())) {
            throw BusinessException.badRequest("Esta liga no tiene una competición personalizada");
        }
        return competition;
    }

    private static int roundNumber(String bracketRound) {
        return Integer.parseInt(bracketRound.substring("bracket-".length()));
    }
}
