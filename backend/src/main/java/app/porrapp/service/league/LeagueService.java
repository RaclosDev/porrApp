package app.porrapp.service.league;

import app.porrapp.service.sync.CompetitionImportRequestedEvent;
import app.porrapp.exception.BusinessException;
import java.time.Instant;
import java.util.Map;
import app.porrapp.dto.LeagueResponseDTO;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.model.League;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.model.UserAccount;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.Sport;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.util.AppTime;
import app.porrapp.util.JoinCodeGenerator;
import app.porrapp.util.TextSanitizer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Limit;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;


/** Ligas: creación, invitaciones, miembros, pagos y abandono. */
@Service
@RequiredArgsConstructor
@Slf4j
public class LeagueService {

    /** Caras que enseña una invitación, como mucho. */
    private static final int PREVIEW_FACES = 5;

    private final LeagueRepository leagueRepository;
    private final PredictionRepository predictionRepository;
    private final UserAccountRepository userAccountRepository;
    private final CompetitionRepository competitionRepository;
    private final EditionRepository editionRepository;
    private final MembershipRepository membershipRepository;
    private final MatchRepository matchRepository;
    private final TeamRepository teamRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final LeagueSeasons leagueSeasons;
    private final LeagueFactory leagueFactory;

    /**
     * Ligas de predicciones por cuenta. Muy por encima de lo que administra nadie: solo frena a quien las crea en
     * bucle. Quien ya tuviera más las conserva.
     */
    static final int MAX_POOLS_PER_OWNER = 100;

    /** Liga ya creada por este usuario con esa clave de idempotencia, si existe. */
    @Transactional(readOnly = true)
    public Optional<League> findCreatedWithKey(String email, String creationKey) {
        return userAccountRepository.findByGoogleEmail(email)
                .flatMap(user -> leagueRepository.findByAdminUserIdAndCreationKey(user.getId(), creationKey))
                .map(LeagueService::withAdminLoaded);
    }

    /** Crea una liga; quien la crea pasa a ser su administrador y su primer miembro. */
    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public League createLeague(NewLeague request) {
        NewLeagueRules.requireValid(request);
        PoolFormat poolFormat = request.poolFormat();
        Set<SeasonPhase> seasonPhases = NewLeagueRules.seasonPhases(request);
        UserAccount adminUser = userAccountRepository.findByGoogleEmail(request.adminEmail())
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));

        // Repetición de la misma creación (doble clic o reintento): se devuelve la liga ya creada.
        Optional<League> existing = leagueFactory.repeated(adminUser, request.creationKey(), request.name());
        if (existing.isPresent()) {
            log.info("Creación de liga repetida por el usuario {}: se reutiliza la liga {}", adminUser.getId(), existing.get().getId());
            return withAdminLoaded(existing.get());
        }
        if (leagueRepository.countPoolsByAdminUserId(adminUser.getId()) >= MAX_POOLS_PER_OWNER) {
            throw BusinessException.badRequest("Has llegado al máximo de ligas de predicciones");
        }

        Competition comp = null;
        if (!request.isCustom()) {
            comp = competitionRepository.findById(request.competitionId())
                    .orElseThrow(() -> BusinessException.notFound("Competición no encontrada"));
            NewLeagueRules.requirePlayable(comp, poolFormat, seasonPhases, matchRepository);
        }

        League group = leagueFactory.create(adminUser, request.name(), League.KIND_POOL, request.creationKey());

        if (request.isCustom()) {
            comp = competitionRepository.save(Competition.builder()
                    .name(request.customCompetitionName().trim())
                    .formatType(poolFormat == PoolFormat.MATCH_DAY ? "LEAGUE" : "TOURNAMENT")
                    .ownerLeague(group)
                    .sport(request.customSport())
                    .build());
        }

        Instant defaultLockDate = Edition.defaultLockDate(comp, poolFormat);
        editionRepository.save(Edition.builder()
                .league(group)
                .competition(comp)
                .poolFormat(poolFormat)
                .lockDate(defaultLockDate)
                .seasonPhases(seasonPhases)
                .timeZone(AppTime.isZone(request.timeZone()) ? request.timeZone() : null)
                .lockMode(NewLeagueRules.lockMode(comp, poolFormat, defaultLockDate))
                // Si no se dice nada, pichichi solo en el cuadro de un torneo con grupos, como siempre; pedido
                // expresamente, en cualquier competición de fútbol que lo admita.
                .pichichi(request.countsScorers() && (request.pichichi() == null
                        ? Edition.isGroupTournamentBracket(comp, poolFormat)
                        : Edition.allowsPichichi(comp, poolFormat, false)))
                .status("ACTIVE")
                .scoringRulesJson((Sport.isTennis(comp)
                        ? ScoringRuleSet.defaultTennis()
                        : ScoringRuleSet.defaults()).toJson())
                .build());

        if (comp.getExternalId() != null && !comp.getExternalId().isBlank()) {
            // Siempre la temporada entera, aunque ya haya partidos sueltos de la sincronización diaria.
            // Se importa tras confirmar la liga: si ESPN falla, la liga ya está creada.
            eventPublisher.publishEvent(new CompetitionImportRequestedEvent(comp.getId()));
        }

        return group;
    }

    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public League updateLeague(Long groupId, String newName, String newRules, Boolean entryFee, String email) {
        return updateLeague(groupId, newName, newRules, entryFee, null, email);
    }

    /** Como el anterior, y además el texto de la cuota: vacío lo borra, null lo deja como está. */
    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public League updateLeague(Long groupId, String newName, String newRules, Boolean entryFee,
            String entryFeeNote, String email) {
        League group = LeagueAdmins.require(leagueRepository, groupId, email);

        boolean changed = false;

        if (newName != null) {
            if (TextSanitizer.isInvisible(newName)) {
                throw BusinessException.badRequest("El nombre no puede estar vacío");
            }
            group.setName(newName.trim());
            changed = true;
        }

        if (newRules != null) {
            group.setRules(newRules.trim());
            changed = true;
        }

        // La cuota es de las porras: decide quién sale en su ranking. Nombre y normas son de cualquier liga.
        boolean wantsFee = Boolean.TRUE.equals(entryFee) || (entryFeeNote != null && !entryFeeNote.isBlank());
        if (wantsFee && !group.isPool()) {
            throw BusinessException.badRequest("Solo las porras tienen cuota de inscripción");
        }

        if (entryFee != null) {
            if (entryFee && group.isPublicLeague()) {
                throw BusinessException.badRequest("Una liga pública no puede tener cuota");
            }
            group.setEntryFee(entryFee);
            changed = true;
        }

        if (entryFeeNote != null) {
            String note = entryFeeNote.trim();
            group.setEntryFeeNote(note.isEmpty() ? null : note);
            changed = true;
        }

        if (!changed) {
            throw BusinessException.badRequest("No hay cambios que guardar");
        }

        return withAdminLoaded(leagueRepository.save(group));
    }

    /** Borra la liga y devuelve quiénes más estaban en ella, para avisarles cuando el borrado ya esté confirmado. */
    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public Set<Long> deleteLeague(Long groupId, String email) {
        // La liga se bloquea antes que sus predicciones y miembros, en el mismo orden que al salir o expulsar.
        League group = LeagueAdmins.requireLocked(leagueRepository, groupId, email);
        if (!group.isCreator(email)) {
            throw BusinessException.forbidden("Solo el creador puede borrar la liga.");
        }
        Set<Long> others = membershipRepository.findUserIdsByLeagueId(groupId).stream()
                .filter(userId -> !userId.equals(group.getAdminUserId())).collect(Collectors.toSet());

        predictionRepository.deleteByLeagueId(groupId);
        
        List<Edition> editions = editionRepository.findByLeagueId(groupId);
        editionRepository.deleteAll(editions);
        editionRepository.flush();

        editions.stream().map(Edition::getCompetition).filter(c -> c.getOwnerLeague() != null
                && groupId.equals(c.getOwnerLeague().getId())).forEach(c -> {
            // Una sentencia para todos los partidos y otra para los equipos, en este orden: los partidos
            // apuntan a los equipos. Lo que cuelga de cada partido cae por ON DELETE CASCADE.
            matchRepository.deleteByCompetitionId(c.getId());
            teamRepository.deleteByCompetitionId(c.getId());
            competitionRepository.delete(c);
        });

        competitionRepository.flush();
        
        membershipRepository.deleteByLeagueId(groupId);
        
        leagueRepository.deleteById(groupId);
        return others;
    }

    // Solo se cachean los aciertos: un código inexistente no debe quedarse en memoria
    // (ni hacer crecer la caché con cada intento) ni ocultar una liga creada después.
    @Transactional(readOnly = true)
    @Cacheable(value = "groupByCode", key = "#joinCode", unless = "#result == null")
    public Optional<League> getLeagueByJoinCode(String joinCode) {
        return leagueRepository.findByJoinCode(joinCode).map(LeagueService::withAdminLoaded);
    }

    /**
     * @param email Email del usuario
     * @return Las ligas donde está jugando.
     */
    @Transactional(readOnly = true)
    public List<League> getUserLeagues(String email) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user == null) return List.of();
        
        List<Membership> memberships = membershipRepository.findByUserId(user.getId());

        List<Long> groupIds = memberships.stream()
                .map(m -> m.getId().getLeagueId())
                .distinct()
                .collect(Collectors.toList());

        return leagueRepository.findAllById(groupIds);
    }

    /**
     * @return DTOs planos para pasarlos al JSON (API).
     */
    @Transactional(readOnly = true)
    @Cacheable(value = "userGroups", key = "#email")
    public List<LeagueResponseDTO> getUserLeagueDTOs(String email) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user == null) return List.of();
        Map<Long, Instant> joinedAt = new HashMap<>();
        for (Membership m : membershipRepository.findByUserId(user.getId())) {
            joinedAt.merge(m.getId().getLeagueId(), m.getJoinedAt() != null ? m.getJoinedAt() : Instant.EPOCH,
                    (a, b) -> a.isBefore(b) ? a : b);
        }
        List<League> groups = leagueRepository.findAllForUserDashboard(user.getId());
        if (groups.isEmpty()) return List.of();

        List<Long> groupIds = groups.stream().map(League::getId).collect(Collectors.toList());
        List<Edition> activeEditions = editionRepository.findByLeagueIdInAndStatus(groupIds, "ACTIVE");
        
        Map<Long, Edition> editionMap = activeEditions.stream()
                .collect(Collectors.toMap(e -> e.getLeague().getId(), e -> e, (e1, e2) -> e1));

        return groups.stream()
                .map(g -> {
                    Edition edition = editionMap.get(g.getId());
                    LeagueResponseDTO dto = withSeason(LeagueResponseDTO.of(g, edition, true), g, edition,
                            joinedAt::containsKey);
                    Instant joined = joinedAt.get(g.getId());
                    dto.setJoinedAt(Instant.EPOCH.equals(joined) ? null : joined);
                    return dto;
                })
                .collect(Collectors.toList());
    }

    /** Edición activa (la que se está jugando) de una liga. */
    @Transactional(readOnly = true)
    public Optional<Edition> findActiveEdition(Long leagueId) {
        return editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE");
    }

    /** Liga con su edición activa; el código de invitación solo se incluye si se indica. */
    @Transactional(readOnly = true)
    public LeagueResponseDTO toResponse(League league, boolean includeJoinCode) {
        return toResponse(league, includeJoinCode, null);
    }

    /**
     * Liga con su edición activa, tal como la ve {@code viewerEmail}: la liga que la repite en la temporada
     * nueva solo se le nombra si también es miembro de ella.
     */
    @Transactional(readOnly = true)
    public LeagueResponseDTO toResponse(League league, boolean includeJoinCode, String viewerEmail) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElse(null);
        LeagueResponseDTO dto = withSeason(LeagueResponseDTO.of(league, edition, includeJoinCode), league, edition,
                nextId -> isUserMemberOrAdmin(nextId, viewerEmail));
        if (edition != null && edition.isMultiCompetition() && edition.getCompetition() != null
                && edition.getId() != null) {
            dto.setCompetitions(competitionsOf(edition));
        }
        return dto;
    }

    /** Añade la temporada de la liga: si ha terminado, si se puede repetir y la liga que ya la repite. */
    private LeagueResponseDTO withSeason(LeagueResponseDTO dto, League league, Edition edition,
                                         Predicate<Long> viewerBelongsTo) {
        LeagueSeasons.Status status = leagueSeasons.status(league, edition, viewerBelongsTo);
        dto.setSeason(status.season());
        dto.setSeasonEnded(status.ended());
        dto.setCanRepeat(status.canRepeat());
        dto.setNextSeason(status.nextSeason());
        dto.setNextLeagueId(status.nextLeagueId());
        return dto;
    }

    /** Las competiciones de una liga que junta varias: la principal primero y las demás por id. */
    private List<LeagueResponseDTO.CompetitionRef> competitionsOf(Edition edition) {
        Competition primary = edition.getCompetition();
        List<LeagueResponseDTO.CompetitionRef> refs = new ArrayList<>();
        refs.add(LeagueResponseDTO.CompetitionRef.of(primary));
        competitionRepository.findByEditionId(edition.getId()).stream()
                .filter(c -> !Objects.equals(c.getId(), primary.getId()))
                .sorted(Comparator.comparing(Competition::getId))
                .map(LeagueResponseDTO.CompetitionRef::of)
                .forEach(refs::add);
        return refs;
    }

    /**
     * Detalle de una liga. Quien no es miembro de una liga privada solo ve lo mismo que en la
     * vista previa de una invitación; solo los miembros ven el código de invitación.
     */
    @Transactional(readOnly = true)
    public Optional<LeagueResponseDTO> findLeagueResponse(Long id, String viewerEmail) {
        // Una liga privada no existe para quien no es miembro: así no se pueden recorrer por id.
        // Para unirse, la vista previa va por código de invitación (findInvitationPreview).
        return getLeagueById(id).flatMap(league -> {
            boolean member = isUserMemberOrAdmin(id, viewerEmail);
            return member || league.isPublicLeague()
                    ? Optional.of(toResponse(league, member, viewerEmail)) : Optional.empty();
        });
    }

    /** La liga pública más antigua, que la portada y la demo enseñan. */
    @Transactional(readOnly = true)
    public Optional<LeagueResponseDTO> findFeaturedLeagueResponse(String viewerEmail) {
        return leagueRepository.findFirstByPublicLeagueTrueOrderByIdAsc()
                .map(league -> toResponse(league, isUserMemberOrAdmin(league.getId(), viewerEmail), viewerEmail));
    }

    /** Datos públicos para previsualizar una invitación sin unirse a la liga. */
    @Transactional(readOnly = true)
    public Optional<LeagueResponseDTO> findInvitationPreview(String joinCode) {
        return getLeagueByJoinCode(joinCode).map(league -> LeagueResponseDTO.preview(
                league, editionRepository.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElse(null),
                previewMembers(league), previewFaces(league)));
    }

    /** Quién hay dentro, para que quien recibe el enlace reconozca a los suyos; en un torneo de seguimiento, nadie. */
    private List<LeagueResponseDTO.InvitationMember> previewFaces(League league) {
        if (league.isTournament()) return null;
        return membershipRepository.findFirstMembers(league.getId(), Limit.of(PREVIEW_FACES)).stream()
                .map(Membership::getUser).map(LeagueResponseDTO.InvitationMember::of).toList();
    }

    /** Solo en las porras y desde dos personas: decir «1» sería contar quién la ha creado. */
    private Integer previewMembers(League league) {
        if (league.isScoreboard() || league.isTournament() || league.isPoker()) return null;
        long members = membershipRepository.countByLeagueId(league.getId());
        return members > 1 ? (int) members : null;
    }

    /**
     * Sin caché: la única lectura de producción es {@link #findLeagueResponse}, que lo llama desde esta misma
     * clase (sin pasar por el proxy, así que {@code @Cacheable} nunca se aplicaba), y una liga cacheada y
     * leída sin sesión podría dar permisos o datos desfasados.
     */
    @Transactional(readOnly = true)
    public Optional<League> getLeagueById(Long id) {
        return leagueRepository.findWithPermissionsById(id).map(LeagueService::withAdminLoaded);
    }

    /**
     * La liga con su administrador cargado. Estas ligas se guardan en caché o se responden ya sin sesión:
     * si la transacción ya tenía la liga sin él (cargada desde su edición), aquí se termina de cargar.
     */
    private static League withAdminLoaded(League league) {
        org.hibernate.Hibernate.initialize(league.getAdminUser());
        org.hibernate.Hibernate.initialize(league.getPrivilegedMemberships());
        return league;
    }

    /**
     * Comprueba que el usuario puede ver los datos de una liga: las públicas, cualquiera;
     * el resto, solo sus miembros.
     *
     * @throws BusinessException si la liga es privada y el usuario no pertenece a ella
     */
    @Transactional(readOnly = true)
    public void assertCanView(Long groupId, String email) {
        if (groupId == null) {
            throw BusinessException.badRequest("Falta la liga");
        }
        if (leagueRepository.findById(groupId).map(League::isPublicLeague).orElse(false)) return;
        if (!isUserMemberOrAdmin(groupId, email)) {
            throw BusinessException.forbidden("No perteneces a esta liga privada");
        }
    }

    @Transactional(readOnly = true)
    public boolean isUserMemberOrAdmin(Long groupId, String email) {
        if (groupId == null || email == null || email.isBlank()) {
            return false;
        }
        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user == null) {
            return false;
        }
        Membership.MembershipId memId = new Membership.MembershipId(user.getId(), groupId);
        return membershipRepository.existsById(memId);
    }

    /**
     * Regenera el código de invitación de la liga si se ha filtrado.
     */
    @Transactional
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public String regenerateJoinCode(Long groupId, String email) {
        League group = LeagueAdmins.require(leagueRepository, groupId, email);

        String newCode;
        do {
            newCode = JoinCodeGenerator.next();
        } while (leagueRepository.findByJoinCode(newCode).isPresent());
        group.setJoinCode(newCode);
        leagueRepository.save(group);
        return newCode;
    }
}
