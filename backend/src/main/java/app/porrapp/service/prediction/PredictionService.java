package app.porrapp.service.prediction;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.PredictionResponseDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.Membership;
import app.porrapp.model.Prediction;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.ScorerPickService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

/** Guarda y sirve el árbol del cuadro como un único documento estructurado. */
@Slf4j
@Service
@Transactional
@RequiredArgsConstructor
public class PredictionService {

    private final PredictionRepository predictionRepository;
    private final UserAccountRepository userAccountRepository;
    private final EditionRepository editionRepository;
    private final MembershipRepository membershipRepository;
    private final BracketPredictionValidator bracketValidator;
    private final CustomBracketPredictionValidator customBracketValidator;
    private final CustomLockService customLockService;
    private final ScorerPickService scorerPickService;
    private final SeasonStandingsService seasonStandingsService;
    private final ScoreInvalidationService scoreInvalidationService;
    private final ReopeningGuard reopeningGuard;
    private final app.porrapp.repository.LeagueRepository leagueRepository;

    @Transactional(readOnly = true)
    public List<Prediction> getPredictionsByGroupId(Long groupId) {
        return predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId);
    }

    @Transactional(readOnly = true)
    public List<Prediction> getPredictionsByGoogleEmail(String email) {
        return predictionRepository.findByUserGoogleEmailWithUserAndEdition(email);
    }

    @Transactional(readOnly = true)
    public Optional<Prediction> findById(Long id) {
        return predictionRepository.findById(id);
    }

    // Solo cambia la clasificación de esa liga; la lista de ligas no depende de las predicciones.
    @CacheEvict(value = "leaderboard", key = "#groupId")
    public Prediction createPrediction(String email, String predictionName, PredictionDataDTO predictionData, Long groupId) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
        if (groupId == null) {
            throw BusinessException.badRequest("Falta la liga");
        }
        if (predictionData != null && predictionData.hasNullParts()) {
            throw BusinessException.badRequest("La predicción no tiene un formato válido");
        }
        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("No hay una edición activa para esta liga"));

        if (edition.isLocked()) {
            throw BusinessException.conflict("El plazo para enviar o modificar predicciones en esta porra ha finalizado.");
        }

        if (edition.getLeague() != null) {
            Membership.MembershipId memId = new Membership.MembershipId(user.getId(), groupId);
            boolean publicLeague = edition.getLeague().isPublicLeague();
            if (!membershipRepository.existsById(memId) && !publicLeague) {
                throw BusinessException.forbidden("No perteneces a esta liga privada. Debes unirte primero con un código de invitación válido.");
            }
        }

        boolean ownBracket = PredictableBracket.applies(edition) && edition.getCompetition().getOwnerLeague() != null;
        // El administrador puede estar añadiendo un cruce: o espera a este guardado y lo adapta, o se valida con él.
        if (ownBracket) leagueRepository.findWithLockById(groupId);
        predictionRepository.lockForSaving(user.getId(), edition.getId());
        Optional<Prediction> existing = predictionRepository.findByUserGoogleEmailAndEditionLeagueId(email, groupId);
        existing.ifPresent(saved -> requireKnownSave(saved, predictionData));
        // Temporada completa: las zonas y los cruces se guardan desde pantallas distintas; lo que no llega se
        // conserva como estaba guardado.
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON && predictionData != null) {
            existing.map(Prediction::getBracketData).ifPresent(saved -> keepSeasonParts(saved, predictionData));
        }

        java.util.Set<Long> frozen = reopeningGuard.frozenFor(user.getId(), edition);
        boolean progressive = progressiveCustom(edition);
        CustomLockService.LockState state = progressive || ownBracket ? customLockService.state(edition, frozen) : null;
        if (predictionData != null && predictionData.getKnownRounds() != null && DrawnKnockout.applies(edition)) {
            List<DrawnKnockout.Round> rounds = state.knockoutRounds();
            int last = rounds == null ? -1 : rounds.stream().map(DrawnKnockout.Round::key).toList().indexOf("final");
            existing.map(Prediction::getBracketData).ifPresent(saved -> KnockoutMerge.keepOthersInDraw(saved, predictionData, last));
        }
        existing.map(Prediction::getBracketData).filter(saved -> predictionData != null).ifPresent(saved -> {
            if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON) {
                if (predictionData.getKnownStandings() != null) {
                    KnockoutMerge.keepOtherZones(saved, predictionData, seasonStandingsService.places(edition));
                }
            } else if (PredictableBracket.applies(edition) && !DrawnKnockout.applies(edition)) {
                KnockoutMerge.keepOthersInBracket(saved, predictionData);
            }
        });
        java.util.Set<String> missed = new java.util.HashSet<>(state == null ? List.of() : state.groups());
        existing.map(Prediction::getBracketData).map(PredictionDataDTO::getGroups)
                .ifPresent(groups -> missed.removeAll(groups.keySet()));
        validateBracket(edition, predictionData, existing.isEmpty(), missed);
        scorerPickService.prepareBracketScorer(edition, predictionData);

        if (!frozen.isEmpty() && !progressive && (state == null || state.fullyLocked())) {
            throw BusinessException.conflict(
                    "Moviste la fecha o quitaste el resultado de un partido con las predicciones ya cerradas: la tuya se queda como estaba.");
        }
        if (state != null) {
            if (state.fullyLocked()) {
                throw BusinessException.conflict("El plazo para enviar o modificar predicciones en esta porra ha finalizado.");
            }
            // En unas eliminatorias sorteadas ronda a ronda se puede entrar tarde: solo se pierde lo ya cerrado.
            if (existing.isEmpty() && state.anyLocked() && !DrawnKnockout.applies(edition)
                    && edition.getPoolFormat() != app.porrapp.model.PoolFormat.SEASON) {
                throw BusinessException.conflict("La competición ya ha empezado: no se admiten predicciones nuevas.");
            }
            // También al entrar tarde: lo ya cerrado tiene que llegar vacío, o se apostaría con el resultado sabido.
            customLockService.requireLockedPartsUnchanged(state,
                    existing.map(Prediction::getBracketData).orElse(null), predictionData);
        }
        Instant chosenAt = app.porrapp.util.AppTime.chosenAt(
                predictionData == null ? null : predictionData.getChosenAt(),
                Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS));
        if (existing.isPresent()) {
            Prediction prediction = existing.get();
            requireSameTopology(prediction.getBracketData(), predictionData);
            prediction.setName(predictionName);
            prediction.setBracketData(predictionData);
            Instant last = prediction.getBracketChosenAt();
            prediction.setBracketChosenAt(last != null && last.isAfter(chosenAt) ? last : chosenAt);
            Prediction saved = predictionRepository.save(prediction);
            scoreInvalidationService.invalidatePredictions(List.of(prediction));
            return saved;
        }

        String paymentStatus = "PENDING";
        if (groupId != null) {
            Membership.MembershipId memberId = new Membership.MembershipId(user.getId(), groupId);
            paymentStatus = membershipRepository.findById(memberId)
                    .map(Membership::getPaymentStatus)
                    .filter(status -> status != null && !status.isBlank())
                    .orElse("PENDING");
        }

        Prediction prediction = Prediction.builder()
                .user(user)
                .edition(edition)
                .name(predictionName)
                .bracketData(predictionData)
                .bracketChosenAt(chosenAt)
                .paymentStatus(paymentStatus)
                .createdAt(Instant.now())
                .build();

        return predictionRepository.save(prediction);
    }

    /** Un cuadro que se guarda entero no pisa otro guardado que el dispositivo no ha visto. */
    private static void requireKnownSave(Prediction saved, PredictionDataDTO incoming) {
        if (incoming == null || incoming.getKnownSaves() == null) return;
        Instant at = saved.getBracketChosenAt();
        if (!incoming.getKnownSaves().contains(at == null ? 0L : at.toEpochMilli())) {
            throw BusinessException.conflict("Has guardado esta porra en otro dispositivo. Ábrela de nuevo.");
        }
    }

    /** Competición de cuadro cuyo cierre llega por partes (también una temporada completa: zonas y rondas). */
    private static boolean progressiveCustom(Edition edition) {
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON) return true;
        return PredictableBracket.applies(edition) && (DrawnKnockout.applies(edition)
                || edition.getLockMode() != null && edition.getLockMode().progressive());
    }

    /** Lo de los demás se enseña por partes, según se cierra. */
    private static boolean shownByParts(Edition edition) {
        return edition != null && (progressiveCustom(edition) || CustomLockService.groupsFirst(edition));
    }

    private void validateBracket(Edition edition, PredictionDataDTO data, boolean first, java.util.Set<String> missed) {
        if (edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON) {
            validateSeason(edition, data, first);
            return;
        }
        // Eliminatorias sorteadas: quitar la única elección es deshacer lo elegido.
        if (!first && DrawnKnockout.applies(edition) && data != null && data.getCustomRounds() != null
                && data.getCustomRounds().isEmpty() && data.getChampion() == null
                && (data.getGroups() == null || data.getGroups().isEmpty())) {
            return;
        }
        if (edition.getCompetition() != null && edition.getCompetition().hasOwnBracket()
                && !app.porrapp.model.PoolFormat.isMatchBased(edition.getPoolFormat())) {
            customBracketValidator.validate(edition, data);
        } else if (edition.getCompetition() != null && edition.getCompetition().getOwnerLeague() != null) {
            PredictionLockMode mode = edition.getLockMode() == null ? PredictionLockMode.FIXED_DATE : edition.getLockMode();
            if (!mode.progressive() && edition.getLockDate() == null) {
                throw BusinessException.badRequest(mode == PredictionLockMode.FIRST_MATCH
                        ? "El cierre llegará con el primer partido: el administrador debe ponerle fecha"
                        : "El administrador debe fijar el cierre de predicciones");
            }
            customBracketValidator.validate(edition, data, missed);
        } else {
            bracketValidator.validate(edition, data);
        }
    }

    /** Copia de lo guardado las partes de una temporada completa que no llegan en el envío. */
    private static void keepSeasonParts(PredictionDataDTO saved, PredictionDataDTO incoming) {
        if (incoming.getStandings() == null) incoming.setStandings(saved.getStandings());
        if (incoming.getCustomRounds() == null) {
            incoming.setCustomRounds(saved.getCustomRounds());
            if (incoming.getCustomSeriesGames() == null) incoming.setCustomSeriesGames(saved.getCustomSeriesGames());
            if (incoming.getChampion() == null) incoming.setChampion(saved.getChampion());
        }
    }

    /**
     * Temporada completa: la predicción de zonas, si la hay, y quién pasa en las rondas ya sorteadas, si se ha
     * elegido alguno. Se puede guardar solo una de las dos partes; la primera vez, no ninguna (después, quitarlo todo
     * es deshacer lo elegido).
     */
    private void validateSeason(Edition edition, PredictionDataDTO data, boolean first) {
        if (data == null) throw BusinessException.badRequest("Falta la predicción");
        seasonStandingsService.validate(edition, data.getStandings());
        boolean picks = data.getCustomRounds() != null && data.getCustomRounds().stream()
                .anyMatch(row -> row != null && row.stream().anyMatch(java.util.Objects::nonNull));
        if (picks) {
            if (!DrawnKnockout.applies(edition)) throw BusinessException.badRequest("Esta liga no predice las eliminatorias");
            customBracketValidator.validate(edition, data);
        }
        boolean standings = data.getStandings() != null && data.getStandings().values().stream()
                .anyMatch(zones -> zones != null && zones.values().stream().anyMatch(t -> t != null && !t.isEmpty()));
        if (first && !picks && !standings) throw BusinessException.badRequest("Elige alguna zona o quién pasa algún cruce");
    }

    @Transactional(readOnly = true)
    public List<PredictionResponseDTO> toPredictionDtoList(List<Prediction> predictions, String requesterEmail) {
        if (predictions == null) {
            return java.util.Collections.emptyList();
        }
        Map<Long, CustomLockService.LockState> lockStates = new java.util.HashMap<>();
        // Pagos de los miembros por liga, leídos una vez por liga.
        Map<Long, Map<Long, String>> memberPayments = new java.util.HashMap<>();
        return predictions.stream().map(pred -> {
            boolean isOwner = requesterEmail != null && pred.getUser() != null && requesterEmail.equalsIgnoreCase(pred.getUser().getGoogleEmail());
            CustomLockService.LockState partial = !isOwner && shownByParts(pred.getEdition())
                    ? lockStates.computeIfAbsent(pred.getEdition().getId(), id -> customLockService.state(pred.getEdition()))
                    : null;
            boolean isLocked = pred.getEdition() != null && pred.getEdition().isLocked()
                    || partial != null && partial.anythingClosed();
            boolean canViewDetails = isLocked || isOwner;

            PredictionDataDTO dataDto = null;
            if (canViewDetails) {
                // El conversor ya devuelve null si el JSON guardado no se puede leer.
                dataDto = pred.getBracketData();
                if (dataDto != null && partial != null && !partial.fullyLocked()) {
                    dataDto = customLockService.lockedPartsOnly(partial, dataDto);
                }
                if (dataDto != null) {
                    ensureKnockoutFinals(dataDto);
                    dataDto.setUser(app.porrapp.util.TextSanitizer.fixParticipantName(pred.getParticipantName()));
                    dataDto.setPrediction(pred.getPredictionName());
                }
            }

            Long effectiveGroupId = pred.getGroupId();

            return PredictionResponseDTO.builder()
                    .key(pred.getId() != null ? pred.getId().toString() : "")
                    .hash(pred.getId() != null ? pred.getId().toString() : "")
                    .paid(!paymentPending(pred, memberPayments))
                    .participantName(app.porrapp.util.TextSanitizer.fixParticipantName(pred.getParticipantName()))
                    .userId(pred.getUser() != null ? pred.getUser().getId() : null)
                    .predictionName(pred.getPredictionName())
                    .groupId(effectiveGroupId)
                    .data(dataDto)
                    .chosenAt(isOwner && pred.getBracketChosenAt() != null ? pred.getBracketChosenAt().toEpochMilli() : null)
                    .build();
        }).collect(Collectors.toList());
    }

    /** Mismo criterio que la clasificación ({@link app.porrapp.service.league.PaymentRule}). */
    private boolean paymentPending(Prediction pred, Map<Long, Map<Long, String>> memberPayments) {
        app.porrapp.model.League league = pred.getEdition() != null ? pred.getEdition().getLeague() : null;
        if (!app.porrapp.service.league.PaymentRule.charges(league)) return false;
        Map<Long, String> statuses = memberPayments.computeIfAbsent(league.getId(), id -> {
            Map<Long, String> byUser = new java.util.HashMap<>();
            for (app.porrapp.model.Membership m : membershipRepository.findByLeagueId(id)) {
                if (m.getUser() != null && m.getUser().getId() != null) {
                    byUser.put(m.getUser().getId(), m.getPaymentStatus() != null ? m.getPaymentStatus() : "PENDING");
                }
            }
            return byUser;
        });
        String status = pred.getUser() == null ? null : statuses.get(pred.getUser().getId());
        return app.porrapp.service.league.PaymentRule.pending(league, status, pred.getPaid());
    }

    @Transactional(readOnly = true)
    public PredictionDataDTO getPredictionData(Long id, String requesterEmail) {
        Prediction pred = predictionRepository.findById(id).orElseThrow(() -> BusinessException.notFound("Predicción no encontrada"));
        boolean isOwner = requesterEmail != null && pred.getUser() != null && requesterEmail.equalsIgnoreCase(pred.getUser().getGoogleEmail());

        if (!isOwner) {
            assertMemberOfPredictionLeague(pred, requesterEmail);
        }

        boolean isLocked = pred.getEdition() != null && pred.getEdition().isLocked();
        CustomLockService.LockState partial = !isOwner && shownByParts(pred.getEdition())
                ? customLockService.state(pred.getEdition()) : null;

        if (!isLocked && !isOwner && (partial == null || !partial.anythingClosed())) {
            throw BusinessException.forbidden("Las predicciones de otros participantes estarán ocultas hasta que finalice el plazo de inscripción.");
        }

        PredictionDataDTO data = getPredictionData(id);
        return data != null && partial != null && !partial.fullyLocked() ? customLockService.lockedPartsOnly(partial, data) : data;
    }

    /** Los pronósticos de una liga privada solo los ven sus miembros; los de una pública, todos. */
    private void assertMemberOfPredictionLeague(Prediction pred, String requesterEmail) {
        League league = pred.getEdition() != null ? pred.getEdition().getLeague() : null;
        if (league == null || league.isPublicLeague()) {
            return;
        }
        boolean member = requesterEmail != null && !requesterEmail.isBlank()
                && userAccountRepository.findByGoogleEmail(requesterEmail)
                        .map(user -> membershipRepository.existsById(new Membership.MembershipId(user.getId(), league.getId())))
                        .orElse(false);
        if (!member) {
            throw BusinessException.forbidden("No perteneces a esta liga privada");
        }
    }

    @Transactional(readOnly = true)
    public PredictionDataDTO getPredictionData(Long id) {
        Prediction pred = predictionRepository.findById(id).orElseThrow(() -> BusinessException.notFound("Predicción no encontrada"));
        PredictionDataDTO dto = pred.getBracketData();
        if (dto == null) {
            dto = new PredictionDataDTO();
        }
        ensureKnockoutFinals(dto);
        dto.setUser(app.porrapp.util.TextSanitizer.fixParticipantName(pred.getParticipantName()));
        dto.setPrediction(pred.getPredictionName());
        return dto;
    }

    private void requireSameTopology(PredictionDataDTO stored, PredictionDataDTO incoming) {
        if (stored == null) return;
        int previous = stored.getTopologyVersion() == null ? 1 : stored.getTopologyVersion();
        int next = incoming.getTopologyVersion() == null ? 1 : incoming.getTopologyVersion();
        if (previous != next)
            throw BusinessException.badRequest("La versión del cuadro guardado no puede cambiar al editarlo");
    }

    public void ensureKnockoutFinals(PredictionDataDTO dto) {
        if (dto == null || Integer.valueOf(2).equals(dto.getTopologyVersion())) return;
        if ((dto.getFinalMatch() == null || dto.getFinalMatch().isEmpty()) && dto.getSf() != null && dto.getSf().size() >= 2 && dto.getChampion() != null) {
            List<String> sf1 = dto.getSf().get(0);
            List<String> sf2 = dto.getSf().get(1);
            if (sf1 != null && sf2 != null) {
                String champ = dto.getChampion();
                boolean inSf1 = sf1.contains(champ);
                boolean inSf2 = sf2.contains(champ);
                String finalist1 = inSf1 ? champ : null;
                String finalist2 = inSf2 ? champ : null;
                List<String> thirds = dto.getThirdPlaceMatch() != null ? dto.getThirdPlaceMatch() : java.util.Collections.emptyList();
                if (inSf1) {
                    finalist2 = sf2.stream().filter(t -> !thirds.contains(t)).findFirst().orElse(!sf2.isEmpty() ? sf2.get(0) : null);
                } else if (inSf2) {
                    finalist1 = sf1.stream().filter(t -> !thirds.contains(t)).findFirst().orElse(!sf1.isEmpty() ? sf1.get(0) : null);
                }
                if (finalist1 != null && finalist2 != null) {
                    dto.setFinalMatch(List.of(finalist1, finalist2));
                }
            }
        }
        if ((dto.getThirdPlaceMatch() == null || dto.getThirdPlaceMatch().isEmpty()) && dto.getSf() != null && dto.getSf().size() >= 2 && dto.getFinalMatch() != null && dto.getFinalMatch().size() >= 2) {
            List<String> sf1 = dto.getSf().get(0);
            List<String> sf2 = dto.getSf().get(1);
            if (sf1 != null && sf2 != null) {
                List<String> f = dto.getFinalMatch();
                String t1 = sf1.stream().filter(t -> !f.contains(t)).findFirst().orElse(null);
                String t2 = sf2.stream().filter(t -> !f.contains(t)).findFirst().orElse(null);
                if (t1 != null && t2 != null) {
                    dto.setThirdPlaceMatch(List.of(t1, t2));
                }
            }
        }
    }
}
